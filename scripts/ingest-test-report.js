#!/usr/bin/env node
/**
 * Sends a Test Center report to a running site, or stores it in local Test Center storage.
 *
 *   node scripts/ingest-test-report.js --url https://<your-site>      (token in TEST_CENTER_INGEST_TOKEN)
 *   node scripts/ingest-test-report.js --local                        (TEST_CENTER_DATA_DIR or data/test-center)
 *   node scripts/ingest-test-report.js --report path/to/manual-verification.json --url ...
 *
 * With neither --url/TEST_CENTER_URL nor --local it prints a notice and exits 0, so CI does not
 * fail just because the site is not configured yet. A rejected upload exits 1.
 */
const fs = require('fs');
const path = require('path');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true);
}

async function main() {
  const reportPath = path.resolve(arg('--report') || path.join(__dirname, '..', 'test-results', 'report.json'));
  if (!fs.existsSync(reportPath)) {
    console.error(`[test-center] no report at ${reportPath}; run "npm run test:report" first.`);
    process.exit(1);
  }
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

  if (arg('--local')) {
    const { createStore, resolveDataDir } = require('../src/testCenter/store');
    const { migrate } = require('../src/testCenter/migrations');
    const { ingestReport } = require('../src/testCenter/ingest');
    const store = createStore({ dir: resolveDataDir().dir });
    migrate(store);
    const out = ingestReport(store, report, { receivedVia: 'cli' });
    console.log(`[test-center] stored run ${out.run.id} in ${store.dir}: ${out.resultCount} results, ${out.evidenceCount} evidence.`);
    return;
  }

  const url = (typeof arg('--url') === 'string' && arg('--url')) || process.env.TEST_CENTER_URL;
  const token = process.env.TEST_CENTER_INGEST_TOKEN;
  if (!url || !token) {
    console.log('[test-center] TEST_CENTER_URL or TEST_CENTER_INGEST_TOKEN is not set; skipping upload. The report is kept in test-results/.');
    return;
  }
  const endpoint = new URL('/api/test-center/ingest', url);
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== 'localhost' && endpoint.hostname !== '127.0.0.1') {
    console.error('[test-center] refusing to send the report over plain http.');
    process.exit(1);
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.tia-test-report+json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(report),
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.text();
  if (!res.ok) {
    console.error(`[test-center] upload refused (${res.status}): ${body.slice(0, 500)}`);
    process.exit(1);
  }
  console.log(`[test-center] uploaded: ${body}`);
}

main().catch((err) => {
  console.error(`[test-center] upload failed: ${err.message}`);
  process.exit(1);
});
