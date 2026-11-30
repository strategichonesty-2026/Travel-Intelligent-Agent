const express = require('express');
const helmet = require('helmet');
const recommendationsRouter = require('./routes/recommendations');
const campgroundsRouter = require('./routes/campgrounds');
const scoringRouter = require('./routes/scoring');
const dashboardRouter = require('./routes/dashboard');
const profileRouter = require('./routes/profile');
const getawaysRouter = require('./routes/getaways');
const { createRateLimiters } = require('./middleware/rateLimits');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());

  const limiters = createRateLimiters();
  app.use(limiters.general);
  // Pages/APIs that can trigger paid provider calls get a tighter per-IP limit.
  app.use((req, res, next) => {
    const isLiveDataPage = req.method === 'GET' && req.path === '/' && ['discover', 'getaways', undefined].includes(req.query.tab);
    const isLiveDataApi = req.method === 'POST' && (req.path === '/recommendations' || req.path === '/getaways');
    return isLiveDataPage || isLiveDataApi ? limiters.liveData(req, res, next) : next();
  });

  app.use(express.json({ limit: '20kb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/', dashboardRouter);
  app.use('/recommendations', recommendationsRouter);
  app.use('/campgrounds', campgroundsRouter);
  app.use('/scoring', scoringRouter);
  app.use('/api/profile', profileRouter);
  app.use('/getaways', getawaysRouter);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
