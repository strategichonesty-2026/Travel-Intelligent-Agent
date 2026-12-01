#!/usr/bin/env node
/**
 * Runs the real test suite and writes a Test Center report to test-results/report.json.
 *
 *   npm run test:report                 whole suite (same files as `npm test`)
 *   npm run test:report -- test/x.test.js   selected files
 *
 * Output: spec reporter on stdout, test-results/report.json, and any evidence the tests saved
 * under test-results/evidence/ (screenshots named "<TEST-CASE-ID>__<label>.png"). Exits with
 * the test run's own exit code, so CI still fails when a test fails.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'test-results');
const EVIDENCE_DIR = path.join(OUT_DIR, 'evidence');
const RAW = path.join(OUT_DIR, 'report.raw.json');
const FINAL = path.join(OUT_DIR, 'report.json');
const MAX_FILE_BYTES = 600 * 1024;

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const args = [
  '--test',
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  `--test-reporter=${path.join(ROOT, 'src', 'testCenter', 'reporter.js')}`, `--test-reporter-destination=${RAW}`,
  ...process.argv.slice(2),
];
const run = spawnSync(process.execPath, args, {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, TEST_CENTER_EVIDENCE_DIR: EVIDENCE_DIR },
});

if (!fs.existsSync(RAW)) {
  console.error('[test-report] the reporter wrote no report; see the output above.');
  process.exit(run.status || 1);
}
const report = JSON.parse(fs.readFileSync(RAW, 'utf8'));

// Evidence 1: a plain-text summary of the run with every failure and blocked test.
const lines = [`Test run ${report.run.id}`, `Commit ${report.run.commit || 'unknown'} on ${report.run.branch || 'unknown'}`, `Environment ${report.run.environment}`, ''];
const totals = report.results.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
lines.push(`Results: ${report.results.length} total, ${totals.pass || 0} pass, ${totals.fail || 0} fail, ${totals.blocked || 0} blocked, ${totals.not_run || 0} not run`, '');
for (const r of report.results.filter((x) => x.status !== 'pass')) {
  lines.push(`[${r.status.toUpperCase()}] ${r.file || ''} :: ${r.name}`);
  if (r.skipReason) lines.push(`    reason: ${r.skipReason}`);
  if (r.error) lines.push(`    ${String(r.error.message).split('\n').join('\n    ')}`);
}
report.evidence.push({ type: 'log', title: 'Test execution log (summary and failures)', text: lines.join('\n') });
if (report.run.ciRunUrl) report.evidence.push({ type: 'ci_run', title: 'GitHub Actions workflow run', url: report.run.ciRunUrl });

// Evidence 2: files saved by tests (screenshots, scan outputs).
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain', '.json': 'application/json' };
for (const name of fs.readdirSync(EVIDENCE_DIR).sort()) {
  const ext = path.extname(name).toLowerCase();
  const full = path.join(EVIDENCE_DIR, name);
  if (!TYPES[ext] || fs.statSync(full).size > MAX_FILE_BYTES) continue;
  const [caseId, label = name] = path.basename(name, ext).split('__');
  const type = ext === '.json' && /audit/i.test(label) ? 'security_scan' : (TYPES[ext].startsWith('image/') ? 'screenshot' : 'report');
  report.evidence.push({
    type,
    title: label.replace(/[-_]/g, ' '),
    testCaseId: /^TC-[A-Z0-9]+-\d{3}$/.test(caseId) ? caseId : undefined,
    file: { contentType: TYPES[ext], base64: fs.readFileSync(full).toString('base64') },
  });
}

fs.writeFileSync(FINAL, `${JSON.stringify(report, null, 2)}\n`);
fs.rmSync(RAW, { force: true });
console.log(`\n[test-report] wrote ${path.relative(ROOT, FINAL)}: ${report.results.length} results, ${report.evidence.length} evidence item(s).`);
process.exit(run.status == null ? 1 : run.status);
