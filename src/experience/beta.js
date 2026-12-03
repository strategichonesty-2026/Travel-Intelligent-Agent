/**
 * Private beta access (2026-12-03): invitation-only sign-up for a handful of testers.
 *
 * Stored under doc.beta in the advisor store (added lazily, nothing existing is changed):
 *   settings  { inviteOnly, tripLimit, maxTesters }   changed by the site owner on the Planning Desk
 *   invites   { [id]: { nickname, email, tokenHash, createdAt, expiresAt, usedAt, userId, cancelledAt } }
 *   testers   { [userId]: { nickname, invitedAt, joinedAt, status, tripsCreated, lastActiveAt, revokedAt } }
 *
 * Security:
 *   - An invite link carries a random 32-byte token. Only its sha256 hash is stored.
 *   - A link works once, and only until it expires (7 days). Knowing the email is not enough:
 *     the tester must open the link and choose a password.
 *   - Revoking a tester ends their sessions at once; they cannot sign in or plan again.
 *
 * Delivery: the owner copies the link and sends it personally (decision 2026-12-03). sendInvite()
 * is the one place an email sender could be added later.
 *
 * This module never edits the travel engine. It uses the account functions as they are.
 */

const crypto = require('crypto');
const { Buffer } = require('buffer');
const store = require('../advisor/store');
const accounts = require('../advisor/accounts');
const dataRights = require('../advisor/dataRights');

const INVITE_TTL_MS = 7 * 86400000;
const ACTIVITY_WRITE_EVERY_MS = 10 * 60000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** Default settings. Invite-only is on unless BETA_INVITE_ONLY=off (the automated tests use that). */
function defaultSettings(env = process.env) {
  return { inviteOnly: String(env.BETA_INVITE_ONLY || '').toLowerCase() !== 'off', tripLimit: 1, maxTesters: 5 };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function section(doc) {
  if (!doc.beta) doc.beta = {};
  if (!doc.beta.invites) doc.beta.invites = {};
  if (!doc.beta.testers) doc.beta.testers = {};
  return doc.beta;
}

/** Read-only view of doc.beta that never writes (an empty store stays empty). */
function view(doc) {
  const b = doc.beta || {};
  return { settings: { ...defaultSettings(), ...(b.settings || {}) }, invites: b.invites || {}, testers: b.testers || {} };
}

function settings() {
  return store.read((doc) => view(doc).settings);
}

function updateSettings(input = {}) {
  const next = {};
  if (input.inviteOnly !== undefined) next.inviteOnly = input.inviteOnly === true || input.inviteOnly === 'on' || input.inviteOnly === 'true';
  if (input.tripLimit !== undefined) {
    const n = Number(input.tripLimit);
    if (!Number.isInteger(n) || n < 0 || n > 100) return { ok: false, error: 'Trip limit must be a whole number from 0 to 100.' };
    next.tripLimit = n;
  }
  if (input.maxTesters !== undefined) {
    const n = Number(input.maxTesters);
    if (!Number.isInteger(n) || n < 1 || n > 50) return { ok: false, error: 'Maximum testers must be a whole number from 1 to 50.' };
    next.maxTesters = n;
  }
  return store.update((doc) => {
    const b = section(doc);
    b.settings = { ...defaultSettings(), ...(b.settings || {}), ...next };
    return { ok: true, settings: b.settings };
  });
}

function isAdminEmail(email, env = process.env) {
  return (env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(String(email || '').toLowerCase());
}

/** Places in use: active testers plus invites still waiting (not used, cancelled or expired). */
function seatsUsed(v, now = Date.now()) {
  const active = Object.values(v.testers).filter((t) => t.status === 'active').length;
  const waiting = Object.values(v.invites).filter((i) => !i.usedAt && !i.cancelledAt && i.expiresAt > now).length;
  return active + waiting;
}

/**
 * The owner invites a tester. Returns { ok, token, invite } — the plain token is returned once,
 * here, and never stored. Build the link with linkFor(token, origin).
 */
function createInvite({ nickname, email }, now = Date.now()) {
  const nick = String(nickname || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const e = String(email || '').trim().toLowerCase();
  if (!nick) return { ok: false, error: 'Please enter a nickname or first name.' };
  if (!EMAIL_RE.test(e)) return { ok: false, error: 'Please enter a valid email address.' };
  const token = crypto.randomBytes(32).toString('base64url');
  return store.update((doc) => {
    const b = section(doc);
    const v = view(doc);
    const existingUser = Object.values(doc.users || {}).find((u) => u.email === e);
    if (existingUser && b.testers[existingUser.id]?.status === 'active') return { ok: false, error: 'This person is already an active tester.' };
    // A new link for the same email replaces any earlier unused link.
    const earlier = Object.values(b.invites).filter((i) => i.email === e && !i.usedAt && !i.cancelledAt);
    const freed = earlier.filter((i) => i.expiresAt > now).length;
    if (seatsUsed(v, now) - freed >= v.settings.maxTesters) return { ok: false, error: `The beta is full (${v.settings.maxTesters} testers). Revoke someone or raise the limit first.` };
    for (const i of earlier) i.cancelledAt = new Date(now).toISOString();
    const invite = { id: store.newId(9), nickname: nick, email: e, tokenHash: hashToken(token), createdAt: new Date(now).toISOString(), expiresAt: now + INVITE_TTL_MS, usedAt: null, userId: null, cancelledAt: null };
    b.invites[invite.id] = invite;
    return { ok: true, token, invite: publicInvite(invite, now) };
  });
}

function linkFor(token, origin) {
  return `${String(origin || '').replace(/\/$/, '')}/beta/join/${encodeURIComponent(token)}`;
}

/** Placeholder for a future email sender. Today the owner copies the link (no email service). */
function sendInvite() {
  return { sent: false, reason: 'No email service is set up. Copy the link and send it yourself.' };
}

function publicInvite(i, now = Date.now()) {
  let status = 'waiting';
  if (i.usedAt) status = 'joined';
  else if (i.cancelledAt) status = 'cancelled';
  else if (i.expiresAt <= now) status = 'expired';
  return { id: i.id, nickname: i.nickname, email: i.email, createdAt: i.createdAt, expiresAt: new Date(i.expiresAt).toISOString(), usedAt: i.usedAt, status };
}

/** Looks up a live invite by its plain token. Returns { ok, invite } or { ok:false, reason }. */
function checkInvite(token, now = Date.now()) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return { ok: false, reason: 'invalid' };
  const h = hashToken(token);
  return store.read((doc) => {
    const inv = Object.values(view(doc).invites).find((i) => crypto.timingSafeEqual(Buffer.from(i.tokenHash), Buffer.from(h)));
    if (!inv) return { ok: false, reason: 'invalid' };
    if (inv.usedAt) return { ok: false, reason: 'used' };
    if (inv.cancelledAt) return { ok: false, reason: 'cancelled' };
    if (inv.expiresAt <= now) return { ok: false, reason: 'expired' };
    return { ok: true, invite: publicInvite(inv, now), inviteId: inv.id };
  });
}

/**
 * Accepts an invite. A new person sets a password (an account is created with the invited email);
 * someone who already has an account must be signed in to it. The link is then used up.
 */
function acceptInvite(token, { password = null, signedInUser = null } = {}, now = Date.now()) {
  const check = checkInvite(token, now);
  if (!check.ok) return check;
  const { invite } = check;
  let user = null;
  const existing = store.read((doc) => Object.values(doc.users || {}).find((u) => u.email === invite.email));
  if (existing) {
    if (!signedInUser || signedInUser.id !== existing.id) return { ok: false, reason: 'signin', invite };
    user = signedInUser;
  } else {
    const r = accounts.register({ email: invite.email, password, name: invite.nickname });
    if (!r.ok) return { ok: false, reason: 'password', error: r.error, invite };
    user = r.user;
  }
  return store.update((doc) => {
    const b = section(doc);
    const inv = b.invites[check.inviteId];
    if (!inv || inv.usedAt) return { ok: false, reason: 'used' };
    inv.usedAt = new Date(now).toISOString();
    inv.userId = user.id;
    const prev = b.testers[user.id];
    b.testers[user.id] = {
      userId: user.id,
      nickname: invite.nickname,
      invitedAt: inv.createdAt,
      joinedAt: inv.usedAt,
      status: 'active',
      tripsCreated: prev ? prev.tripsCreated || 0 : 0,
      lastActiveAt: inv.usedAt,
      revokedAt: null,
    };
    return { ok: true, user };
  });
}

function testerRecord(userId) {
  if (!userId) return null;
  return store.read((doc) => view(doc).testers[userId] || null);
}

function isRevoked(userId) {
  return testerRecord(userId)?.status === 'revoked';
}

/** Ends a tester's access: status revoked, every session deleted. Their data stays until reset or deleted. */
function revokeTester(userId, now = Date.now()) {
  return store.update((doc) => {
    const t = section(doc).testers[userId];
    if (!t) return { ok: false };
    t.status = 'revoked';
    t.revokedAt = new Date(now).toISOString();
    for (const [k, s] of Object.entries(doc.sessions || {})) if (s.userId === userId) delete doc.sessions[k];
    return { ok: true };
  });
}

function restoreTester(userId) {
  return store.update((doc) => {
    const t = section(doc).testers[userId];
    if (!t || !doc.users?.[userId]) return { ok: false };
    t.status = 'active';
    t.revokedAt = null;
    return { ok: true };
  });
}

/** Cancels an unused invite link. */
function cancelInvite(inviteId, now = Date.now()) {
  return store.update((doc) => {
    const inv = section(doc).invites[inviteId];
    if (!inv || inv.usedAt || inv.cancelledAt) return { ok: false };
    inv.cancelledAt = new Date(now).toISOString();
    return { ok: true };
  });
}

/**
 * Deletes one person's trips (and with them their tasks, share links and the trips' feedback)
 * plus their search history. The account itself stays. Only this owner's data is touched.
 * resetCounter: the owner's reset also gives the tester their free trips back.
 */
function resetTripData(userId, { resetCounter = false } = {}) {
  const ownerKey = `user:${userId}`;
  const ids = store.read((doc) => Object.values(doc.trips || {}).filter((t) => t.ownerKey === ownerKey).map((t) => t.id));
  for (const id of ids) dataRights.deleteTrip(id);
  store.update((doc) => {
    doc.searches = (doc.searches || []).filter((s) => s.ownerKey !== ownerKey);
    const t = doc.beta?.testers?.[userId];
    if (t && resetCounter) t.tripsCreated = 0;
  });
  return { ok: true, trips: ids.length };
}

/** After the account is deleted: forget the tester and the email on their invite. */
function forgetTester(userId) {
  return store.update((doc) => {
    const b = doc.beta;
    if (!b) return;
    if (b.testers) delete b.testers[userId];
    for (const inv of Object.values(b.invites || {})) {
      if (inv.userId === userId) {
        inv.email = '(deleted)';
        inv.nickname = '(deleted)';
      }
    }
  });
}

/**
 * May this request create a trip? Checked before any research runs.
 *   admin / acceptance run: always yes, no limit
 *   invite-only off: yes (the normal monthly plan limits still apply)
 *   active tester: yes while tripsCreated < tripLimit
 */
function planningAccess({ user = null, isAdmin = false, isAcceptanceRun = false } = {}) {
  if (isAcceptanceRun || isAdmin || user?.role === 'admin') return { ok: true, admin: true };
  const v = store.read((doc) => view(doc));
  const t = user ? v.testers[user.id] : null;
  if (t && t.status === 'revoked') return { ok: false, status: 403, reason: 'revoked', message: 'Your access to the private beta has ended. Thank you for testing.' };
  if (!v.settings.inviteOnly && !t) return { ok: true };
  if (!t) {
    return {
      ok: false,
      status: 403,
      reason: user ? 'not-invited' : 'signin',
      message: user
        ? "Let's Go Somewhere is in a private beta. Trip planning is open to invited testers only."
        : "Let's Go Somewhere is in a private beta. Please sign in with the account you made from your invitation.",
    };
  }
  const limit = v.settings.tripLimit;
  if ((t.tripsCreated || 0) >= limit) {
    return { ok: false, status: 429, reason: 'limit', message: `You have used your ${limit === 1 ? 'free trip' : `${limit} free trips`} in the beta. You can still open, change and ask about your trips. Ask the site owner if you would like more.` };
  }
  return { ok: true, tester: true, remaining: limit - (t.tripsCreated || 0) };
}

/** Counts one new trip for a tester (admins and non-testers are not counted). */
function recordTripCreated(userId) {
  if (!userId) return;
  store.update((doc) => {
    const t = doc.beta?.testers?.[userId];
    if (!t) return;
    t.tripsCreated = (t.tripsCreated || 0) + 1;
    t.lastActiveAt = new Date().toISOString();
  });
}

/** Last activity, written at most every 10 minutes so the data file is not rewritten on every page. */
function touch(userId, now = Date.now()) {
  if (!userId) return;
  const t = testerRecord(userId);
  if (!t || t.status !== 'active') return;
  if (t.lastActiveAt && now - Date.parse(t.lastActiveAt) < ACTIVITY_WRITE_EVERY_MS) return;
  store.update((doc) => {
    const rec = doc.beta?.testers?.[userId];
    if (rec) rec.lastActiveAt = new Date(now).toISOString();
  });
}

/** What a tester sees on their own account page. */
function myBeta(userId) {
  return store.read((doc) => {
    const v = view(doc);
    const t = v.testers[userId];
    if (!t) return null;
    return { nickname: t.nickname, status: t.status, tripsCreated: t.tripsCreated || 0, tripLimit: v.settings.tripLimit, joinedAt: t.joinedAt };
  });
}

function categoriesOf(trip) {
  const out = new Set();
  if (trip.category) out.add(trip.category);
  for (const c of trip.report?.unified?.categories || []) out.add(typeof c === 'string' ? c : c?.id || c?.category);
  for (const t of trip.profile?.preferences?.vacationTypes || []) out.add(t);
  return [...out].filter(Boolean);
}

/**
 * The owner's tester list. Privacy: counts and dates only. No passwords, tokens, request text or
 * conversations. Emails are shown because the owner invited these people by email.
 */
function overview(now = Date.now()) {
  return store.read((doc) => {
    const v = view(doc);
    const testers = Object.values(v.testers).map((t) => {
      const user = doc.users?.[t.userId];
      const ownerKey = `user:${t.userId}`;
      const trips = Object.values(doc.trips || {}).filter((x) => x.ownerKey === ownerKey);
      const categories = [...new Set(trips.flatMap(categoriesOf))].sort();
      return {
        userId: t.userId,
        nickname: t.nickname,
        email: user ? user.email : '(account deleted)',
        status: user ? t.status : 'deleted',
        invitedAt: t.invitedAt,
        joinedAt: t.joinedAt,
        lastActiveAt: t.lastActiveAt,
        tripsCreated: t.tripsCreated || 0,
        tripsNow: trips.length,
        savedTrips: trips.filter((x) => x.saved).length,
        categories,
        feedback: (doc.feedback || []).filter((f) => f.userId === t.userId).length,
      };
    }).sort((a, b) => String(b.joinedAt).localeCompare(String(a.joinedAt)));
    const invites = Object.values(v.invites).map((i) => publicInvite(i, now)).filter((i) => i.status !== 'joined')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { settings: v.settings, testers, invites, seatsUsed: seatsUsed(v, now) };
  });
}

module.exports = {
  INVITE_TTL_MS, defaultSettings, settings, updateSettings, isAdminEmail, createInvite, linkFor, sendInvite, checkInvite, acceptInvite,
  testerRecord, isRevoked, revokeTester, restoreTester, cancelInvite, resetTripData, forgetTester, planningAccess, recordTripCreated,
  touch, myBeta, overview, hashToken,
};
