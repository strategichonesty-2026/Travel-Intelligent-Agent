/**
 * Customer data rights and retention for the public beta (2026-12, pre-launch Phase B).
 *
 * - Export: a customer can download one trip, or everything stored about their account, as JSON.
 *   Only the owner can do this (an admin viewing a trip does not make it theirs).
 * - Delete: a customer can delete one trip, or their whole account. Deleting an account removes
 *   the user record, every session, every trip they own, the share links to those trips, their
 *   search history and their feedback. Nothing is kept "soft deleted".
 * - Retention: the raw text of searches is kept 90 days; unsaved guest trips 180 days (the guest
 *   cookie's own lifetime); expired sessions are removed. Saved and account trips are kept until
 *   the customer deletes them.
 *
 * Daily backup copies (see backup.js) still hold deleted data until they roll off (7 days). The
 * privacy page says so.
 */

const store = require('./store');

const SEARCH_RETENTION_DAYS = 90;
const GUEST_TRIP_RETENTION_DAYS = 180;
const DAY_MS = 86400000;

const MY_TRIP_FIELDS = ['quotes', 'proposals', 'shortlist', 'rejected', 'chosenOptionId', 'stage', 'decisions', 'snapshots', 'taskState', 'customTasks'];

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function isOwner(trip, { user, guestId }) {
  if (!trip) return false;
  if (user) return trip.ownerKey === `user:${user.id}`;
  return Boolean(guestId) && trip.ownerKey === `guest:${guestId}`;
}

/** The customer's own copy of one trip. Internal fields (owner key, raw provider data, AI call details) are left out. */
function exportTrip(trip) {
  const t = clone(trip);
  return {
    format: 'tia-trip-export/v1',
    exportedAt: new Date().toISOString(),
    trip: {
      id: t.id, title: t.title, kind: t.kind || 'advisor', category: t.category, createdAt: t.createdAt, updatedAt: t.updatedAt, saved: Boolean(t.saved),
      request: t.profile?.rawRequest || null,
      profile: t.profile || null,
      report: t.report || null,
      conversation: t.history || [],
      // My Trips fields (vacation assistant phase 2), copied when present. They are the owner's
      // own notes and choices, so they belong in the owner's export.
      ...Object.fromEntries(MY_TRIP_FIELDS.filter((k) => t[k] !== undefined).map((k) => [k, t[k]])),
    },
  };
}

/** Everything stored about one account, for "Download my data". Password hash and salt are never included. */
function exportAccount(userId) {
  return store.read((doc) => {
    const u = doc.users[userId];
    if (!u) return null;
    const ownerKey = `user:${userId}`;
    const trips = Object.values(doc.trips).filter((t) => t.ownerKey === ownerKey);
    const tripIds = new Set(trips.map((t) => t.id));
    return clone({
      format: 'tia-account-export/v1',
      exportedAt: new Date().toISOString(),
      account: { id: u.id, email: u.email, name: u.name, plan: u.plan, role: u.role, createdAt: u.createdAt, travelProfile: u.travelProfile || {} },
      trips: trips.map((t) => exportTrip(t).trip),
      searchHistory: doc.searches.filter((s) => s.ownerKey === ownerKey).map((s) => ({ text: s.text, tripId: s.tripId, at: new Date(s.at).toISOString() })),
      shareLinks: Object.values(doc.shares).filter((s) => tripIds.has(s.tripId)).map((s) => ({ tripId: s.tripId, createdAt: s.createdAt, revoked: Boolean(s.revoked) })),
      feedback: doc.feedback.filter((f) => f.userId === userId),
      agreements: doc.consents?.[userId] ? [{ ...doc.consents[userId] }] : [],
      activeSessions: Object.values(doc.sessions).filter((s) => s.userId === userId).length,
    });
  });
}

function removeTrips(doc, tripIds) {
  for (const id of tripIds) delete doc.trips[id];
  let shares = 0;
  for (const [token, s] of Object.entries(doc.shares)) {
    if (tripIds.has(s.tripId)) {
      delete doc.shares[token];
      shares += 1;
    }
  }
  const before = doc.searches.length;
  doc.searches = doc.searches.filter((s) => !tripIds.has(s.tripId));
  return { shares, searches: before - doc.searches.length };
}

/** Deletes one trip with its share links and the searches that point to it. */
function deleteTrip(tripId) {
  return store.update((doc) => {
    if (!doc.trips[tripId]) return { ok: false };
    const removed = removeTrips(doc, new Set([tripId]));
    doc.feedback = doc.feedback.filter((f) => f.tripId !== tripId);
    return { ok: true, ...removed };
  });
}

/** Deletes an account and everything that belongs to it. Returns what was removed. */
function deleteAccount(userId) {
  return store.update((doc) => {
    if (!doc.users[userId]) return { ok: false };
    const ownerKey = `user:${userId}`;
    const tripIds = new Set(Object.values(doc.trips).filter((t) => t.ownerKey === ownerKey).map((t) => t.id));
    const removed = removeTrips(doc, tripIds);
    const searchesBefore = doc.searches.length;
    doc.searches = doc.searches.filter((s) => s.ownerKey !== ownerKey);
    let sessions = 0;
    for (const [k, s] of Object.entries(doc.sessions)) {
      if (s.userId === userId) {
        delete doc.sessions[k];
        sessions += 1;
      }
    }
    const feedbackBefore = doc.feedback.length;
    doc.feedback = doc.feedback.filter((f) => f.userId !== userId && !tripIds.has(f.tripId));
    // Usage counters are keyed by month and hold the owner key only as a count; drop this account's.
    for (const month of Object.values(doc.usage || {})) {
      if (month && month.searches && month.searches[ownerKey] !== undefined) delete month.searches[ownerKey];
    }
    if (doc.consents) delete doc.consents[userId];
    delete doc.users[userId];
    return {
      ok: true,
      trips: tripIds.size,
      shares: removed.shares,
      searches: removed.searches + (searchesBefore - doc.searches.length),
      sessions,
      feedback: feedbackBefore - doc.feedback.length,
    };
  });
}

/** Removes data past its retention period. Safe to run at any time; returns counts. */
function applyRetention({ now = Date.now() } = {}) {
  return store.update((doc) => {
    const searchCutoff = now - SEARCH_RETENTION_DAYS * DAY_MS;
    const before = doc.searches.length;
    doc.searches = doc.searches.filter((s) => Number(s.at) >= searchCutoff);
    const guestCutoff = now - GUEST_TRIP_RETENTION_DAYS * DAY_MS;
    const oldGuestTrips = new Set(Object.values(doc.trips)
      .filter((t) => String(t.ownerKey || '').startsWith('guest:') && !t.saved && Date.parse(t.updatedAt || t.createdAt || 0) < guestCutoff)
      .map((t) => t.id));
    const removed = removeTrips(doc, oldGuestTrips);
    let sessions = 0;
    for (const [k, s] of Object.entries(doc.sessions)) {
      if (s.expiresAt < now) {
        delete doc.sessions[k];
        sessions += 1;
      }
    }
    return { searches: before - doc.searches.length + removed.searches, guestTrips: oldGuestTrips.size, shares: removed.shares, sessions };
  });
}

/* ---------- privacy choices ---------- */

const CHOICE_COOKIE = 'tia_privacy';

/**
 * True when this visitor allows anonymous usage statistics. Off when they chose "off" on the
 * privacy page or their browser sends Global Privacy Control (Sec-GPC: 1). Customer analytics is
 * not built yet; this switch is in place first so it is honored from the first event.
 */
function analyticsAllowed(req, cookies = {}) {
  if (String(req.get?.('sec-gpc') || req.headers?.['sec-gpc'] || '').trim() === '1') return false;
  return cookies[CHOICE_COOKIE] !== 'analytics-off';
}

module.exports = {
  SEARCH_RETENTION_DAYS, GUEST_TRIP_RETENTION_DAYS, CHOICE_COOKIE,
  MY_TRIP_FIELDS, isOwner, exportTrip, exportAccount, deleteTrip, deleteAccount, applyRetention, analyticsAllowed,
};
