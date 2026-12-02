/**
 * Who counts as the site owner (admin) for the Quality & Test Center and the admin-only menu link.
 * Reuses the two admin mechanisms the app already has, without changing either:
 *
 *   1. The admin password: HTTP Basic sign-in checked against ADMIN_PASSWORD (Phase 1A, the same
 *      browser sign-in box the Profile page uses).
 *   2. A signed-in Advisor account whose role is "admin" (given at sign-up to emails listed in
 *      ADMIN_EMAILS). This is the same rule the Advisor admin page (/advisor/admin) already uses.
 *
 * Read-only: looks up the session cookie, never creates cookies or sessions.
 */

const { isAdmin: passwordAdmin } = require('./adminAuth');
const accounts = require('../advisor/accounts');

function sessionUser(req) {
  if (req.user !== undefined) return req.user;
  const header = String(req.headers?.cookie || '');
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === accounts.SESSION_COOKIE) {
      try {
        return accounts.userForSession(decodeURIComponent(part.slice(i + 1).trim()));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isSiteAdmin(req) {
  if (!req) return false;
  if (passwordAdmin(req)) return true;
  return sessionUser(req)?.role === 'admin';
}

module.exports = { isSiteAdmin, sessionUser };
