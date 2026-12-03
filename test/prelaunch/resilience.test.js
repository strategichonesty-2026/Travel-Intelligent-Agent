/**
 * Pre-launch crash and resilience scenarios (REQ-44). Temporary storage only; never production.
 * TEST DATA throughout.
 */
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '100000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startApp, visitor, planTrip, PLANNABLE, TODAY } = require('./helpers');
const store = require('../../src/advisor/store');
const engine = require('../../src/intelligence/engine');
const { createStore } = require('../../src/testCenter/store');
const { migrate } = require('../../src/testCenter/migrations');
const { ingestReport } = require('../../src/testCenter/ingest');
const { fakeFetch } = require('../fixtures/advisorFixtures');
const { recordActual, recordCase } = require('../helpers/testCenter');

const NONE = 'NONE';
const MOCKED = 'MOCKED';
let srv;
before(async () => {
  srv = await startApp();
});
after(() => srv.close());

/** Runs fn with the advisor store pointed at a fresh temporary folder, then restores it. */
async function withFreshStore(fn) {
  const saved = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-crs-'));
  process.env.DATA_DIR = dir;
  store.dropCache();
  try {
    return await fn(dir, path.join(dir, 'advisor.local.json'));
  } finally {
    process.env.DATA_DIR = saved;
    store.dropCache();
  }
}

test('[REQ-44][TC-CRS-001] Corrupted data file at start', async (t) => {
  recordCase(t, { input: 'advisor.local.json contains "{not json"', expected: 'file kept aside, app starts empty', mode: NONE });
  await withFreshStore(async (dir, file) => {
    fs.writeFileSync(file, '{not json TEST DATA');
    const trips = store.read((d) => Object.keys(d.trips).length);
    const aside = fs.readdirSync(dir).filter((f) => f.includes('.unreadable-'));
    recordActual(t, { trips, aside, keptContent: aside.length ? fs.readFileSync(path.join(dir, aside[0]), 'utf8') : null });
    assert.equal(trips, 0);
    assert.equal(aside.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, aside[0]), 'utf8'), '{not json TEST DATA');
  });
});

test('[REQ-44][TC-CRS-002] Data file deleted while running', async (t) => {
  recordCase(t, { input: 'Delete advisor.local.json after the app has loaded it, then save', expected: 'file recreated with the data', mode: NONE });
  await withFreshStore(async (dir, file) => {
    store.update((d) => { d.feedback.push({ at: 'TEST DATA', message: 'first' }); });
    fs.unlinkSync(file);
    store.update((d) => { d.feedback.push({ at: 'TEST DATA', message: 'second' }); });
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    recordActual(t, { exists: fs.existsSync(file), feedback: onDisk.feedback.map((f) => f.message) });
    assert.deepEqual(onDisk.feedback.map((f) => f.message), ['first', 'second']);
  });
});

test('[REQ-44][TC-CRS-003] Empty data file', async (t) => {
  recordCase(t, { input: 'advisor.local.json is 0 bytes', expected: 'treated as new storage', mode: NONE });
  await withFreshStore(async (dir, file) => {
    fs.writeFileSync(file, '');
    const doc = store.read((d) => ({ trips: Object.keys(d.trips).length, schema: d.meta?.schemaVersion }));
    recordActual(t, doc);
    assert.equal(doc.trips, 0);
    assert.equal(doc.schema, store.SCHEMA_VERSION);
  });
});

test('[REQ-44][TC-CRS-004] Data file from an older version', async (t) => {
  recordCase(t, { input: 'schema version 1 file with one trip', expected: 'upgraded, trip kept, backup of the old file written first', mode: NONE });
  await withFreshStore(async (dir, file) => {
    const old = { meta: { schemaVersion: 1 }, trips: { 'TESTDATAtrip0001': { id: 'TESTDATAtrip0001', title: 'TEST DATA' } }, usage: {} };
    fs.writeFileSync(file, JSON.stringify(old));
    const doc = store.read((d) => ({ schema: d.meta.schemaVersion, trip: Boolean(d.trips.TESTDATAtrip0001), users: typeof d.users }));
    const backup = path.join(dir, 'advisor.local.json.backup-v1');
    recordActual(t, { ...doc, backupExists: fs.existsSync(backup) });
    assert.equal(doc.schema, store.SCHEMA_VERSION);
    assert.equal(doc.trip, true);
    assert.equal(doc.users, 'object');
    assert.deepEqual(JSON.parse(fs.readFileSync(backup, 'utf8')), old);
  });
});

test('[REQ-44][TC-CRS-005] Write interrupted halfway', async (t) => {
  recordCase(t, { input: 'The final rename fails during a save', expected: 'the real file still holds the last good data', mode: NONE });
  await withFreshStore(async (dir, file) => {
    store.update((d) => { d.feedback.push({ message: 'good' }); });
    const realRename = fs.renameSync;
    fs.renameSync = () => { throw new Error('TEST DATA: power cut during rename'); };
    let threw = false;
    try {
      store.update((d) => { d.feedback.push({ message: 'never written' }); });
    } catch {
      threw = true;
    } finally {
      fs.renameSync = realRename;
    }
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    recordActual(t, { threw, onDisk: onDisk.feedback.map((f) => f.message) });
    assert.equal(threw, true);
    assert.deepEqual(onDisk.feedback.map((f) => f.message), ['good']);
  });
});

test('[REQ-44][TC-CRS-006] 20 trip plans at the same time', async (t) => {
  recordCase(t, { input: '20 visitors plan different trips at once', expected: '20 trips saved and each opens', mode: MOCKED });
  const visitors = Array.from({ length: 20 }, () => visitor(srv.base));
  const trips = await Promise.all(visitors.map((v, i) => planTrip(v, `${PLANNABLE} Concurrent ${i}.`)));
  const ids = new Set(trips.map((tr) => tr.id));
  const reopened = await Promise.all(visitors.map((v, i) => v.req('GET', `/api/advisor/trips/${trips[i].id}`)));
  const inStore = store.read((d) => trips.filter((tr) => d.trips[tr.id]).length);
  recordActual(t, { distinct: ids.size, reopened: reopened.map((r) => r.status), inStore });
  assert.equal(ids.size, 20);
  assert.equal(inStore, 20);
  assert.ok(reopened.every((r) => r.status === 200));
});

test('[REQ-44][TC-CRS-007] Same request sent twice quickly', async (t) => {
  recordCase(t, { input: 'The same visitor sends the same request twice', expected: 'second answer is the first trip', mode: MOCKED });
  const v = visitor(srv.base);
  const a = await v.req('POST', '/api/advisor/plan', { json: { request: `${PLANNABLE} Duplicate.` } });
  const b = await v.req('POST', '/api/advisor/plan', { json: { request: `${PLANNABLE} Duplicate.` } });
  recordActual(t, { first: a.json.trip.id, second: b.json.trip.id, duplicate: b.json.duplicate });
  assert.equal(b.json.trip.id, a.json.trip.id);
  assert.equal(b.json.duplicate, true);
});

test('[REQ-44][TC-CRS-008] App restarted between saving and reopening', async (t) => {
  recordCase(t, { input: 'Plan a trip, restart the app on the same storage, reopen', expected: 'trip opens', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v, `${PLANNABLE} Restart.`);
  await srv.close();
  store.dropCache();
  srv = await startApp();
  const again = visitor(srv.base);
  Object.assign(again.jar, v.jar);
  const r = await again.req('GET', `/api/advisor/trips/${trip.id}`);
  recordActual(t, { status: r.status, sameTitle: r.json?.trip?.title === trip.title });
  assert.equal(r.status, 200);
  assert.equal(r.json.trip.title, trip.title);
});

test('[REQ-44][TC-CRS-009] A failing research step', async (t) => {
  recordCase(t, { input: 'Unified search where one category research throws', expected: 'warning listed; no crash', mode: MOCKED });
  const run = await engine.run('TEST DATA beach trip for 2 in January 2027 from MSP', { today: TODAY, fetchImpl: fakeFetch(), dataMode: 'MOCKED', categoryOverride: 'no-such-category' });
  recordActual(t, { warnings: run.warnings, results: run.results.length });
  assert.equal(run.results.length, 0);
  assert.ok(run.warnings.some((w) => /failed/.test(w)));
});

test('[REQ-44][TC-CRS-010] Unknown page', async (t) => {
  recordCase(t, { input: 'GET /no-such-page and /api/no-such-thing', expected: '404 page with the normal header; JSON 404 for the API', mode: NONE });
  const v = visitor(srv.base);
  const page = await v.req('GET', '/no-such-page');
  const api = await v.req('GET', '/api/no-such-thing');
  recordActual(t, { page: page.status, hasHeader: /<header/.test(page.text), cannotGet: /Cannot GET/.test(page.text), api: api.status, apiBody: api.json });
  assert.equal(page.status, 404);
  assert.ok(/<header/.test(page.text));
  assert.ok(!/Cannot GET/.test(page.text));
  assert.equal(api.status, 404);
  assert.deepEqual(api.json, { error: 'Not found' });
});

test('[REQ-44][TC-CRS-011] Error inside a page', async (t) => {
  recordCase(t, { input: 'Storage becomes unwritable, then a visitor sends feedback', expected: '500 plain message; no stack trace or paths', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v, `${PLANNABLE} Broken storage.`);
  const saved = process.env.DATA_DIR;
  const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tia-crs-')), 'not-a-folder');
  fs.writeFileSync(blocker, 'TEST DATA');
  const realError = console.error;
  console.error = () => {};
  let r;
  try {
    process.env.DATA_DIR = path.join(blocker, 'sub');
    store.dropCache();
    r = await v.req('POST', `/advisor/trips/${trip.id}/feedback`, { form: { rating: '5', message: 'TEST DATA' } });
  } finally {
    console.error = realError;
    process.env.DATA_DIR = saved;
    store.dropCache();
  }
  const health = await v.req('GET', '/health');
  recordActual(t, { status: r.status, body: r.text.slice(0, 200), healthAfter: health.status });
  assert.equal(r.status, 500);
  assert.doesNotMatch(r.text, /ENOTDIR|at \w+ \(|\/tmp\/|node_modules|src\//);
  assert.equal(health.status, 200, 'the app keeps working');
});

test('[REQ-44][TC-CRS-012] Very large request body', async (t) => {
  recordCase(t, { input: 'POST /api/advisor/plan with a 50 KB body', expected: '413 plain message; app keeps working', mode: NONE });
  const v = visitor(srv.base);
  const r = await v.req('POST', '/api/advisor/plan', { json: { request: 'x'.repeat(50000) } });
  const health = await v.req('GET', '/health');
  recordActual(t, { status: r.status, body: r.json, health: health.status });
  assert.equal(r.status, 413);
  assert.match(r.json.error, /too large/);
  assert.equal(health.status, 200);
});

test('[REQ-44][TC-CRS-013] Health check while busy', async (t) => {
  recordCase(t, { input: 'A plan whose weather provider is slow, plus GET /health at the same time', expected: '/health answers within 1 second', mode: MOCKED });
  process.env.PROVIDER_TIMEOUT_MS = '2000';
  const slow = await startApp({ configure: (app) => { app.locals.advisorFetch = async () => new Promise(() => {}); } });
  try {
    const v = visitor(slow.base);
    const busy = v.req('POST', '/api/advisor/plan', { json: { request: `${PLANNABLE} Slow providers.` } });
    await new Promise((r) => setTimeout(r, 100));
    const started = Date.now();
    const health = await v.req('GET', '/health');
    const ms = Date.now() - started;
    const plan = await busy;
    recordActual(t, { health: health.status, ms, planStatus: plan.status });
    assert.equal(health.status, 200);
    assert.ok(ms < 1000, `health took ${ms} ms`);
    assert.ok([200, 201].includes(plan.status), 'the slow plan still finishes');
  } finally {
    delete process.env.PROVIDER_TIMEOUT_MS;
    await slow.close();
  }
});

test('[REQ-44][TC-CRS-014] Request flood from one address', async (t) => {
  recordCase(t, { input: '8 requests in a row with a limit of 5 per minute', expected: '429 with a plain message after 5', mode: NONE });
  const savedLimit = process.env.RATE_LIMIT_PER_MINUTE;
  process.env.RATE_LIMIT_PER_MINUTE = '5';
  const limited = await startApp();
  process.env.RATE_LIMIT_PER_MINUTE = savedLimit;
  try {
    const v = visitor(limited.base);
    const statuses = [];
    let last;
    for (let i = 0; i < 8; i += 1) {
      last = await v.req('GET', '/advisor');
      statuses.push(last.status);
    }
    recordActual(t, { statuses, message: last.json });
    assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
    assert.ok(statuses.slice(5).every((s) => s === 429));
    assert.match(last.json.error, /Too many requests/);
  } finally {
    await limited.close();
  }
});

test('[REQ-44][TC-CRS-015] Test Center storage missing', async (t) => {
  recordCase(t, { input: 'Folder A has a stored run; folder B is missing', expected: 'B is recreated; A untouched', mode: NONE });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-crs-tc-'));
  const a = createStore({ dir: path.join(root, 'a') });
  migrate(a);
  ingestReport(a, { format: 'tia-test-report/v1', run: { id: 'TEST-DATA-run-A', kind: 'automated', source: 'local', environment: 'TEST DATA', startedAt: '2026-12-01T00:00:00Z', finishedAt: '2026-12-01T00:00:01Z' }, results: [{ name: 'TEST DATA', status: 'pass' }] });
  const before = fs.readFileSync(path.join(root, 'a', 'test_runs.jsonl'), 'utf8');
  const b = createStore({ dir: path.join(root, 'b', 'missing') });
  const ran = migrate(b);
  const after = fs.readFileSync(path.join(root, 'a', 'test_runs.jsonl'), 'utf8');
  recordActual(t, { bTables: fs.readdirSync(path.join(root, 'b', 'missing')).sort(), migrationsRun: ran.ran, aUnchanged: before === after });
  assert.ok(fs.existsSync(path.join(root, 'b', 'missing', 'test_runs.jsonl')));
  assert.equal(before, after);
  assert.equal(b.readLog('test_runs').length, 0);
});
