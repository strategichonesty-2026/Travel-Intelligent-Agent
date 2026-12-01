/**
 * TC-REQ12-001: production dependencies have no high or critical advisories (npm audit).
 * Needs the npm registry; when it cannot be reached the test is BLOCKED, not passed.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { recordActual, blocked } = require('../helpers/testCenter');

test('[REQ-12][TC-REQ12-001] No high or critical advisories in production dependencies', (t) => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const out = spawnSync(npm, ['audit', '--omit=dev', '--json'], { cwd: path.join(__dirname, '..', '..'), encoding: 'utf8', timeout: 90000 });
  let report;
  try {
    report = JSON.parse(out.stdout);
  } catch {
    return blocked(t, `npm audit produced no JSON (exit ${out.status}); registry unreachable?`);
  }
  if (report.error || !report.metadata) {
    return blocked(t, `npm audit could not reach the registry: ${report.error ? report.error.summary || report.error.code : 'no metadata'}`);
  }
  const v = report.metadata.vulnerabilities;
  const advisories = Object.values(report.vulnerabilities || {}).map((x) => ({ name: x.name, severity: x.severity, fixAvailable: Boolean(x.fixAvailable) }));
  const summary = { counts: v, dependencies: report.metadata.dependencies, advisories };
  recordActual(t, summary);
  if (process.env.TEST_CENTER_EVIDENCE_DIR) {
    fs.writeFileSync(path.join(process.env.TEST_CENTER_EVIDENCE_DIR, 'TC-REQ12-001__npm-audit-production.json'), JSON.stringify(summary, null, 2));
  }
  assert.equal(v.high, 0, `high advisories: ${advisories.filter((a) => a.severity === 'high').map((a) => a.name).join(', ')}`);
  assert.equal(v.critical, 0, 'critical advisories');
});
