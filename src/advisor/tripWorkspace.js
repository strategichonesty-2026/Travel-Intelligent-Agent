/**
 * My Trips workspace (vacation platform Phase 2, 2026-12-03).
 *
 * Adds to a saved trip, without a new store or service:
 *   - shortlist / reject (with a reason) / choose an option, and a log of these decisions
 *   - an edit form for the trip requirements (dates, travelers, budget, airport, trip types)
 *   - refresh: research again with the SAME providers, caches and weekly limits as a new plan
 *   - snapshots: a compact copy of every research result, never overwritten (last 20 kept)
 *   - comparison of any two snapshots: what changed, what stayed, what became unavailable, and
 *     whether each price is newer or older than before, with the reason
 *   - trip stages and a one-file export of everything saved on the trip
 *
 * Everything lives on the trip record in the existing JSON store. Older trips get the empty
 * fields from ensure() when they are opened (add-only, no store migration needed). Re-pricing reuses planService.assemble(); research reuses
 * researchPlanner.research(). Nothing here calls a provider directly.
 */

const { research } = require('./researchPlanner');
const { assemble } = require('./planService');
const { describeProfile } = require('./tripProfile');

const MAX_SNAPSHOTS = 20;
const MAX_DECISIONS = 200;
const STAGES = {
  exploring: 'Exploring ideas',
  researching: 'Researching',
  shortlisted: 'Shortlisted',
  chosen: 'Vacation chosen',
  booking: 'Booking',
  travelling: 'Travelling',
  completed: 'Back home',
};
const TRIP_TYPES = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Beach hotel (flight + hotel)' };

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

/** Adds the workspace fields to a trip that does not have them yet (never removes anything). */
function ensure(trip) {
  if (!trip) return trip;
  if (!Array.isArray(trip.shortlist)) trip.shortlist = [];
  if (!Array.isArray(trip.rejected)) trip.rejected = [];
  if (!Array.isArray(trip.decisions)) trip.decisions = [];
  if (!Array.isArray(trip.snapshots)) trip.snapshots = [];
  if (!STAGES[trip.stage]) trip.stage = trip.shortlist.length ? 'shortlisted' : 'researching';
  if (trip.chosenOptionId === undefined) trip.chosenOptionId = null;
  return trip;
}

function logDecision(trip, entry) {
  trip.decisions.push({ at: new Date().toISOString(), ...entry });
  if (trip.decisions.length > MAX_DECISIONS) trip.decisions.splice(0, trip.decisions.length - MAX_DECISIONS);
}

/* ---------- snapshots ---------- */

/** A compact, self-contained copy of one research result. */
function snapshotOf(report, { reason, profile }) {
  return {
    id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    takenAt: new Date().toISOString(),
    reportGeneratedAt: report.generatedAt,
    reason,
    summary: describeProfile(profile),
    profile: {
      origin: profile.origin?.airport || null,
      adults: profile.travelers?.adults ?? null,
      children: profile.travelers?.children ?? 0,
      earliestDeparture: profile.dates?.earliestDeparture || null,
      latestReturn: profile.dates?.latestReturn || null,
      nights: profile.dates?.nights ?? null,
      budget: profile.budget?.amount ?? null,
      budgetScope: profile.budget?.scope || null,
      types: [...(profile.preferences?.vacationTypes || [])],
    },
    recommendedId: report.recommendation?.optionId || null,
    options: (report.options || []).map((o) => ({
      id: o.id,
      name: o.shortName,
      rank: o.rank,
      dates: { start: o.dates?.start || null, nights: o.dates?.nights ?? null, fit: o.dates?.dateFit ?? null },
      accommodation: o.cost?.accommodationLabel || null,
      total: o.cost?.total ?? null,
      totalLabel: o.cost?.totalLabel || null,
      status: o.cost?.status || null,
      complete: Boolean(o.cost?.complete),
      headline: o.cost?.headline || null,
      range: o.cost?.range ? { low: o.cost.range.low, high: o.cost.range.high } : null,
      lines: (o.cost?.lines || []).map((l) => ({
        key: l.key, label: l.label, total: l.total ?? null, status: l.status,
        provider: l.evidence?.provider || null, observedAt: l.evidence?.observedAt || null, stale: Boolean(l.evidence?.stale),
      })),
    })),
  };
}

/** Saves the trip's current report as a snapshot unless it is already the latest one. */
function addSnapshot(trip, reason) {
  ensure(trip);
  const last = trip.snapshots[trip.snapshots.length - 1];
  if (last && last.reportGeneratedAt === trip.report?.generatedAt) return last;
  if (!trip.report?.options) return null;
  const snap = snapshotOf(trip.report, { reason, profile: trip.profile });
  trip.snapshots.push(snap);
  // Oldest are dropped only beyond the limit; the first (original) snapshot is always kept.
  while (trip.snapshots.length > MAX_SNAPSHOTS) trip.snapshots.splice(1, 1);
  return snap;
}

function newerOrOlder(a, b) {
  if (!a && !b) return 'no date';
  if (!a) return 'now dated';
  if (!b) return 'date lost';
  if (b > a) return 'newer';
  if (b < a) return 'older';
  return 'same';
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Compares two snapshots (before → after). Returns
 * { profileChanges[], options: [{ id, name, state, before, after, totalChange, lineChanges[], reasons[] }], counts }
 * state: changed | same | new | gone | unavailable
 */
function diffSnapshots(before, after) {
  const profileChanges = [];
  const labels = { origin: 'Departure airport', adults: 'Adults', children: 'Children', earliestDeparture: 'Earliest departure', latestReturn: 'Latest return', nights: 'Nights', budget: 'Budget', budgetScope: 'Budget is', types: 'Trip types' };
  for (const k of Object.keys(labels)) {
    const a = JSON.stringify(before.profile[k] ?? null);
    const b = JSON.stringify(after.profile[k] ?? null);
    if (a !== b) profileChanges.push({ field: labels[k], from: before.profile[k] ?? 'not set', to: after.profile[k] ?? 'not set' });
  }
  const ids = [...new Set([...before.options.map((o) => o.id), ...after.options.map((o) => o.id)])];
  const options = ids.map((id) => {
    const a = before.options.find((o) => o.id === id) || null;
    const b = after.options.find((o) => o.id === id) || null;
    const name = (b || a).name;
    if (!a) return { id, name, state: 'new', before: null, after: b, totalChange: null, lineChanges: [], reasons: ['Not in the earlier results (for example because the trip types or dates changed).'] };
    if (!b) return { id, name, state: 'gone', before: a, after: null, totalChange: null, lineChanges: [], reasons: ['No longer in the results.'] };
    const lineChanges = [];
    const keys = [...new Set([...a.lines.map((l) => l.key), ...b.lines.map((l) => l.key)])];
    for (const key of keys) {
      const la = a.lines.find((l) => l.key === key);
      const lb = b.lines.find((l) => l.key === key);
      if (!la || !lb) {
        lineChanges.push({ key, label: (lb || la).label, from: la?.total ?? null, to: lb?.total ?? null, statusFrom: la?.status || null, statusTo: lb?.status || null, freshness: 'n/a', reason: la ? 'Cost item no longer applies.' : 'New cost item.' });
        continue;
      }
      const amountChanged = la.total !== lb.total;
      const statusChanged = la.status !== lb.status;
      const providerChanged = la.provider !== lb.provider;
      if (!amountChanged && !statusChanged && !providerChanged) continue;
      const reasons = [];
      if (lb.total == null && la.total != null) reasons.push('No price found this time.');
      else if (la.total == null && lb.total != null) reasons.push('Now has a price.');
      if (statusChanged) reasons.push(`Price status ${String(la.status).toLowerCase().replace('_', ' ')} → ${String(lb.status).toLowerCase().replace('_', ' ')}.`);
      if (providerChanged) reasons.push(`Source changed: ${la.provider || 'none'} → ${lb.provider || 'none'}.`);
      if (amountChanged && !providerChanged && la.total != null && lb.total != null) reasons.push(la.observedAt !== lb.observedAt ? 'The source reported a different price.' : 'Recalculated for changed trip details.');
      lineChanges.push({
        key, label: lb.label, from: la.total, to: lb.total, statusFrom: la.status, statusTo: lb.status,
        freshness: newerOrOlder(la.observedAt, lb.observedAt), observedFrom: la.observedAt, observedTo: lb.observedAt, reason: reasons.join(' '),
      });
    }
    const totalChange = a.total != null && b.total != null ? round2(b.total - a.total) : null;
    const unavailable = b.dates.fit === false && a.dates.fit !== false;
    const reasons = [];
    if (unavailable) reasons.push('Does not fit the new dates.');
    if (a.accommodation !== b.accommodation) reasons.push(`Recommended room or cabin changed: ${a.accommodation} → ${b.accommodation}.`);
    if (a.dates.start !== b.dates.start) reasons.push(`Dates changed: ${a.dates.start || 'none'} → ${b.dates.start || 'none'}.`);
    if (profileChanges.length) reasons.push(`Trip details changed: ${profileChanges.map((c) => c.field.toLowerCase()).join(', ')}.`);
    const state = unavailable ? 'unavailable' : (totalChange || lineChanges.length || a.totalLabel !== b.totalLabel) ? 'changed' : 'same';
    return { id, name, state, before: a, after: b, totalChange, lineChanges, reasons };
  });
  const counts = options.reduce((acc, o) => ({ ...acc, [o.state]: (acc[o.state] || 0) + 1 }), {});
  return { before: { id: before.id, takenAt: before.takenAt, reason: before.reason }, after: { id: after.id, takenAt: after.takenAt, reason: after.reason }, profileChanges, options, counts };
}

/* ---------- choices and stages ---------- */

function setChoice(trip, optionId, choice, reason = '') {
  ensure(trip);
  const option = (trip.report?.options || []).find((o) => o.id === optionId);
  if (!option) return { ok: false, error: 'That option is not in this trip.' };
  const why = String(reason || '').trim().slice(0, 200);
  trip.shortlist = trip.shortlist.filter((id) => id !== optionId);
  trip.rejected = trip.rejected.filter((r) => r.optionId !== optionId);
  if (choice === 'shortlist') trip.shortlist.push(optionId);
  else if (choice === 'reject') trip.rejected.push({ optionId, reason: why, at: new Date().toISOString() });
  else if (choice === 'choose') {
    trip.shortlist.push(optionId);
    trip.chosenOptionId = optionId;
  } else if (choice !== 'clear') return { ok: false, error: 'Unknown choice.' };
  if (trip.chosenOptionId === optionId && choice !== 'choose') trip.chosenOptionId = null;
  if (choice === 'choose') trip.stage = 'chosen';
  else if (['exploring', 'researching'].includes(trip.stage) && trip.shortlist.length) trip.stage = 'shortlisted';
  else if (trip.stage === 'chosen' && !trip.chosenOptionId) trip.stage = trip.shortlist.length ? 'shortlisted' : 'researching';
  const verb = { shortlist: 'Shortlisted', reject: 'Rejected', choose: 'Chose', clear: 'Cleared the choice for' }[choice];
  logDecision(trip, { kind: choice, optionId, optionName: option.shortName, text: `${verb} ${option.shortName}${why ? ` (${why})` : ''}.` });
  return { ok: true };
}

function setStage(trip, stage) {
  ensure(trip);
  if (!STAGES[stage]) return { ok: false, error: 'Unknown stage.' };
  if (trip.stage === stage) return { ok: true };
  logDecision(trip, { kind: 'stage', text: `Stage: ${STAGES[trip.stage]} → ${STAGES[stage]}.` });
  trip.stage = stage;
  return { ok: true };
}

/* ---------- editing requirements ---------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates the edit form against the current profile. Returns
 * { ok, profile, changes[], needsResearch } or { ok:false, error }.
 * Only fields that are filled in and different are changed; nothing already known is cleared.
 */
function applyEdit(currentProfile, form) {
  const f = form || {};
  const p = clone(currentProfile);
  const changes = [];
  const set = (field, from, to) => {
    if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ field, from: from ?? 'not set', to });
  };
  if (f.origin != null && String(f.origin).trim() !== '') {
    const code = String(f.origin).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return { ok: false, error: 'Departure airport must be a 3-letter code, for example MSP.' };
    set('departure airport', p.origin?.airport || null, code);
    if (p.origin?.airport !== code) p.origin = { airport: code, city: null, source: 'edited' };
  }
  const int = (v, min, max, label) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  try {
    if (f.adults != null && f.adults !== '') {
      const n = int(f.adults, 1, 9, 'Adults');
      set('adults', p.travelers.adults, n);
      p.travelers.adults = n;
    }
    if (f.children != null && f.children !== '') {
      const n = int(f.children, 0, 9, 'Children');
      set('children', p.travelers.children, n);
      p.travelers.children = n;
    }
    if (f.nights != null && f.nights !== '') {
      const n = int(f.nights, 1, 30, 'Nights');
      set('nights', p.dates.nights, n);
      p.dates.nights = n;
    }
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const start = String(f.earliestDeparture || '').trim();
  const end = String(f.latestReturn || '').trim();
  if (start || end) {
    if ((start && !ISO.test(start)) || (end && !ISO.test(end))) return { ok: false, error: 'Dates must look like 2027-01-10.' };
    const s = start || p.dates.earliestDeparture;
    const e = end || p.dates.latestReturn;
    if (s && e && e <= s) return { ok: false, error: 'The latest return must be after the earliest departure.' };
    set('earliest departure', p.dates.earliestDeparture, s);
    set('latest return', p.dates.latestReturn, e);
    p.dates.earliestDeparture = s;
    p.dates.latestReturn = e;
    p.dates.label = s && e ? `${s} to ${e}` : p.dates.label;
  }
  if (f.budget != null && String(f.budget).trim() !== '') {
    const amount = Number(String(f.budget).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(amount) || amount < 100 || amount > 1000000) return { ok: false, error: 'Budget must be a number of at least 100.' };
    set('budget', p.budget.amount, amount);
    p.budget.amount = amount;
  }
  if (f.budgetScope && ['total_for_all_travelers', 'per_person'].includes(f.budgetScope)) {
    set('budget is', p.budget.scope, f.budgetScope);
    p.budget.scope = f.budgetScope;
  }
  if (f.typesSubmitted) {
    const raw = Array.isArray(f.types) ? f.types : f.types ? [f.types] : [];
    const types = [...new Set(raw.map(String).filter((t) => TRIP_TYPES[t]))];
    set('trip types', p.preferences.vacationTypes, types);
    p.preferences.vacationTypes = types;
  }
  // Budget-only changes re-price stored research; anything that changes what can be found
  // (airport, travelers, dates, nights, trip types) researches again.
  const researchFields = ['departure airport', 'adults', 'children', 'nights', 'earliest departure', 'latest return', 'trip types'];
  return { ok: true, profile: p, changes, needsResearch: changes.some((c) => researchFields.includes(c.field)) };
}

/**
 * Applies an edit or a refresh to a trip copy. Snapshots before and after, keeps the old report in
 * the snapshot history, and logs the decision. Returns { trip, diff }.
 */
async function rework(trip, { profile, changes = [], needsResearch = true, reason, fetchImpl = fetch }) {
  const updated = ensure(clone(trip));
  addSnapshot(updated, updated.snapshots.length ? 'Before change' : 'Original research');
  const before = updated.snapshots[updated.snapshots.length - 1];
  updated.profile = profile;
  if (needsResearch) updated.research = await research(profile, { fetchImpl });
  updated.report = assemble(profile, updated.research, { priceSensitive: Boolean(updated.priceSensitive), quotes: updated.quotes || [] });
  const after = addSnapshot(updated, reason);
  // Choices about options that are no longer in the results are kept in the log but not shown.
  const present = new Set(updated.report.options.map((o) => o.id));
  updated.shortlist = updated.shortlist.filter((id) => present.has(id));
  if (updated.chosenOptionId && !present.has(updated.chosenOptionId)) updated.chosenOptionId = null;
  logDecision(updated, { kind: needsResearch ? 'refresh' : 'reprice', text: `${reason}${changes.length ? `: ${changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join('; ')}` : ''}.` });
  return { trip: updated, diff: before && after && before !== after ? diffSnapshots(before, after) : null };
}

/* ---------- export ---------- */

/** Everything saved on one trip, for the owner to keep. Never includes the owner key. */
function exportTrip(trip) {
  const t = ensure(clone(trip));
  return {
    format: 'tia-trip-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    note: 'Your Travel Intelligence Agent trip. Prices keep their labels: VERIFIED_LIVE, ADVERTISED, ESTIMATED, UNVERIFIED, UNAVAILABLE.',
    trip: {
      id: t.id, title: t.title, createdAt: t.createdAt, updatedAt: t.updatedAt, stage: t.stage, saved: Boolean(t.saved),
      request: t.profile?.rawRequest || '',
      requirements: t.profile,
      recommendation: t.report?.recommendation || null,
      options: (t.report?.options || []).map((o) => ({ id: o.id, name: o.name, type: o.type, rank: o.rank, dates: o.dates, cost: o.cost, bookingLinks: o.bookingLinks, included: o.included, excluded: o.excluded })),
      shortlist: t.shortlist,
      rejected: t.rejected,
      chosenOptionId: t.chosenOptionId,
      decisions: t.decisions,
      snapshots: t.snapshots,
      quotes: t.quotes || [],
      proposals: t.proposals || [],
      chat: (t.history || []).map((h) => ({ at: h.at, message: h.message, reply: h.reply || null, kind: h.kind })),
      sources: t.report?.sources || [],
    },
  };
}

/** Side-by-side summary of several saved trips (their chosen, shortlisted or recommended option). */
function compareTrips(trips) {
  return trips.map((raw) => {
    const t = ensure(clone(raw));
    const pickId = t.chosenOptionId || t.shortlist[0] || t.report?.recommendation?.optionId;
    const o = (t.report?.options || []).find((x) => x.id === pickId) || t.report?.options?.[0] || null;
    return {
      id: t.id, title: t.title, stage: t.stage, updatedAt: t.updatedAt,
      basis: t.chosenOptionId ? 'chosen' : t.shortlist.length ? 'shortlisted' : 'recommended',
      option: o ? {
        name: o.shortName, type: o.type, dates: o.dates, accommodation: o.cost?.accommodationLabel,
        total: o.cost?.total, totalLabel: o.cost?.totalLabel, status: o.cost?.status, range: o.cost?.range, headline: o.cost?.headline || null,
        remaining: o.cost?.remaining, missing: (o.cost?.missing || []).map((m) => m.label),
      } : null,
    };
  });
}

module.exports = { ensure, addSnapshot, snapshotOf, diffSnapshots, setChoice, setStage, applyEdit, rework, exportTrip, compareTrips, STAGES, TRIP_TYPES, MAX_SNAPSHOTS };
