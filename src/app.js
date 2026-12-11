const crypto = require('crypto');
const path = require('path');
const { Buffer } = require('buffer');
const express = require('express');
const { plainHtml } = require('./views/plainWords');
require('./advisor/plainAi').install();
const helmet = require('helmet');
const recommendationsRouter = require('./routes/recommendations');
const campgroundsRouter = require('./routes/campgrounds');
const scoringRouter = require('./routes/scoring');
const dashboardRouter = require('./routes/dashboard');
const home = require('./routes/home');
const profileRouter = require('./routes/profile');
const getawaysRouter = require('./routes/getaways');
const { createRateLimiters } = require('./middleware/rateLimits');
const advisor = require('./routes/advisor');
const experience = require('./routes/experience');
const { createTestCenterRouter } = require('./testCenter/router');
const requestContext = require('./views/requestContext');
const advisorViews = require('./views/advisorViews');

function createApp(options = {}) {
  const app = express();

  app.set('trust proxy', 1);

  // Default helmet policy, plus image hosts for attributed travel photos and map tiles (advisor).
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'https://upload.wikimedia.org', 'https://images.unsplash.com', 'https://images.pexels.com', 'https://tile.openstreetmap.org'],
      },
    },
    // helmet's default "no-referrer" makes browsers send "Origin: null" on same-site form posts,
    // which the same-origin (CSRF) check must reject. "same-origin" keeps the real Origin for our
    // own pages and still sends nothing to other sites.
    referrerPolicy: { policy: 'same-origin' },
  }));

  // Acceptance test runs started by the Quality & Test Center call this same app over HTTP with a
  // secret made fresh at every start and kept only in memory. Those requests are not customers:
  // no rate limit, no usage limit, and their trips are marked as test data.
  app.locals.acceptanceToken = crypto.randomBytes(24).toString('hex');
  app.use((req, res, next) => {
    const sent = req.get('x-tia-acceptance');
    const expected = Buffer.from(app.locals.acceptanceToken);
    req.isAcceptanceRun = Boolean(sent) && sent.length === expected.length && crypto.timingSafeEqual(Buffer.from(sent), expected);
    next();
  });

  const limiters = createRateLimiters();
  app.use((req, res, next) => (req.isAcceptanceRun ? next() : limiters.general(req, res, next)));
  // Pages/APIs that can trigger paid provider calls get a tighter per-IP limit.
  app.use((req, res, next) => {
    const isLiveDataPage = req.method === 'GET' && req.path === '/' && (['discover', 'getaways'].includes(req.query.tab) || (req.query.tab && req.query.q));
    const isLiveDataApi = req.method === 'POST' && (req.path === '/recommendations' || req.path === '/getaways' || req.path === '/plan' || req.path === '/api/intelligence/plan'
      || req.path === '/advisor/plan' || req.path === '/api/advisor/plan' || req.path === '/api/advisor/parse'
      || /^\/(api\/)?advisor\/trips\/[^/]+\/messages$/.test(req.path) || req.path === '/advisor/signin' || req.path === '/advisor/signup');
    return (isLiveDataPage || isLiveDataApi) && !req.isAcceptanceRun ? limiters.liveData(req, res, next) : next();
  });

  app.use(express.json({ limit: '20kb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  // Shared design (2026-12 redesign): one stylesheet and one small script for every page, and the
  // request made available to the shared header. Presentation only.
  app.use('/ui', express.static(path.join(__dirname, 'public', 'ui'), { maxAge: '1h' }));
  app.use(requestContext.middleware);
  // Plain words: one swap list for every traveler page (owner pages are left as they are).
  app.use((req, res, next) => {
    if (/^\/(admin|test-center|testcenter|desk|planning)/.test(req.path)) return next();
    const send = res.send.bind(res);
    res.send = (body) => (typeof body === 'string' && /html|^$/.test(String(res.get('Content-Type') || '')) ? send(plainHtml(body, { dashes: !/\/(privacy|terms|legal)/.test(req.path) })) : send(body));
    return next();
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Unified Advisor homepage at / (passes ?tab=... through to the dashboard below).
  app.use(home.router);
  app.use('/', dashboardRouter);
  app.use('/recommendations', recommendationsRouter);
  app.use('/campgrounds', campgroundsRouter);
  app.use('/scoring', scoringRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/geo', require('./routes/geo'));
  app.use('/getaways', getawaysRouter);
  // Short address for the privacy page linked from every footer.
  app.get('/privacy', (req, res) => res.redirect(302, '/advisor/privacy'));
  app.get('/terms', (req, res) => res.redirect(302, '/advisor/terms'));
  app.use('/trip', advisor.alias);
  app.use('/advisor', advisor.pages);
  // Let's Go Somewhere sections (My Tasks, Travel Companion) and the owner's Planning Desk.
  app.use(experience);
  app.use('/api/advisor', advisor.api);
  // Product Quality & Test Center (spec section 19): /test-center and /api/test-center/*
  const testCenter = createTestCenterRouter(options.testCenter);
  app.locals.testCenter = testCenter.testCenter;
  app.use(testCenter);

  // Unknown address: a plain page with the normal header (JSON for API calls), not Express's
  // bare "Cannot GET" text (2026-12, TC-CRS-010).
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
    return res.status(404).send(advisorViews.errorPage({ status: 404, message: 'Page not found' }));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // Client mistakes the body parser reports (broken JSON 400, body too large 413) are answered
    // with their own status and a plain message, never as a server error (2026-12, TC-NEG-019).
    const status = Number(err?.status || err?.statusCode);
    if (status >= 400 && status < 500) {
      const message = err.type === 'entity.too.large' ? 'The request is too large.' : err.type === 'entity.parse.failed' ? 'The request body could not be read.' : 'Bad request.';
      return res.status(status).json({ error: message });
    }
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
