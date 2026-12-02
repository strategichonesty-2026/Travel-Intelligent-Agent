/**
 * TEST DATA ONLY. The traveler acceptance section of the Quality & Test Center (REQ-14): what it
 * shows comes only from stored executions, every evidence item is shown, a provider failure is
 * BLOCKED, and only an admin can start a run. Providers are the labelled test stand-ins.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-tc-acceptance-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const { createApp } = require('../../src/app');
const { CASES, runCase, toReport } = require('../../src/acceptance/runner');
const { ingestReport } = require('../../src/testCenter/ingest');
const { fakeFetch, TODAY } = require('../fixtures/advisorFixtures');
const { recordActual } = require('../helpers/testCenter');
const { useTestSecrets, ADMIN_PASSWORD } = require('../helpers/testCenterApp');

let server;
let app;
let base;
const admin = () => ({ Authorization: `Basic ${Buffer.from(`admin:${ADMIN_PASSWORD}`).toString('base64')}` });
// 2026-12: the Test Center is for the site owner only, so pages are read as admin by default.
const page = async (url = '/test-center', headers = admin()) => (await fetch(`${base}${url}`, { headers })).text();
const rowOf = (html, id) => {
  const start = html.indexOf(`<details class="req tia" id="acc-${id}"`);
  return start === -1 ? '' : html.slice(start, html.indexOf('</details>', start));
};

async function storeRun(ids, { fetchImpl } = {}) {
  if (fetchImpl) app.locals.advisorFetch = fetchImpl;
  const opts = { baseUrl: base, token: app.locals.acceptanceToken, environment: 'TEST DATA (automated test)' };
  const evidence = [];
  for (const id of ids) evidence.push(await runCase(CASES.find((c) => c.id === id), opts));
  app.locals.advisorFetch = fakeFetch();
  const now = new Date().toISOString();
  ingestReport(app.locals.testCenter.store, toReport(evidence, { source: 'local', environment: 'TEST DATA (automated test)', commit: 'abc1234', startedAt: now, finishedAt: now }));
  return evidence;
}

before(async () => {
  useTestSecrets();
  app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tia-tc-store-')) } });
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('[TQC-01] Traveler tests: with nothing run, all 12 traveler tests show NOT RUN and 0% complete', async (t) => {
  const html = await page();
  const rows = [...html.matchAll(/<details class="req tia" id="acc-(TIA-\d{3})" data-status="([a-z_]+)"/g)].map((m) => [m[1], m[2]]);
  recordActual(t, { rows: rows.length, statuses: [...new Set(rows.map((r) => r[1]))] });
  assert.deepEqual(rows.map((r) => r[0]), CASES.map((c) => c.id));
  assert.ok(rows.every((r) => r[1] === 'not_run'));
  assert.match(html, /Not accepted yet: 0 of 12/);
  assert.match(html, /<div class="tv">0%<\/div><div class="tl">Complete/);
});

test('[TQC-01] Traveler tests: a stored run shows PASS with all 17 evidence items, labelled MOCKED, and never 100%', async (t) => {
  const [ev] = await storeRun(['TIA-012']);
  const html = await page();
  const row = rowOf(html, 'TIA-012');
  const items = [...row.matchAll(/<dt>(\d+)\. /g)].map((m) => Number(m[1]));
  recordActual(t, { status: ev.status, items, complete: /<div class="tv">8%<\/div>/.test(html) });
  assert.equal(ev.status, 'pass');
  assert.match(row, /data-status="pass"/);
  assert.deepEqual(items, Array.from({ length: 17 }, (_, i) => i + 1));
  assert.match(row, /MOCKED providers/);
  assert.match(row, /Exactly one question is asked/);
  assert.match(html, /<div class="tv">8%<\/div><div class="tl">Complete/, '1 of 12 passed');
  assert.match(html, /Not accepted yet: 0 of 12 traveler tests have passed on live data/, 'mocked passes are not live acceptance');
  const visitor = await fetch(`${base}/test-center`);
  const visitorHtml = await visitor.text();
  assert.equal(visitor.status, 401, 'visitors cannot open the Test Center');
  assert.doesNotMatch(visitorHtml, /Run all 12 again|TIA-012/, 'visitors see no run button and no test data');
});

test('[TQC-01] Traveler tests: a provider that fails makes the test BLOCKED, never PASS', async (t) => {
  const down = async () => { throw new Error('connect ETIMEDOUT (TEST DATA provider outage)'); };
  const [ev] = await storeRun(['TIA-005'], { fetchImpl: down });
  const html = await page('/test-center?tstatus=blocked');
  recordActual(t, { status: ev.status, reason: ev.statusReason });
  assert.equal(ev.status, 'blocked');
  assert.match(ev.statusReason, /External provider unavailable/);
  assert.match(rowOf(html, 'TIA-005'), /data-status="blocked"/);
  assert.equal(rowOf(html, 'TIA-012'), '', 'the Blocked filter hides passing tests');
});

test('[TQC-01] Traveler tests: search and category filter narrow the list', async () => {
  const html = await page('/test-center?q=cruise');
  const ids = [...html.matchAll(/<details class="req tia" id="acc-(TIA-\d{3})"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['TIA-009', 'TIA-010']);
  const cat = await page(`/test-center?tcat=${encodeURIComponent('Camping')}`);
  assert.deepEqual([...cat.matchAll(/<details class="req tia" id="acc-(TIA-\d{3})"/g)].map((m) => m[1]), ['TIA-002']);
});

test('[TQC-01] Traveler tests: only a signed-in admin on this site can start a run; the result is stored as a new run', async (t) => {
  const post = (headers) => fetch(`${base}/test-center/admin/acceptance/run`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: 'case=TIA-012' });
  const anon = await post({ Origin: base });
  const crossSite = await post({ ...admin(), Origin: 'https://evil.example' });
  const before = app.locals.testCenter.store.readLog('test_runs').length;
  const ok = await post({ ...admin(), Origin: base });
  while (app.locals.testCenter.acceptance.state.running) await new Promise((r) => setTimeout(r, 20));
  const runs = app.locals.testCenter.store.readLog('test_runs');
  const adminPage = await page('/test-center/admin', admin());
  recordActual(t, { anon: anon.status, crossSite: crossSite.status, ok: ok.status, runsAdded: runs.length - before, lastSource: runs.at(-1)?.source });
  assert.equal(anon.status, 401);
  assert.equal(crossSite.status, 403);
  assert.equal(ok.status, 303);
  assert.equal(runs.length - before, 1);
  assert.equal(runs.at(-1).source, 'server');
  assert.match(adminPage, /Run all 12 again \(live\)/);
  assert.match(adminPage, /Run TIA-012 again/);
});
