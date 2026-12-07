/**
 * The shared intelligence engine (prompt section 3). ONE entry point used by the homepage, the
 * category pages, the JSON API and the acceptance tests:
 *
 *   understand(text)  read the request (existing Advisor parser, rules only: free and repeatable),
 *                     route it (routing.js) and fill only what the traveler's own saved Profile
 *                     already says (home airport), always listed as an assumption
 *   run(text)         understand + research every chosen category with its existing service, and
 *                     for MULTI / DISCOVERY build one Advisor report with shared assumptions
 *
 * Every run carries a trace: which existing services ran, which external providers were called,
 * whether the data was LIVE (a real provider answered) or MOCKED (a test stand-in answered),
 * provider errors, and timings. The trace is what the Quality & Test Center shows as evidence.
 */

const { parseWithRules } = require('../advisor/intentParser');
const { clarificationQuestions, describeProfile } = require('../advisor/tripProfile');
const { buildReport } = require('../advisor/planService');
const flightsAdapter = require('../adapters/flights/flightsAdapter');
const { routeRequest, MODE } = require('./routing');
const { getCategory, CATEGORIES } = require('./categories');
const { researchCategory, PRICE_LABEL } = require('./categoryResearch');

const PROVIDER_BY_HOST = [
  [/commons\.wikimedia\.org|upload\.wikimedia\.org/, 'Wikimedia Commons (photos)'],
  [/archive-api\.open-meteo\.com|marine-api\.open-meteo\.com|api\.open-meteo\.com/, 'Open-Meteo (weather)'],
  [/api\.unsplash\.com/, 'Unsplash (photos)'],
  [/api\.pexels\.com/, 'Pexels (photos)'],
  [/duffel/, 'Duffel (flights)'],
  [/ridb\.recreation\.gov/, 'Recreation.gov RIDB'],
];

function providerName(host) {
  const hit = PROVIDER_BY_HOST.find(([re]) => re.test(host));
  return hit ? hit[1] : host;
}

/**
 * Wraps fetch so every external call is recorded (host and path only: query strings can carry
 * keys and are never stored). dataMode is 'LIVE' for the real fetch and 'MOCKED' when a test
 * injected a stand-in.
 */
function createTrace(fetchImpl, dataMode) {
  const calls = [];
  const services = [];
  const wrapped = async (url, opts) => {
    const started = Date.now();
    let host = 'unknown';
    let pathOnly = '';
    try {
      const u = new URL(String(url));
      host = u.host;
      pathOnly = u.pathname;
    } catch {
      /* not a URL */
    }
    try {
      const res = await fetchImpl(url, opts);
      calls.push({ provider: providerName(host), host, path: pathOnly, mode: dataMode, ok: Boolean(res?.ok), status: res?.status ?? null, ms: Date.now() - started, at: new Date(started).toISOString() });
      return res;
    } catch (err) {
      calls.push({ provider: providerName(host), host, path: pathOnly, mode: dataMode, ok: false, status: null, error: String(err?.message || err).slice(0, 300), ms: Date.now() - started, at: new Date(started).toISOString() });
      throw err;
    }
  };
  return {
    fetch: wrapped,
    calls,
    services,
    dataMode,
    service(entry) {
      services.push({ ...entry, at: new Date().toISOString() });
    },
  };
}

/** Provider summary: one row per provider with its mode (LIVE, MOCKED, NOT_CONFIGURED, ERROR). */
function summarizeProviders(trace, reports = []) {
  const rows = new Map();
  for (const c of trace.calls) {
    const r = rows.get(c.provider) || { name: c.provider, mode: c.mode, calls: 0, failed: 0, errors: [], lastAt: null };
    r.calls += 1;
    if (!c.ok) {
      r.failed += 1;
      r.errors.push(c.error || `HTTP ${c.status}`);
    }
    r.lastAt = c.at;
    rows.set(c.provider, r);
  }
  const out = [...rows.values()].map((r) => ({ ...r, errors: [...new Set(r.errors)].slice(0, 3), mode: r.failed === r.calls ? 'ERROR' : r.mode }));
  // Photos and weather already fetched earlier are answered from the app's stored copy, with no
  // provider call; say so instead of leaving the provider out.
  const cached = { 'Wikimedia Commons (photos)': [], 'Open-Meteo (weather)': [] };
  for (const rep of reports) {
    for (const o of rep?.options || []) {
      if (o.images?.fromCache) cached['Wikimedia Commons (photos)'].push(o.images.checkedAt);
      if (o.climate?.fromCache) cached['Open-Meteo (weather)'].push(o.climate.checkedAt);
    }
  }
  for (const [name, times] of Object.entries(cached)) {
    if (!times.length) continue;
    const first = times.filter(Boolean).sort()[0] || null;
    out.push({ name, mode: 'CACHED', calls: 0, failed: 0, errors: [], lastAt: first, note: `${times.length} answer(s) reused from the app's stored copy (first fetched ${first ? first.slice(0, 16).replace('T', ' ') : 'earlier'} UTC). No new call was made.` });
  }
  if (!flightsAdapter.isConfigured() && !out.some((r) => /Duffel/.test(r.name))) {
    out.push({ name: 'Duffel (flights)', mode: 'NOT_CONFIGURED', calls: 0, failed: 0, errors: [], lastAt: null, note: 'No live Duffel token, so no live flight prices. Flight costs are planning estimates or unverified.' });
  }
  // Connected but not asked (live flight prices are only checked for exact dates): say so, so an
  // estimated flight cost is never mistaken for a live price.
  if (flightsAdapter.isConfigured() && !out.some((r) => /Duffel/.test(r.name))) {
    out.push({ name: 'Duffel (flights)', mode: 'NOT_CALLED', calls: 0, failed: 0, errors: [], lastAt: null, note: 'Connected, but not asked for this request: live flight prices are only checked for exact travel dates. Flight costs shown are planning estimates or unverified.' });
  }
  return out;
}

function homeAirport(homeProfile) {
  return homeProfile?.airport && /^[A-Z]{3}$/.test(homeProfile.airport) ? homeProfile.airport : null;
}

/**
 * Reads and routes one request. Returns
 * { request, profile, routing, questions, assumptions, summary }.
 */
function understand(text, { today = new Date(), homeProfile = null } = {}) {
  const request = String(text || '').trim().slice(0, 2000);
  const profile = parseWithRules(request, { today });
  const routing = routeRequest(request, profile);
  // A mountain trip with no place named: the destination step asks which mountains (2026-12-07).
  if (routing.categories.some((c) => c.inferred === 'mountain')) profile.preferences.mountainDiscovery = true;
  // Camping and drive-to getaways start from home, not an airport (beta test 2026-12-07: a camping
  // report said "From: MSP" although drive times are from the home ZIP).
  const driveTrip = routing.mode === MODE.SINGLE && ['camping', 'getaways'].includes(routing.categories[0]?.id);
  if (driveTrip && !profile.origin) {
    profile.driveFrom = { zip: homeProfile?.homeZip || '55449', source: 'profile' };
    profile.assumptions.push(`Drive times are from your home (${profile.driveFrom.zip}).`);
  } else if (routing.mode !== MODE.CLARIFY) {
    const airport = homeAirport(homeProfile);
    if (!profile.origin && airport) {
      profile.origin = { airport, city: null, source: 'profile' };
      profile.assumptions.push(`No departure city given, so your home airport from your Profile (${airport}) is used.`);
    }
  }
  const questions = routing.mode === MODE.CLARIFY
    ? [{ field: 'trip', question: routing.question }]
    : clarificationQuestions(profile).filter((q) => q.field !== 'origin');
  return { request, profile, routing, questions, assumptions: profile.assumptions, conflicts: profile.conflicts || [], summary: describeProfile(profile) };
}

const { classifySeason } = require('../domain/seasonalEngine');

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function travelMonth(profile) {
  const named = MONTHS.indexOf(String(profile?.dates?.month || '').toLowerCase());
  if (named >= 0) return named + 1;
  const d = profile?.dates?.earliestDeparture;
  return d ? Number(d.slice(5, 7)) : null;
}

/** True when the traveler asked for camping or a drive-to stay (cabin, RV, rental, farm stay). */
function wantsNearHomeStay(profile) {
  const stays = profile?.preferences?.stayTypes || [];
  return stays.some((t) => ['campground', 'cabin', 'rv', 'vacation_rental', 'farm_stay'].includes(t)) || Boolean(profile?.constraints?.maxDriveMinutes);
}

/**
 * Which extra categories a DISCOVERY request (no destination or trip type named) looks at, beyond
 * the Advisor's own priced options, and why the others are left out. Customer Test 1 (2026-12-03):
 * a warm, relaxing request used to get Minnesota camping, Colorado and Niagara as well, because
 * every category was always added. Now:
 *   - camping and drive-to stays only when the traveler asks for that kind of stay
 *   - a warm request (or a trip in the Minnesota winter) only gets warm-weather categories
 *   - otherwise cool places (mountains, Great Lakes) are included as well
 * Returns { ids: [...], excluded: [{ id, label, reason }] }.
 */
function discoveryCategories(profile) {
  const month = travelMonth(profile);
  const season = month ? classifySeason(month) : null;
  const warm = profile?.preferences?.weather === 'warm' || season === 'WARM_ESCAPE';
  const ids = [];
  const excluded = [];
  for (const c of CATEGORIES.filter((x) => !x.advisorTypes.length)) {
    let reason = null;
    if (c.climate === 'near_home' && !wantsNearHomeStay(profile)) reason = `You did not ask for ${c.id === 'camping' ? 'camping' : 'a drive-to cabin or rental'}.`;
    else if (c.climate !== 'warm' && warm) reason = profile?.preferences?.weather === 'warm' ? 'You asked for somewhere warm.' : 'Too cold for your travel month.';
    if (reason) excluded.push({ id: c.id, label: c.label, reason });
    else ids.push(c.id);
  }
  return { ids, excluded };
}

/** Categories of a MULTI/DISCOVERY request that the Advisor report does not cover itself. */
function nonAdvisorCategories(routing, profile = null) {
  if (routing.mode === MODE.MULTI) return routing.categories.filter((c) => !getCategory(c.id).advisorTypes.length).map((c) => c.id);
  if (routing.mode === MODE.DISCOVERY) return discoveryCategories(profile).ids;
  return [];
}

/** Category results without the bulky embedded Advisor report (for storing in a trip). */
function plainResult(r) {
  const { advisorReport, ...rest } = r; // eslint-disable-line no-unused-vars
  return rest;
}

/**
 * The shared trip report for a search saved from a category tab. Same record and the same 8
 * sections as an Advisor trip: an Advisor-backed category (Mexico, Florida, Cruise) keeps the full
 * Advisor report; the others carry their category result. Only sections with content are shown.
 */
function categoryTripReport(run, result) {
  const { profile, routing, request } = run.understanding;
  const plain = plainResult(result);
  const base = result.advisorReport
    ? { ...result.advisorReport }
    : {
      profile,
      summary: describeProfile(profile),
      categories: [{ id: result.categoryId, label: result.label }],
      categoryReasons: [],
      excluded: [],
      providers: {},
      options: [],
      recommendation: null,
      weights: {},
      factorLabels: {},
      rankingPolicy: '',
      sources: [],
      generatedAt: new Date().toISOString(),
    };
  base.questions = (result.followUps || []).map((q) => ({ field: 'follow_up', question: q }));
  base.categoryResults = result.advisorReport
    ? (plain.otherPlaces.length ? [{ ...plain, label: `Other places in ${plain.label}`, items: plain.otherPlaces, otherPlaces: [], summary: 'Curated places in this category. Not priced; use the links to check.' }] : [])
    : [plain];
  base.unified = { mode: 'SINGLE', categories: routing.categories.length ? routing.categories : [{ id: result.categoryId, label: result.label }], explanation: `Saved from the ${result.label} page. ${routing.explanation}`, request };
  return base;
}

/** Advisor vacation types for the categories a MULTI request named (Mexico -> resorts, ...). */
function advisorTypesFor(categories) {
  return [...new Set(categories.flatMap((c) => getCategory(c.id)?.advisorTypes || []))];
}

/** Category of an Advisor option, for grouping a combined report by category. */
function categoryOfOption(o) {
  if (o.type === 'cruise') return 'cruise';
  if (o.type === 'all_inclusive_resort') return 'mexico';
  if (o.type === 'beach_hotel' || o.type === 'flight_hotel') return 'florida';
  return null;
}

function optionSummary(o) {
  return {
    id: o.id,
    name: o.name,
    category: categoryOfOption(o),
    rank: o.rank,
    score: o.score,
    total: o.cost?.total ?? null,
    totalLabel: o.cost?.totalLabel || null,
    totalKnown: o.cost?.headline ? o.cost.headline.state !== 'unknown' : null,
    totalText: o.cost?.headline?.text || null,
    priceLabel: PRICE_LABEL[o.cost?.status] || 'UNVERIFIED',
    budget: o.cost?.budget ?? null,
    withinBudget: o.cost?.withinBudget ?? null,
    nights: o.cost?.nights ?? null,
    party: o.cost?.party ?? null,
    lines: (o.cost?.lines || []).map((l) => ({ item: l.label, amount: l.total, label: PRICE_LABEL[l.status] || 'UNVERIFIED' })),
    missing: (o.cost?.missing || []).map((m) => m.label),
    sources: [...new Set((o.cost?.lines || []).map((l) => l.evidence?.sourceUrl).filter(Boolean))],
  };
}

/**
 * Runs the whole engine. options:
 *   today, homeProfile (the dashboard Profile), fetchImpl (default global fetch),
 *   dataMode ('LIVE' | 'MOCKED'), categoryOverride (research this one category, used by a tab)
 * Returns { understanding, mode, categoriesResearched, results[], report, comparison[], providers,
 *           services, providerCalls, warnings, durationMs }.
 */
async function run(text, { today = new Date(), homeProfile = null, fetchImpl = fetch, dataMode = 'LIVE', categoryOverride = null } = {}) {
  const started = Date.now();
  const understanding = understand(text, { today, homeProfile });
  const { profile, routing } = understanding;
  const trace = createTrace(fetchImpl, dataMode);
  trace.service({ name: 'intentParser (rules)', kind: 'existing service', mode: 'LOCAL', detail: 'Read the request with the Advisor rules. AI extraction is not used for routing, so the result is free and repeatable.' });
  trace.service({ name: 'routing', kind: 'shared engine', mode: 'LOCAL', detail: routing.explanation });
  const warnings = [];
  const results = [];
  let report = null;

  const ctx = { trace, today, fetchImpl: trace.fetch, homeProfile };
  const safely = async (label, fn) => {
    try {
      return await fn();
    } catch (err) {
      warnings.push(`${label} failed: ${String(err?.message || err).slice(0, 200)}`);
      trace.service({ name: label, kind: 'existing service', mode: 'ERROR', detail: String(err?.message || err).slice(0, 200) });
      return null;
    }
  };

  if (categoryOverride || routing.mode === MODE.SINGLE) {
    const id = categoryOverride || routing.categories[0].id;
    const r = await safely(`${id} research`, () => researchCategory(id, profile, ctx));
    if (r) results.push(r);
  } else if (routing.mode === MODE.MULTI || routing.mode === MODE.DISCOVERY) {
    const advisorProfile = JSON.parse(JSON.stringify(profile));
    if (routing.mode === MODE.MULTI) {
      const types = advisorTypesFor(routing.categories);
      if (types.length) advisorProfile.preferences.vacationTypes = types;
    }
    const covered = routing.mode === MODE.MULTI ? routing.categories.filter((c) => getCategory(c.id).advisorTypes.length) : CATEGORIES.filter((c) => c.advisorTypes.length);
    if (covered.length) {
      const built = await safely('Advisor research planner', () => buildReport(advisorProfile, { fetchImpl: trace.fetch }));
      if (built) {
        report = built.report;
        trace.service({ name: 'Advisor research planner + cost calculator + ranking', kind: 'existing service', mode: 'STORED_RESEARCH', detail: `Researched and ranked ${report.options.length} option(s) with one shared set of assumptions: ${describeProfile(advisorProfile) || 'no details yet'}.` });
      }
    }
    for (const id of nonAdvisorCategories(routing, profile)) {
      const r = await safely(`${id} research`, () => researchCategory(id, profile, ctx));
      if (r) results.push(r);
    }
  }

  const comparison = report ? report.options.map(optionSummary) : [];
  const categoriesResearched = [...new Set([
    ...results.map((r) => r.categoryId),
    ...comparison.map((o) => o.category).filter(Boolean),
  ])];

  return {
    understanding,
    mode: routing.mode,
    categoriesResearched,
    results,
    report,
    comparison,
    recommendation: report?.recommendation || null,
    providers: summarizeProviders(trace, [report, ...results.map((r) => r.advisorReport)]),
    services: trace.services,
    providerCalls: trace.calls,
    dataMode,
    warnings,
    durationMs: Date.now() - started,
    ranAt: new Date(started).toISOString(),
  };
}

module.exports = { understand, run, createTrace, summarizeProviders, advisorTypesFor, categoryOfOption, optionSummary, nonAdvisorCategories, discoveryCategories, plainResult, categoryTripReport };
