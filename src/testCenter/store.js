const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * File-backed storage for the Test Center. The app has no database today (profile, cache and
 * call counters are JSON files), so this follows the same pattern instead of adding new
 * infrastructure:
 *
 *   Definition tables (JSON arrays, synced from src/testCenter/catalog):
 *     requirements.json, test_cases.json, fixtures.json
 *   History tables (JSON Lines, APPEND-ONLY; this module has no update or delete for them):
 *     test_runs.jsonl, test_results.jsonl, evidence.jsonl, app_versions.jsonl,
 *     schema_migrations.jsonl, manual_results.jsonl (owner's manual scenario results, 2026-12-03)
 *   Evidence files: evidence/<id>.<ext>
 *
 * Durability: the directory must be on a persistent volume in production (TEST_CENTER_DATA_DIR
 * or DATA_DIR). Without one, Railway wipes it on every deploy; the dashboard says so.
 */

const DEFINITION_TABLES = ['requirements', 'test_cases', 'fixtures'];
const LOG_TABLES = ['test_runs', 'test_results', 'evidence', 'app_versions', 'schema_migrations', 'manual_results'];

const DEFAULT_DIR = path.join(__dirname, '..', '..', 'data', 'test-center');

function resolveDataDir(env = process.env) {
  if (env.TEST_CENTER_DATA_DIR) return { dir: path.resolve(env.TEST_CENTER_DATA_DIR), configured: true };
  if (env.DATA_DIR) return { dir: path.resolve(env.DATA_DIR, 'test-center'), configured: true };
  return { dir: DEFAULT_DIR, configured: false };
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function createStore({ dir } = {}) {
  const root = dir || resolveDataDir().dir;
  const cache = new Map();

  function filePath(table) {
    if (DEFINITION_TABLES.includes(table)) return path.join(root, `${table}.json`);
    if (LOG_TABLES.includes(table)) return path.join(root, `${table}.jsonl`);
    throw new Error(`Unknown Test Center table: ${table}`);
  }

  function ensureDir() {
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
  }

  // Creates a table file only if it does not exist. Never truncates.
  function ensureTable(table) {
    const p = filePath(table);
    if (!fs.existsSync(p)) {
      fs.writeFileSync(p, DEFINITION_TABLES.includes(table) ? '[]\n' : '', { flag: 'wx' });
    }
  }

  function readCached(p, parse) {
    let stat;
    try {
      stat = fs.statSync(p);
    } catch {
      return null;
    }
    const key = `${stat.size}:${stat.mtimeMs}`;
    const hit = cache.get(p);
    if (hit && hit.key === key) return hit.value;
    const value = parse(fs.readFileSync(p, 'utf8'));
    cache.set(p, { key, value });
    return value;
  }

  function readDefinitions(table) {
    if (!DEFINITION_TABLES.includes(table)) throw new Error(`${table} is not a definition table`);
    return readCached(filePath(table), (text) => JSON.parse(text || '[]')) || [];
  }

  // Definitions are upserted by id; records not in `records` are kept.
  function upsertDefinitions(table, records) {
    if (!DEFINITION_TABLES.includes(table)) throw new Error(`${table} is not a definition table`);
    const existing = readDefinitions(table);
    const byId = new Map(existing.map((r) => [r.id, r]));
    const now = new Date().toISOString();
    for (const r of records) {
      const prev = byId.get(r.id);
      byId.set(r.id, { ...r, createdAt: prev?.createdAt || now, syncedAt: now });
    }
    const p = filePath(table);
    const tmp = `${p}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify([...byId.values()], null, 2)}\n`);
    fs.renameSync(tmp, p);
    cache.delete(p);
  }

  function readLog(table) {
    if (!LOG_TABLES.includes(table)) throw new Error(`${table} is not a history table`);
    return readCached(filePath(table), (text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line))) || [];
  }

  // Append-only write. There is intentionally no update or delete for history tables.
  function append(table, records) {
    if (!LOG_TABLES.includes(table)) throw new Error(`${table} is not a history table`);
    const list = Array.isArray(records) ? records : [records];
    if (list.length === 0) return;
    fs.appendFileSync(filePath(table), list.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }

  function evidenceFilePath(storedFile) {
    if (!/^[A-Za-z0-9_-]+\.(png|jpg|jpeg|webp|txt|json)$/.test(storedFile)) return null;
    return path.join(root, 'evidence', storedFile);
  }

  function saveEvidenceFile(id, ext, buffer) {
    const name = `${id}.${ext}`;
    const p = evidenceFilePath(name);
    if (!p) throw new Error('Invalid evidence file name');
    fs.writeFileSync(p, buffer, { flag: 'wx' });
    return name;
  }

  // Only evidence FILES (screenshots, logs) can be removed; the history records stay.
  function listEvidenceFiles() {
    try {
      return fs.readdirSync(path.join(root, 'evidence'));
    } catch {
      return [];
    }
  }

  function deleteEvidenceFile(storedFile) {
    const p = evidenceFilePath(storedFile);
    if (!p) return 0;
    try {
      const size = fs.statSync(p).size;
      fs.unlinkSync(p);
      return size;
    } catch {
      return 0;
    }
  }

  return {
    dir: root,
    listEvidenceFiles,
    deleteEvidenceFile,
    ensureDir,
    ensureTable,
    readDefinitions,
    upsertDefinitions,
    readLog,
    append,
    saveEvidenceFile,
    evidenceFilePath,
    tables: { DEFINITION_TABLES, LOG_TABLES },
  };
}

module.exports = { createStore, resolveDataDir, newId, DEFINITION_TABLES, LOG_TABLES };
