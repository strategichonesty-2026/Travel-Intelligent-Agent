require('dotenv').config({ quiet: true });

const { createApp } = require('./app');

const port = process.env.PORT || 3100;
const app = createApp();

app.listen(port, () => {
  console.log(`travel-intelligence-agent listening on port ${port}`);
  scheduleAcceptanceRun();
});

/**
 * Runs the 12 traveler acceptance tests once per deployed commit, a little after start, so the
 * Quality & Test Center always has live evidence for the version that is running. Set
 * ACCEPTANCE_AUTORUN=false to turn it off. Skipped when the commit is unknown (local runs) or
 * already has a stored server run (restarts do not repeat it).
 */
function scheduleAcceptanceRun() {
  const commit = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.APP_COMMIT_SHA || '';
  const tc = app.locals.testCenter;
  if (process.env.ACCEPTANCE_AUTORUN === 'false' || !commit || !tc || tc.storage.error) return;
  if (tc.acceptance.hasServerRunFor(commit)) return;
  const delayMs = Number(process.env.ACCEPTANCE_AUTORUN_DELAY_MS) || 30000;
  setTimeout(() => {
    tc.acceptance.start({ baseUrl: `http://127.0.0.1:${port}`, token: app.locals.acceptanceToken, trigger: 'automatic run after deploy' })
      .then((out) => out.done)
      .then((res) => console.log(res ? `[test-center] acceptance run stored: ${res.run.totals.pass}/${res.run.totals.total} pass` : '[test-center] acceptance run did not complete'))
      .catch((err) => console.error('[test-center] acceptance auto-run failed:', err.message));
  }, delayMs).unref();
}
