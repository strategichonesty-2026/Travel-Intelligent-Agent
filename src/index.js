require('dotenv').config({ quiet: true });

const { createApp } = require('./app');

const port = process.env.PORT || 3100;
const app = createApp();

app.listen(port, () => {
  console.log(`travel-intelligence-agent listening on port ${port}`);
  scheduleAcceptanceRun();
  schedulePagePhotos();
  scheduleDataCare();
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

/**
 * UI redesign (2026-12): fills the photo cache for page heroes and destination cards in the
 * background, a little after start. Free Wikimedia Commons photos only, through the existing image
 * service (license checks, attribution, 30-day cache). Pages never wait for it: until a photo is
 * cached they show a designed color panel. Set PAGE_PHOTOS=off to turn it off.
 */
function schedulePagePhotos() {
  if (process.env.PAGE_PHOTOS === 'off' || process.env.NODE_ENV === 'test') return;
  setTimeout(() => {
    require('./views/pagePhotos').warmPagePhotos()
      .then((r) => console.log(`[photos] page photos: ${r.found} found, ${r.none} none, ${r.error} errors, ${r.fromCache} from cache (of ${r.subjects})`))
      .catch((err) => console.error('[photos] page photo warmup failed:', err.message));
  }, 15000).unref();
}

/**
 * Pre-launch Phase B (2026-12): once a few minutes after start and then daily, delete data past
 * its retention period (search text 90 days, unsaved guest trips 180 days) and write a checked
 * backup copy of the advisor data file (newest 7 kept). Free, no new service. Set DATA_CARE=off to
 * turn it off.
 */
function scheduleDataCare() {
  if (process.env.DATA_CARE === 'off' || process.env.NODE_ENV === 'test') return;
  const run = () => {
    try {
      const r = require('./advisor/dataRights').applyRetention();
      const b = require('./advisor/backup').snapshot();
      console.log(`[data] retention removed ${r.searches} searches, ${r.guestTrips} old guest trips, ${r.sessions} expired sessions; backup ${b.ok ? b.name : `skipped (${b.error})`}`);
    } catch (err) {
      console.error('[data] daily data care failed:', err.message);
    }
  };
  setTimeout(run, 5 * 60000).unref();
  require('timers').setInterval(run, 24 * 3600000).unref();
}
