/**
 * The Test Center reporter and result mapping record what really happened in a run:
 * real pass/fail/blocked statuses, durations, errors and actual output, linked to the right
 * requirement and test case. The sample test file below is TEST DATA written to a temp folder.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { recordActual } = require('../helpers/testCenter');
const { tempDir } = require('../helpers/testCenterApp');
const { mapResults } = require('../../src/testCenter/ingest');
const { TEST_CASES } = require('../../src/testCenter/catalog/testCases');

const REPORTER = path.join(__dirname, '..', '..', 'src', 'testCenter', 'reporter.js');

test('[TQC-01][TC-TQC-008] Reporter records real statuses, errors, durations and actual output', (t) => {
  const dir = tempDir();
  const sample = path.join(dir, 'sample.test.js');
  fs.writeFileSync(sample, `
    const { test } = require('node:test');
    test('[REQ-06][TC-REQ06-001] passes with output', (t) => { t.diagnostic('tc:actual {"total":1000}'); });
    test('fails', () => { throw new Error('TEST DATA failure'); });
    test('blocked', (t) => { t.skip('BLOCKED: TEST DATA dependency missing'); });
    test('skipped', (t) => { t.skip('not relevant'); });
    test('parent', async (t) => { await t.test('child passes', () => {}); });
  `);
  const out = path.join(dir, 'report.json');
  // NODE_TEST_CONTEXT would make the nested run report to this test runner instead of the file.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', `--test-reporter=${REPORTER}`, `--test-reporter-destination=${out}`, sample], { cwd: dir, encoding: 'utf8', env });
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  const byName = Object.fromEntries(report.results.map((r) => [r.name, r]));
  recordActual(t, { exitCode: run.status, results: report.results.map((r) => ({ name: r.name, status: r.status, actual: r.actual, error: r.error && r.error.message })) });
  assert.equal(report.format, 'tia-test-report/v1');
  assert.ok(Date.parse(report.run.startedAt) <= Date.parse(report.run.finishedAt));
  assert.equal(run.status, 1, 'the failing sample test fails the run');
  assert.equal(byName['[REQ-06][TC-REQ06-001] passes with output'].status, 'pass');
  assert.deepEqual(byName['[REQ-06][TC-REQ06-001] passes with output'].actual, { total: 1000 });
  assert.equal(byName.fails.status, 'fail');
  assert.match(byName.fails.error.message, /TEST DATA failure/);
  assert.equal(byName.blocked.status, 'blocked');
  assert.equal(byName.skipped.status, 'not_run');
  assert.equal(byName['child passes'].status, 'pass');
  assert.equal(byName.parent, undefined, 'a parent test is represented by its children');
  assert.ok(report.results.every((r) => typeof r.durationMs === 'number'));
});

test('[TQC-01][TC-TQC-016] Reporter records WARNING, input, expected outcome and provider mode', (t) => {
  const dir = tempDir();
  const sample = path.join(dir, 'sample.test.js');
  fs.writeFileSync(sample, `
    const { test } = require('node:test');
    test('warns', (t) => { t.diagnostic('tc:case {"input":"TEST DATA input","expected":"asks one question","mode":"MOCKED"}'); t.diagnostic('tc:warning checked with MOCKED providers only'); });
    test('fails even with a warning', (t) => { t.diagnostic('tc:warning should not hide a failure'); throw new Error('TEST DATA failure'); });
    test('plain pass', () => {});
  `);
  const out = path.join(dir, 'report.json');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  spawnSync(process.execPath, ['--test', `--test-reporter=${REPORTER}`, `--test-reporter-destination=${out}`, sample], { cwd: dir, encoding: 'utf8', env });
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  const byName = Object.fromEntries(report.results.map((r) => [r.name, r]));
  recordActual(t, report.results.map((r) => ({ name: r.name, status: r.status, warnings: r.warnings, input: r.input, expected: r.expected, providerMode: r.providerMode })));
  assert.equal(byName.warns.status, 'warning');
  assert.deepEqual(byName.warns.warnings, ['checked with MOCKED providers only']);
  assert.equal(byName.warns.input, 'TEST DATA input');
  assert.equal(byName.warns.expected, 'asks one question');
  assert.equal(byName.warns.providerMode, 'MOCKED');
  assert.equal(byName['fails even with a warning'].status, 'fail', 'a warning never hides a failure');
  assert.equal(byName['plain pass'].status, 'pass');
});

test('[TQC-01][TC-TQC-005] Results are linked to requirements and test cases', (t) => {
  const mapped = mapResults([
    { name: '[REQ-06][TC-REQ06-002] taxes', file: 'test/advisor/cost.test.js', status: 'pass' },
    { name: '[REQ-04] compare view extra test', file: 'test/advisor/compare.test.js', status: 'pass' },
    { name: 'records a call', file: '/abs/path/test/callBudget.test.js', status: 'pass' },
    { name: 'GET /health returns ok status', file: 'test/app.test.js', status: 'pass' },
  ], TEST_CASES);
  const view = mapped.map((m) => ({ name: m.name, testCaseIds: m.testCaseIds, requirementIds: m.requirementIds, mappedBy: m.mappedBy }));
  recordActual(t, view);
  assert.deepEqual(view[0], { name: '[REQ-06][TC-REQ06-002] taxes', testCaseIds: ['TC-REQ06-002'], requirementIds: ['REQ-06'], mappedBy: 'name_tag' });
  assert.deepEqual(view[1].testCaseIds, []);
  assert.deepEqual(view[1].requirementIds, ['REQ-04']);
  assert.deepEqual(view[2].testCaseIds, ['TC-REQ12-003']);
  assert.equal(view[2].mappedBy, 'file_rule');
  assert.deepEqual(view[3].testCaseIds, ['TC-REQ12-006']);
  assert.equal(view[3].mappedBy, 'untagged_rule');
});
