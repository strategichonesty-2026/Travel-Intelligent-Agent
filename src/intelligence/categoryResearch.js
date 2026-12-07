/**
 * Researches ONE category for a normalized trip profile by calling the category's EXISTING service,
 * and returns the result in one common shape so the category pages, the Advisor report and the
 * acceptance tests can all read it. Nothing here scores or prices on its own:
 *
 *   camping            campgroundService + campgroundSeason + dealBoard.campingTotalCost
 *   getaways           getawayService.searchGetaways
 *   mexico/florida/cruise  Advisor planService.buildReport (research planner, cost calculator, ranking)
 *   colorado/niagara/socal/southwest (+ mexico/florida extras)  destinationDiscovery
 *
 * Result shape:
 *   { categoryId, label, summary, items[], costs[], itinerary[], highlights[], followUps[], warnings[],
 *     sources[], advisorReport? }
 * Every item price carries a label: VERIFIED (live provider result), ADVERTISED (published price
 * with a source), ESTIMATED (planning figure) or UNVERIFIED (no trustworthy number). Nothing is
 * filled in when the app has no data; the item says so instead.
 */

const campgroundService = require('../services/campgroundService');
const { campgroundSeasonForTrip, SEASON_STATUS } = require('../domain/campgroundSeason');
const { campingTotalCost } = require('../services/dealBoard');
const { searchGetaways } = require('../services/getawayService');
const { STAY_TYPE, GETAWAY_STAY_SOURCES, buildDeepLink } = require('../data/getawayStaySources');
const { getDestinationsByCategory } = require('../domain/destinationDiscovery');
const { buildReport } = require('../advisor/planService');
const { searchFlight, addDays } = require('../advisor/researchPlanner');
const { PLANNING_ALLOWANCES, OPTIONS } = require('../data/advisorCatalog');
const { partySize } = require('../advisor/tripProfile');
const flightsAdapter = require('../adapters/flights/flightsAdapter');
const ridbAdapter = require('../adapters/recreationGov/ridbAdapter');
const { HIGHLIGHTS } = require('../data/destinationHighlights');
const { getCategory } = require('./categories');
const { getRegion, placeInRegion } = require('./regions');

const PRICE_LABEL = { VERIFIED_LIVE: 'VERIFIED', ADVERTISED: 'ADVERTISED', ESTIMATED: 'ESTIMATED', UNVERIFIED: 'UNVERIFIED', UNAVAILABLE: 'UNVERIFIED' };

const PORT_REGION = { MIA: 'florida', FLL: 'florida', MCO: 'florida', TPA: 'florida', JAX: 'florida', IAH: 'texas', HOU: 'texas' };
const REGION_NAME = { florida: 'Florida', texas: 'Texas' };

const ACTIVITY_LABEL = {
  hiking: 'hiking', scenic_drives: 'scenic drives', mountain_views: 'mountain views', sightseeing: 'sightseeing', desert_scenery: 'desert scenery',
  family_activities: 'family activities', family: 'family time', beach: 'the beach', relaxation: 'relaxing', swimming: 'swimming', fishing: 'fishing',
  snorkeling: 'snorkeling', culture: 'culture', adventure: 'adventure', nightlife: 'nightlife', shopping: 'shopping', spa: 'the spa', diving: 'diving',
};

function people(profile) {
  return Math.max(1, partySize(profile) || profile.travelers?.adults || 0);
}

function tripDays(profile) {
  if (profile.dates?.days) return profile.dates.days;
  if (profile.dates?.nights) return profile.dates.nights + 1;
  return null;
}

function money(n) {
  return n == null ? null : `$${Math.round(n).toLocaleString('en-US')}`;
}

function windowOf(profile) {
  return { start: profile.dates?.earliestDeparture || null, end: profile.dates?.latestReturn || null };
}

function noteService(trace, entry) {
  if (trace) trace.service(entry);
}

/* ---------------- camping ---------------- */

// The traveler's saved camping style (Profile campingPreferences, checked by
// campingQualification.js). Shown as saved preferences, never as a hidden filter (beta test
// 2026-12-07: the report called these "requirements you gave" although the request named none).
const STANDARD_WORDS = {
  waterfrontStatus: 'a waterfront or lake-view site',
  waterfrontAccessOnly: 'a waterfront or lake-view site (lake access only)',
  'individual site water hookup': 'a water hookup',
  'individual site electric hookup': 'an electric hookup',
  'bathhouse flush toilets': 'flush toilets',
  'bathhouse hot/cold water': 'hot and cold running water',
  'bathhouse hot showers': 'hot showers',
  drivingHoursFrom55449: 'a known drive time',
};
const SAVED_STYLE = 'waterfront or lake-view site, water and electric hookups, flush toilets, hot showers';

function standardWords(list) {
  return [...new Set(list.map((k) => (k.startsWith('waterfrontStatus is') ? STANDARD_WORDS.waterfrontAccessOnly : STANDARD_WORDS[k] || k)))];
}

/** One plain sentence on how a campground compares with the saved camping style. */
function savedStyleLine(q) {
  if (!q) return null;
  if (q.verdict === 'QUALIFIED') return 'Meets your saved camping style (Profile), with evidence.';
  const missing = standardWords(q.failedRequirements || []);
  const unknown = standardWords(q.unresolvedRequirements || []);
  const parts = [];
  if (missing.length) parts.push(`does not have ${missing.join(', ')}`);
  if (unknown.length) parts.push(`not confirmed: ${unknown.join(', ')}`);
  return `Your saved camping style (Profile): ${parts.join('; ')}.`;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function campingResearch(profile, { trace }) {
  const favorites = campgroundService.listFavorites();
  const discoveries = campgroundService.listSimilarDiscoveries();
  const regional = campgroundService.listRegionCampgrounds();
  const region = getRegion((profile.preferences?.regions || [])[0]);
  const all = [...favorites, ...discoveries, ...(region ? regional.filter((c) => c.region === region.id) : [])];
  // Nights: only what the traveler said. No silent 2-night default (beta test 2026-12-07).
  const nights = profile.dates?.nights || null;
  const { start, end } = windowOf(profile);
  const monthName = start ? MONTH_NAMES[Number(start.slice(5, 7)) - 1] : null;
  const wantsLake = (profile.preferences?.features || []).some((f) => f === 'near_lake' || f === 'waterfront');
  const nightly = profile.nightlyBudget?.amount ?? null;
  const stateWanted = (profile.preferences?.destinations || []).find((d) => ['minnesota', 'wisconsin'].includes(d));
  const stateCode = stateWanted === 'minnesota' ? /\b(MN|Minnesota)\b/ : stateWanted === 'wisconsin' ? /\b(WI|Wisconsin)\b/ : null;
  const stateName = stateWanted === 'minnesota' ? 'Minnesota' : 'Wisconsin';
  const vehicle = { mpg: 22, fuelPricePerGallon: 3.5 };

  const items = all.map((c) => {
    const lakeEvidence = /lake|river|waterfront/i.test(`${c.resolvedName} ${c.location} ${c.verification?.notes || ''}`) || ['DIRECT_WATERFRONT', 'LAKE_VIEW'].includes(c.waterfrontStatus);
    const season = start ? campgroundSeasonForTrip(c.id, start, end || start) : { status: SEASON_STATUS.UNKNOWN, reason: 'No travel month given.' };
    const rate = c.nightlyRate?.amount ?? null;
    const inState = stateCode ? stateCode.test(c.location || '') : null;
    const where = region ? placeInRegion(region, { name: c.resolvedName, location: c.location }) : null;
    const total = nights ? campingTotalCost(c, nights, vehicle) : { amount: null };
    const limitations = [];
    if (region && where === 'out') limitations.push(`Not on ${region.shortLabel} (${c.location}).`);
    else if (region && where === 'nearby') limitations.push(`Near ${region.shortLabel}, but not on it (${c.location}).`);
    else if (stateCode && !inState) limitations.push(`Not in ${stateName} (${c.location}).`);
    if (rate == null) limitations.push('No researched nightly rate yet, so the cost cannot be checked.');
    else if (nightly != null && rate > nightly) limitations.push(`$${rate} per night is over your $${nightly} per night limit.`);
    if (wantsLake && !lakeEvidence) limitations.push('No evidence this campground is near a lake.');
    if (wantsLake && lakeEvidence && !['DIRECT_WATERFRONT', 'LAKE_VIEW'].includes(c.waterfrontStatus)) limitations.push('Near water, but a waterfront site is not confirmed at the individual-site level.');
    if (season.status === SEASON_STATUS.CLOSED) limitations.push('Closed for the season on these dates.');
    else if (season.status === SEASON_STATUS.UNKNOWN) limitations.push(season.reason || 'Season of operation not confirmed for these dates.');
    const matches = {
      region: region ? where === 'in' : null,
      state: inState,
      nightlyBudget: rate == null || nightly == null ? null : rate <= nightly,
      lake: wantsLake ? lakeEvidence : null,
      open: season.status === SEASON_STATUS.OPEN ? true : season.status === SEASON_STATUS.CLOSED ? false : null,
    };
    // Best match: everything the traveler asked is confirmed. Alternative: nothing they asked is
    // ruled out, but something is not confirmed (or it is just outside the named region).
    // Not a match: something they asked is ruled out.
    const ruledOut = Object.entries(matches).some(([k, v]) => v === false && !(k === 'region' && where === 'nearby'));
    // A missing rate only matters when the traveler set a nightly budget.
    const blocking = limitations.filter((l) => nightly != null || !/^No researched nightly rate/.test(l));
    const group = ruledOut ? 'not_match' : (Object.values(matches).every((v) => v === true || v === null) && blocking.length === 0 ? 'best' : 'alternative');
    const score = [matches.region, matches.state, matches.nightlyBudget, matches.lake, matches.open].reduce((sum, v) => sum + (v === true ? 2 : v === null ? 1 : 0), 0);
    const openLine = season.status === SEASON_STATUS.OPEN
      ? `Open in ${monthName || 'your month'} per its published season. That does not mean a site is free: check availability on the booking page.`
      : null;
    return {
      id: c.id,
      name: c.resolvedName,
      kind: 'campground',
      location: c.location,
      group,
      why: [
        typeof c.drivingHoursFrom55449 === 'number' ? `About ${c.drivingHoursFrom55449} hours' drive from your home (55449), estimated.` : 'Drive time not recorded.',
        openLine,
        savedStyleLine(c.qualification),
      ].filter(Boolean),
      price: rate == null
        ? { amount: null, basis: 'per night', label: 'UNVERIFIED', note: 'No researched nightly rate yet.' }
        : { amount: rate, basis: `per ${c.nightlyRate.unit || 'night'}`, label: 'ADVERTISED', note: 'Published rate, not live availability. Confirm the price and a free site on the booking page.' },
      tripCost: total.amount == null ? null : { amount: total.amount, label: total.label, note: `${nights} nights plus estimated fuel for the round trip from home.` },
      links: [c.officialReservationUrl && { label: 'Reservations (official)', url: c.officialReservationUrl }, c.officialWebsiteUrl && c.officialWebsiteUrl !== c.officialReservationUrl && { label: 'Official website', url: c.officialWebsiteUrl }].filter(Boolean),
      checkedAt: c.verification?.verifiedAt || null,
      sources: (c.verification?.sources || []).filter((src) => /^https?:/i.test(src)),
      limitations,
      matches,
      savedStyle: c.qualification?.verdict || null,
      score,
    };
  });
  const GROUP_ORDER = { best: 0, alternative: 1, not_match: 2 };
  items.sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || b.score - a.score || (a.price.amount ?? 1e9) - (b.price.amount ?? 1e9));

  noteService(trace, { name: 'campgroundService', kind: 'existing service', mode: 'STORED_RESEARCH', detail: `${favorites.length} researched favorites and ${discoveries.length} similar discoveries${region ? `, plus ${regional.filter((c) => c.region === region.id).length} researched ${region.label} campgrounds` : ''} (researched data stored in the app).` });
  noteService(trace, { name: 'campgroundSeason', kind: 'existing service', mode: 'STORED_RESEARCH', detail: start ? `Season checked for ${start} to ${end || start}.` : 'No dates, so seasons could not be checked.' });

  const best = items.filter((i) => i.group === 'best');
  const alternatives = items.filter((i) => i.group === 'alternative');
  const notMatches = items.filter((i) => i.group === 'not_match');
  const styleCount = [...best, ...alternatives].filter((i) => i.savedStyle === 'QUALIFIED').length;
  const asked = [region ? `on ${region.shortLabel}` : stateCode ? `in ${stateName}` : null, monthName ? `open in ${monthName}` : null, nightly != null ? `under $${nightly} a night` : null, wantsLake ? 'near a lake' : null].filter(Boolean);
  const askedText = asked.length ? ` (${asked.join(', ')})` : '';
  const summary = [
    best.length
      ? `${best.length} researched campground${best.length === 1 ? '' : 's'} match${best.length === 1 ? 'es' : ''} everything you asked${askedText}.`
      : `No researched campground is confirmed to match everything you asked${askedText}.`,
    alternatives.length ? `${alternatives.length} more ${alternatives.length === 1 ? 'is a possible alternative' : 'are possible alternatives'}: nothing rules ${alternatives.length === 1 ? 'it' : 'them'} out, but something is not confirmed.` : null,
    notMatches.length ? `${notMatches.length} other researched campground${notMatches.length === 1 ? ' is' : 's are'} not a match${region ? ` (not on ${region.shortLabel})` : ''}.` : null,
    `${styleCount} of the matches and alternatives also meet your saved camping style (${SAVED_STYLE}); that is shown on each card and does not remove any result.`,
    'Open season and published rates are not live availability: no campground here is checked for a free site.',
  ].filter(Boolean).join(' ');

  const followUps = [];
  if (profile.dates?.weekend && !profile.dates?.earliestDeparture) followUps.push('Which weekend would you like?');
  else if (profile.dates?.weekend && profile.dates?.flexible) followUps.push(`Which weekend in ${profile.dates.month} would you like? Campsites book by exact date.`);
  if (!nights) followUps.push('How many nights would you like to camp? Then I can show a trip total.');
  return {
    items: [...best, ...alternatives],
    groups: { best: best.length, alternative: alternatives.length, notMatch: notMatches.length, savedStyle: styleCount },
    notMatches: notMatches.map((i) => ({ id: i.id, name: i.name, location: i.location, reason: i.limitations[0] || 'Does not match the request.' })),
    summary,
    followUps,
    costs: [],
  };
}

/* ---------------- getaways ---------------- */

const STAY_MAP = { cabin: STAY_TYPE.VACATION_RENTAL, vacation_rental: STAY_TYPE.VACATION_RENTAL, campground: STAY_TYPE.CAMPSITE, rv: STAY_TYPE.RV_RENTAL, farm_stay: STAY_TYPE.FARM_STAY };

async function getawaysResearch(profile, { trace, homeProfile }) {
  const stayTypes = [...new Set((profile.preferences?.stayTypes || []).map((s) => STAY_MAP[s]).filter(Boolean))];
  const near = profile.origin?.city || homeProfile?.homeZip || 'home';
  const featureWords = (profile.preferences?.features || []).filter((f) => ['quiet', 'waterfront'].includes(f));
  const stayWord = (profile.preferences?.stayTypes || []).includes('cabin') ? 'cabin' : '';
  const when = profile.dates?.month ? `${profile.dates.month} ${profile.dates.year}` : '';
  const locationQuery = [featureWords.join(' '), stayWord, `near ${near}`, when].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const exactStart = profile.dates?.flexible === false ? profile.dates.earliestDeparture : undefined;
  const maxDriveHours = profile.constraints?.maxDriveMinutes ? profile.constraints.maxDriveMinutes / 60 : undefined;

  const result = await searchGetaways({
    stayTypes: stayTypes.length ? stayTypes : undefined,
    locationQuery,
    startDate: exactStart,
    endDate: exactStart ? profile.dates.latestReturn : undefined,
    maxDriveHours,
  });
  noteService(trace, { name: 'getawayService', kind: 'existing service', mode: 'LINKS_ONLY', detail: `Built ${result.candidates.length} search links for "${locationQuery}". None of these sites offers a live price or availability search this app can call.` });
  noteService(trace, { name: 'Recreation.gov (RIDB)', kind: 'provider adapter', mode: ridbAdapter.isConfigured() ? 'LIVE' : 'NOT_CONFIGURED', detail: ridbAdapter.isConfigured() ? 'Searched federal campgrounds.' : 'No RIDB key set, so no federal campground data.' });

  const nightly = profile.nightlyBudget?.amount;
  const drive = profile.constraints?.maxDriveMinutes;
  const items = result.candidates.map((c) => ({
    id: `${c.sourceId}-${c.stayType}`,
    name: c.name ? `${c.name} (${c.sourceName})` : `${c.sourceName}: ${c.stayType === STAY_TYPE.VACATION_RENTAL ? 'cabins and lake homes' : c.stayType.toLowerCase().replace(/_/g, ' ')} search`,
    kind: c.stayType,
    why: [`Searches ${c.sourceName} for: ${locationQuery}.`],
    price: { amount: null, basis: 'per night', label: 'UNVERIFIED', note: `${c.sourceName} has no live price feed this app can read.` },
    links: [{ label: c.deepLink?.includes('recreation.gov') ? 'Recreation.gov page' : `Search ${c.sourceName}`, url: c.deepLink }],
    checkedAt: null,
    sources: [],
    limitations: [
      'This is a search link, not a confirmed listing.',
      drive ? `Drive time is not verified; check that the place is within ${drive} minutes of ${near}.` : null,
      nightly ? `Price is not verified; check it is under $${nightly} per night.` : null,
      featureWords.length ? `"${featureWords.join('" and "')}" is a search word, not a checked fact.` : null,
    ].filter(Boolean),
    matches: { stayType: true, driveTime: drive ? null : undefined, nightlyBudget: nightly ? null : undefined },
    bookingStatus: c.bookingStatus,
  }));
  return {
    items,
    summary: `${items.length} search links for ${locationQuery}. No source gives live prices or exact drive times, so each one says what you still need to check.`,
    followUps: profile.dates?.flexible !== false && profile.dates?.month ? [`Which dates in ${profile.dates.month} would you like? Rentals price by exact night.`] : [],
    costs: [],
    queryUsed: locationQuery,
  };
}

/* ---------------- curated destination categories ---------------- */

const WINTER_MONTHS = [11, 12, 1, 2, 3, 4];

/** Highlights open in the travel month: a place that "closes ... in winter" is left out of winter trips. */
function seasonalHighlights(destId, profile) {
  const all = HIGHLIGHTS[destId] || [];
  const m = profile.dates?.earliestDeparture ? Number(profile.dates.earliestDeparture.slice(5, 7)) : null;
  if (!m || !WINTER_MONTHS.includes(m)) return all.filter((h) => h.season !== 'winter');
  return all.filter((h) => !/clos(es|ed)[^.]*winter/i.test(h.note || ''));
}

function outlineItinerary(dest, profile) {
  const days = tripDays(profile);
  if (!days) return [];
  const acts = (profile.preferences?.activities || []).filter((a) => ACTIVITY_LABEL[a]);
  const highlights = seasonalHighlights(dest.id, profile);
  const out = [{ day: 1, title: `Travel to ${dest.name}`, detail: 'Arrive, check in and settle.' }];
  for (let d = 2; d < days; d += 1) {
    const act = acts.length ? ACTIVITY_LABEL[acts[(d - 2) % acts.length]] : 'exploring';
    const h = highlights.length ? highlights[(d - 2) % highlights.length] : null;
    out.push({ day: d, title: h ? `${h.name}` : `A day of ${act}`, detail: h ? `${h.note} Good for ${act}.` : `Time for ${act}.` });
  }
  if (days > 1) out.push({ day: days, title: 'Travel home', detail: 'Check out and head home.' });
  return out.map((x) => ({ ...x, label: 'Suggested outline (not booked; opening times not checked)' }));
}

const MONTH_WORDS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Plain words for the seasonal fit score (was an internal code such as WARM_ESCAPE). */
function seasonWords(score, date) {
  const month = MONTH_WORDS[Number(String(date).slice(5, 7)) - 1];
  if (score >= 70) return `${month} is a good season here (season score ${score} of 100).`;
  if (score >= 40) return `${month} is a fair season here (season score ${score} of 100).`;
  return `Season score for ${month}: ${score} of 100. The app's season model favours warm places in the Minnesota winter, so check winter conditions and what is open.`;
}

/** The traveler's budget against what is known so far. Never fills in a missing price. */
function budgetSentence(budget, scope, item) {
  const known = item.tripCost?.amount || 0;
  const missing = (item.costLines || []).filter((l) => l.amount == null).map((l) => (/^Flights/.test(l.item) ? 'flights' : /^Places to stay: (.*?)(\s*\(.*\))?$/.test(l.item) ? l.item.replace(/^Places to stay: (.*?)(\s*\(.*\))?$/, '$1') : l.item.replace(/\s*\(.*\)$/, '').toLowerCase()));
  const whose = scope === 'per_person' ? ' per person' : ' total';
  if (!missing.length) return ` Your budget: ${money(budget)}${whose}. Estimated trip: ${money(known)}.`;
  return ` Your budget: ${money(budget)}${whose}. Known so far: ${money(known)} (estimated). Not priced yet: ${missing.join(' and ')}. That leaves about ${money(Math.max(0, budget - known))} for them, once real prices are found.`;
}

async function destinationResearch(categoryId, profile, { trace, today }) {
  const hasDate = Boolean(profile.dates?.earliestDeparture);
  const date = profile.dates?.earliestDeparture || today.toISOString().slice(0, 10);
  const dests = getDestinationsByCategory(categoryId, date);
  noteService(trace, { name: 'destinationDiscovery', kind: 'existing service', mode: 'STORED_RESEARCH', detail: `${dests.length} curated destinations in ${getCategory(categoryId).label}, seasonal fit for ${date}.` });
  const wanted = new Set(profile.preferences?.destinations || []);
  const acts = (profile.preferences?.activities || []).filter((a) => ACTIVITY_LABEL[a]);
  const n = people(profile);
  const days = tripDays(profile);
  const nights = profile.dates?.nights || (days ? days - 1 : null);
  const flightsOn = flightsAdapter.isConfigured();
  const exact = profile.dates?.flexible === false;
  const items = [];
  for (const d of dests) {
    const named = [...wanted].some((w) => d.name.toLowerCase().includes(w.replace(/_/g, ' ')) || (w === 'niagara' && d.id.includes('niagara')) || (w === 'colorado' && d.category === 'colorado') || (w === 'arizona' && /arizona/i.test(d.name)) || (w === 'florida' && d.category === 'florida') || (w === 'san_diego' && /san diego/i.test(d.name)));
    const highlights = seasonalHighlights(d.id, profile);
    const lines = [];
    let flight = null;
    if (d.airportCode && profile.origin?.airport && exact && flightsOn) {
      flight = await searchFlight({ origin: profile.origin.airport, destination: d.airportCode, departDate: profile.dates.earliestDeparture, returnDate: addDays(profile.dates.earliestDeparture, nights || 3), adults: n });
      noteService(trace, { name: 'Duffel flights', kind: 'provider adapter', mode: flight.status === 'LIVE' ? 'LIVE' : 'ERROR', detail: flight.note || `Live offer ${profile.origin.airport} to ${d.airportCode}.` });
    }
    lines.push(flight?.observation
      ? { item: `Flights ${profile.origin.airport} ⇄ ${d.airportCode} for ${n}`, amount: flight.observation.amount, label: 'VERIFIED', note: flight.observation.note, source: flight.observation.provider }
      : { item: d.airportCode ? `Flights ${profile.origin?.airport || 'home'} ⇄ ${d.airportCode} for ${n}` : 'Getting there', amount: null, label: 'UNVERIFIED', note: !d.airportCode ? 'No single airport for this region; no travel cost found.' : !flightsOn ? 'Live flight search is not connected, so there is no flight price.' : !exact ? 'Exact dates are needed for a live flight price.' : 'No live flight price found.' });
    const range = profile.dates?.nightsRange;
    const stayWord = (profile.preferences?.stayTypes || []).some((t) => ['hotel', 'resort'].includes(t)) ? 'Places to stay: hotel or resort' : 'Places to stay';
    lines.push({ item: `${stayWord}${range ? ` (${range.min} to ${range.max} nights)` : nights ? ` (${nights} nights)` : ''}`, amount: null, label: 'UNVERIFIED', note: 'No hotel or rental price source is connected for this region. Use the search links.' });
    if (days) {
      const a = PLANNING_ALLOWANCES.spending_per_person_per_day.amount;
      lines.push({ item: `Food and spending money (${n} × ${days} days × $${a})`, amount: a * n * days, label: 'ESTIMATED', note: PLANNING_ALLOWANCES.spending_per_person_per_day.note });
    }
    const known = lines.reduce((s, l) => s + (l.amount || 0), 0);
    const missing = lines.filter((l) => l.amount == null).map((l) => l.item);
    const matchedTags = d.tags.filter((t) => acts.some((a) => t.includes(a.replace('_drives', '-drive').replace('desert_scenery', 'desert').replace('_', '-'))));
    items.push({
      id: d.destinationId || d.id,
      name: d.name,
      kind: 'destination',
      location: d.region,
      why: [named ? 'You named this place.' : null, matchedTags.length ? `Matches what you like: ${matchedTags.join(', ')}.` : null, hasDate ? seasonWords(d.seasonalFitScore, date) : 'No travel month given, so the season was not judged.', (HIGHLIGHTS[d.id] || []).length > highlights.length ? 'Places that close in winter are left out of the outline.' : null].filter(Boolean),
      seasonalFitScore: d.seasonalFitScore,
      price: { amount: null, basis: 'trip', label: 'UNVERIFIED', note: missing.length ? `No full price: ${missing.join(' and ')} have no trustworthy price.` : 'All parts priced.' },
      tripCost: { amount: known || null, label: missing.length ? 'ESTIMATED' : 'ESTIMATED', totalLabel: missing.length ? 'at least' : 'about', note: missing.length ? `Known parts only. Missing: ${missing.join(', ')}.` : 'Estimated.' },
      costLines: lines,
      highlights,
      itinerary: outlineItinerary(d, profile),
      links: [
        ...highlights.filter((h) => h.url).map((h) => ({ label: `${h.name} (official)`, url: h.url })),
        { label: `Search places to stay in ${d.name} (Vrbo)`, url: buildDeepLink(GETAWAY_STAY_SOURCES.find((s) => s.id === 'vrbo'), { locationQuery: d.name }) },
        { label: `Search hotels in ${d.name}`, url: `https://www.google.com/search?q=${encodeURIComponent(`hotels in ${d.name}`)}` },
      ],
      checkedAt: highlights[0]?.researchedAt || null,
      sources: highlights.filter((h) => h.url).map((h) => h.url),
      limitations: ['Curated destination; not live inventory.', ...missing.length ? [`No price for: ${missing.join(', ')}.`] : []],
      matches: { named },
      score: (named ? 100 : 0) + (d.seasonalFitScore || 0) + matchedTags.length * 5,
    });
  }
  items.sort((a, b) => b.score - a.score);
  const followUps = [];
  // Beta test 2026-12-07: a "mountain getaway" with no place named is a discovery question.
  if (profile.preferences?.mountainDiscovery) followUps.push(`Do you have a mountain place in mind, or would you like me to suggest some? ${getCategory(categoryId).label} is shown as a starting point.`);
  if (!profile.dates?.month && !profile.dates?.earliestDeparture) followUps.push('When would you like to go? Prices and seasons depend on the dates.');
  else if (profile.dates?.flexible !== false && profile.dates?.month) followUps.push(`Which dates in ${profile.dates.month} work for you? Live flight and hotel prices are only quoted for exact dates.`);
  if (!days) followUps.push('How many days would you like?');
  const top = items[0];
  const budget = profile.budget?.amount;
  const budgetLine = top && budget != null ? budgetSentence(budget, profile.budget.scope, top) : '';
  return {
    items,
    summary: top ? `${top.name} is the closest match to what you asked for${top.highlights.length ? `, with ${top.highlights.length} researched place(s) to see` : ''}. Lodging and flight prices are not available from a live source, so the cost below lists only what can be estimated.${budgetLine}` : 'No curated destinations in this category yet.',
    itinerary: top ? top.itinerary : [],
    highlights: top ? top.highlights : [],
    costs: top ? top.costLines : [],
    followUps,
  };
}

/* ---------------- Advisor-backed categories (mexico, florida, cruise) ---------------- */

const ADVISOR_FOCUS = {
  mexico: { vacationTypes: ['all_inclusive_resort'], destinations: ['cancun'] },
  florida: { vacationTypes: ['beach_hotel'], destinations: ['florida'] },
  cruise: { vacationTypes: ['cruise'], destinations: ['caribbean'] },
};

function focusedProfile(profile, categoryId) {
  const copy = JSON.parse(JSON.stringify(profile));
  const focus = ADVISOR_FOCUS[categoryId];
  copy.preferences.vacationTypes = focus.vacationTypes;
  // Keep a destination the traveler named inside this category; otherwise use the category's own.
  const named = (copy.preferences.destinations || []).filter((d) => (categoryId === 'mexico' ? ['cancun', 'riviera_maya', 'mexico', 'puerto_vallarta', 'cozumel'] : categoryId === 'florida' ? ['florida'] : ['caribbean', 'bahamas', 'jamaica', 'cozumel']).includes(d));
  copy.preferences.destinations = named.length ? named : focus.destinations;
  copy.preferences.weather = null; // don't let the planner add other warm categories
  return copy;
}

function advisorItem(o, profile, categoryId) {
  const limitations = [...(o.limitations || [])];
  const matches = {};
  if (o.dates?.dateFit === false && o.dates.note) limitations.push(o.dates.note);
  if (categoryId === 'cruise') {
    const range = profile.dates?.nightsRange;
    const nights = o.cost?.nights ?? o.dates?.nights;
    if (range) {
      matches.nights = nights >= range.min && nights <= range.max;
      if (!matches.nights) limitations.push(`${nights} nights, outside the ${range.min} to ${range.max} nights you asked for.`);
    }
    if (profile.departureRegion) {
      const source = OPTIONS.find((x) => x.id === o.id);
      const port = PORT_REGION[source?.flightRoute] || PORT_REGION[source?.arrivalAirport] || null;
      matches.departure = port === profile.departureRegion;
      if (!matches.departure) limitations.push(`Departs from ${REGION_NAME[port] || 'another region'}, not ${REGION_NAME[profile.departureRegion] || profile.departureRegion}.`);
    }
  }
  const missing = (o.cost?.missing || []).map((m) => m.label);
  if (missing.length) limitations.push(`Not priced yet: ${missing.join(', ')}.`);
  return {
    id: o.id,
    name: o.name,
    kind: o.type,
    rank: o.rank,
    why: (o.highlights || []).slice(0, 3),
    price: { amount: o.cost?.total ?? null, basis: `total for ${people(profile)}`, label: PRICE_LABEL[o.cost?.status] || 'UNVERIFIED', totalLabel: o.cost?.totalLabel, note: `${o.cost?.accommodationLabel || ''}${o.cost?.nights ? `, ${o.cost.nights} nights` : ''}`.replace(/^, /, '') },
    costLines: (o.cost?.lines || []).map((l) => ({ item: l.label, amount: l.total, label: PRICE_LABEL[l.status] || 'UNVERIFIED', note: l.note || l.evidence?.note || null, source: l.evidence?.sourceUrl || l.evidence?.provider || null, checkedAt: l.evidence?.observedAt || null })),
    accommodation: (o.accommodation || []).map((a) => ({ label: a.label, total: a.cost?.total ?? null, label2: PRICE_LABEL[a.cost?.status] || 'UNVERIFIED' })),
    links: (o.bookingLinks || []).map((b) => ({ label: b.label, url: b.url })),
    checkedAt: (o.cost?.lines || []).map((l) => l.evidence?.observedAt).filter(Boolean).sort().pop() || null,
    sources: [...new Set((o.cost?.lines || []).map((l) => l.evidence?.sourceUrl).filter(Boolean))],
    limitations,
    matches,
    dates: o.dates,
    flight: o.flight,
  };
}

async function advisorResearch(categoryId, profile, { trace, fetchImpl }) {
  const focused = focusedProfile(profile, categoryId);
  const { report } = await buildReport(focused, { fetchImpl });
  noteService(trace, { name: 'Advisor research planner', kind: 'existing service', mode: 'STORED_RESEARCH', detail: `Researched ${report.options.length} option(s) from the Advisor catalog (sourced prices, researched ${report.options[0]?.cost?.computedAt?.slice(0, 10) || 'n/a'}).` });
  const items = report.options.map((o) => advisorItem(o, focused, categoryId));
  if (categoryId === 'cruise') {
    items.sort((a, b) => Object.values(b.matches).filter(Boolean).length - Object.values(a.matches).filter(Boolean).length || (a.rank - b.rank));
  }
  const full = items.filter((i) => Object.values(i.matches).every(Boolean));
  const followUps = [];
  if (!profile.dates?.month && !profile.dates?.earliestDeparture) followUps.push('When would you like to go? Fares and room prices depend on the dates.');
  if (!profile.origin) followUps.push('Which airport will you fly from?');
  let summary = report.recommendation?.headline || report.recommendation?.summary || `${items.length} researched option(s).`;
  if (categoryId === 'cruise' && items.length && !full.length) {
    summary = 'No researched cruise meets every requirement. The closest are listed with what does not match; use the cruise line links to search more sailings.';
  }
  return { items, summary, followUps, costs: items[0]?.costLines || [], advisorReport: report };
}

/* ---------------- entry ---------------- */

async function researchCategory(categoryId, profile, ctx = {}) {
  const category = getCategory(categoryId);
  if (!category) throw new Error(`Unknown category ${categoryId}`);
  const options = { trace: ctx.trace, today: ctx.today || new Date(), fetchImpl: ctx.fetchImpl || fetch, homeProfile: ctx.homeProfile };
  let out;
  if (categoryId === 'camping') out = campingResearch(profile, options);
  else if (categoryId === 'getaways') out = await getawaysResearch(profile, options);
  else if (ADVISOR_FOCUS[categoryId]) {
    out = await advisorResearch(categoryId, profile, options);
    if (categoryId !== 'cruise') {
      const extra = await destinationResearch(categoryId, profile, options);
      out.otherPlaces = extra.items;
      out.highlights = extra.highlights;
      if (!out.itinerary?.length) out.itinerary = [];
    }
  } else out = await destinationResearch(categoryId, profile, options);

  const sources = [];
  for (const it of [...out.items, ...(out.otherPlaces || [])]) {
    for (const s of it.sources || []) sources.push({ label: it.name, url: s, checkedAt: it.checkedAt || null });
  }
  return {
    categoryId,
    label: category.label,
    service: category.service,
    summary: out.summary,
    items: out.items,
    otherPlaces: out.otherPlaces || [],
    costs: out.costs || [],
    itinerary: out.itinerary || [],
    highlights: out.highlights || [],
    followUps: out.followUps || [],
    warnings: out.warnings || [],
    sources,
    queryUsed: out.queryUsed || null,
    groups: out.groups || null,
    notMatches: out.notMatches || [],
    advisorReport: out.advisorReport || null,
    researchedAt: new Date().toISOString(),
  };
}

module.exports = { researchCategory, focusedProfile, outlineItinerary, ADVISOR_FOCUS, PRICE_LABEL, money };
