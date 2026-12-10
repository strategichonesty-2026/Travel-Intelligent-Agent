/**
 * Pre-launch backup and recovery (REQ-48, TC-BAK-001..010): daily checked copies, recovery from a
 * corrupted or lost data file, restore script, owner-only download with an access log.
 * TEST DATA only, on temporary storage. Nothing here touches a real data file.
 */
process.env.ADMIN_PASSWORD = 'TEST-DATA-admin-password-0123';
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '100000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Buffer } = require('buffer');
const { startApp, visitor, planTrip, signUp } = require('./helpers');
const store = require('../../src/advisor/store');
const backup = require('../../src/advisor/backup');
const { recordActual, recordCase } = require('../helpers/testCenter');

let srv;
before(async () => {
  srv = await startApp();
});
after(() => srv.close());

const NONE = 'NONE';
const MOCKED = 'MOCKED';
const ADMIN = { Authorization: `Basic ${Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString('base64')}` };
const dataFile = () => store.storePath();
const tripIds = () => store.read((d) => Object.keys(d.trips)).sort();
const clearBackups = () => fs.rmSync(backup.backupDir(), { recursive: true, force: true });
const asideFiles = (suffix) => fs.readdirSync(path.dirname(dataFile())).filter((n) => n.startsWith(`${path.basename(dataFile())}.${suffix}`));

test('[REQ-48][TC-BAK-001] A daily backup is a checked copy and only the newest 7 are kept', async (t) => {
  recordCase(t, { input: 'Plan a trip, then take 9 snapshots on 9 different days', expected: 'Each snapshot is identical to the data file; 7 remain, the 2 oldest are removed', mode: MOCKED });
  clearBackups();
  await planTrip(visitor(srv.base));
  const results = [];
  for (let day = 1; day <= 9; day += 1) results.push(backup.snapshot({ now: new Date(Date.UTC(2027, 0, day, 3)) }));
  const list = backup.listBackups();
  const same = backup.readBackupText(list[0].file) === fs.readFileSync(dataFile(), 'utf8');
  recordActual(t, { ok: results.every((r) => r.ok), kept: list.map((b) => b.name), newestMatchesFile: same });
  assert.ok(results.every((r) => r.ok));
  assert.equal(list.length, 7);
  assert.equal(list[0].name, 'advisor-20270109T030000Z.json.gz');
  assert.equal(list[6].name, 'advisor-20270103T030000Z.json.gz');
  assert.equal(same, true);
});

test('[REQ-48][TC-BAK-002] A broken data file is never copied over good backups', async (t) => {
  recordCase(t, { input: 'Damage the data file on disk, then take a snapshot', expected: 'Snapshot refused with a plain reason; existing backups unchanged', mode: NONE });
  const before = backup.listBackups().map((b) => b.name);
  const good = fs.readFileSync(dataFile(), 'utf8');
  const saveOrig = store.save;
  store.save = () => {}; // simulate damage that happened on disk, outside the app
  fs.writeFileSync(dataFile(), '{"users": {broken');
  const r = backup.snapshot({ now: new Date(Date.UTC(2027, 0, 20)) });
  store.save = saveOrig;
  fs.writeFileSync(dataFile(), good);
  const afterList = backup.listBackups().map((b) => b.name);
  recordActual(t, { result: r, unchanged: JSON.stringify(before) === JSON.stringify(afterList) });
  assert.equal(r.ok, false);
  assert.match(r.error, /not readable JSON/);
  assert.deepEqual(afterList, before);
});

test('[REQ-48][TC-BAK-003] A corrupted data file is recovered from the newest good backup at start-up', async (t) => {
  recordCase(t, { input: 'Snapshot, then overwrite the data file with junk and restart the store', expected: 'Trips come back from the backup; the junk file is kept aside, never deleted; the admin page reports the recovery', mode: MOCKED });
  clearBackups();
  await planTrip(visitor(srv.base));
  const expected = tripIds();
  backup.snapshot();
  fs.writeFileSync(dataFile(), 'not json at all \u0000\u0001');
  store.dropCache();
  const recovered = tripIds();
  const aside = asideFiles('unreadable-');
  const admin = await visitor(srv.base).req('GET', '/advisor/admin', { headers: ADMIN });
  recordActual(t, { expected: expected.length, recovered: recovered.length, keptAside: aside.length, status: store.recoveryStatus(), adminWarns: admin.text.includes('could not be read') });
  assert.deepEqual(recovered, expected);
  assert.ok(aside.length >= 1, 'unreadable file kept aside');
  assert.match(fs.readFileSync(path.join(path.dirname(dataFile()), aside[aside.length - 1]), 'utf8'), /not json at all/);
  assert.match(store.recoveryStatus().from, /^advisor-.*\.json\.gz$/);
  assert.ok(admin.text.includes('could not be read'));
  JSON.parse(fs.readFileSync(dataFile(), 'utf8')); // the recovered file on disk is valid again
});

test('[REQ-48][TC-BAK-004] A lost data file is restored from the newest backup', async (t) => {
  recordCase(t, { input: 'Snapshot, delete the data file, run restore()', expected: 'All accounts and trips are back; app pages work again', mode: MOCKED });
  const v = visitor(srv.base);
  await signUp(v, `test-data-lost-${Date.now()}@example.com`);
  const trip = await planTrip(v);
  const expected = tripIds();
  backup.snapshot();
  fs.unlinkSync(dataFile());
  store.dropCache();
  const lostCount = tripIds().length;
  const r = backup.restore();
  const page = await v.req('GET', `/advisor/trips/${trip.id}`);
  recordActual(t, { lostCount, restore: r, restored: tripIds().length, page: page.status });
  assert.equal(lostCount, 0, 'file really was lost');
  assert.equal(r.ok, true);
  assert.deepEqual(tripIds(), expected);
  assert.equal(page.status, 200, 'the signed-in customer can open their trip again');
});

test('[REQ-48][TC-BAK-005] Restore refuses a broken backup and changes nothing', async (t) => {
  recordCase(t, { input: 'restore({ from: a file holding broken JSON }) and a JSON file missing the trips collection', expected: 'Both refused with a plain reason; data file unchanged', mode: NONE });
  store.save();
  const beforeRaw = fs.readFileSync(dataFile(), 'utf8');
  const dir = backup.backupDir();
  fs.writeFileSync(path.join(dir, 'broken-copy.json'), '{"users":');
  fs.writeFileSync(path.join(dir, 'partial-copy.json'), JSON.stringify({ users: {} }));
  const r1 = backup.restore({ from: 'broken-copy.json' });
  const r2 = backup.restore({ from: path.join(dir, 'partial-copy.json') });
  const r3 = backup.restore({ from: 'does-not-exist.json' });
  recordActual(t, { r1, r2, r3 });
  assert.equal(r1.ok, false);
  assert.match(r1.error, /not readable JSON/);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /missing trips/);
  assert.equal(r3.ok, false);
  assert.equal(fs.readFileSync(dataFile(), 'utf8'), beforeRaw);
});

test('[REQ-48][TC-BAK-006] Restore keeps the current file aside instead of deleting it', async (t) => {
  recordCase(t, { input: 'Take a snapshot, plan one more trip, restore the snapshot', expected: 'The newer trip is gone from the live file but kept in advisor.local.json.before-restore-<time>', mode: MOCKED });
  const snap = backup.snapshot({ now: new Date(Date.UTC(2030, 0, 1)) });
  const newer = await planTrip(visitor(srv.base));
  const r = backup.restore({ from: snap.name });
  const kept = fs.readFileSync(path.join(path.dirname(dataFile()), r.keptAside), 'utf8');
  recordActual(t, { restore: r, newerInLive: tripIds().includes(newer.id), newerInKept: kept.includes(newer.id) });
  assert.equal(r.ok, true);
  assert.match(r.keptAside, /before-restore-\d+$/);
  assert.equal(tripIds().includes(newer.id), false);
  assert.equal(kept.includes(newer.id), true);
});

test('[REQ-48][TC-BAK-007] The restore command lists and restores backups', async (t) => {
  recordCase(t, { input: 'npm run data:backups and npm run data:restore against a temporary DATA_DIR', expected: 'Lists the copies; restores the newest and prints what came back; exit 1 with a plain message when there is nothing to restore', mode: NONE });
  store.save();
  backup.snapshot({ now: new Date(Date.UTC(2031, 0, 1)) });
  const script = path.join(__dirname, '..', '..', 'scripts', 'restore-advisor-data.js');
  const env = { ...process.env, DATA_DIR: store.dataDir() };
  const list = execFileSync(process.execPath, [script, '--list'], { env, encoding: 'utf8' });
  const out = execFileSync(process.execPath, [script], { env, encoding: 'utf8' });
  store.dropCache();
  const emptyDir = fs.mkdtempSync(path.join(store.dataDir(), 'empty-'));
  let failed = null;
  try {
    execFileSync(process.execPath, [script], { env: { ...env, DATA_DIR: emptyDir }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    failed = { code: err.status, stderr: String(err.stderr) };
  }
  recordActual(t, { list: list.split('\n')[0], out: out.trim(), failed });
  assert.match(list, /advisor-20310101T000000Z\.json\.gz/);
  assert.match(out, /^Restored from advisor-20310101T000000Z\.json\.gz: \d+ accounts, \d+ trips\./);
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /no usable backup found/);
});

test('[REQ-48][TC-BAK-008] Only the owner can download a backup', async (t) => {
  recordCase(t, { input: 'GET /advisor/admin/backup as a visitor, a customer and the admin', expected: 'Visitor and customer refused (401/403); admin gets the data file as a no-store attachment', mode: NONE });
  const anon = visitor(srv.base);
  const customer = visitor(srv.base);
  await signUp(customer, `test-data-bk-${Date.now()}@example.com`);
  const a = await anon.req('GET', '/advisor/admin/backup');
  const c = await customer.req('GET', '/advisor/admin/backup');
  const ad = await anon.req('GET', '/advisor/admin/backup', { headers: ADMIN });
  recordActual(t, { anon: a.status, customer: c.status, admin: ad.status, disposition: ad.headers.get('content-disposition'), cache: ad.headers.get('cache-control') });
  assert.ok([401, 403].includes(a.status));
  assert.ok([401, 403].includes(c.status));
  assert.equal(ad.status, 200);
  assert.match(ad.headers.get('content-disposition'), /^attachment; filename="advisor-backup-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.equal(ad.headers.get('cache-control'), 'no-store');
  assert.equal(backup.problemWith(ad.text), null, 'download is a usable backup');
});

test('[REQ-48][TC-BAK-009] Every backup download is logged without secrets', async (t) => {
  recordCase(t, { input: 'Admin downloads a backup', expected: 'admin-access.jsonl gains a line with time, who and action; the admin password never appears; the admin page lists it', mode: NONE });
  const file = path.join(store.dataDir(), 'admin-access.jsonl');
  const beforeLines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).length : 0;
  await visitor(srv.base).req('GET', '/advisor/admin/backup', { headers: ADMIN });
  const raw = fs.readFileSync(file, 'utf8');
  const lines = raw.trim().split('\n');
  const last = JSON.parse(lines[lines.length - 1]);
  const admin = await visitor(srv.base).req('GET', '/advisor/admin', { headers: ADMIN });
  recordActual(t, { added: lines.length - beforeLines, last: { who: last.who, action: last.action } });
  assert.equal(lines.length - beforeLines, 1);
  assert.equal(last.action, 'downloaded backup');
  assert.equal(last.who, 'admin password');
  assert.ok(!raw.includes(process.env.ADMIN_PASSWORD));
  assert.ok(admin.text.includes('downloaded backup'));
});

test('[REQ-48][TC-BAK-010] With no backup at all, a corrupted file is kept aside and the app still starts', async (t) => {
  recordCase(t, { input: 'Remove all backups, corrupt the data file, restart the store, open the home page', expected: 'App answers 200 with an empty store; the damaged file is kept aside for manual repair', mode: MOCKED });
  clearBackups();
  const asideBefore = asideFiles('unreadable-').length;
  fs.writeFileSync(dataFile(), '{{{{');
  store.dropCache();
  const home = await visitor(srv.base).req('GET', '/advisor');
  const out = { home: home.status, trips: tripIds().length, keptAside: asideFiles('unreadable-').length - asideBefore, recoveredFrom: store.recoveryStatus().from };
  recordActual(t, out);
  assert.deepEqual(out, { home: 200, trips: 0, keptAside: 1, recoveredFrom: null });
});
