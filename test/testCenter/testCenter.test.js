/**
 * Product Quality & Test Center acceptance checks (spec section 19J) that run over HTTP.
 * Browser checks (rows expand/collapse, mobile layout, automatic update) are in ui.test.js.
 * All data here is TEST DATA in a temporary storage directory.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { Buffer } = require('buffer');
const path = require('path');
const { recordActual } = require('../helpers/testCenter');
const {
  useTestSecrets, startApp, adminHeader, makeReport, ingest, getText, getJson, requirementIdsInPage, tempDir,
} = require('../helpers/testCenterApp');
const { TEST_CASES } = require('../../src/testCenter/catalog/testCases');
const { REQUIREMENTS } = require('../../src/testCenter/catalog/requirements');
const { FIXTURES } = require('../../src/testCenter/catalog/fixtures');
const { createStore } = require('../../src/testCenter/store');
const { migrate, MIGRATIONS } = require('../../src/testCenter/migrations');

const DOD_IDS = [...Array.from({ length: 17 }, (_, i) => `REQ-${String(i + 1).padStart(2, '0')}`), ...Array.from({ length: 7 }, (_, i) => `REQ-${40 + i}`)];
const casesFor = (reqId) => TEST_CASES.filter((tc) => tc.requirementIds.includes(reqId));
// 2026-12: the Test Center is for the site owner only, so page and API reads sign in as admin;
// VISITOR marks the reads that check what a visitor (no sign-in) gets.
const VISITOR = {};
const pass = (tcId, extra = {}) => ({ name: `[${tcId}] TEST DATA result`, file: 'test/sample.test.js', status: 'pass', durationMs: 3, ...extra });

before(() => useTestSecrets());

test('[TQC-01][TC-TQC-001] All acceptance requirements appear (15 original + 2 vacation platform + 7 pre-launch)', async (t) => {
  const app = await startApp();
  try {
    const page = await getText(app.base, '/test-center', adminHeader());
    const ids = requirementIdsInPage(page.text).filter((id) => id.startsWith('REQ-'));
    const api = await getJson(app.base, '/api/test-center/summary', adminHeader());
    recordActual(t, { pageRequirementIds: ids, apiTotal: api.body.counts.total });
    assert.equal(page.status, 200);
    assert.deepEqual(ids, DOD_IDS);
    assert.equal(api.body.counts.total, 24);
    for (const r of REQUIREMENTS.filter((x) => x.id.startsWith('REQ-'))) assert.ok(page.text.includes(r.title.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), r.id);
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-002] Server renders every row collapsed', async (t) => {
  const app = await startApp();
  try {
    await ingest(app.base, makeReport({ results: [pass('TC-REQ06-001')] }));
    const { text } = await getText(app.base, '/test-center/admin', adminHeader());
    const detailsTags = text.match(/<details\b[^>]*>/g) || [];
    const openTags = detailsTags.filter((tag) => /\sopen(\s|=|>)/.test(tag));
    recordActual(t, { detailsElements: detailsTags.length, openOnLoad: openTags.length });
    assert.ok(detailsTags.length >= 13);
    assert.equal(openTags.length, 0);
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-005] Each requirement shows its associated test cases', async (t) => {
  const app = await startApp();
  try {
    const { body } = await getJson(app.base, '/api/test-center/summary', adminHeader());
    const { text } = await getText(app.base, '/test-center', adminHeader());
    const missing = [];
    for (const req of body.requirements) {
      const shown = new Set(req.testCases.map((tc) => tc.id));
      for (const tc of casesFor(req.id)) if (!shown.has(tc.id)) missing.push(`${req.id}:${tc.id}`);
      const section = text.slice(text.indexOf(`<details class="req" id="${req.id}"`));
      const end = section.indexOf('<details class="req"', 10);
      const own = end === -1 ? section : section.slice(0, end);
      for (const tc of casesFor(req.id)) if (!own.includes(`id="${tc.id}"`)) missing.push(`html ${req.id}:${tc.id}`);
    }
    recordActual(t, { requirements: body.requirements.length, catalogCases: TEST_CASES.length, missing });
    assert.deepEqual(missing, []);
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-006] Test input and expected output are visible', async (t) => {
  const app = await startApp();
  try {
    const pub = await getText(app.base, '/test-center', adminHeader());
    const admin = await getText(app.base, '/test-center/admin', adminHeader());
    const tc = TEST_CASES.find((x) => x.id === 'TC-REQ01-001');
    const fixture = FIXTURES[0];
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    const checks = {
      expectedShown: pub.text.includes(esc(tc.expected)),
      fixtureIdShown: pub.text.includes(fixture.id),
      fixtureRequestShownAdmin: admin.text.includes(esc(fixture.data.customerRequest)),
      fixtureLabelledAsTestData: admin.text.includes('TEST FIXTURE'),
      originShownAdmin: admin.text.includes('MSP (Minneapolis-Saint Paul International)'),
    };
    recordActual(t, checks);
    assert.ok(Object.values(checks).every(Boolean), JSON.stringify(checks));
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-007] Actual test output is visible where available', async (t) => {
  const app = await startApp();
  try {
    const actual = { label: 'TEST DATA', perPersonTimesTwo: 1000 };
    await ingest(app.base, makeReport({ results: [pass('TC-REQ06-001', { actual })] }));
    const admin = await getText(app.base, '/test-center/admin', adminHeader());
    const pub = await getText(app.base, '/test-center', VISITOR);
    const shownToAdmin = admin.text.includes('&quot;perPersonTimesTwo&quot;: 1000');
    const hiddenFromPublic = !pub.text.includes('perPersonTimesTwo');
    recordActual(t, { shownToAdmin, hiddenFromPublic, visitorStatus: pub.status });
    assert.ok(shownToAdmin);
    assert.ok(hiddenFromPublic);
    assert.equal(pub.status, 401, 'visitors are asked to sign in');
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-008] Execution status and timestamp are accurate', async (t) => {
  const app = await startApp();
  try {
    const finishedAt = '2026-11-20T08:15:00.000Z';
    await ingest(app.base, makeReport({ finishedAt, results: [{ ...pass('TC-REQ06-002'), status: 'fail', error: { message: 'TEST DATA failure' } }] }));
    const { body } = await getJson(app.base, '/api/test-center/summary', adminHeader());
    const req = body.requirements.find((r) => r.id === 'REQ-06');
    const tc = req.testCases.find((x) => x.id === 'TC-REQ06-002');
    const { text } = await getText(app.base, '/test-center', adminHeader());
    recordActual(t, { requirementStatus: req.status, caseStatus: tc.latest.status, executedAt: tc.latest.executedAt });
    assert.equal(tc.latest.status, 'fail');
    assert.equal(tc.latest.executedAt, finishedAt);
    assert.equal(req.status, 'FAIL');
    assert.equal(req.lastExecutedAt, finishedAt);
    assert.ok(text.includes('2026-11-20 08:15 UTC'));
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-009] Historical test runs are preserved', async (t) => {
  const app = await startApp();
  try {
    const first = makeReport({ results: [{ ...pass('TC-REQ06-001'), status: 'fail' }] });
    const second = makeReport({ results: [pass('TC-REQ06-001')] });
    assert.equal((await ingest(app.base, first)).status, 201);
    const runsFile = path.join(app.dataDir, 'test_runs.jsonl');
    const afterFirst = fs.readFileSync(runsFile, 'utf8');
    assert.equal((await ingest(app.base, second)).status, 201);
    const duplicate = await ingest(app.base, first);
    const afterSecond = fs.readFileSync(runsFile, 'utf8');
    const { body } = await getJson(app.base, '/api/test-center/summary', adminHeader());
    const history = body.requirements.find((r) => r.id === 'REQ-06').testCases.find((x) => x.id === 'TC-REQ06-001').history;
    recordActual(t, { runsStored: body.totalRunsStored, historyStatuses: history.map((h) => h.status), duplicateStatus: duplicate.status });
    assert.equal(body.totalRunsStored, 2);
    assert.ok(afterSecond.startsWith(afterFirst), 'first run record unchanged');
    assert.deepEqual(history.map((h) => h.status), ['pass', 'fail']);
    assert.equal(history[0].changedFrom, 'fail');
    assert.equal(duplicate.status, 409);
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-010] Failed tests remain visible after new deployments', async (t) => {
  const dataDir = tempDir();
  const v1 = await startApp({ dataDir, env: { ...process.env, RAILWAY_GIT_COMMIT_SHA: '1111111111111111111111111111111111111111' } });
  await ingest(v1.base, makeReport({ commit: '1111111111111111111111111111111111111111', results: [{ ...pass('TC-REQ07-001'), status: 'fail', error: { message: 'TEST DATA failure before release' } }] }));
  await v1.close();
  // New release on the same storage: different commit, a newer passing run.
  const v2 = await startApp({ dataDir, env: { ...process.env, RAILWAY_GIT_COMMIT_SHA: '2222222222222222222222222222222222222222' } });
  try {
    await ingest(v2.base, makeReport({ commit: '2222222222222222222222222222222222222222', results: [pass('TC-REQ07-001')] }));
    const { body } = await getJson(v2.base, '/api/test-center/summary', adminHeader());
    const tc = body.requirements.find((r) => r.id === 'REQ-07').testCases.find((x) => x.id === 'TC-REQ07-001');
    const failedRun = body.recentRuns.find((r) => r.commit === '1111111111111111111111111111111111111111');
    const { text } = await getText(v2.base, '/test-center', adminHeader());
    recordActual(t, { history: tc.history.map((h) => `${h.status}@${h.commit.slice(0, 7)}`), deployed: body.runningVersion.commit, failedRunStillListed: Boolean(failedRun) });
    assert.deepEqual(tc.history.map((h) => h.status), ['pass', 'fail']);
    assert.ok(failedRun && failedRun.totals.fail === 1);
    assert.equal(body.runningVersion.commit, '2222222222222222222222222222222222222222');
    assert.ok(text.includes('1111111'));
  } finally {
    await v2.close();
  }
});

test('[TQC-01][TC-TQC-011] Filters and search work correctly', async (t) => {
  const app = await startApp();
  try {
    // TEST DATA: REQ-06 fails, REQ-03 passes fully, REQ-12 partly run, REQ-05 blocked, REQ-02 manually verified.
    await ingest(app.base, makeReport({
      results: [
        { ...pass('TC-REQ06-001'), status: 'fail' },
        ...casesFor('REQ-03').map((tc) => pass(tc.id)),
        pass('TC-REQ12-001'),
        { ...pass('TC-REQ05-001'), status: 'blocked', skipReason: 'BLOCKED: TEST DATA' },
      ],
    }));
    await ingest(app.base, makeReport({
      kind: 'manual', reviewer: 'Test reviewer', results: casesFor('REQ-02').map((tc) => pass(tc.id)),
      evidence: [{ type: 'manual_review', title: 'TEST DATA manual review notes', text: 'Checked by hand (TEST DATA).' }],
    }));
    const { body } = await getJson(app.base, '/api/test-center/summary', adminHeader());
    const dod = body.requirements.filter((r) => r.id.startsWith('REQ-'));
    const expectFor = {
      pass: dod.filter((r) => r.status === 'PASS'),
      fail: dod.filter((r) => r.status === 'FAIL'),
      pending: dod.filter((r) => r.status === 'PENDING'),
      blocked: dod.filter((r) => r.status === 'BLOCKED'),
      not_run: dod.filter((r) => r.status === 'NOT RUN'),
      manual: dod.filter((r) => r.automationKind !== 'automated'),
      automated: dod.filter((r) => r.automationKind !== 'manual'),
      all: dod,
    };
    const observed = {};
    for (const [filter, reqs] of Object.entries(expectFor)) {
      const { text } = await getText(app.base, `/test-center?filter=${filter}`, adminHeader());
      observed[filter] = requirementIdsInPage(text).filter((id) => id.startsWith('REQ-'));
      assert.deepEqual(observed[filter], reqs.map((r) => r.id), `filter ${filter}`);
    }
    const byId = await getText(app.base, '/test-center?q=REQ-06', adminHeader());
    const byName = await getText(app.base, `/test-center?q=${encodeURIComponent('Stale prices are flagged')}`, adminHeader());
    observed.searchId = requirementIdsInPage(byId.text);
    observed.searchTestName = requirementIdsInPage(byName.text);
    recordActual(t, observed);
    assert.deepEqual(observed.fail, ['REQ-06']);
    assert.deepEqual(observed.pass, ['REQ-02', 'REQ-03']);
    assert.deepEqual(observed.blocked, ['REQ-05']);
    assert.deepEqual(observed.pending, ['REQ-12']);
    assert.deepEqual(observed.manual, ['REQ-02', 'REQ-12']); // REQ-12 includes TC-REQ02-003
    assert.deepEqual(observed.searchId, ['REQ-06']);
    assert.deepEqual(observed.searchTestName, ['REQ-07']);
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-013] Unauthorized users cannot view restricted evidence', async (t) => {
  const app = await startApp();
  try {
    const up = await ingest(app.base, makeReport({
      results: [pass('TC-REQ06-001', { actual: { secretLooking: 'duffel_test_SHOULD_NOT_APPEAR', contact: 'someone@example.com' } })],
      evidence: [{ type: 'log', title: 'TEST DATA log', text: 'log line with Bearer abcdefghijklmnopqrstuvwxyz and someone@example.com' }],
    }));
    const { body: adminSummary } = await getJson(app.base, '/api/test-center/admin/summary', adminHeader());
    const ev = adminSummary.evidence[0];
    const wrongPw = { Authorization: `Basic ${Buffer.from('admin:wrong-password').toString('base64')}` };
    const statuses = {
      adminPageAnonymous: (await getText(app.base, '/test-center/admin')).status,
      adminPageWrongPassword: (await getText(app.base, '/test-center/admin', wrongPw)).status,
      adminApiAnonymous: (await getText(app.base, '/api/test-center/admin/summary')).status,
      evidenceAnonymous: (await getText(app.base, `/test-center/admin/evidence/${ev.id}`)).status,
      evidenceAdmin: (await getText(app.base, `/test-center/admin/evidence/${ev.id}`, adminHeader())).status,
      ingestAnonymous: (await ingest(app.base, makeReport({ results: [pass('TC-REQ06-001')] }), {})).status,
      ingestWrongToken: (await ingest(app.base, makeReport({ results: [pass('TC-REQ06-001')] }), { Authorization: 'Bearer wrong-token-wrong-token' })).status,
    };
    const pub = await getText(app.base, '/test-center', VISITOR);
    const pubApi = await getText(app.base, '/api/test-center/summary', VISITOR);
    const pubStatus = await getText(app.base, '/api/test-center/status', VISITOR);
    const evidenceText = (await getText(app.base, `/test-center/admin/evidence/${ev.id}`, adminHeader())).text;
    const rawStore = fs.readFileSync(path.join(app.dataDir, 'test_results.jsonl'), 'utf8') + fs.readFileSync(path.join(app.dataDir, 'evidence.jsonl'), 'utf8');
    const leaks = {
      publicPageHasEvidenceLink: pub.text.includes('/test-center/admin/evidence/'),
      publicPageHasFixtureRequest: pub.text.includes('We are two adults from Minneapolis'),
      publicApiHasActual: pubApi.text.includes('secretLooking'),
      publicApiHasFixtureData: pubApi.text.includes('customerRequest'),
      storeHasToken: rawStore.includes('SHOULD_NOT_APPEAR') || rawStore.includes('abcdefghijklmnopqrstuvwxyz'),
      storeHasEmail: rawStore.includes('someone@example.com'),
      evidenceRedacted: evidenceText.includes('[REDACTED'),
    };
    statuses.visitorPage = pub.status;
    statuses.visitorSummaryApi = pubApi.status;
    statuses.visitorStatusApi = pubStatus.status;
    recordActual(t, { ingestStatus: up.status, statuses, leaks });
    assert.equal(statuses.visitorPage, 401);
    assert.equal(statuses.visitorSummaryApi, 401);
    assert.equal(statuses.visitorStatusApi, 401);
    assert.equal(statuses.adminPageAnonymous, 401);
    assert.equal(statuses.adminPageWrongPassword, 401);
    assert.equal(statuses.adminApiAnonymous, 401);
    assert.equal(statuses.evidenceAnonymous, 401);
    assert.equal(statuses.evidenceAdmin, 200);
    assert.equal(statuses.ingestAnonymous, 401);
    assert.equal(statuses.ingestWrongToken, 401);
    assert.deepEqual(leaks, {
      publicPageHasEvidenceLink: false, publicPageHasFixtureRequest: false, publicApiHasActual: false,
      publicApiHasFixtureData: false, storeHasToken: false, storeHasEmail: false, evidenceRedacted: true,
    });

    // Fails closed when no admin password is configured.
    const saved = process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD;
    try {
      assert.equal((await getText(app.base, '/test-center/admin', adminHeader())).status, 403);
    } finally {
      process.env.ADMIN_PASSWORD = saved;
    }
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-014] Counts and completion percentages are derived from actual records', async (t) => {
  const app = await startApp();
  try {
    const empty = (await getJson(app.base, '/api/test-center/summary', adminHeader())).body.counts;
    assert.deepEqual(empty, { total: 24, passed: 0, failed: 0, pending: 0, blocked: 0, notRun: 24, warning: 0, completionPercent: 0 });

    await ingest(app.base, makeReport({ results: [...casesFor('REQ-03').map((tc) => pass(tc.id)), { ...pass('TC-REQ06-001'), status: 'fail' }, pass('TC-REQ07-001')] }));
    const after = (await getJson(app.base, '/api/test-center/summary', adminHeader())).body.counts;
    const { text } = await getText(app.base, '/test-center', adminHeader());
    const storedFiles = fs.readdirSync(app.dataDir).filter((f) => f.endsWith('.json') || f.endsWith('.jsonl'));
    const countsPersisted = storedFiles.some((f) => /completionPercent|"passed"/.test(fs.readFileSync(path.join(app.dataDir, f), 'utf8')));
    recordActual(t, { empty, after, countsPersisted });
    // REQ-03 all passed; REQ-06 failed; REQ-07 one of four executed -> pending; 21 never run.
    assert.deepEqual(after, { total: 24, passed: 1, failed: 1, pending: 1, blocked: 0, notRun: 21, warning: 0, completionPercent: 4 });
    assert.ok(text.includes('<div class="tv">4%</div>'));
    assert.equal(countsPersisted, false, 'counts are computed, never stored');
  } finally {
    await app.close();
  }
});

test('[TQC-01][TC-TQC-015] Status endpoint reports a new execution immediately', async (t) => {
  const app = await startApp();
  try {
    const before = (await getJson(app.base, '/api/test-center/status', adminHeader())).body;
    const up = await ingest(app.base, makeReport({ results: [pass('TC-REQ06-001')] }));
    const after = (await getJson(app.base, '/api/test-center/status', adminHeader())).body;
    const page = await getText(app.base, '/test-center', adminHeader());
    recordActual(t, { before, after });
    assert.equal(before.latestRunId, null);
    assert.equal(after.latestRunId, up.body.runId);
    assert.ok(page.text.includes(`data-latest-run="${up.body.runId}"`));
    assert.ok(page.text.includes('/test-center/assets/test-center.js'));
  } finally {
    await app.close();
  }
});

test('[REQ-12][TC-REQ12-005] Storage migrations are non-destructive and safe to re-run', (t) => {
  const dir = tempDir();
  const store = createStore({ dir });
  const first = migrate(store);
  store.append('test_runs', { id: 'pre-existing-run', finishedAt: '2026-01-01T00:00:00.000Z', totals: { total: 0 } });
  store.upsertDefinitions('requirements', [{ id: 'REQ-99', number: 99, title: 'Pre-existing custom requirement' }]);
  const runsBefore = fs.readFileSync(path.join(dir, 'test_runs.jsonl'), 'utf8');
  const second = migrate(store);
  const third = migrate(createStore({ dir }));
  const applied = store.readLog('schema_migrations').map((m) => m.id);
  const runsAfter = fs.readFileSync(path.join(dir, 'test_runs.jsonl'), 'utf8');
  const reqIds = store.readDefinitions('requirements').map((r) => r.id);
  recordActual(t, { firstRan: first.ran, secondRan: second.ran, thirdRan: third.ran, applied, requirementCount: reqIds.length });
  assert.deepEqual(first.ran, MIGRATIONS.map((m) => m.id));
  assert.deepEqual(second.ran, []);
  assert.deepEqual(third.ran, []);
  assert.deepEqual(applied, MIGRATIONS.map((m) => m.id));
  assert.equal(runsAfter, runsBefore);
  assert.ok(reqIds.includes('REQ-99'), 'existing definitions are kept');
  assert.equal(store.readDefinitions('test_cases').length, TEST_CASES.length);
});

test('[TQC-01][TC-TQC-009] History tables have no update or delete operations', () => {
  const store = createStore({ dir: tempDir() });
  migrate(store);
  assert.equal(typeof store.append, 'function');
  for (const name of ['update', 'delete', 'remove', 'overwrite', 'truncate', 'clear']) {
    assert.equal(store[name], undefined, `store.${name} must not exist`);
  }
  assert.throws(() => store.upsertDefinitions('test_runs', []), /not a definition table/);
});

test('[TQC-01][TC-TQC-016] A WARNING result is stored, shown to the admin and not counted as passed', async (t) => {
  const app = await startApp();
  try {
    const warnRes = { ...pass('TC-REQ06-001'), status: 'warning', warnings: ['TEST DATA: checked with MOCKED providers only'], input: 'TEST DATA input', expected: 'TEST DATA expected', providerMode: 'MOCKED' };
    const up = await ingest(app.base, makeReport({ results: [...casesFor('REQ-06').filter((tc) => tc.id !== 'TC-REQ06-001').map((tc) => pass(tc.id)), warnRes] }));
    const summary = (await getJson(app.base, '/api/test-center/summary', adminHeader())).body;
    const req06 = summary.requirements.find((r) => r.id === 'REQ-06');
    const tc = req06.testCases.find((c) => c.id === 'TC-REQ06-001');
    const { text } = await getText(app.base, '/test-center?filter=warning', adminHeader());
    recordActual(t, { ingest: up.status, requirementStatus: req06.status, caseStatus: tc.latest.status, counts: summary.counts, readinessReasons: summary.readiness.reasons, warningCases: summary.readiness.warningTestCases });
    assert.equal(up.status, 201);
    assert.equal(tc.latest.status, 'warning');
    assert.equal(req06.status, 'WARNING');
    assert.equal(summary.counts.warning, 1);
    assert.equal(summary.counts.passed, 0, 'a WARNING requirement is not a pass');
    assert.ok(summary.readiness.reasons.some((r) => /WARNING/.test(r)));
    assert.deepEqual(summary.readiness.warningTestCases.map((c) => c.id), ['TC-REQ06-001']);
    assert.ok(text.includes('st-warning'));
    assert.ok(text.includes('Known limitation: TEST DATA: checked with MOCKED providers only'));
    assert.ok(text.includes('MOCKED'));
  } finally {
    await app.close();
  }
});
