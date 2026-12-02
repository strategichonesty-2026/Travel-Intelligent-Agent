/**
 * Mandatory traveler acceptance tests TIA-001 to TIA-012 (REQ-14), run in CI.
 *
 * The app is started for real and every case goes through HTTP exactly as a browser would
 * (src/acceptance/runner.js). External providers are replaced by the labelled test stand-ins in
 * test/fixtures/advisorFixtures.js, so every record here says MOCKED. Live evidence comes from the
 * deployed app running the same cases (see docs/TEST_CENTER.md).
 *
 * Each test records the full evidence record as its actual output; the Test Center shows it.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-acceptance-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const { createApp } = require('../../src/app');
const { CASES, runCase } = require('../../src/acceptance/runner');
const { fakeFetch, TODAY } = require('../fixtures/advisorFixtures');
const { recordActual, blocked } = require('../helpers/testCenter');

let server;
let options;

before(async () => {
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  options = {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    token: app.locals.acceptanceToken,
    environment: process.env.GITHUB_ACTIONS ? 'GitHub Actions (MOCKED providers)' : 'local test run (MOCKED providers)',
    commit: process.env.GITHUB_SHA || null,
  };
});

after(() => server.close());

for (const def of CASES) {
  test(`[REQ-14][${def.id}] ${def.name}`, async (t) => {
    const ev = await runCase(def, options);
    recordActual(t, ev);
    assert.equal(ev.dataMode, 'MOCKED', 'CI evidence must be labelled MOCKED');
    if (ev.status === 'blocked') return blocked(t, ev.statusReason);
    if (ev.status === 'fail') assert.fail(ev.statusReason);
    assert.equal(ev.status, 'pass');
  });
}
