/**
 * Multi-category research planner (spec section 6). Decides which vacation categories matter for
 * the request, picks candidate products from the advisor catalog, fits them to the travel window,
 * and gathers evidence for each: live flights (Duffel, only when the token is in live mode),
 * climate (Open-Meteo), images (imageService), plus any price observations an admin recorded.
 *
 * Provider adapters and what each needs are documented in docs/ADVISOR_PROVIDERS.md. The planner
 * never invents availability: a cruise with no sailing in the window is kept with
 * dateFit:false and a plain explanation, not silently moved.
 */

const catalog = require('../data/advisorCatalog');
const store = require('./store');
const imageService = require('./imageService');
const climateService = require('./climateService');
const flightsAdapter = require('../adapters/flights/flightsAdapter');
const travelpayouts = require('../adapters/travelpayouts/travelpayoutsAdapter');
const viator = require('../adapters/viator/viatorAdapter');
const liteapi = require('../adapters/liteapi/liteapiAdapter');
const registry = require('../adapters/registry');
const { getCacheEntry, setCacheEntry } = require('../services/liveDataCache');
const { tryConsumeBudget } = require('../services/callBudget');
const usageMeter = require('./usageMeter');
const { STATUS } = require('./evidence');

const MAX_FLIGHT_SEARCHES_PER_PLAN = 4;
// How long one provider may take before its result is replaced by a labeled "timed out" fallback.
// PROVIDER_TIMEOUT_MS (env) overrides it, read on every call so tests can use a short limit.
const DEFAULT_PROVIDER_TIMEOUT_MS = 12000;
function providerTimeoutMs() {
  const n = Number(process.env.PROVIDER_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_PROVIDER_TIMEOUT_MS;
}

function withTimeout(promise, ms, fallback) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const TYPE_LABEL = { cruise: 'Cruises', all_inclusive_resort: 'All-inclusive resorts', beach_hotel: 'Beach hotels (flight + hotel)', flight_hotel: 'Flight + hotel packages' };

/** Which categories to research, with the reason. */
function planCategories(profile) {
  const asked = profile.preferences?.vacationTypes || [];
  const ruledOut = new Set(profile.preferences?.exclusions || []);
  const cats = new Set(asked.map((t) => (t === 'flight_hotel' ? 'beach_hotel' : t)).filter((t) => !ruledOut.has(t)));
  const reasons = [];
  if (cats.size === 0) {
    ['cruise', 'all_inclusive_resort', 'beach_hotel'].filter((c) => !ruledOut.has(c)).forEach((c) => cats.add(c));
    reasons.push('No trip type given, so every warm-weather category is compared.');
  } else {
    reasons.push(`You asked about: ${[...cats].map((c) => TYPE_LABEL[c]).join(', ')}.`);
    // A warm-trip request should not get only cruises unless only cruises were asked for.
    if (profile.preferences.weather === 'warm' && !cats.has('beach_hotel') && !ruledOut.has('beach_hotel') && cats.size > 0) {
      cats.add('beach_hotel');
      reasons.push('A beach-hotel alternative is included for comparison.');
    }
  }
  if (ruledOut.size) reasons.push(`Left out because you ruled them out: ${[...ruledOut].map((c) => TYPE_LABEL[c] || c.replace(/_/g, ' ')).join(', ')}.`);
  return { categories: [...cats], reasons };
}

function windowFor(profile) {
  const start = profile.dates?.earliestDeparture;
  const end = profile.dates?.latestReturn || (start ? addDays(start, 30) : null);
  return { start, end };
}

/** Fits an option into the window. Returns { dateFit, start, end, nights, alternatives, note }. */
function fitDates(option, profile) {
  const { start, end } = windowFor(profile);
  // A cruise has a fixed length; a hotel stay uses the nights the traveler asked for, with or
  // without dates, so every option in one comparison is priced for the same trip length.
  if (!start) return { dateFit: null, start: null, end: null, nights: option.type === 'cruise' ? option.nights : (profile.dates?.nights || option.defaultNights || 4), note: 'Travel dates not given yet.' };
  if (option.type === 'cruise') {
    const fits = option.sailings.filter((s) => s >= start && addDays(s, option.nights) <= end);
    if (!fits.length) {
      return { dateFit: false, start: option.sailings[0], end: addDays(option.sailings[0], option.nights), nights: option.nights, alternatives: option.sailings, note: `No known sailing between ${start} and ${end}. Known sailings: ${option.sailings.join(', ')}.` };
    }
    return { dateFit: true, start: fits[0], end: addDays(fits[0], option.nights), nights: option.nights, alternatives: fits, note: fits.length > 1 ? `${fits.length} sailings fit your window: ${fits.join(', ')}.` : null };
  }
  const nights = profile.dates?.nights || option.defaultNights || 4;
  const tripEnd = addDays(start, nights);
  if (tripEnd > end) return { dateFit: false, start, end: tripEnd, nights, note: `${nights} nights from ${start} runs past ${end}.` };
  return { dateFit: true, start, end: tripEnd, nights, note: 'Example dates at the start of your window; any dates inside it work for a hotel stay.' };
}

function selectCandidates(profile) {
  const { categories, reasons } = planCategories(profile);
  const excluded = [];
  const wanted = new Set(profile.preferences?.destinations || []);
  let candidates = catalog.OPTIONS.filter((o) => categories.includes(o.type));
  candidates = candidates.filter((o) => {
    if (o.adultsOnly && (profile.travelers?.children || 0) > 0) {
      excluded.push({ id: o.id, name: o.name, reason: 'Adults-only resort; your group includes children.' });
      return false;
    }
    const ruled = (profile.preferences?.exclusions || []).find((x) => o.type !== 'cruise' && o.regions.includes(x));
    if (ruled) {
      excluded.push({ id: o.id, name: o.name, operator: o.operator, reason: `You ruled out ${ruled.replace(/_/g, ' ')}.` });
      return false;
    }
    if (profile.constraints?.passport === 'none' && o.documentsKey === 'mexico_flight') {
      excluded.push({ id: o.id, name: o.name, reason: 'Needs a passport to fly to Mexico; you said you have none.' });
      return false;
    }
    return true;
  });
  const matched = candidates.map((o) => ({
    option: o,
    destinationMatch: wanted.size === 0
      || o.regions.some((r) => wanted.has(r) || (r === 'caribbean' && wanted.has('bahamas')))
      // Cruises asked for by type: a named land destination (e.g. Cancún) is about the resort side.
      || (o.type === 'cruise' && (profile.preferences?.vacationTypes || []).includes('cruise') && ![...wanted].some((w) => ['bahamas', 'caribbean', 'cozumel'].includes(w))),
  }));
  return { categories, reasons, candidates: matched, excluded };
}

function adminObservations(optionId) {
  return store.read((doc) => doc.priceObservations.filter((o) => o.optionId === optionId));
}

/** Copy of the option with admin-recorded observations attached (never mutates the catalog). */
function withAdminEvidence(option) {
  const obs = adminObservations(option.id);
  if (!obs.length) return option;
  const copy = JSON.parse(JSON.stringify(option));
  for (const o of obs) {
    const [kind, id] = String(o.target || '').split(':');
    if (kind === 'accommodation') {
      const acc = copy.accommodationOptions.find((a) => a.id === id);
      if (acc) acc.extraObservations = [...(acc.extraObservations || []), o.observation];
    } else if (kind === 'fee') {
      const fee = copy.feeObservations.find((f) => f.key === id);
      if (fee) fee.extraObservations = [...(fee.extraObservations || []), o.observation];
    }
  }
  return copy;
}

/**
 * Live flight search through the existing Duffel adapter, with the existing cache and weekly
 * cap. Only offers Duffel marks live_mode=true count as VERIFIED_LIVE; test-mode results are
 * ignored (Phase 1A rule).
 */
async function searchFlight({ origin, destination, departDate, returnDate, adults }) {
  if (!flightsAdapter.isConfigured()) return { status: 'NOT_CONFIGURED', observation: null, note: 'Live flight search is not connected (Duffel token not set or in test mode).' };
  const cacheKey = `advisor-flight:${origin}:${destination}:${departDate}:${returnDate}:${adults}`;
  const ttl = 6 * 3600000;
  let result;
  const cached = getCacheEntry(cacheKey, ttl);
  if (cached && !cached.stale) {
    result = cached.data;
  } else {
    const { allowed } = tryConsumeBudget('duffel', Number(process.env.MAX_FLIGHT_CALLS_PER_WEEK || 50));
    if (!allowed) return { status: 'BUDGET_EXHAUSTED', observation: null, note: 'Weekly live flight search limit reached.' };
    usageMeter.recordProviderCall('Duffel');
    result = await withTimeout(flightsAdapter.searchFlights({ origin, destination, departDate, returnDate, travelers: adults, maxConnections: 1 }), providerTimeoutMs(), { configured: true, results: [], error: 'timeout' });
    if (result.error) usageMeter.recordProviderError('Duffel', result.error);
    else setCacheEntry(cacheKey, result);
  }
  const live = (result.results || []).filter((r) => r.liveMode === true && Number.isFinite(r.totalPrice));
  if (!live.length) {
    const testOnly = (result.results || []).length > 0;
    return { status: testOnly ? 'TEST_MODE_ONLY' : 'NO_RESULTS', observation: null, note: testOnly ? 'Duffel returned test-mode data only, which is never shown as a price.' : (result.error ? `Flight search failed: ${result.error}` : 'No flights found for these dates.') };
  }
  const best = live.reduce((a, b) => (b.totalPrice < a.totalPrice ? b : a));
  return {
    status: 'LIVE',
    offer: best,
    observation: {
      amount: best.totalPrice, currency: best.currency, basis: 'total', status: STATUS.VERIFIED_LIVE, provider: 'Duffel (live airline offer)',
      sourceUrl: null, observedAt: result.checkedAt, maxAgeDays: 1, taxesIncluded: true,
      bagsIncluded: (best.itineraries?.[0]?.segments?.[0]?.checkedBagsIncluded || 0) > 0,
      note: `Live offer from ${best.owningAirline?.name || 'airline'} for ${departDate} → ${returnDate}, all travelers. Offer expires ${best.expiresAt || 'soon'}; prices change.`,
    },
  };
}

/** Gathers evidence for one candidate. */
async function researchOption(option, profile, { flightBudget, fetchImpl = fetch, destinationMatch = true }) {
  // Always a deep copy: provider results are attached to it and the catalog must never change.
  const opt = JSON.parse(JSON.stringify(withAdminEvidence(option)));
  const dates = fitDates(opt, profile);
  const subject = { type: opt.type, id: opt.id, name: opt.shortName, imageSpecs: opt.images };
  const point = catalog.CLIMATE_POINTS[opt.climateKey];
  const climateWindow = dates.start ? { start: dates.start, end: dates.end } : null;

  const [images, climate] = await Promise.all([
    withTimeout(imageService.getImagesForSubject(subject, { fetchImpl }), providerTimeoutMs(), { images: [], status: 'ERROR', checkedAt: new Date().toISOString() }),
    point && climateWindow ? withTimeout(climateService.getClimate(point, climateWindow, { fetchImpl }), providerTimeoutMs(), { available: false, reason: 'Weather lookup timed out.' }) : Promise.resolve({ available: false, reason: 'No dates yet.' }),
  ]);

  let flight = { status: 'NOT_SEARCHED', observation: null, note: null };
  if (profile.origin?.airport && dates.start && flightBudget.remaining > 0) {
    flightBudget.remaining -= 1;
    const departDate = opt.type === 'cruise' ? addDays(dates.start, -1) : dates.start;
    flight = await searchFlight({ origin: profile.origin.airport, destination: opt.arrivalAirport, departDate, returnDate: dates.end, adults: (profile.travelers?.adults || 1) + (profile.travelers?.children || 0) });
  }

  // Phase 1 free sources. Each is off until its key is set and never blocks the plan.
  const providerChecks = [];
  const currency = profile.budget?.currency || 'USD';
  const party = { adults: profile.travelers?.adults || 1, children: profile.travelers?.children || 0 };
  if (profile.origin?.airport && dates.start && flight.status !== 'LIVE' && travelpayouts.isConfigured()) {
    const departDate = opt.type === 'cruise' ? addDays(dates.start, -1) : dates.start;
    const tp = await travelpayouts.typicalFare({ origin: profile.origin.airport, destination: opt.arrivalAirport, departDate, returnDate: dates.end, currency, fetchImpl });
    providerChecks.push({ provider: 'Aviasales via Travelpayouts', product: 'flights', status: tp.status, note: tp.note || null });
    if (tp.observation) opt.extraFlightObservations = [...(opt.extraFlightObservations || []), tp.observation];
  }
  let activities = [];
  if (opt.activityDestination && viator.isConfigured()) {
    const v = await viator.searchActivities({ destination: opt.activityDestination, currency, fetchImpl });
    providerChecks.push({ provider: 'Viator', product: 'activities', status: v.status, note: v.note || null });
    activities = v.activities || [];
    if (v.observation) opt.excursionObservations = [...(opt.excursionObservations || []), v.observation];
  }
  if (opt.hotelSearch && opt.type !== 'cruise' && dates.start && liteapi.isConfigured()) {
    const h = await liteapi.hotelRate({ hotelSearch: opt.hotelSearch, checkin: dates.start, checkout: dates.end, adults: party.adults, children: party.children, currency, fetchImpl });
    providerChecks.push({ provider: 'LiteAPI', product: 'hotels', status: h.status, note: h.note || null });
    if (h.observation && opt.accommodationOptions[0]) {
      opt.accommodationOptions[0].extraObservations = [...(opt.accommodationOptions[0].extraObservations || []), h.observation];
    }
  }

  return {
    option: opt,
    dates,
    images,
    climate,
    flight,
    activities,
    providerChecks,
    destinationMatch,
    advisories: (opt.advisoryKeys || []).map((k) => catalog.ADVISORIES[k]).filter(Boolean),
    documents: catalog.DOCUMENTS[opt.documentsKey] || null,
  };
}

async function research(profile, { fetchImpl = fetch } = {}) {
  const { categories, reasons, candidates, excluded } = selectCandidates(profile);
  const flightBudget = { remaining: MAX_FLIGHT_SEARCHES_PER_PLAN };
  const results = [];
  // Sequential keeps provider load (and cost) predictable; candidates are few.
  for (const c of candidates) {
    results.push(await researchOption(c.option, profile, { flightBudget, fetchImpl, destinationMatch: c.destinationMatch }));
  }
  return {
    categories: categories.map((c) => ({ id: c, label: TYPE_LABEL[c] })),
    reasons,
    results,
    excluded,
    providers: {
      flights: travelpayouts.isConfigured() || flightsAdapter.isConfigured()
        ? `${registry.coverage('flights').filter((l) => !/: OFF$/.test(l)).join('; ')}. Only a live Duffel offer is shown as verified; Aviasales fares are recent advertised fares.`
        : 'Live flight search not connected — flight costs are planning estimates',
      hotels: liteapi.mode() === 'LIVE' ? 'LiteAPI connected (live room rates) plus advertised catalog prices'
        : liteapi.mode() === 'SANDBOX' ? 'LiteAPI connected in sandbox (test) mode only, so no hotel price is live; resort prices are advertised or unverified'
          : 'No hotel price API connected (partner approval needed) — resort prices are advertised or unverified',
      cruises: 'No cruise inventory API connected (agency agreement needed) — fares are advertised or unverified, or a quote you entered',
      activities: viator.isConfigured() ? 'Viator (top-rated tours, advertised "from" prices; book on viator.com)' : 'No activity provider connected — excursions use a planning allowance',
      images: 'Wikimedia Commons (free, attributed)' + (process.env.UNSPLASH_ACCESS_KEY ? ' + Unsplash' : '') + (process.env.PEXELS_API_KEY ? ' + Pexels' : ''),
      weather: 'Open-Meteo historical and marine archives (free)',
    },
  };
}

module.exports = { research, planCategories, selectCandidates, fitDates, searchFlight, withAdminEvidence, addDays, TYPE_LABEL };
