const fs = require('fs');
const path = require('path');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { createStore, resolveDataDir } = require('./store');
const { migrate } = require('./migrations');
const { ingestReport, recordDeployment, IngestError } = require('./ingest');
const { buildSummary, SCOPES } = require('./summary');
const { renderPage, FILTERS } = require('./render');
const { isSiteAdmin, requireSiteAdmin, requireSiteAdminJson, requireIngest, REALM } = require('./access');
const { renderDenied } = require('./render');
const { requireSameOrigin } = require('../middleware/adminAuth');
const { renderAcceptanceSection, createAcceptanceRunner, STATUS_FILTERS, MODE_FILTERS } = require('./acceptance');
const { addManualRoutes } = require('./manual');

const CLIENT_JS = fs.readFileSync(path.join(__dirname, 'assets', 'testCenter.client.js'), 'utf8');
const REPORT_CONTENT_TYPES = ['application/json', 'application/vnd.tia-test-report+json'];

function stripCase(tc) {
  const entry = (h) => h && {
    runId: h.runId, status: h.status, executedAt: h.executedAt, environment: h.environment, commit: h.commit,
    branch: h.branch, durationMs: h.durationMs, verification: h.verification, changedFrom: h.changedFrom, counts: h.counts,
  };
  return {
    id: tc.id, name: tc.name, category: tc.category, purpose: tc.purpose, expected: tc.expected,
    input: tc.input, fixtureId: tc.fixtureId, automated: tc.automated, adhoc: Boolean(tc.adhoc),
    latest: entry(tc.latest), history: tc.history.map(entry),
  };
}

/** Public JSON view: no evidence, fixtures data, actual outputs, errors or CI links. */
function publicSummary(s) {
  return {
    generatedAt: s.generatedAt,
    scope: s.scope,
    counts: s.counts,
    lastExecution: s.lastExecution && { ...s.lastExecution, ciRunUrl: undefined },
    runningVersion: s.runningVersion,
    appliesTo: s.appliesTo,
    readiness: s.readiness,
    releaseGate: s.releaseGate,
    requirements: s.requirements.map((r) => ({ ...r, testCases: r.testCases.map(stripCase) })),
    recentRuns: s.recentRuns.map((r) => ({ ...r, ciRunUrl: undefined, notes: undefined, runner: undefined })),
    fixtures: s.fixtures.map((f) => ({ id: f.id, label: f.label })),
    totalRunsStored: s.totalRunsStored,
    latestRunId: s.latestRunId,
  };
}

function adminSummary(s) {
  return { ...s, requirements: s.requirements.map((r) => ({ ...r })) };
}

/**
 * Creates the Test Center routes. Options (all optional, mainly for tests):
 *   dataDir  storage directory (default: TEST_CENTER_DATA_DIR, DATA_DIR/test-center, data/test-center)
 *   pollMs   how often an open page checks for new runs
 *   env      environment variables (default process.env)
 */
function createTestCenterRouter(options = {}) {
  const env = options.env || process.env;
  const resolved = options.dataDir ? { dir: options.dataDir, configured: true } : resolveDataDir(env);
  const store = createStore({ dir: resolved.dir });
  const storage = { dir: resolved.dir, persistent: resolved.configured, error: null };
  const pollMs = options.pollMs || Number(env.TEST_CENTER_POLL_MS) || 30000;

  try {
    migrate(store);
    recordDeployment(store, env);
  } catch (err) {
    storage.error = err.message;
    console.error('[test-center] storage unavailable:', err.message);
  }

  const router = express.Router();
  const acceptance = createAcceptanceRunner({ store, env });
  const runLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 6, standardHeaders: 'draft-8', legacyHeaders: false });
  const ingestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
  const readLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });

  function unavailable(res) {
    return res.status(503).type('text/plain').send('Test Center storage is unavailable on this server.');
  }

  function pageHandler(adminView) {
    return (req, res) => {
      if (storage.error) return unavailable(res);
      const scope = SCOPES.includes(req.query.scope) ? req.query.scope : 'all';
      const filter = FILTERS.some((f) => f.id === req.query.filter) ? req.query.filter : 'all';
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
      const summary = buildSummary(store, { scope, env });
      const basePath = req.path.startsWith('/test-center/admin') ? '/test-center/admin' : '/test-center';
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'all');
      const acceptanceHtml = renderAcceptanceSection(summary, {
        admin: adminView,
        basePath,
        q,
        tstatus: pick(req.query.tstatus, STATUS_FILTERS.map((f) => f[0])),
        tmode: pick(req.query.tmode, MODE_FILTERS.map((f) => f[0])),
        tcat: typeof req.query.tcat === 'string' ? req.query.tcat.slice(0, 60) : 'all',
        running: acceptance.state.running,
        runAction: adminView ? '/test-center/admin/acceptance/run' : null,
      });
      res.set('Cache-Control', 'no-store');
      return res.send(renderPage(summary, {
        admin: adminView, filter, q, storage, pollMs, basePath, acceptanceHtml,
      }));
    };
  }

  router.get('/test-center/assets/test-center.js', (req, res) => {
    res.type('application/javascript').set('Cache-Control', 'no-cache').send(CLIENT_JS);
  });

  // 2026-12: the Test Center is for the site owner only. Visitors get a friendly page with the
  // shared header (and the browser's sign-in box when an admin password is set).
  function denied(req, res) {
    res.set('Cache-Control', 'no-store');
    if (!env.ADMIN_PASSWORD) return res.status(403).send(renderDenied({ passwordSet: false }));
    res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
    return res.status(401).send(renderDenied({ passwordSet: true }));
  }
  const siteAdminPage = (req, res, next) => (isSiteAdmin(req, env) ? next() : denied(req, res));

  router.get('/test-center', readLimiter, siteAdminPage, pageHandler(true));
  router.get('/test-center/admin', readLimiter, siteAdminPage, pageHandler(true));
  // Manual Test Center (Phase 1 + 2 release candidate): scenarios A to I, site owner only.
  addManualRoutes(router, { store, env, guard: (req, res, next) => (storage.error ? unavailable(res) : siteAdminPage(req, res, next)), readLimiter, requireSameOrigin });

  router.get('/test-center/admin/evidence/:id', requireSiteAdmin, (req, res) => {
    if (storage.error) return unavailable(res);
    const ev = store.readLog('evidence').find((e) => e.id === req.params.id);
    if (!ev) return res.status(404).type('text/plain').send('Evidence not found.');
    res.set('Cache-Control', 'private, no-store');
    if (ev.storedFile) {
      const p = store.evidenceFilePath(ev.storedFile);
      if (!p || !fs.existsSync(p)) return res.status(404).type('text/plain').send('Evidence file missing from storage.');
      const isText = ev.contentType.startsWith('text/') || ev.contentType === 'application/json';
      return res.type(isText ? 'text/plain' : ev.contentType).send(fs.readFileSync(p));
    }
    if (ev.text) return res.type('text/plain').send(ev.text);
    if (ev.url) return res.redirect(ev.url);
    return res.status(404).type('text/plain').send('Evidence has no content.');
  });

  // Admin: run the traveler acceptance tests (all, or one) against this app with live providers.
  router.post('/test-center/admin/acceptance/run', runLimiter, requireSiteAdmin, requireSameOrigin, async (req, res) => {
    if (storage.error) return unavailable(res);
    const id = typeof req.body?.case === 'string' && /^TIA-\d{3}$/.test(req.body.case) ? req.body.case : null;
    const out = await acceptance.start({
      baseUrl: `http://127.0.0.1:${req.socket.localPort}`,
      token: req.app.locals.acceptanceToken,
      ids: id ? [id] : null,
      trigger: id ? `admin re-run of ${id}` : 'admin re-run of all 12',
    });
    if (!out.started) return res.status(409).type('text/plain').send(out.reason);
    return res.redirect(303, `/test-center/admin${id ? `#acc-${id}` : '#acceptance'}`);
  });

  router.get('/api/test-center/status', readLimiter, requireSiteAdminJson(env), (req, res) => {
    if (storage.error) return res.status(503).json({ error: 'storage unavailable' });
    const runs = store.readLog('test_runs');
    const last = runs[runs.length - 1];
    res.set('Cache-Control', 'no-store');
    return res.json({ latestRunId: last ? last.id : null, totalRunsStored: runs.length, lastIngestedAt: last ? last.ingestedAt : null });
  });

  router.get('/api/test-center/summary', readLimiter, requireSiteAdminJson(env), (req, res) => {
    if (storage.error) return res.status(503).json({ error: 'storage unavailable' });
    const scope = SCOPES.includes(req.query.scope) ? req.query.scope : 'all';
    return res.json(publicSummary(buildSummary(store, { scope, env })));
  });

  router.get('/api/test-center/admin/summary', requireSiteAdminJson(env), (req, res) => {
    if (storage.error) return res.status(503).json({ error: 'storage unavailable' });
    const scope = SCOPES.includes(req.query.scope) ? req.query.scope : 'all';
    return res.json(adminSummary(buildSummary(store, { scope, env })));
  });

  router.post(
    '/api/test-center/ingest',
    ingestLimiter,
    requireIngest,
    express.json({ limit: '8mb', type: REPORT_CONTENT_TYPES }),
    (req, res) => {
      if (storage.error) return res.status(503).json({ error: 'storage unavailable' });
      try {
        const out = ingestReport(store, req.body, { receivedVia: 'api' });
        return res.status(201).json({ runId: out.run.id, results: out.resultCount, evidence: out.evidenceCount, totals: out.run.totals });
      } catch (err) {
        if (err instanceof IngestError) return res.status(err.status).json({ error: err.message });
        throw err;
      }
    },
  );

  router.testCenter = { store, storage, acceptance };
  return router;
}

module.exports = { createTestCenterRouter, publicSummary };
