const crypto = require('crypto');
const { Buffer } = require('buffer');

/**
 * Phase 1A: protects profile edits. Before this, anyone on the internet could change the
 * traveler's profile. Uses HTTP Basic auth (the browser shows its own sign-in box) with the
 * password in the ADMIN_PASSWORD environment variable — never in code or the page.
 *
 * Fails closed: with ADMIN_PASSWORD unset, profile edits are refused (403), not left open.
 * The username is ignored; only the password is checked, in constant time. The password and the
 * Authorization header are never logged or echoed in any response.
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
 * Basic auth credentials are sent automatically by the browser, so a page on another website
 * could otherwise send a change request while you're signed in (CSRF). Every profile-changing
 * route (the HTML form and the JSON API) only accepts requests whose Origin — or, failing that,
 * Referer — is this same site. A request with neither header is refused too, so API scripts
 * must send an Origin header matching the site (e.g. -H "Origin: https://<your-domain>").
 *
 * req.host honors X-Forwarded-Host only because app.js sets 'trust proxy' to Railway's single
 * proxy hop.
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
  if (sourceHost !== req.host) {
    return res.status(403).json({ error: 'Cross-site requests cannot change the profile.' });
  }
  return next();
}

module.exports = { requireAdmin, requireSameOrigin, isAdmin };
