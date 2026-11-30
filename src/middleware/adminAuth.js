const crypto = require('crypto');
const { Buffer } = require('buffer');

/**
 * Phase 1A: protects profile edits. Before this, anyone on the internet could change the
 * traveler's profile. Uses HTTP Basic auth (the browser shows its own sign-in box) with the
 * password in the ADMIN_PASSWORD environment variable — never in code or the page.
 *
 * Fails closed: with ADMIN_PASSWORD unset, profile edits are refused (403), not left open.
 * The username is ignored; only the password is checked, in constant time.
 */

const REALM = 'Travel Intelligence Agent';

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function passwordFromRequest(req) {
  const header = req.get('authorization') || '';
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header);
  if (!match) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  return idx === -1 ? null : decoded.slice(idx + 1);
}

function isAdmin(req) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  const given = passwordFromRequest(req);
  return given != null && safeEqual(given, expected);
}

function requireAdmin(req, res, next) {
  if (!process.env.ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Profile editing is turned off: ADMIN_PASSWORD is not set on the server.' });
  }
  if (isAdmin(req)) return next();
  res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
  return res.status(401).json({ error: 'Sign-in required to change the profile.' });
}

/**
 * Basic auth credentials are sent automatically by the browser, so a form on another website
 * could otherwise submit to POST /profile while you're signed in (CSRF). Only accept form posts
 * whose Origin (or Referer) is this same site.
 */
function requireSameOrigin(req, res, next) {
  const source = req.get('origin') || req.get('referer');
  if (!source) return res.status(403).json({ error: 'Missing Origin header.' });
  let sourceHost;
  try {
    sourceHost = new URL(source).host;
  } catch {
    return res.status(403).json({ error: 'Invalid Origin header.' });
  }
  if (sourceHost !== req.get('host')) {
    return res.status(403).json({ error: 'Cross-site form submissions are not allowed.' });
  }
  return next();
}

module.exports = { requireAdmin, requireSameOrigin, isAdmin };
