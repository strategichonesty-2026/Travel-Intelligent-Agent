/**
 * Customer accounts, sessions, saved trips, search history and share links (spec section 13).
 *
 * - Passwords: scrypt with a per-user random salt (Node's crypto, no new dependency), compared in
 *   constant time. Never logged or returned.
 * - Sessions: random 256-bit token in an HttpOnly, SameSite=Lax cookie (Secure on HTTPS); only a
 *   SHA-256 hash of the token is stored, so a leaked data file cannot be used to sign in.
 * - Guests get a random guest cookie so they can reopen the trip they just built.
 * - Share links: unguessable token, read-only, revocable, and they show the report without the
 *   customer's raw request text or account details.
 */

const crypto = require('crypto');
const { Buffer } = require('buffer');
const store = require('./store');

const SESSION_COOKIE = 'tia_session';
const GUEST_COOKIE = 'tia_guest';
const SESSION_TTL_MS = 30 * 86400000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHex) {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function publicUser(u) {
  return u ? { id: u.id, email: u.email, name: u.name, plan: u.plan, role: u.role, createdAt: u.createdAt } : null;
}

function isAdminEmail(email) {
  return (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(String(email).toLowerCase());
}

function register({ email, password, name }) {
  const e = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(e)) return { ok: false, error: 'Please enter a valid email address.' };
  if (String(password || '').length < 10 || String(password).length > 200) return { ok: false, error: 'Use a password of at least 10 characters.' };
  const cleanName = String(name || '').trim().slice(0, 80);
  return store.update((doc) => {
    if (Object.values(doc.users).some((u) => u.email === e)) return { ok: false, error: 'An account with this email already exists. Please sign in.' };
    const { salt, hash } = hashPassword(password);
    const user = { id: store.newId(12), email: e, name: cleanName, salt, passwordHash: hash, plan: 'free', role: isAdminEmail(e) ? 'admin' : 'customer', createdAt: new Date().toISOString(), travelProfile: {} };
    doc.users[user.id] = user;
    return { ok: true, user: publicUser(user) };
  });
}

function authenticate({ email, password }) {
  const e = String(email || '').trim().toLowerCase();
  const user = store.read((doc) => Object.values(doc.users).find((u) => u.email === e));
  // Always run a hash so response time does not reveal whether the email exists.
  if (!user) {
    hashPassword(String(password || ''));
    return { ok: false, error: 'Email or password is incorrect.' };
  }
  if (!verifyPassword(password, user.salt, user.passwordHash)) return { ok: false, error: 'Email or password is incorrect.' };
  return { ok: true, user: publicUser(user) };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  store.update((doc) => {
    const now = Date.now();
    for (const [k, s] of Object.entries(doc.sessions)) if (s.expiresAt < now) delete doc.sessions[k];
    doc.sessions[hashToken(token)] = { userId, createdAt: now, expiresAt: now + SESSION_TTL_MS };
  });
  return token;
}

function destroySession(token) {
  if (!token) return;
  store.update((doc) => {
    delete doc.sessions[hashToken(token)];
  });
}

function userForSession(token) {
  if (!token) return null;
  return store.read((doc) => {
    const s = doc.sessions[hashToken(token)];
    if (!s || s.expiresAt < Date.now()) return null;
    return publicUser(doc.users[s.userId]);
  });
}

function setPlan(userId, planId) {
  return store.update((doc) => {
    if (!doc.users[userId]) return false;
    doc.users[userId].plan = planId;
    return true;
  });
}

function updateTravelProfile(userId, travelProfile) {
  const allowed = { homeAirport: /^[A-Z]{3}$/.test(travelProfile.homeAirport || '') ? travelProfile.homeAirport : undefined, defaultAdults: Number.isInteger(travelProfile.defaultAdults) ? travelProfile.defaultAdults : undefined };
  return store.update((doc) => {
    if (!doc.users[userId]) return false;
    doc.users[userId].travelProfile = { ...doc.users[userId].travelProfile, ...Object.fromEntries(Object.entries(allowed).filter(([, v]) => v !== undefined)) };
    return true;
  });
}

/* ---------- trips ---------- */

function saveTrip(trip) {
  return store.update((doc) => {
    doc.trips[trip.id] = { ...trip, updatedAt: new Date().toISOString() };
    return doc.trips[trip.id];
  });
}

function getTrip(id) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(String(id || ''))) return null;
  return store.read((doc) => (doc.trips[id] ? JSON.parse(JSON.stringify(doc.trips[id])) : null));
}

function canView(trip, { user, guestId }) {
  if (!trip) return false;
  if (user && (trip.ownerKey === `user:${user.id}` || user.role === 'admin')) return true;
  return Boolean(guestId) && trip.ownerKey === `guest:${guestId}`;
}

function listTrips(ownerKey, { savedOnly = false, limit = 50 } = {}) {
  return store.read((doc) => Object.values(doc.trips)
    .filter((t) => t.ownerKey === ownerKey && (!savedOnly || t.saved))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, limit)
    .map((t) => ({ id: t.id, title: t.title, summary: t.report?.summary, saved: Boolean(t.saved), updatedAt: t.updatedAt, stage: t.stage || null, comparable: Boolean(t.report?.options?.length), heroImage: t.report?.options?.[0]?.images?.images?.[0]?.url || null })));
}

/** Moves a guest's trips to their new account when they sign up or sign in. */
function claimGuestTrips(guestId, userId) {
  if (!guestId) return 0;
  return store.update((doc) => {
    let n = 0;
    for (const t of Object.values(doc.trips)) {
      if (t.ownerKey === `guest:${guestId}`) {
        t.ownerKey = `user:${userId}`;
        n += 1;
      }
    }
    return n;
  });
}

/* ---------- search history & duplicate prevention ---------- */

function normalizeRequest(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function recentDuplicate(ownerKey, text, windowMs = 10 * 60000) {
  const h = hashToken(normalizeRequest(text));
  const since = Date.now() - windowMs;
  return store.read((doc) => doc.searches.slice().reverse().find((s) => s.ownerKey === ownerKey && s.hash === h && s.at >= since) || null);
}

function recordSearchHistory(ownerKey, text, tripId) {
  store.update((doc) => {
    doc.searches.push({ ownerKey, hash: hashToken(normalizeRequest(text)), text: String(text).slice(0, 300), tripId, at: Date.now() });
    if (doc.searches.length > 2000) doc.searches.splice(0, doc.searches.length - 2000);
  });
}

function searchHistory(ownerKey, limit = 8) {
  return store.read((doc) => doc.searches.filter((s) => s.ownerKey === ownerKey).slice(-limit).reverse().map((s) => ({ text: s.text, tripId: s.tripId, at: new Date(s.at).toISOString() })));
}

/* ---------- share links ---------- */

function createShare(tripId) {
  const token = crypto.randomBytes(18).toString('base64url');
  store.update((doc) => {
    doc.shares[token] = { tripId, createdAt: new Date().toISOString(), revoked: false };
  });
  return token;
}

function revokeShares(tripId) {
  return store.update((doc) => {
    let n = 0;
    for (const s of Object.values(doc.shares)) if (s.tripId === tripId && !s.revoked) { s.revoked = true; n += 1; }
    return n;
  });
}

/** Removes every copy of `text` from the string values of `value` (deep). */
function scrubText(value, text) {
  if (typeof value === 'string') return value.split(text).join('');
  if (Array.isArray(value)) return value.map((v) => scrubText(v, text));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubText(v, text)]));
  return value;
}

function tripForShare(token) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(token || ''))) return null;
  const share = store.read((doc) => doc.shares[token]);
  if (!share || share.revoked) return null;
  const trip = getTrip(share.tripId);
  if (!trip) return null;
  // Strip personal details from the shared copy. The customer's own words can hold names, phone
  // numbers or health details, so they never leave with a share link (2026-12, TC-SEC-005).
  const raw = trip.profile?.rawRequest || trip.report?.profile?.rawRequest || '';
  delete trip.ownerKey;
  delete trip.ai;
  if (trip.profile) trip.profile.rawRequest = '';
  if (trip.report?.profile) trip.report.profile.rawRequest = '';
  if (trip.report?.unified) trip.report.unified.request = '';
  if (trip.kind === 'category' && typeof trip.title === 'string') trip.title = trip.title.split(':')[0];
  trip.history = [];
  // Quote notes and the quote list are the owner's own records; cost lines still show the price.
  trip.quotes = [];
  trip.proposals = [];
  if (trip.report) trip.report.quotes = [];
  // My Trips workspace (Phase 2): decisions, reasons and history are the owner's own notes.
  trip.shortlist = [];
  trip.rejected = [];
  trip.decisions = [];
  trip.snapshots = [];
  trip.chosenOptionId = null;
  return raw.trim().length >= 10 ? scrubText(trip, raw.trim()) : trip;
}

/* ---------- feedback ---------- */

function addFeedback({ userId, tripId, rating, message }) {
  const r = Number(rating);
  return store.update((doc) => {
    doc.feedback.push({ at: new Date().toISOString(), userId: userId || null, tripId: tripId || null, rating: Number.isInteger(r) && r >= 1 && r <= 5 ? r : null, message: String(message || '').slice(0, 2000) });
    if (doc.feedback.length > 1000) doc.feedback.splice(0, doc.feedback.length - 1000);
    return true;
  });
}

module.exports = {
  SESSION_COOKIE, GUEST_COOKIE, SESSION_TTL_MS,
  register, authenticate, createSession, destroySession, userForSession, setPlan, updateTravelProfile, publicUser,
  saveTrip, getTrip, canView, listTrips, claimGuestTrips,
  recentDuplicate, recordSearchHistory, searchHistory,
  createShare, revokeShares, tripForShare, addFeedback, hashPassword, verifyPassword,
};
