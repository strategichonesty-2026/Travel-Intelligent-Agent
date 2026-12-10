/**
 * Private beta access (2026-12-03): invitation-only sign-up for a handful of testers.
 *
 * Stored under doc.beta in the advisor store (added lazily, nothing existing is changed):
 *   settings  { inviteOnly, tripLimit, maxTesters }   changed by the site owner on the Planning Desk
 *   invites   { [id]: { nickname, email, tokenHash, createdAt, expiresAt, usedAt, userId, cancelledAt } }
 *   testers   { [userId]: { nickname, invitedAt, joinedAt, status, tripsCreated, tripsTotal, firstTripAt,
 *                           firstSavedAt, lastActiveAt, revokedAt } }
 *   waitlist  [ { id, email, at, invitedAt } ]   emails left on the public /beta page ("tell me when
 *             there is news"). Shown to the owner on Beta testers. Nothing else is asked for.
 *   activity  [ { at, type, userId } ]   a short event list (last 500) for beta management only:
 *             invited, registered, trip_created, trip_saved, feedback, reset_self, reset_owner, revoked,
 *             restored. No page views, keystrokes, request text or conversations.
 *
 * Security:
 *   - An invite link carries a random 32-byte token. Its sha256 hash is used to check it. So that the
 *     owner can copy a pending link again later (owner request 2026-12-05), the token is also kept
 *     ENCRYPTED (AES-256-GCM) with a key made from a server secret (INVITE_LINK_SECRET, or else
 *     ADMIN_PASSWORD), which is not in the data file. The data file or a backup alone never reveals
 *     a working link. The encrypted copy is removed when the link is used, revoked or replaced.
 *   - A link works once, and only until it expires (7 days). Knowing the email is not enough:
 *     the tester must open the link. Since 2026-12-05 a password is optional.
 *   - Public sign-up (2026-12-05): anyone can join with just an email from /beta/register while there
 *     is room (maxTesters, signupsPerDay, publicSignup switch); others go on the waiting list. Each
 *     tester gets a personal link (/beta/me/<token>, same protection as invite links) and stays signed
 *     in on their device for 90 days. Typing an existing email NEVER signs anyone in.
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
const feedbackForm = require('./feedbackForm');

const INVITE_TTL_MS = 7 * 86400000;
const ACTIVITY_WRITE_EVERY_MS = 10 * 60000;
const DEFAULT_MAX_TESTERS = 15; // the one place the default capacity is set; the owner can change it
const ACTIVITY_KEEP = 500;
const DEFAULT_SIGNUPS_PER_DAY = 10; // public sign-ups let in per 24 hours; more go to the waiting list
const WAITLIST_KEEP = 2000;
const MAX_TESTERS_LIMIT = 200; // highest Maximum testers / sign-ups per day the owner can set (raised from 50 for the Facebook beta, 2026-12-06)
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** Default settings. Invite-only is on unless BETA_INVITE_ONLY=off (the automated tests use that). */
function defaultSettings(env = process.env) {
  return { inviteOnly: String(env.BETA_INVITE_ONLY || '').toLowerCase() !== 'off', tripLimit: 10, maxTesters: DEFAULT_MAX_TESTERS, publicSignup: true, signupsPerDay: DEFAULT_SIGNUPS_PER_DAY };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Key for the stored link copies. No server secret: links are shown once only, as before. */
function linkKey(env = process.env) {
  const secret = env.INVITE_LINK_SECRET || env.ADMIN_PASSWORD;
  if (!secret) return null;
  return crypto.createHash('sha256').update(`lgs-invite-link:${secret}`).digest();
}

function sealToken(token) {
  const key = linkKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(token), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}

/** Returns the plain token, or null if it cannot be opened (no secret, secret changed, tampered). */
function openToken(box) {
  const key = linkKey();
  if (!key || typeof box !== 'string') return null;
  try {
    const raw = Buffer.from(box, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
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
  return { settings: { ...defaultSettings(), ...(b.settings || {}) }, invites: b.invites || {}, testers: b.testers || {}, activity: b.activity || [], waitlist: b.waitlist || [] };
}

/** Adds one beta-management event (inside a store.update). Only the event type, time and account id. */
function logEvent(doc, type, userId = null, now = Date.now()) {
  const b = section(doc);
  if (!b.activity) b.activity = [];
  b.activity.push({ at: new Date(now).toISOString(), type, userId });
  if (b.activity.length > ACTIVITY_KEEP) b.activity.splice(0, b.activity.length - ACTIVITY_KEEP);
}

/** Records an event for an invited tester; does nothing for anyone else. */
function recordEvent(userId, type) {
  if (!userId) return;
  store.update((doc) => {
    const t = doc.beta?.testers?.[userId];
    if (!t) return;
    const now = Date.now();
    if (type === 'trip_saved' && !t.firstSavedAt) t.firstSavedAt = new Date(now).toISOString();
    t.lastActiveAt = new Date(now).toISOString();
    logEvent(doc, type, userId, now);
  });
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
  if (input.publicSignup !== undefined) next.publicSignup = input.publicSignup === true || input.publicSignup === 'on' || input.publicSignup === 'true';
  if (input.signupsPerDay !== undefined) {
    const n = Number(input.signupsPerDay);
    if (!Number.isInteger(n) || n < 0 || n > MAX_TESTERS_LIMIT) return { ok: false, error: `Sign-ups per day must be a whole number from 0 to ${MAX_TESTERS_LIMIT}.` };
    next.signupsPerDay = n;
  }
  if (input.maxTesters !== undefined) {
    const n = Number(input.maxTesters);
    if (!Number.isInteger(n) || n < 1 || n > MAX_TESTERS_LIMIT) return { ok: false, error: `Maximum testers must be a whole number from 1 to ${MAX_TESTERS_LIMIT}.` };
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
    const tester = existingUser ? b.testers[existingUser.id] : null;
    if (tester?.status === 'active') return { ok: false, error: `${e} is already a registered tester.` };
    if (tester?.status === 'revoked') return { ok: false, error: `${e} is a tester whose access was revoked. Use "Give access back" in the tester list instead.` };
    // No duplicates: one pending invitation per email. Revoke it or make a replacement link instead.
    if (Object.values(b.invites).some((i) => i.email === e && !i.usedAt && !i.cancelledAt && i.expiresAt > now)) {
      return { ok: false, error: `${e} already has a pending invitation. Use "Replace link" below if they need a new one.` };
    }
    if (seatsUsed(v, now) >= v.settings.maxTesters) return { ok: false, error: `The beta is full: ${v.settings.maxTesters} places are taken by testers and pending invitations. Revoke someone or raise the maximum in Beta settings first.` };
    return issue(doc, nick, e, token, now);
  });
}

/** Creates the invite record (inside a store.update) and returns the plain token once. */
function issue(doc, nick, e, token, now) {
  const b = section(doc);
  const invite = { id: store.newId(9), nickname: nick, email: e, tokenHash: hashToken(token), tokenBox: sealToken(token), createdAt: new Date(now).toISOString(), expiresAt: now + INVITE_TTL_MS, usedAt: null, userId: null, cancelledAt: null };
  b.invites[invite.id] = invite;
  for (const w of b.waitlist || []) if (w.email === e && !w.invitedAt) w.invitedAt = new Date(now).toISOString();
  logEvent(doc, 'invited', null, now);
  return { ok: true, token, invite: publicInvite(invite, now) };
}

/**
 * Revokes an unused invitation (pending or expired) and makes a replacement for the same person.
 * The old link stops working at once. Returns the new plain token once.
 */
function replaceInvite(inviteId, now = Date.now()) {
  const token = crypto.randomBytes(32).toString('base64url');
  return store.update((doc) => {
    const b = section(doc);
    const old = b.invites[inviteId];
    if (!old || old.usedAt) return { ok: false, error: 'That invitation was already used, so it cannot be replaced.' };
    const wasHoldingPlace = !old.cancelledAt && old.expiresAt > now;
    if (!wasHoldingPlace && seatsUsed(view(doc), now) >= view(doc).settings.maxTesters) {
      return { ok: false, error: `The beta is full (${view(doc).settings.maxTesters} places). Revoke someone or raise the maximum first.` };
    }
    if (!old.cancelledAt) old.cancelledAt = new Date(now).toISOString();
    delete old.tokenBox;
    return issue(doc, old.nickname, old.email, token, now);
  });
}

function linkFor(token, origin) {
  return `${String(origin || '').replace(/\/$/, '')}/beta/join/${encodeURIComponent(token)}`;
}

/**
 * Owner only: the copyable link of every PENDING invitation, as { [inviteId]: link }. Older
 * invitations made before links were kept (or after the server secret changed) are left out; the
 * owner can use "Replace link" for those.
 */
function pendingLinks(origin, now = Date.now()) {
  return store.read((doc) => {
    const out = {};
    for (const i of Object.values(view(doc).invites)) {
      if (i.usedAt || i.cancelledAt || i.expiresAt <= now || !i.tokenBox) continue;
      const token = openToken(i.tokenBox);
      if (token && hashToken(token) === i.tokenHash) out[i.id] = linkFor(token, origin);
    }
    return out;
  });
}

/** Placeholder for a future email sender. Today the owner copies the link (no email service). */
function sendInvite() {
  return { sent: false, reason: 'No email service is set up. Copy the link and send it yourself.' };
}

function publicInvite(i, now = Date.now()) {
  let status = 'pending';
  if (i.usedAt) status = 'registered';
  else if (i.cancelledAt) status = 'revoked';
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
    if (inv.cancelledAt) return { ok: false, reason: 'revoked' };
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
    // Since 2026-12-05 a password is optional: one tap joins, and a personal link brings them back.
    const r = password ? accounts.register({ email: invite.email, password, name: invite.nickname }) : registerWithoutPassword({ email: invite.email, name: invite.nickname });
    if (!r.ok) return { ok: false, reason: 'password', error: r.error, invite };
    user = r.user;
  }
  const personal = crypto.randomBytes(32).toString('base64url');
  return store.update((doc) => {
    const b = section(doc);
    const inv = b.invites[check.inviteId];
    if (!inv || inv.usedAt) return { ok: false, reason: 'used' };
    inv.usedAt = new Date(now).toISOString();
    inv.userId = user.id;
    delete inv.tokenBox;
    const prev = b.testers[user.id];
    b.testers[user.id] = {
      userId: user.id,
      nickname: invite.nickname,
      invitedAt: inv.createdAt,
      joinedAt: inv.usedAt,
      status: 'active',
      tripsCreated: prev ? prev.tripsCreated || 0 : 0,
      tripsTotal: prev ? prev.tripsTotal ?? prev.tripsCreated ?? 0 : 0,
      firstTripAt: prev?.firstTripAt || null,
      firstSavedAt: prev?.firstSavedAt || null,
      lastActiveAt: inv.usedAt,
      revokedAt: null,
      source: 'invite',
      linkHash: hashToken(personal),
      linkBox: sealToken(personal),
    };
    logEvent(doc, 'registered', user.id, now);
    return { ok: true, user, personalToken: personal };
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
    logEvent(doc, 'revoked', userId, now);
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
    logEvent(doc, 'restored', userId);
    return { ok: true };
  });
}

/** Cancels an unused invite link. */
function cancelInvite(inviteId, now = Date.now()) {
  return store.update((doc) => {
    const inv = section(doc).invites[inviteId];
    if (!inv || inv.usedAt || inv.cancelledAt) return { ok: false };
    inv.cancelledAt = new Date(now).toISOString();
    delete inv.tokenBox;
    return { ok: true };
  });
}

/**
 * Deletes one person's trips (and with them their tasks and share links; their feedback is kept)
 * plus their search history. The account itself stays. Only this owner's data is touched.
 * resetCounter: the owner's reset also gives the tester their free trips back.
 */
function resetTripData(userId, { resetCounter = false } = {}) {
  const ownerKey = `user:${userId}`;
  const ids = store.read((doc) => Object.values(doc.trips || {}).filter((t) => t.ownerKey === ownerKey).map((t) => t.id));
  // Feedback is kept (the reset text promises it). Deleting a trip also deletes feedback linked to
  // it, so first unlink this person's feedback from the trips that are about to go (fix 2026-12-05).
  if (ids.length) {
    const gone = new Set(ids);
    store.update((doc) => {
      for (const f of doc.feedback || []) {
        if (f.userId === userId && gone.has(f.tripId)) {
          f.tripTitle = doc.trips?.[f.tripId]?.title || null;
          f.tripId = null;
          f.tripDeleted = true;
        }
      }
    });
  }
  for (const id of ids) dataRights.deleteTrip(id);
  store.update((doc) => {
    doc.searches = (doc.searches || []).filter((s) => s.ownerKey !== ownerKey);
    const t = doc.beta?.testers?.[userId];
    if (t && resetCounter) t.tripsCreated = 0;
    if (t) logEvent(doc, resetCounter ? 'reset_owner' : 'reset_self', userId);
  });
  return { ok: true, trips: ids.length };
}

/**
 * Owner action (2026-12-06): delete a tester's account and data so the same email can sign up again.
 * Their feedback text is kept (unlinked from the person), because it is the point of the beta.
 * The owner's own account can never be deleted this way.
 */
function ownerDeleteTester(userId) {
  const user = store.read((doc) => doc.users?.[userId] || null);
  if (!user) return { ok: false, error: 'Tester not found.' };
  if (user.role === 'admin' || isAdminEmail(user.email)) return { ok: false, error: 'The owner account cannot be deleted here.' };
  store.update((doc) => {
    for (const f of doc.feedback || []) {
      if (f.userId === userId) {
        f.tripTitle = f.tripTitle || doc.trips?.[f.tripId]?.title || null;
        f.testerName = f.testerName || user.name || null;
        f.userId = null;
        f.tripId = null;
        f.tripDeleted = true;
      }
    }
  });
  dataRights.deleteAccount(userId);
  forgetTester(userId);
  return { ok: true };
}

/** After the account is deleted: forget the tester and the email on their invite. */
function forgetTester(userId) {
  return store.update((doc) => {
    const b = doc.beta;
    if (!b) return;
    if (b.testers) delete b.testers[userId];
    // The account is gone, so its events go too (the published privacy text promises full deletion).
    if (b.activity) b.activity = b.activity.filter((a) => a.userId !== userId);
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
    const now = new Date().toISOString();
    t.tripsCreated = (t.tripsCreated || 0) + 1;
    t.tripsTotal = (t.tripsTotal ?? (t.tripsCreated - 1)) + 1;
    if (!t.firstTripAt) t.firstTripAt = now;
    t.lastActiveAt = now;
    logEvent(doc, 'trip_created', userId);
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

/** True the first time only: the tester is shown the feedback nudge once (after their first save). */
function markFeedbackNudged(userId) {
  return store.update((doc) => {
    const t = doc.beta?.testers?.[userId];
    if (!t || t.feedbackNudged) return false;
    t.feedbackNudged = true;
    return true;
  });
}

/** What a tester sees on their own account page. */
function myBeta(userId) {
  return store.read((doc) => {
    const v = view(doc);
    const t = v.testers[userId];
    if (!t) return null;
    const token = t.linkBox ? openToken(t.linkBox) : null;
    const user = doc.users?.[userId];
    return { nickname: t.nickname, status: t.status, tripsCreated: t.tripsCreated || 0, tripLimit: v.settings.tripLimit, joinedAt: t.joinedAt, personalToken: token && hashToken(token) === t.linkHash ? token : null, hasPassword: Boolean(user && !user.noPassword) };
  });
}

/* ---------------- Accounts without a password (2026-12-05) ---------------- */
// Kept here, not in advisor/accounts.js, because that file is part of the frozen engine (engineFreeze.json).

const LONG_SESSION_TTL_MS = 90 * 86400000;

/**
 * An account made from just an email. It gets a random password nobody knows, so it can never be
 * opened by typing the email alone. The person gets back in through their remembered device or their
 * personal link, and can choose a password later (setPassword).
 */
function registerWithoutPassword({ email, name }) {
  const r = accounts.register({ email, password: crypto.randomBytes(32).toString('base64url'), name });
  if (!r.ok) return { ...r, exists: /already exists/.test(r.error || '') };
  store.update((doc) => { if (doc.users[r.user.id]) doc.users[r.user.id].noPassword = true; });
  return r;
}

function hasPassword(userId) {
  return store.read((doc) => Boolean(doc.users?.[userId] && !doc.users[userId].noPassword));
}

/** Sets a password on an account that has none yet. */
function setPassword(userId, password) {
  if (String(password || '').length < 10 || String(password).length > 200) return { ok: false, error: 'Use a password of at least 10 characters.' };
  return store.update((doc) => {
    const u = doc.users?.[userId];
    if (!u) return { ok: false, error: 'Account not found.' };
    if (!u.noPassword) return { ok: false, error: 'This account already has a password.' };
    const { salt, hash } = accounts.hashPassword(password);
    u.salt = salt;
    u.passwordHash = hash;
    delete u.noPassword;
    return { ok: true };
  });
}

/** Lets a session (made by accounts.createSession) last 90 days: testers stay signed in on their device. */
function extendSession(token, ttlMs = LONG_SESSION_TTL_MS) {
  if (!token) return;
  const h = hashToken(token);
  store.update((doc) => {
    const sess = doc.sessions?.[h];
    if (sess) sess.expiresAt = Date.now() + ttlMs;
  });
}

/** Stores feedback with the longer beta form's answers (likes, nice-to-haves, feature ratings). */
function addFeedback({ userId, tripId, rating, message, likes = [], wishes = [], features = {} }) {
  accounts.addFeedback({ userId, tripId, rating, message });
  if (!likes.length && !wishes.length && !Object.keys(features).length) return;
  store.update((doc) => {
    const entry = doc.feedback[doc.feedback.length - 1];
    if (!entry) return;
    if (likes.length) entry.likes = likes.slice(0, 3).map((x) => String(x).slice(0, 200));
    if (wishes.length) entry.wishes = wishes.slice(0, 3).map((x) => String(x).slice(0, 200));
    if (Object.keys(features).length) entry.features = features;
  });
}

/* ---------------- Personal links and public sign-up (2026-12-05) ---------------- */

function personalLinkFor(token, origin) {
  return `${String(origin || '').replace(/\/$/, '')}/beta/me/${encodeURIComponent(token)}`;
}

/**
 * A tester's personal link signs them back in on any device. Like an invite it is a random 32-byte
 * token: only its hash is used to check it, plus an encrypted copy so the tester (account page) and
 * the owner (Beta testers) can see it again. Works only for an active tester.
 */
function checkPersonalLink(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return { ok: false };
  const h = Buffer.from(hashToken(token));
  return store.read((doc) => {
    const t = Object.values(view(doc).testers).find((x) => x.linkHash && crypto.timingSafeEqual(Buffer.from(x.linkHash), h));
    if (!t || t.status !== 'active' || !doc.users?.[t.userId]) return { ok: false };
    return { ok: true, user: accounts.publicUser(doc.users[t.userId]) };
  });
}

/** Makes a new personal link for a tester (the old one stops working). Returns the plain token. */
function replacePersonalLink(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  return store.update((doc) => {
    const t = doc.beta?.testers?.[userId];
    if (!t) return { ok: false };
    t.linkHash = hashToken(token);
    t.linkBox = sealToken(token);
    return { ok: true, token };
  });
}

/** Owner only: { [userId]: link } for every tester whose personal link can be shown. */
function personalLinks(origin) {
  return store.read((doc) => {
    const out = {};
    for (const t of Object.values(view(doc).testers)) {
      if (!t.linkBox) continue;
      const token = openToken(t.linkBox);
      if (token && hashToken(token) === t.linkHash) out[t.userId] = personalLinkFor(token, origin);
    }
    return out;
  });
}

const DAY_MS = 86400000;

/**
 * Someone signs up on the public beta page with only their email (owner decision 2026-12-05).
 * They start at once if there is room; otherwise they go on the waiting list. Typing an email that
 * already has an account never signs anyone in: that person uses their personal link or password.
 *
 * Returns { ok, state, user?, token? }. state:
 *   joined      new tester, signed in now (token = their personal link token)
 *   exists      the email already has an account (nothing changes, nobody is signed in)
 *   full        all places taken: added to the waiting list
 *   daily       today's sign-up limit reached: added to the waiting list
 *   closed      the owner turned public sign-up off: added to the waiting list
 *   bad         not a valid email
 * signedInUser: someone already signed in to an account (but not a tester) joins with that account.
 */
function cleanName(x) {
  return String(x || '').replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function selfRegister(email, { signedInUser = null, firstName = '', lastName = '', password = null, requirePassword = false } = {}, now = Date.now()) {
  const e = signedInUser ? signedInUser.email : String(email || '').trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) return { ok: false, state: 'bad' };
  const first = cleanName(firstName);
  const last = cleanName(lastName);
  // First name is asked on the sign-up form (owner request 2026-12-05); it is shown top right.
  if (!signedInUser && !first) return { ok: false, state: 'noname' };
  // The owner's email can never be claimed from the sign-up box: an account made with it would be
  // an owner (admin) account. The owner signs in with the password instead.
  if (!signedInUser && isAdminEmail(e)) return { ok: false, state: 'owner' };
  const pre = store.read((doc) => {
    const v = view(doc);
    const existing = Object.values(doc.users || {}).find((u) => u.email === e);
    const since = now - DAY_MS;
    const today = Object.values(v.testers).filter((t) => t.source === 'public' && Date.parse(t.joinedAt) >= since).length;
    let blocked = null;
    if (!v.settings.publicSignup) blocked = 'closed';
    else if (seatsUsed(v, now) >= v.settings.maxTesters) blocked = 'full';
    else if (today >= v.settings.signupsPerDay) blocked = 'daily';
    return { existing, tester: existing ? v.testers[existing.id] : null, blocked };
  });
  // Typing an email that already has an account never signs anyone in (privacy). The owner's own
  // email gets its own message, so the owner knows to sign in with the password instead.
  const ownerEmail = isAdminEmail(e) || pre.existing?.role === 'admin';
  if (pre.tester) return { ok: false, state: ownerEmail ? 'owner' : 'exists' };
  if (pre.existing && (!signedInUser || signedInUser.id !== pre.existing.id)) return { ok: false, state: ownerEmail ? 'owner' : 'exists' };
  if (pre.blocked) {
    joinWaitlist(e, now);
    return { ok: true, state: pre.blocked };
  }
  let user = signedInUser;
  if (!user) {
    // Since 2026-12-06 the sign-up form asks for a password (owner request), so testers can sign in again.
    const pw = String(password || '');
    if (requirePassword && (pw.length < 10 || pw.length > 200)) return { ok: false, state: 'nopass' };
    const name = [first, last].filter(Boolean).join(' ').slice(0, 80);
    const r = pw ? accounts.register({ email: e, password: pw, name }) : registerWithoutPassword({ email: e, name });
    if (!r.ok) return { ok: false, state: r.exists ? 'exists' : 'bad' };
    user = r.user;
  }
  const token = crypto.randomBytes(32).toString('base64url');
  return store.update((doc) => {
    const b = section(doc);
    const at = new Date(now).toISOString();
    b.testers[user.id] = {
      userId: user.id,
      nickname: user.name || e.split('@')[0],
      invitedAt: null,
      joinedAt: at,
      status: 'active',
      tripsCreated: 0,
      tripsTotal: 0,
      firstTripAt: null,
      firstSavedAt: null,
      lastActiveAt: at,
      revokedAt: null,
      source: 'public',
      linkHash: hashToken(token),
      linkBox: sealToken(token),
    };
    for (const w of b.waitlist || []) if (w.email === e && !w.joinedAt) w.joinedAt = at;
    logEvent(doc, 'registered', user.id, now);
    return { ok: true, state: 'joined', user, token };
  });
}

/* ---------------- Public sign-up list (/beta page) ---------------- */

/** Someone leaves their email on the public beta page. Only the email and the time are stored. */
function joinWaitlist(email, now = Date.now()) {
  const e = String(email || '').trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) return { ok: false, error: 'Please enter a valid email address.' };
  return store.update((doc) => {
    const b = section(doc);
    if (!b.waitlist) b.waitlist = [];
    if (b.waitlist.some((w) => w.email === e)) return { ok: true, already: true };
    b.waitlist.push({ id: store.newId(9), email: e, at: new Date(now).toISOString(), invitedAt: null });
    if (b.waitlist.length > WAITLIST_KEEP) b.waitlist.splice(0, b.waitlist.length - WAITLIST_KEEP);
    return { ok: true, already: false };
  });
}

function removeFromWaitlist(id) {
  return store.update((doc) => {
    const list = doc.beta?.waitlist || [];
    const i = list.findIndex((w) => w.id === id);
    if (i < 0) return { ok: false };
    list.splice(i, 1);
    return { ok: true };
  });
}

/** Who sent a piece of feedback, in words the owner understands. */
function feedbackAuthor(doc, f, v) {
  if (!f.userId && f.testerName) return { who: `${f.testerName} (account deleted)`, kind: 'deleted' };
  if (!f.userId) return { who: 'Visitor (not signed in)', kind: 'visitor' };
  const u = doc.users?.[f.userId];
  const t = v.testers[f.userId];
  if (u?.role === 'admin' || isAdminEmail(u?.email)) return { who: 'You (owner account)', kind: 'owner' };
  if (t) return { who: `${t.nickname} (tester)`, kind: 'tester' };
  if (u) return { who: u.name ? `${u.name} (account)` : 'Signed-in customer', kind: 'customer' };
  return { who: '(account deleted)', kind: 'deleted' };
}

function categoriesOf(trip) {
  const out = new Set();
  if (trip.category) out.add(trip.category);
  for (const c of trip.report?.unified?.categories || []) out.add(typeof c === 'string' ? c : c?.id || c?.category);
  for (const t of trip.profile?.preferences?.vacationTypes || []) out.add(t);
  return [...out].filter(Boolean);
}

const DAY = 86400000;

/**
 * The owner's Beta Testers page. Everything is counted from stored records; nothing is sample data.
 * Privacy: counts, dates and event types only. No passwords, tokens, request text or conversations.
 * Emails are shown because the owner invited these people by email.
 */
function overview(now = Date.now()) {
  return store.read((doc) => {
    const v = view(doc);
    const feedbackOf = (id) => (doc.feedback || []).filter((f) => f.userId === id).length;
    const testers = Object.values(v.testers).map((t) => {
      const user = doc.users?.[t.userId];
      const ownerKey = `user:${t.userId}`;
      const trips = Object.values(doc.trips || {}).filter((x) => x.ownerKey === ownerKey);
      const savedNow = trips.filter((x) => x.saved).length;
      return {
        userId: t.userId,
        nickname: t.nickname,
        email: user ? user.email : '(account deleted)',
        status: user ? t.status : 'deleted',
        invitedAt: t.invitedAt,
        joinedAt: t.joinedAt,
        lastActiveAt: t.lastActiveAt,
        tripsCreated: t.tripsCreated || 0,
        tripsTotal: t.tripsTotal ?? t.tripsCreated ?? 0,
        tripsNow: trips.length,
        savedTrips: savedNow,
        everSaved: Boolean(t.firstSavedAt) || savedNow > 0,
        everTrip: Boolean(t.firstTripAt) || (t.tripsTotal ?? t.tripsCreated ?? 0) > 0,
        firstTripAt: t.firstTripAt || null,
        categories: [...new Set(trips.flatMap(categoriesOf))].sort(),
        feedback: feedbackOf(t.userId),
        source: t.source === 'public' ? 'public' : 'invite',
        activity: v.activity.filter((a) => a.userId === t.userId).slice(-12).reverse().map((a) => ({ at: a.at, type: a.type })),
      };
    }).sort((a, b) => String(b.joinedAt).localeCompare(String(a.joinedAt)));
    const allInvites = Object.values(v.invites).map((i) => publicInvite(i, now));
    const invites = allInvites.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const registered = testers.filter((t) => t.status !== 'deleted');
    const pending = allInvites.filter((i) => i.status === 'pending').length;
    const summary = {
      capacity: v.settings.maxTesters,
      placesUsed: seatsUsed(v, now),
      pending,
      registered: registered.length,
      active: registered.filter((t) => t.status === 'active').length,
      withTrip: registered.filter((t) => t.everTrip).length,
      totalTrips: registered.reduce((n, t) => n + t.tripsTotal, 0),
      active7d: registered.filter((t) => t.lastActiveAt && Date.parse(t.lastActiveAt) >= now - 7 * DAY).length,
      feedback: registered.reduce((n, t) => n + t.feedback, 0),
    };
    // Each step counts people (distinct invited emails, then testers) who reached it.
    // Every feedback message, newest first (2026-12-05: the owner asked to read them here).
    const feedbackList = (doc.feedback || []).slice().reverse().map((f) => {
      const a = feedbackAuthor(doc, f, v);
      const trip = f.tripId ? doc.trips?.[f.tripId] : null;
      return { at: f.at, rating: f.rating, message: f.message, likes: f.likes || [], wishes: f.wishes || [], features: f.features || null, who: a.who, kind: a.kind, about: trip ? trip.title || 'A trip' : f.tripDeleted ? `${f.tripTitle || 'A trip'} (trip since deleted)` : f.tripId ? 'A trip (since deleted)' : 'The beta in general', tripId: trip ? trip.id : null };
    });
    summary.feedbackAll = feedbackList.length;
    summary.featureAverages = feedbackForm.featureAverages(doc.feedback || []);
    summary.waitlistWaiting = (v.waitlist || []).filter((w) => !w.invitedAt && !w.joinedAt).length;
    const waitlist = (v.waitlist || []).slice().reverse();
    const invitedPeople = new Set(allInvites.map((i) => i.email).filter((e) => e !== '(deleted)')).size;
    const journey = [
      { step: 'Invitation created or signed up', n: Math.max(invitedPeople + registered.filter((t) => t.source === 'public').length, registered.length) },
      { step: 'Registered', n: registered.length },
      { step: 'First trip created', n: summary.withTrip },
      { step: 'Trip saved', n: registered.filter((t) => t.everSaved).length },
      { step: 'Feedback submitted', n: registered.filter((t) => t.feedback > 0).length },
    ];
    return { settings: v.settings, summary, journey, testers, invites, feedbackList, waitlist, seatsUsed: summary.placesUsed };
  });
}

module.exports = {
  INVITE_TTL_MS, DEFAULT_MAX_TESTERS, defaultSettings, recordEvent, replaceInvite, settings, updateSettings, isAdminEmail, createInvite, linkFor, sendInvite, checkInvite, acceptInvite,
  testerRecord, ownerDeleteTester, isRevoked, revokeTester, restoreTester, cancelInvite, resetTripData, forgetTester, planningAccess, recordTripCreated,
  touch, myBeta, overview, hashToken, pendingLinks, joinWaitlist, removeFromWaitlist,
  DEFAULT_SIGNUPS_PER_DAY, LONG_SESSION_TTL_MS, registerWithoutPassword, hasPassword, setPassword, extendSession, addFeedback, selfRegister, markFeedbackNudged, checkPersonalLink, replacePersonalLink, personalLinks, personalLinkFor,
};
