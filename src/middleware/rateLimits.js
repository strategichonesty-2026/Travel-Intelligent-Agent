const { rateLimit } = require('express-rate-limit');

/**
 * Phase 1A: per-IP request limits (express-rate-limit was a dependency but never used).
 * - general: every route, generous — stops floods without bothering a normal user.
 * - liveData: pages/APIs that can trigger paid provider calls (Discover, /recommendations,
 *   /getaways), much tighter. The weekly provider call caps in callBudget.js still apply on top.
 * Both are env-overridable. Relies on app.set('trust proxy', 1) for the real client IP on Railway.
 */

function numberFromEnv(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function build(limit, message) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
  });
}

function createRateLimiters() {
  return {
    general: build(numberFromEnv('RATE_LIMIT_PER_MINUTE', 300), 'Too many requests. Please wait a minute and try again.'),
    liveData: build(numberFromEnv('LIVE_DATA_RATE_LIMIT_PER_MINUTE', 30), 'Too many searches. Please wait a minute and try again.'),
  };
}

module.exports = { createRateLimiters };
