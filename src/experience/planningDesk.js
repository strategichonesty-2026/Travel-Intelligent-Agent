/**
 * Planning Desk data (site owner only, 2026-12-03 UI build).
 *
 * Every number here is read from data the site already keeps: the advisor store (trips, usage,
 * feedback, provider errors, price observations), the curated catalog, the provider registry, the
 * Test Center summary and the release gate. Nothing is invented: when there is no data the page says
 * so. Read only: this module never writes to the store and never calls the trip engine.
 *
 * Privacy: Customer Insights returns counts only. No request text, names, emails, trip ids or
 * account ids leave this module. Trips owned by admin accounts (the owner's own testing) are left out.
 */

const fs = require('fs');
const path = require('path');
const store = require('../advisor/store');
const usageMeter = require('../advisor/usageMeter');
const registry = require('../adapters/registry');
const catalog = require('../data/advisorCatalog');

const DAY = 86400000;

function daysSince(dateText, now = Date.now()) {
  const t = Date.parse(dateText);
  return Number.isFinite(t) ? Math.floor((now - t) / DAY) : null;
}

function adminOwnerKeys(doc) {
  return new Set(Object.values(doc.users || {}).filter((u) => u.role === 'admin').map((u) => `user:${u.id}`));
}

/** Customer trips only (the owner's own test trips are left out). */
function customerTrips(doc) {
  const admins = adminOwnerKeys(doc);
  return Object.values(doc.trips || {}).filter((t) => !admins.has(t.ownerKey));
}

function count(list, fn) {
  const out = {};
  for (const item of list) {
    for (const k of [].concat(fn(item) || [])) out[k] = (out[k] || 0) + 1;
  }
  return out;
}

/* ---------------- Customer Insights ---------------- */

function insights(now = Date.now()) {
  return store.read((doc) => {
    const trips = customerTrips(doc);
    const admins = adminOwnerKeys(doc);
    const withPlan = trips.filter((t) => t.report?.options?.length);
    const recent = trips.filter((t) => Date.parse(t.updatedAt || t.createdAt || 0) >= now - 30 * DAY);
    const chosen = trips.filter((t) => t.chosenOptionId || t.stage === 'chosen' || t.stage === 'booking' || t.stage === 'travelling' || t.stage === 'completed');
    const withTasks = trips.filter((t) => Object.values(t.taskState || {}).some((s) => s && s.done));
    const feedback = (doc.feedback || []).filter((f) => !f.userId || !admins.has(`user:${f.userId}`));
    const rated = feedback.filter((f) => Number.isInteger(f.rating));
    const searches = (doc.searches || []).filter((s) => !admins.has(s.ownerKey));
    const accounts = Object.values(doc.users || {}).filter((u) => u.role !== 'admin');
    const profiles = trips.map((t) => t.profile || {});
    return {
      unmetPlaces: require('../advisor/unmetPlaces').top(doc),
      totals: {
        accounts: accounts.length,
        requests: searches.length,
        trips: trips.length,
        withPlan: withPlan.length,
        saved: trips.filter((t) => t.saved).length,
        chosen: chosen.length,
        withTasksDone: withTasks.length,
        updatedLast30Days: recent.length,
      },
      // The journey: each step is a count of customer trips that reached it.
      journey: [
        { step: 'Asked for a trip', n: searches.length, note: 'Requests typed on Discover' },
        { step: 'Got trip options', n: withPlan.length },
        { step: 'Saved the trip', n: trips.filter((t) => t.saved).length },
        { step: 'Chose a vacation', n: chosen.length },
        { step: 'Ticked a task', n: withTasks.length },
      ],
      stages: count(trips, (t) => t.stage || 'not set'),
      tripTypes: count(profiles, (p) => p.preferences?.vacationTypes || []),
      answered: {
        budget: profiles.filter((p) => p.budget?.amount != null).length,
        dates: profiles.filter((p) => p.dates && (p.dates.label || p.dates.start)).length,
        travelers: profiles.filter((p) => p.travelers?.adults).length,
        origin: profiles.filter((p) => p.origin?.airport).length,
      },
      feedback: {
        messages: feedback.length,
        rated: rated.length,
        average: rated.length ? Math.round((rated.reduce((s, f) => s + f.rating, 0) / rated.length) * 10) / 10 : null,
        low: rated.filter((f) => f.rating <= 2).length,
      },
      leftOut: Object.values(doc.trips || {}).length - trips.length,
    };
  });
}

/* ---------------- Research & Evidence ---------------- */

/** Walks an option and collects every dated, sourced fact (fares, fees, sailings, ports). */
function evidenceItems(option) {
  const items = [];
  const walk = (node, where) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((n) => walk(n, where));
      return;
    }
    if (node.observedAt && (node.url || node.sourceUrl)) {
      items.push({
        what: node.label || node.note || where,
        status: node.status || null,
        observedAt: node.observedAt,
        maxAgeDays: Number.isFinite(node.maxAgeDays) ? node.maxAgeDays : null,
        url: node.sourceUrl || node.url,
        provider: node.provider || null,
      });
    }
    for (const [k, v] of Object.entries(node)) {
      if (k !== 'images' && v && typeof v === 'object') walk(v, k);
    }
  };
  walk(option, 'option');
  return items;
}

function evidence(now = Date.now()) {
  const rows = catalog.OPTIONS.map((o) => {
    const items = evidenceItems(o).map((i) => {
      const age = daysSince(i.observedAt, now);
      return { ...i, ageDays: age, stale: i.maxAgeDays != null && age != null && age > i.maxAgeDays };
    });
    const dates = items.map((i) => i.observedAt).sort();
    return {
      id: o.id,
      name: o.shortName || o.name,
      type: o.type,
      facts: items.length,
      oldest: dates[0] || null,
      newest: dates[dates.length - 1] || null,
      stale: items.filter((i) => i.stale).length,
      statuses: count(items, (i) => i.status || 'no label'),
      items,
    };
  });
  const observations = store.read((doc) => (doc.priceObservations || []).slice(-50).reverse()
    .map((o) => ({ optionId: o.optionId, target: o.target, amount: o.amount, currency: o.currency, status: o.status, observedAt: o.observedAt || o.at, sourceUrl: o.sourceUrl })));
  return { researchedAt: catalog.RESEARCHED_AT, catalogAgeDays: daysSince(catalog.RESEARCHED_AT, now), options: rows, observations };
}

/* ---------------- Provider Monitoring ---------------- */

function providers(now = Date.now()) {
  const month = usageMeter.getMonth();
  const errors = usageMeter.recentProviderErrors(200);
  const since = now - 7 * DAY;
  const list = registry.list().map((p) => {
    const mine = errors.filter((e) => e.provider === p.id || e.provider === p.name);
    return {
      id: p.id,
      name: p.name,
      products: p.products,
      state: p.state,
      priceStatus: p.priceStatus,
      cost: p.cost,
      termsUrl: p.termsUrl,
      termsCheckedAt: p.termsCheckedAt,
      termsAgeDays: daysSince(p.termsCheckedAt, now),
      callsThisMonth: month.providerCalls?.[p.id] || 0,
      errors7d: mine.filter((e) => Date.parse(e.at) >= since).length,
      lastError: mine[0] || null,
    };
  });
  // Errors logged under names that are not in the registry (for example 'Image display').
  const known = new Set(list.flatMap((p) => [p.id, p.name]));
  const otherSources = count(errors.filter((e) => !known.has(e.provider) && Date.parse(e.at) >= since), (e) => e.provider);
  return {
    month: { key: usageMeter.monthKey(), plansBuilt: month.plansBuilt || 0, providerCalls: month.providerCalls || {} },
    list,
    otherSources,
    recentErrors: errors.slice(0, 20),
    errorLogSize: errors.length,
  };
}

/** Photo loading (a release requirement): browser reports of photos that failed to load. */
function photoHealth(now = Date.now()) {
  const errors = usageMeter.recentProviderErrors(200).filter((e) => e.provider === 'Image display');
  const cached = store.read((doc) => Object.keys(doc.images || {}).length);
  return {
    cachedSubjects: cached,
    failures7d: errors.filter((e) => Date.parse(e.at) >= now - 7 * DAY).length,
    lastFailure: errors[0] ? errors[0].at : null,
  };
}

/* ---------------- Known limitations (docs/KNOWN_LIMITATIONS.md) ---------------- */

const LIMITS_FILE = path.join(__dirname, '..', '..', 'docs', 'KNOWN_LIMITATIONS.md');

function knownLimitations() {
  let text = '';
  try {
    text = fs.readFileSync(LIMITS_FILE, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/);
    if (m) out.push({ n: Number(m[1]), limitation: m[2], impact: m[3], status: m[4] });
  }
  return out;
}

/* ---------------- Improvement Backlog ---------------- */

/**
 * Built only from real findings: failing or blocked tests, open release-gate items, known
 * limitations and low customer ratings. Each item names its source. There are no AI suggestions.
 */
function backlog({ summary = null, gate = null } = {}) {
  const items = [];
  const readiness = summary?.readiness;
  for (const c of readiness?.failedTestCases || []) items.push({ priority: 1, source: 'Test result', title: `Failing test ${c.id}`, detail: c.name, link: '/test-center' });
  for (const c of readiness?.blockedTestCases || []) items.push({ priority: 2, source: 'Test result', title: `Blocked test ${c.id}`, detail: c.name, link: '/test-center' });
  for (const i of (gate?.items || []).filter((x) => x.status !== 'PASS')) {
    items.push({ priority: i.status === 'FAIL' ? 1 : 2, source: 'Release gate', title: i.title, detail: `${i.status}. ${i.detail || ''}`.trim(), link: '/test-center' });
  }
  const fb = insights().feedback;
  if (fb.low) items.push({ priority: 2, source: 'Customer feedback', title: `${fb.low} low rating(s) (1 or 2 of 5)`, detail: 'Read the messages on the usage page.', link: '/advisor/admin' });
  for (const l of knownLimitations()) {
    if (/accepted/i.test(l.status)) items.push({ priority: 3, source: 'Known limitation', title: l.limitation, detail: `${l.impact} (${l.status})`, link: null });
    else items.push({ priority: 2, source: 'Known limitation', title: l.limitation, detail: `${l.impact} (${l.status})`, link: null });
  }
  return items.sort((a, b) => a.priority - b.priority);
}

/* ---------------- Overview ---------------- */

function overview({ summary = null, gate = null, ai = null } = {}) {
  const ins = insights();
  const prov = providers();
  const counts = store.read((doc) => ({ trips: Object.keys(doc.trips || {}).length, accounts: Object.keys(doc.users || {}).length }));
  return {
    counts,
    customer: ins.totals,
    ai,
    providers: { total: prov.list.length, errors7d: prov.list.reduce((n, p) => n + p.errors7d, 0) + Object.values(prov.otherSources).reduce((n, v) => n + v, 0) },
    photos: photoHealth(),
    tests: summary ? {
      lastRun: summary.lastExecution,
      executed: summary.readiness?.testCasesExecuted ?? null,
      total: summary.readiness?.testCasesTotal ?? null,
      failed: (summary.readiness?.failedTestCases || []).length,
      blocked: (summary.readiness?.blockedTestCases || []).length,
      appliesTo: summary.appliesTo,
    } : null,
    gate: gate ? { verdict: gate.verdict, ready: gate.ready, open: gate.items.filter((i) => i.status !== 'PASS').map((i) => ({ title: i.title, status: i.status })) } : null,
    backlogCount: backlog({ summary, gate }).length,
  };
}

module.exports = { insights, evidence, evidenceItems, providers, photoHealth, knownLimitations, backlog, overview, customerTrips };
