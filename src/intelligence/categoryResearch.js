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

function campingResearch(profile, { trace }) {
  const favorites = campgroundService.listFavorites();
  const discoveries = campgroundService.listSimilarDiscoveries();
  const all = [...favorites, ...discoveries];
  const nights = profile.dates?.nights || 2;
  const { start, end } = windowOf(profile);
  const wantsLake = (profile.preferences?.features || []).some((f) => f === 'near_lake' || f === 'waterfront');
  const nightly = profile.nightlyBudget?.amount ?? null;
  const stateWanted = (profile.preferences?.destinations || []).find((d) => ['minnesota', 'wisconsin'].includes(d));
  const stateCode = stateWanted === 'minnesota' ? /\b(MN|Minnesota)\b/ : stateWanted === 'wisconsin' ? /\b(WI|Wisconsin)\b/ : null;
  const vehicle = { mpg: 22, fuelPricePerGallon: 3.5 };

  const items = all.map((c) => {
    const lakeEvidence = /lake|river|waterfront/i.test(`${c.resolvedName} ${c.location} ${c.verification?.notes || ''}`) || ['DIRECT_WATERFRONT', 'LAKE_VIEW'].includes(c.waterfrontStatus);
    const season = start ? campgroundSeasonForTrip(c.id, start, end || start) : { status: SEASON_STATUS.UNKNOWN, reason: 'No travel month given.' };
    const rate = c.nightlyRate?.amount ?? null;
    const inState = stateCode ? stateCode.test(c.location || '') : null;
    const total = campingTotalCost(c, nights, vehicle);
    const limitations = [];
    if (stateCode && !inState) limitations.push(`Not in ${stateWanted === 'minnesota' ? 'Minnesota' : 'Wisconsin'} (${c.location}).`);
    if (rate == null) limitations.push('No researched nightly rate, so the budget cannot be checked.');
    else if (nightly != null && rate > nightly) limitations.push(`$${rate} per night is over your $${nightly} per night limit.`);
    if (wantsLake && !lakeEvidence) limitations.push('No evidence this campground is near a lake.');
    if (wantsLake && lakeEvidence && !['DIRECT_WATERFRONT', 'LAKE_VIEW'].includes(c.waterfrontStatus)) limitations.push('Near water, but a waterfront site is not confirmed at the individual-site level.');
    if (season.status === SEASON_STATUS.CLOSED) limitations.push('Closed for the season on these dates.');
    else if (season.status === SEASON_STATUS.UNKNOWN) limitations.push(season.reason || 'Season of operation not confirmed for these dates.');
    const matches = {
      state: inState,
      nightlyBudget: rate == null || nightly == null ? null : rate <= nightly,
      lake: wantsLake ? lakeEvidence : null,
      open: season.status === SEASON_STATUS.OPEN ? true : season.status === SEASON_STATUS.CLOSED ? false : null,
    };
    const score = [matches.state, matches.nightlyBudget, matches.lake, matches.open].reduce((s, v) => s + (v === true ? 2 : v === null ? 1 : 0), 0);
    return {
      id: c.id,
      name: c.resolvedName,
      kind: 'campground',
      location: c.location,
      why: [
        typeof c.drivingHoursFrom55449 === 'number' ? `About ${c.drivingHoursFrom55449} hours' drive from home (55449).` : 'Drive time not recorded.',
        `Qualification: ${c.qualification?.verdict || 'not checked'}.`,
        season.status === SEASON_STATUS.OPEN ? 'Open for the whole trip per its recorded season.' : null,
      ].filter(Boolean),
      price: rate == null
        ? { amount: null, basis: 'per night', label: 'UNVERIFIED', note: 'No researched nightly rate.' }
        : { amount: rate, basis: `per ${c.nightlyRate.unit || 'night'}`, label: 'ADVERTISED', note: 'Researched published rate; confirm on the booking page.' },
      tripCost: total.amount == null ? null : { amount: total.amount, label: total.label, note: `${nights} nights plus estimated fuel for the round trip.` },
      links: [c.officialReservationUrl && { label: 'Reservations (official)', url: c.officialReservationUrl }, c.officialWebsiteUrl && { label: 'Official website', url: c.officialWebsiteUrl }].filter(Boolean),
      checkedAt: c.verification?.verifiedAt || null,
      sources: (c.verification?.sources || []).filter((s) => /^https?:/i.test(s)),
      limitations,
      matches,
      score,
    };
  }).sort((a, b) => b.score - a.score || (a.price.amount ?? 1e9) - (b.price.amount ?? 1e9));

  noteService(trace, { name: 'campgroundService', kind: 'existing service', mode: 'STORED_RESEARCH', detail: `${favorites.length} researched favorites and ${discoveries.length} similar discoveries (researched data stored in the app).` });
  noteService(trace, { name: 'campgroundSeason', kind: 'existing service', mode: 'STORED_RESEARCH', detail: start ? `Season checked for ${start} to ${end || start}.` : 'No dates, so seasons could not be checked.' });

  const fullMatches = items.filter((i) => Object.values(i.matches).every((v) => v !== false) && i.limitations.length === 0);
  const followUps = [];
  if (profile.dates?.weekend && !profile.dates?.earliestDeparture) followUps.push('Which weekend would you like?');
  else if (profile.dates?.weekend && profile.dates?.flexible) followUps.push(`Which weekend in ${profile.dates.month} would you like? Campsites book by exact date.`);
  return {
    items,
    summary: fullMatches.length
      ? `${fullMatches.length} researched campground(s) meet every requirement you gave.`
      : 'No researched campground is confirmed to meet every requirement you gave. The closest ones are listed first, each with what is not confirmed.',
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

function outlineItinerary(dest, profile) {
  const days = tripDays(profile);
  if (!days) return [];
  const acts = (profile.preferences?.activities || []).filter((a) => ACTIVITY_LABEL[a]);
  const highlights = HIGHLIGHTS[dest.id] || [];
  const out = [{ day: 1, title: `Travel to ${dest.name}`, detail: 'Arrive, check in and settle.' }];
  for (let d = 2; d < days; d += 1) {
    const act = acts.length ? ACTIVITY_LABEL[acts[(d - 2) % acts.length]] : 'exploring';
    const h = highlights.length ? highlights[(d - 2) % highlights.length] : null;
    out.push({ day: d, title: h ? `${h.name}` : `A day of ${act}`, detail: h ? `${h.note} Good for ${act}.` : `Time for ${act}.` });
  }
  if (days > 1) out.push({ day: days, title: 'Travel home', detail: 'Check out and head home.' });
  return out.map((x) => ({ ...x, label: 'Suggested outline (not booked; opening times not checked)' }));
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
    const highlights = HIGHLIGHTS[d.id] || [];
    const lines = [];
    let flight = null;
    if (d.airportCode && profile.origin?.airport && exact && flightsOn) {
      flight = await searchFlight({ origin: profile.origin.airport, destination: d.airportCode, departDate: profile.dates.earliestDeparture, returnDate: addDays(profile.dates.earliestDeparture, nights || 3), adults: n });
      noteService(trace, { name: 'Duffel flights', kind: 'provider adapter', mode: flight.status === 'LIVE' ? 'LIVE' : 'ERROR', detail: flight.note || `Live offer ${profile.origin.airport} to ${d.airportCode}.` });
    }
    lines.push(flight?.observation
      ? { item: `Flights ${profile.origin.airport} ⇄ ${d.airportCode} for ${n}`, amount: flight.observation.amount, label: 'VERIFIED', note: flight.observation.note, source: flight.observation.provider }
      : { item: d.airportCode ? `Flights ${profile.origin?.airport || 'home'} ⇄ ${d.airportCode} for ${n}` : 'Getting there', amount: null, label: 'UNVERIFIED', note: !d.airportCode ? 'No single airport for this region; no travel cost found.' : !flightsOn ? 'Live flight search is not connected, so there is no flight price.' : !exact ? 'Exact dates are needed for a live flight price.' : 'No live flight price found.' });
    lines.push({ item: `Places to stay${nights ? ` (${nights} nights)` : ''}`, amount: null, label: 'UNVERIFIED', note: 'No hotel or rental price source is connected for this region. Use the search links.' });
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
      why: [named ? 'You named this place.' : null, matchedTags.length ? `Matches what you like: ${matchedTags.join(', ')}.` : null, hasDate ? `Season for ${date}: ${d.seasonalFitReason}` : 'No travel month given, so the season was not judged.'].filter(Boolean),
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
  if (!profile.dates?.month && !profile.dates?.earliestDeparture) followUps.push('When would you like to go? Prices and seasons depend on the dates.');
  if (!days) followUps.push('How many days would you like?');
  const top = items[0];
  return {
    items,
    summary: top ? `${top.name} is the closest match to what you asked for${top.highlights.length ? `, with ${top.highlights.length} researched place(s) to see` : ''}. Lodging and flight prices are not available from a live source, so the cost below lists only what can be estimated.` : 'No curated destinations in this category yet.',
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
    advisorReport: out.advisorReport || null,
    researchedAt: new Date().toISOString(),
  };
}

module.exports = { researchCategory, focusedProfile, outlineItinerary, ADVISOR_FOCUS, PRICE_LABEL, money };
