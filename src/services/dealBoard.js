const campgroundService = require('./campgroundService');
const { discoverDestinations } = require('../domain/destinationDiscovery');
const { calculateCampingTotalCost } = require('../domain/campingQualification');
const { classifyBudget } = require('../domain/budgetModel');
const { classifyTravelTime } = require('../domain/travelTimeModel');
const { computeDefaultTripDates } = require('../domain/tripDates');
const { CANDIDATE_STATUS, CANDIDATE_STATUS_RANK, deriveCandidateStatus } = require('../domain/candidateStatus');
const flightsAdapter = require('../adapters/flights/flightsAdapter');
const { selectBestFlight } = require('../domain/flightSelection');
const hotelsAdapter = require('../adapters/hotels/hotelsAdapter');
const { getCacheEntry, setCacheEntry } = require('./liveDataCache');
const { campgroundSeasonForTrip, SEASON_STATUS } = require('../domain/campgroundSeason');
const { getSeasonalContext } = require('../domain/seasonalEngine');
const { tryConsumeBudget } = require('./callBudget');

const AVG_DRIVING_SPEED_MPH = 55;
const WARM_CATEGORIES = ['mexico', 'socal', 'florida', 'southwest'];
// Caps how many destinations get a live flight search per table render — a free/test-tier
// provider and page-load time both argue against searching all 20+ catalog candidates on every
// request. The rest keep the honest "no flight data yet" placeholder rather than a live lookup.
const FLIGHT_LOOKUP_LIMIT = 8;
// Hotel search radius around the destination airport — wide enough to catch a city's main hotel
// district without pulling in properties from a genuinely different town.
const HOTEL_SEARCH_RADIUS_METERS = 15000;

// Real-money protection (see src/services/liveDataCache.js and callBudget.js): a repeat page
// load within CACHE_TTL_MS reuses the last real response instead of calling the provider again —
// matching a traveler who checks in on the order of "once a week," per their own stated usage —
// and even a genuine cache miss is hard-capped at MAX_*_CALLS_PER_WEEK live calls, independent of
// (in addition to, not instead of) whatever quota is set on the provider's own dashboard. Both are
// env-overridable since the "right" numbers depend on real usage/cost tolerance, not something to
// hardcode confidently.
// Read fresh each call rather than cached as module-level constants — process env doesn't change
// during normal operation, but reading it live keeps this correctly testable (each test can set
// its own budget) instead of freezing whatever value happened to be set at first module load.
function cacheTtlMs() {
  return Number(process.env.LIVE_DATA_CACHE_TTL_HOURS || 24 * 7) * 60 * 60 * 1000;
}
function maxFlightCallsPerWeek() {
  return Number(process.env.MAX_FLIGHT_CALLS_PER_WEEK || 50);
}
function maxHotelCallsPerWeek() {
  return Number(process.env.MAX_HOTEL_CALLS_PER_WEEK || 50);
}

/**
 * Wraps a live provider call with the cache-then-budget-then-call sequence described above.
 * `fetcher` must return the adapter's usual { configured, results, error, source, checkedAt }
 * shape. Returns that same shape, plus `fromCache`/`stale`/`budgetExhausted` so callers can
 * message the traveler honestly about which case happened — never a silent difference.
 */
async function guardedLiveCall({ provider, cacheKey, maxCallsPerWeek, fetcher }) {
  const cached = getCacheEntry(cacheKey, cacheTtlMs());
  if (cached && !cached.stale) {
    return { ...cached.data, fromCache: true, stale: false, cachedAt: cached.cachedAt };
  }

  const { allowed } = tryConsumeBudget(provider, maxCallsPerWeek);
  if (!allowed) {
    if (cached) {
      // Budget spent, but we have a real (just stale) answer — better than nothing, clearly
      // labeled as stale rather than presented as fresh.
      return { ...cached.data, fromCache: true, stale: true, cachedAt: cached.cachedAt };
    }
    return {
      configured: true,
      results: [],
      error: `Weekly ${provider} call budget (${maxCallsPerWeek}) reached — no live lookups until the budget window resets. This is a code-level cap, separate from your provider account's own quota.`,
      source: provider,
      checkedAt: null,
      budgetExhausted: true,
    };
  }

  const result = await fetcher();
  if (result.configured && !result.error) {
    setCacheEntry(cacheKey, result);
  }
  return { ...result, fromCache: false, stale: false };
}

/**
 * The personal travel deal desk (Phase 1) / deal-first discovery engine (Phase 2) — merges the
 * real, site-level-researched campground data with the curated (not yet independently researched)
 * destination catalog into one ranked, status-tiered table.
 *
 * Camping rows get a real computed total cost (nightly rate x nights + an ESTIMATED fuel line) —
 * the campground data is genuinely researched. General destination rows have NO live flight/hotel
 * adapter configured yet (that's Phase 3/4), so their cost/budget/travel-time columns are
 * deliberately UNVERIFIED rather than fabricated, per the non-negotiable data rule — which is also
 * why they can only ever reach candidateStatus UNVERIFIED today, never RECOMMENDED/STRETCH/
 * EXCLUDED (those require real budget/travel-time facts this codebase doesn't have for them yet).
 */

function campingTotalCost(campground, nights, vehicle) {
  const nightlyAmount = campground.nightlyRate?.amount;
  if (nightlyAmount == null) return { amount: null, label: 'UNVERIFIED' };

  const roundTripMiles = typeof campground.drivingHoursFrom55449 === 'number'
    ? campground.drivingHoursFrom55449 * 2 * AVG_DRIVING_SPEED_MPH
    : null;

  const result = calculateCampingTotalCost({
    reservationFee: nightlyAmount * nights,
    estimatedMpg: vehicle.mpg,
    roundTripMiles,
    fuelPricePerGallon: vehicle.fuelPricePerGallon,
  });

  // Taxes/vehicle/park-entry fees aren't tracked per campground record yet, so this total is a
  // floor estimate even though the nightly rate itself is a real researched figure — labeled
  // ESTIMATED rather than VERIFIED for that reason.
  return { amount: result.totalEstimatedCost, label: 'ESTIMATED' };
}

// Statuses a winter date with an unconfirmed season can't keep — "not confirmed open" can't be
// recommended or validated.
const CONFIRMED_TIER_STATUSES = [CANDIDATE_STATUS.RECOMMENDED, CANDIDATE_STATUS.STRETCH, CANDIDATE_STATUS.VALIDATED];

/**
 * Phase 1A: applies the campground's season of operation, and the traveler's search season, on
 * top of the budget/travel-time/qualification status.
 *  - closed on the trip dates -> EXCLUDED
 *  - not confirmed open on winter dates -> at best UNVERIFIED
 *  - open, but the search is a winter warm-escape that didn't ask for camping -> OFF_SEASON
 */
function applyCampingSeason(status, season, { deprioritizeCamping }) {
  if (status === CANDIDATE_STATUS.EXCLUDED) return status;
  if (season.status === SEASON_STATUS.CLOSED) return CANDIDATE_STATUS.EXCLUDED;
  let result = status;
  if (season.status === SEASON_STATUS.UNKNOWN && season.inColdMonths && CONFIRMED_TIER_STATUSES.includes(result)) {
    result = CANDIDATE_STATUS.UNVERIFIED;
  }
  if (deprioritizeCamping) result = CANDIDATE_STATUS.OFF_SEASON;
  return result;
}

async function toCampingRow(c, { nights, dates, profile, tripStart, tripEnd, deprioritizeCamping = false }) {
  const cost = campingTotalCost(c, nights, profile.vehicle);
  const budgetStatus = classifyBudget(cost.amount, profile.budget);
  const hasRealTravelTime = typeof c.drivingHoursFrom55449 === 'number';
  const travelTimeStatus = classifyTravelTime(hasRealTravelTime ? c.drivingHoursFrom55449 : null, profile.travelTime);
  const qualificationVerdict = c.qualification?.verdict || null;
  const baseCandidateStatus = deriveCandidateStatus({
    budgetStatus: budgetStatus.status,
    travelTimeStatus: travelTimeStatus.status,
    qualificationVerdict,
    hasRealCost: cost.amount != null,
    hasRealTravelTime,
  });
  const season = tripStart ? campgroundSeasonForTrip(c.id, tripStart, tripEnd) : null;
  const candidateStatus = season ? applyCampingSeason(baseCandidateStatus, season, { deprioritizeCamping }) : baseCandidateStatus;
  const seasonNote = season?.status === SEASON_STATUS.CLOSED
    ? season.reason
    : candidateStatus === CANDIDATE_STATUS.OFF_SEASON
      ? 'Cold-weather camping — ranked below warm-weather options for a winter search.'
      : season?.status === SEASON_STATUS.UNKNOWN && season.inColdMonths ? season.reason : null;
  // Reuses the same live link-validation path as the Camping tab's cards — no separate,
  // cheaper-but-less-honest status computed just for the table view.
  const booking = await campgroundService.buildBookingInfo(c);

  return {
    id: c.id,
    destination: c.resolvedName,
    tripType: 'CAMPING',
    dates,
    duration: `${nights} night${nights === 1 ? '' : 's'}`,
    flightSummary: hasRealTravelTime ? `Drive ~${c.drivingHoursFrom55449}h from 55449` : 'Drive time unknown',
    lodging: c.resolvedName,
    totalCost: cost,
    budgetStatus,
    travelTimeStatus,
    candidateStatus,
    seasonNote,
    valueScore: typeof c.valueScore === 'number' ? Math.round(c.valueScore) : null,
    evidenceStatus: c.verification?.confidence || 'LOW',
    qualificationVerdict,
    bookingStatus: booking.bookingStatus,
    bookingUrl: booking.bookingUrl,
    detailHref: '/?tab=camping',
    sourceCategory: 'camping',
  };
}

const TRIP_TYPE_BY_CATEGORY = {
  colorado: 'ROAD_TRIP',
  niagara: 'ROAD_TRIP',
  mexico: 'WARM_ESCAPE',
  socal: 'WARM_ESCAPE',
  florida: 'WARM_ESCAPE',
  southwest: 'WARM_ESCAPE',
  cruise: 'CRUISE',
};

function formatLocalTime(isoLocalTime, airportCode) {
  const match = /T(\d{2}):(\d{2})/.exec(isoLocalTime || '');
  if (!match) return 'unknown time';
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}${airportCode ? ` ${airportCode}` : ''}`;
}

function describeBestFlight(best) {
  const outboundSeg = best.outbound.segments[0];
  const inboundSeg = best.inbound.segments[best.inbound.segments.length - 1];
  const label = best.totalStops === 0 ? 'nonstop' : `${best.totalStops} stop${best.totalStops === 1 ? '' : 's'}`;
  const airline = outboundSeg.airlineName || outboundSeg.carrierCode || 'Unknown airline';
  return `${airline} ${outboundSeg.flightNumber || ''} ${label} · depart ${formatLocalTime(outboundSeg.departure.localTime, outboundSeg.departure.airportCode)} · return arrive ${formatLocalTime(inboundSeg.arrival.localTime, inboundSeg.arrival.airportCode)}`.replace(/\s+/g, ' ').trim();
}

/**
 * Google Places has no pricing, so this is a real-property summary, not a rate comparison —
 * "top" means highest rating/review-count, not cheapest (there's no price to compare).
 */
function describeLodging(results) {
  if (results.length === 0) return 'Unverified — no properties found';
  const ranked = [...results].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0));
  const top = ranked[0];
  const ratingText = top.rating != null ? `${top.rating}★ (${top.reviewCount ?? '?'} reviews)` : 'no rating available';
  return `${results.length} propert${results.length === 1 ? 'y' : 'ies'} found near destination · top: ${top.name} — ${ratingText}`;
}

/**
 * Makes it visible when a shown result came from cache rather than a fresh call, and doubly so
 * when that cache entry is past its normal TTL (only served because the call budget was
 * exhausted) — never let a cached/stale result look indistinguishable from a fresh one.
 */
const TEST_MODE_FLIGHT_SUMMARY = 'Unverified — flight provider is in test mode, so no real flight or price is available';

/**
 * Only an offer Duffel itself marks live_mode: true is real inventory. A test-mode offer
 * (live_mode: false) — or one where the flag is missing — is never treated as a real price.
 */
function isRealLiveOffer(offer) {
  // Belt and braces: a duffel_test_ token can only ever reach Duffel's test environment, so even
  // a (cached or malformed) offer claiming live_mode is never treated as real while one is set.
  if (String(process.env.DUFFEL_ACCESS_TOKEN || '').startsWith('duffel_test_')) return false;
  return offer?.liveMode === true;
}

function cacheFreshnessNote(searchResult) {
  if (searchResult.stale) return ' (cached — past normal refresh window, weekly call budget reached)';
  if (searchResult.fromCache) return ' (cached this week)';
  return '';
}

/**
 * Looks up a real flight (when Duffel is configured and this destination has an airportCode) and
 * folds it into the row. Trip-level totalCost/budgetStatus stay UNVERIFIED even with a real flight
 * price, because lodging isn't priced yet (Phase 4/5) — showing "budget: within preferred" off a
 * flight-only price would misrepresent the whole trip's cost. travelTimeStatus, by contrast, CAN
 * become real here: flight duration is a complete, real fact on its own.
 */
async function toGeneralRow(d, { nights, dates, profile, departDate, returnDate, allowFlightLookup }) {
  let flightSummary = 'Unverified — no flight data yet';
  let travelTimeStatus = { status: 'UNVERIFIED', label: 'Unverified — no flight data yet', hours: null };
  let flightPrice = { amount: null, label: 'UNVERIFIED' };
  let flightSource = null;
  let flightCheckedAt = null;
  let destinationCoords = null;

  if (d.airportCode && allowFlightLookup && flightsAdapter.isConfigured()) {
    const search = await guardedLiveCall({
      provider: 'flights',
      maxCallsPerWeek: maxFlightCallsPerWeek(),
      cacheKey: `flights:${profile.airport}:${d.airportCode}:${departDate}:${returnDate}:${profile.travelers}`,
      fetcher: () => flightsAdapter.searchFlights({
        origin: profile.airport,
        destination: d.airportCode,
        departDate,
        returnDate,
        travelers: profile.travelers,
        maxConnections: profile.flight.maxConnections,
      }),
    });
    flightSource = search.source;
    flightCheckedAt = search.checkedAt;

    if (search.budgetExhausted) {
      flightSummary = `Unverified — ${search.error}`;
    } else if (search.error) {
      flightSummary = `Unverified — flight search failed: ${search.error}`;
    } else if (search.results.length === 0) {
      flightSummary = 'Unverified — no matching flights found';
    } else {
      const best = selectBestFlight(search.results, profile);
      if (best && !isRealLiveOffer(best.offer)) {
        // Phase 1A: Duffel test mode returns made-up offers (including the fictional "Duffel
        // Airways"), sometimes under real airline names. Showing them as a price — let alone a
        // VERIFIED one — would present invented data as real, so no price, flight details or
        // travel time are shown; only an honest "test data" note.
        flightSummary = TEST_MODE_FLIGHT_SUMMARY;
        flightPrice = { amount: null, label: 'TEST_DATA' };
      } else if (best) {
        flightSummary = describeBestFlight(best) + cacheFreshnessNote(search);
        travelTimeStatus = classifyTravelTime(best.oneWayTravelHours, profile.travelTime);
        flightPrice = { amount: best.offer.totalPrice, label: best.offer.totalPrice != null ? 'VERIFIED' : 'UNVERIFIED' };
      }
      if (best) {
        const arrivalAirport = best.outbound.segments[best.outbound.segments.length - 1].arrival;
        if (arrivalAirport.latitude != null && arrivalAirport.longitude != null) {
          destinationCoords = { latitude: arrivalAirport.latitude, longitude: arrivalAirport.longitude };
        }
      }
    }
  } else if (!d.airportCode) {
    flightSummary = 'Unverified — no single airport for this region';
  } else if (!flightsAdapter.isConfigured()) {
    flightSummary = 'Unverified — no flight data yet';
  } else {
    flightSummary = 'Unverified — flight lookup skipped for this page (see top candidates only)';
  }

  // Lodging: Google Places has no pricing/availability at all (see hotelsAdapter.js) — this only
  // ever surfaces real property name/rating/review data, never a rate. Reuses the destination
  // airport's real coordinates from the flight search above rather than a separately maintained
  // (and potentially imprecise) set of city coordinates, so it only runs when a flight was found.
  let lodgingSummary = 'Unverified — no lodging data yet';
  let lodgingSource = null;
  let lodgingCheckedAt = null;
  if (destinationCoords && hotelsAdapter.isConfigured()) {
    const roundedLat = destinationCoords.latitude.toFixed(2);
    const roundedLng = destinationCoords.longitude.toFixed(2);
    const staySearch = await guardedLiveCall({
      provider: 'hotels',
      maxCallsPerWeek: maxHotelCallsPerWeek(),
      cacheKey: `hotels:${roundedLat}:${roundedLng}:${HOTEL_SEARCH_RADIUS_METERS}`,
      fetcher: () => hotelsAdapter.searchHotels({
        latitude: destinationCoords.latitude,
        longitude: destinationCoords.longitude,
        radiusMeters: HOTEL_SEARCH_RADIUS_METERS,
      }),
    });
    lodgingSource = staySearch.source;
    lodgingCheckedAt = staySearch.checkedAt;
    lodgingSummary = staySearch.budgetExhausted
      ? `Unverified — ${staySearch.error}`
      : staySearch.error
        ? `Unverified — lodging search failed: ${staySearch.error}`
        : describeLodging(staySearch.results) + cacheFreshnessNote(staySearch);
  } else if (destinationCoords && !hotelsAdapter.isConfigured()) {
    lodgingSummary = 'Unverified — no lodging data yet';
  } else if (!destinationCoords) {
    lodgingSummary = 'Unverified — no flight found to anchor a lodging search';
  }

  // Trip-level cost/budget intentionally stay UNVERIFIED — Google Places has no pricing at all,
  // and flight-only price still can't represent the whole trip. See function comment.
  const candidateStatus = deriveCandidateStatus({
    budgetStatus: 'UNVERIFIED',
    travelTimeStatus: travelTimeStatus.status,
    qualificationVerdict: null,
    hasRealCost: false,
    hasRealTravelTime: travelTimeStatus.status !== 'UNVERIFIED',
  });

  return {
    id: d.destinationId,
    destination: d.name,
    tripType: TRIP_TYPE_BY_CATEGORY[d.category] || 'OUTDOOR',
    dates,
    duration: `${nights} night${nights === 1 ? '' : 's'}`,
    flightSummary,
    flightPrice,
    flightSource,
    flightCheckedAt,
    lodging: lodgingSummary,
    lodgingSource,
    lodgingCheckedAt,
    totalCost: { amount: null, label: 'UNVERIFIED' },
    budgetStatus: { status: 'UNVERIFIED', label: 'Unverified — no pricing yet' },
    travelTimeStatus,
    candidateStatus,
    valueScore: d.discoveryScore,
    evidenceStatus: 'LOW',
    qualificationVerdict: null,
    bookingStatus: 'RESEARCH_ONLY',
    bookingUrl: null,
    detailHref: `/?tab=${d.category}`,
    sourceCategory: d.category,
  };
}

function sortRows(rows, sort, dir) {
  const factor = dir === 'asc' ? 1 : -1;
  // Null (unverified) values always sort to the bottom regardless of direction — an unknown cost
  // or travel time should never look "best" just because null happens to compare low.
  const compareNullsLast = (av, bv) => {
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return (av - bv) * factor;
  };

  if (sort === 'cost') {
    return [...rows].sort((a, b) => compareNullsLast(a.totalCost.amount, b.totalCost.amount));
  }
  if (sort === 'travelTime') {
    return [...rows].sort((a, b) => compareNullsLast(a.travelTimeStatus.hours, b.travelTimeStatus.hours));
  }

  // Default 'value' sort: budget/travel-time now genuinely drive ranking, not just a display
  // label — candidateStatus tier always leads (Recommended, then Stretch, then Validated, then
  // Candidate/Unverified), with valueScore only breaking ties within the same tier. The tier
  // order itself doesn't flip with `dir` (a "worst deals first" view isn't a real use case); dir
  // only controls the value-score tiebreak direction within each tier.
  return [...rows].sort((a, b) => {
    const rankDiff = CANDIDATE_STATUS_RANK[a.candidateStatus] - CANDIDATE_STATUS_RANK[b.candidateStatus];
    if (rankDiff !== 0) return rankDiff;
    return compareNullsLast(a.valueScore, b.valueScore);
  });
}

/**
 * filter: 'all' | 'camping' | 'warm' | 'roadtrip'
 * sort: 'value' | 'cost' | 'travelTime'
 * dir: 'asc' | 'desc'
 * includeExcluded: when false (default), rows whose candidateStatus is EXCLUDED (over absolute
 * budget max, over absolute travel-time max, or a hard-failed campground qualification) are left
 * out of the ranked results entirely — the deal desk shouldn't rank something it has already
 * determined the traveler explicitly ruled out. Pass true to inspect them (e.g. a "show excluded"
 * toggle) instead of losing that information silently.
 */
async function buildDealBoard({ profile, startDate, preferences = [], filter = 'all', sort = 'value', dir = 'desc', includeExcluded = false }) {
  const defaultDates = computeDefaultTripDates(profile, startDate);
  const nights = defaultDates.nights;
  // Phase 1A: always show the dates actually used for flight search and cost — previously a
  // non-Thursday start date was shown as "<picked date> → <Sunday>" while flights were searched
  // for the following Thursday-Sunday, so the label and the prices didn't match.
  const dates = `${defaultDates.startDate} → ${defaultDates.endDate}`;
  const datesAdjusted = Boolean(startDate) && startDate !== defaultDates.startDate;
  const effectiveStartDate = defaultDates.startDate;
  const searchSeason = getSeasonalContext(effectiveStartDate).season;
  const wantsCamping = filter === 'camping' || preferences.some((p) => String(p).toLowerCase().trim() === 'camping');
  const deprioritizeCamping = searchSeason === 'WARM_ESCAPE' && !wantsCamping;

  let rows = [];

  if (filter === 'all' || filter === 'camping') {
    const qualified = campgroundService.getQualifiedFavorites();
    const ranked = campgroundService.rankFavoritesByValue(qualified);
    const rankedIds = new Set(ranked.map((c) => c.id));
    const rest = campgroundService.listFavorites().filter((c) => !rankedIds.has(c.id));
    const discoveries = campgroundService.listSimilarDiscoveries();
    const campingSource = [...ranked, ...rest, ...discoveries];
    const campingRows = await Promise.all(campingSource.map((c) => toCampingRow(c, {
      nights, dates, profile, tripStart: defaultDates.startDate, tripEnd: defaultDates.endDate, deprioritizeCamping,
    })));
    rows.push(...campingRows);
  }

  if (filter !== 'camping') {
    const categoryFilter = filter === 'warm' ? WARM_CATEGORIES : undefined;
    const effectivePreferences = filter === 'roadtrip' ? [...preferences, 'road trip'] : preferences;
    const candidates = discoverDestinations(
      { startDate: effectiveStartDate, preferences: effectivePreferences },
      { minScore: 0, limit: 25, categoryFilter },
    ).filter((d) => d.category !== 'camping'); // real camping rows come from campgroundService above
    // Count lookup slots only against candidates that actually have an airport to search — a
    // region entry like "Great Lakes region (general)" never consumes a slot it can't use.
    let flightLookupsUsed = 0;
    const generalRows = await Promise.all(candidates.map((d) => {
      const allowFlightLookup = d.airportCode && flightLookupsUsed < FLIGHT_LOOKUP_LIMIT;
      if (allowFlightLookup) flightLookupsUsed += 1;
      return toGeneralRow(d, {
        nights,
        dates,
        profile,
        departDate: defaultDates.startDate,
        returnDate: defaultDates.endDate,
        allowFlightLookup,
      });
    }));
    rows.push(...generalRows);
  }

  const excludedCount = rows.filter((r) => r.candidateStatus === CANDIDATE_STATUS.EXCLUDED).length;
  if (!includeExcluded) {
    rows = rows.filter((r) => r.candidateStatus !== CANDIDATE_STATUS.EXCLUDED);
  }

  rows = sortRows(rows, sort, dir).map((row, i) => ({ ...row, rank: i + 1 }));
  // Attached rather than returned as {rows, excludedCount} so existing callers that treat the
  // result as a plain array of rows keep working unchanged — arrays can carry extra properties.
  rows.excludedCount = excludedCount;
  rows.datesAdjusted = datesAdjusted;
  rows.tripDates = { startDate: defaultDates.startDate, endDate: defaultDates.endDate, nights };
  return rows;
}

module.exports = { buildDealBoard, campingTotalCost, WARM_CATEGORIES };
