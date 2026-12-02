const crypto = require('crypto');
const { Buffer } = require('buffer');

/**
 * Role-based access for the Test Center (spec 19I, tightened in the 2026-12 redesign).
 *
 *   visitor  no access. Since 2026-12 the whole Test Center (page, summary and status APIs) is for
 *            the site owner only; visitors get a "site owner only" page (401 with the browser's
 *            sign-in box, or 403 when no admin password is set on the server).
 *   admin    HTTP Basic sign-in with the ADMIN_PASSWORD environment variable (the same password
 *            and scheme the Phase 1A profile protection uses), or a signed-in Advisor account
 *            with role "admin" (ADMIN_EMAILS), the rule /advisor/admin already uses. Sees
 *            everything: test data (fixtures), actual outputs, error details, evidence and CI links.
 *   ingest   machine access for CI, unchanged: "Authorization: Bearer <TEST_CENTER_INGEST_TOKEN>".
 *
 * Fails closed: with ADMIN_PASSWORD unset nobody is admin; with TEST_CENTER_INGEST_TOKEN unset
 * the ingest API accepts only a signed-in admin. Secrets are never logged or echoed.
 */

const REALM = 'Travel Intelligence Agent Test Center';

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function basicPassword(req) {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.get('authorization') || '');
  if (!match) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  return idx === -1 ? null : decoded.slice(idx + 1);
}

function bearerToken(req) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  return match ? match[1] : null;
}

function isAdmin(req, env = process.env) {
  if (!env.ADMIN_PASSWORD) return false;
  const given = basicPassword(req);
  return given != null && safeEqual(given, env.ADMIN_PASSWORD);
}

function canIngest(req, env = process.env) {
  const token = bearerToken(req);
  if (token && env.TEST_CENTER_INGEST_TOKEN && env.TEST_CENTER_INGEST_TOKEN.length >= 16) {
    return safeEqual(token, env.TEST_CENTER_INGEST_TOKEN);
  }
  return isAdmin(req, env);
}

function requireAdmin(req, res, next) {
  if (!process.env.ADMIN_PASSWORD) {
    return res.status(403).type('text/plain').send('Restricted Test Center data is turned off: ADMIN_PASSWORD is not set on the server.');
  }
  if (isAdmin(req)) return next();
  res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
  return res.status(401).type('text/plain').send('Sign-in required to view restricted test evidence.');
}

/** Admin by password or by an Advisor admin account (see the header comment). */
function isSiteAdmin(req, env = process.env) {
  if (isAdmin(req, env)) return true;
  const { sessionUser } = require('../middleware/siteAdmin');
  return sessionUser(req)?.role === 'admin';
}

/** Like requireAdmin, but an Advisor admin account is accepted too. */
function requireSiteAdmin(req, res, next) {
  if (isSiteAdmin(req)) return next();
  return requireAdmin(req, res, next);
}

/** JSON APIs of the Test Center: admin only. */
function requireSiteAdminJson(env = process.env) {
  return (req, res, next) => {
    if (isSiteAdmin(req, env)) return next();
    if (!env.ADMIN_PASSWORD) return res.status(403).json({ error: 'The Test Center is for the site owner only, and no admin password is set on the server.' });
    res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
    return res.status(401).json({ error: 'The Test Center is for the site owner only. Sign in as admin.' });
  };
}

function requireIngest(req, res, next) {
  if (canIngest(req)) return next();
  return res.status(401).json({ error: 'Ingest requires a valid TEST_CENTER_INGEST_TOKEN bearer token or admin sign-in.' });
}

module.exports = { isAdmin, isSiteAdmin, canIngest, requireAdmin, requireSiteAdmin, requireSiteAdminJson, requireIngest, REALM };
