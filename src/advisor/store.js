const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Small JSON document store for the advisor (trips, users, sessions, image cache, usage, admin
 * price observations, feedback). Reuses the app's existing "JSON file on disk" approach
 * (profileService, liveDataCache, callBudget) instead of adding a database server — the Phase 0
 * plan rejected new infrastructure, and Railway storage is approved only in principle.
 *
 * - DATA_DIR (env) chooses where the file lives. Unset = the repo's data/ folder, exactly like
 *   today. On Railway, mount a volume at e.g. /data and set DATA_DIR=/data so data survives
 *   redeploys (see docs/ADVISOR.md). Without a volume, data resets on every redeploy.
 * - Schema changes are versioned migrations that only ADD collections/fields; nothing is ever
 *   deleted or rewritten destructively. A backup copy of the file is written before migrating.
 * - Writes are atomic (temp file + rename) so a crash mid-write cannot corrupt the store.
 *
 * One process, one file: fine for personal use and a small SaaS pilot. When traffic needs more,
 * swap this module for Postgres behind the same functions.
 */

const SCHEMA_VERSION = 3;

// Each migration takes the whole document and returns it with additions only.
const MIGRATIONS = [
  // v1: advisor trips + usage
  (doc) => ({ ...doc, trips: doc.trips || {}, usage: doc.usage || {} }),
  // v2: image metadata cache, admin price observations, provider error log
  (doc) => ({ ...doc, images: doc.images || {}, priceObservations: doc.priceObservations || [], providerErrors: doc.providerErrors || [] }),
  // v3: accounts, sessions, share links, feedback, search history
  (doc) => ({ ...doc, users: doc.users || {}, sessions: doc.sessions || {}, shares: doc.shares || {}, feedback: doc.feedback || [], searches: doc.searches || [] }),
];

function dataDir() {
  return process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
}

function storePath() {
  return path.join(dataDir(), 'advisor.local.json');
}

let cache = null;
let cachePath = null;
let lastRecovery = null;

/** Newest snapshot in DATA_DIR/backups that parses and has the main collections, or null. */
function newestGoodSnapshot() {
  const dir = path.join(dataDir(), 'backups');
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => /^advisor-.*\.json(\.gz)?$/.test(n)).sort().reverse();
  } catch {
    return null;
  }
  for (const name of names) {
    try {
      const doc = JSON.parse(name.endsWith('.gz') ? require('zlib').gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8') : fs.readFileSync(path.join(dir, name), 'utf8'));
      if (doc && doc.users && doc.trips) return { name, doc };
    } catch {
      // try the next one
    }
  }
  return null;
}

/** What happened the last time an unreadable data file was found (for the admin page), or null. */
function recoveryStatus() {
  return lastRecovery;
}

function migrate(doc) {
  let current = doc;
  const from = Number(current.meta?.schemaVersion || 0);
  for (let v = from; v < SCHEMA_VERSION; v += 1) {
    current = MIGRATIONS[v](current);
    current.meta = { ...(current.meta || {}), schemaVersion: v + 1, migratedAt: new Date().toISOString() };
  }
  return { doc: current, migrated: from < SCHEMA_VERSION, from };
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

function load() {
  const file = storePath();
  if (cache && cachePath === file) return cache;
  let raw = null;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    raw = null;
  }
  let doc = {};
  if (raw) {
    try {
      doc = JSON.parse(raw);
    } catch {
      // Never throw away a file we can't read: keep it aside, then recover from the newest good
      // daily snapshot (backup.js), or start a fresh store when there is none (2026-12, TC-BAK).
      fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
      const recovered = newestGoodSnapshot();
      doc = recovered ? recovered.doc : {};
      lastRecovery = { at: new Date().toISOString(), from: recovered ? recovered.name : null };
      console.error(`[advisor store] data file was unreadable and was kept aside; ${recovered ? `recovered from backup ${recovered.name}` : 'no backup found, started empty'}`);
      if (recovered) writeAtomic(file, JSON.stringify(doc));
    }
  }
  const result = migrate(doc);
  if (result.migrated) {
    if (raw) writeAtomic(`${file}.backup-v${result.from}`, raw);
    writeAtomic(file, JSON.stringify(result.doc));
  }
  cache = result.doc;
  cachePath = file;
  return cache;
}

function save() {
  if (!cache) return;
  writeAtomic(storePath(), JSON.stringify(cache));
}

/** Read-modify-write helper: fn gets the document, mutates it, and the store is saved. */
function update(fn) {
  const doc = load();
  const result = fn(doc);
  save();
  return result;
}

function read(fn) {
  return fn(load());
}

function newId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Forgets the in-memory copy so the next read comes from disk (used by tests and after restores). */
function dropCache() {
  cache = null;
  cachePath = null;
}

function resetForTests() {
  cache = null;
  cachePath = null;
  try {
    fs.unlinkSync(storePath());
  } catch {
    // nothing to remove
  }
}

module.exports = { recoveryStatus, load, save, update, read, newId, migrate, storePath, dataDir, resetForTests, dropCache, SCHEMA_VERSION, MIGRATIONS };
