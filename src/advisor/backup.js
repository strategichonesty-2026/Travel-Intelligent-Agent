/**
 * Backup and recovery for the advisor data file (2026-12, pre-launch Phase B). Free, no new
 * service: see docs/BACKUP_AND_RECOVERY.md.
 *
 * - Daily snapshot: a gzip-compressed copy (about 10x smaller) of advisor.local.json in
 *   DATA_DIR/backups/, written only after the file is checked to be readable JSON with the
 *   expected collections. The newest 7 are kept. Older uncompressed copies are compressed the
 *   next time a snapshot runs. These
 *   live on the same Railway volume, so they protect against a corrupted or wrongly changed file,
 *   not against losing the volume itself. For that, the owner downloads a copy (admin page).
 * - Recovery: restore() checks the chosen copy first, sets the current file aside (never deletes
 *   it) and puts the copy in place atomically. A file that cannot be read at start-up is recovered
 *   from the newest good snapshot automatically (store.js).
 * - Admin downloads are logged to DATA_DIR/admin-access.jsonl.
 */

const fs = require('fs');
const zlib = require('zlib');
const { Buffer } = require('buffer');
const path = require('path');
const store = require('./store');

const KEEP = 7;
const PREFIX = 'advisor-';
const NAME_RE = /^advisor-.*\.json(\.gz)?$/;
const REQUIRED = ['users', 'trips', 'sessions', 'shares', 'searches'];

/** Text of a backup file, whether plain .json or compressed .json.gz. */
function readBackupText(file) {
  const buf = fs.readFileSync(file);
  return String(file).endsWith('.gz') ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
}

function backupDir() {
  return path.join(store.dataDir(), 'backups');
}

/** Returns an error message when `raw` is not a usable advisor data file, otherwise null. */
function problemWith(raw) {
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    return 'not readable JSON';
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'not a data object';
  const missing = REQUIRED.filter((k) => !doc[k] || typeof doc[k] !== 'object');
  return missing.length ? `missing ${missing.join(', ')}` : null;
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function listBackups() {
  let names = [];
  try {
    names = fs.readdirSync(backupDir());
  } catch {
    return [];
  }
  return names.filter((n) => n.startsWith(PREFIX) && NAME_RE.test(n)).sort().reverse()
    .map((name) => {
      const file = path.join(backupDir(), name);
      const st = fs.statSync(file);
      return { name, file, bytes: st.size, modifiedAt: st.mtime.toISOString() };
    });
}

/** Compresses older plain .json snapshots in place. Each is checked after compressing before the original goes. */
function compressOldCopies() {
  for (const old of listBackups()) {
    if (old.name.endsWith('.gz')) continue;
    try {
      const raw = fs.readFileSync(old.file);
      const gz = `${old.file}.gz`;
      const tmp = `${gz}.tmp`;
      fs.writeFileSync(tmp, zlib.gzipSync(raw));
      if (!zlib.gunzipSync(fs.readFileSync(tmp)).equals(raw)) { fs.unlinkSync(tmp); continue; }
      fs.renameSync(tmp, gz);
      fs.unlinkSync(old.file);
    } catch {
      // leave the original alone; try again next time
    }
  }
}

/** Writes a checked snapshot of the current data file and keeps the newest `keep`. */
function snapshot({ keep = KEEP, now = new Date() } = {}) {
  store.save(); // make sure what is in memory is on disk first
  let raw;
  try {
    raw = fs.readFileSync(store.storePath(), 'utf8');
  } catch {
    return { ok: false, error: 'no data file yet' };
  }
  const problem = problemWith(raw);
  if (problem) return { ok: false, error: `current data file is ${problem}; snapshot not taken` };
  fs.mkdirSync(backupDir(), { recursive: true });
  const name = `${PREFIX}${stamp(now)}.json.gz`;
  const file = path.join(backupDir(), name);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, zlib.gzipSync(raw));
  fs.renameSync(tmp, file);
  compressOldCopies();
  const pruned = [];
  for (const old of listBackups().slice(keep)) {
    fs.unlinkSync(old.file);
    pruned.push(old.name);
  }
  return { ok: true, name, bytes: Buffer.byteLength(raw), pruned };
}

/** Newest snapshot that passes the checks, or null. */
function latestGoodBackup() {
  for (const b of listBackups()) {
    try {
      if (!problemWith(readBackupText(b.file))) return b;
    } catch {
      // unreadable copy: try the next one
    }
  }
  return null;
}

/**
 * Restores the data file from `from` (a snapshot name, a path, or the newest good snapshot when
 * omitted). The current file, if any, is kept as advisor.local.json.before-restore-<time>.
 */
function restore({ from = null } = {}) {
  let source = null;
  if (!from) source = latestGoodBackup()?.file || null;
  else if (/^[\w.-]+$/.test(from) && fs.existsSync(path.join(backupDir(), from))) source = path.join(backupDir(), from);
  else if (fs.existsSync(from)) source = from;
  if (!source) return { ok: false, error: 'no usable backup found' };
  const raw = readBackupText(source);
  const problem = problemWith(raw);
  if (problem) return { ok: false, error: `backup is ${problem}; nothing changed` };
  const target = store.storePath();
  let keptAside = null;
  if (fs.existsSync(target)) {
    keptAside = `${target}.before-restore-${Date.now()}`;
    fs.copyFileSync(target, keptAside);
  }
  const tmp = `${target}.restore.tmp`;
  fs.writeFileSync(tmp, raw);
  fs.renameSync(tmp, target);
  store.dropCache();
  const doc = JSON.parse(raw);
  return { ok: true, from: path.basename(source), keptAside: keptAside ? path.basename(keptAside) : null, users: Object.keys(doc.users).length, trips: Object.keys(doc.trips).length };
}

/** Appends one line to the admin access log. Never stores passwords or tokens. */
function logAdminAccess({ who, action, ip = null }) {
  const file = path.join(store.dataDir(), 'admin-access.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), who: String(who || 'unknown').slice(0, 120), action: String(action).slice(0, 120), ip: ip ? String(ip).slice(0, 64) : null })}\n`);
}

function readAdminAccess(limit = 50) {
  try {
    return fs.readFileSync(path.join(store.dataDir(), 'admin-access.jsonl'), 'utf8').trim().split('\n').filter(Boolean).slice(-limit).reverse().map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

module.exports = { KEEP, readBackupText, backupDir, problemWith, listBackups, snapshot, latestGoodBackup, restore, logAdminAccess, readAdminAccess };
