const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { buildDealBoard } = require('../src/services/dealBoard');
const { DEFAULT_PROFILE } = require('../src/data/defaultProfile');
const flightsAdapter = require('../src/adapters/flights/flightsAdapter');
const hotelsAdapter = require('../src/adapters/hotels/hotelsAdapter');
const { buildMspLasRoundTripOffer } = require('./fixtures/duffelOffer');
const { buildPlacesSearchResponse } = require('./fixtures/placesResult');
const { clearCacheForTests } = require('../src/services/liveDataCache');
const { resetBudgetForTests } = require('../src/services/callBudget');

// A fixed summer Thursday, so results don't change with the date the tests happen to run on
// (camping season and winter warm-escape ranking both depend on the trip month).
const SUMMER_DATE = '2027-07-15';
// Duffel marks real inventory live_mode: true; only those offers may show a price.
const LIVE_OFFER = { live_mode: true };

function withEnv(key, value, fn) {
  const original = process.env[key];
  process.env[key] = value;
  return fn().finally(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  });
}

// The live-call cache and weekly budget are file-backed (see liveDataCache.js/callBudget.js) so
// they persist across tests in this file unless cleared — without this, an earlier test's
// successful mocked flight/hotel search would still be sitting in cache when a later test expects
// a fresh call (e.g. to exercise a failure path), silently serving stale data instead of calling
// the (differently-mocked) adapter at all.
afterEach(() => {
  mock.restoreAll();
  clearCacheForTests();
  resetBudgetForTests();
});

test('buildDealBoard: camping filter returns only real researched campground rows with a computed cost', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'camping' });
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.tripType === 'CAMPING'));
  const shellLake = rows.find((r) => r.destination.includes('Shell Lake') && r.destination.includes('Lakefront'));
  assert.ok(shellLake, 'expected Shell Lake lakefront row to be present');
  assert.equal(shellLake.totalCost.label, 'ESTIMATED');
  assert.ok(typeof shellLake.totalCost.amount === 'number' && shellLake.totalCost.amount > 0);
  assert.notEqual(shellLake.budgetStatus.status, 'UNVERIFIED');
});

test('buildDealBoard: general destination rows are honestly UNVERIFIED on cost/travel-time (no live adapter)', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.equal(row.totalCost.label, 'UNVERIFIED');
    assert.equal(row.totalCost.amount, null);
    assert.equal(row.budgetStatus.status, 'UNVERIFIED');
    assert.equal(row.travelTimeStatus.status, 'UNVERIFIED');
    assert.equal(row.bookingStatus, 'RESEARCH_ONLY');
  }
});

test('buildDealBoard: warm filter restricts to warm-escape categories regardless of current season', async () => {
  // Force a summer reference date — without the category restriction this would return
  // summer-outdoor candidates instead (or, post-Phase-2, a season-scored mix).
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, filter: 'warm', startDate: '2026-07-15' });
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.tripType === 'WARM_ESCAPE'));
});

test('buildDealBoard: all filter merges camping and general rows, ranked and numbered', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'all' });
  assert.ok(rows.some((r) => r.tripType === 'CAMPING'));
  assert.ok(rows.some((r) => r.tripType !== 'CAMPING'));
  rows.forEach((r, i) => assert.equal(r.rank, i + 1));
});

test('buildDealBoard: sort=cost puts unverified (null cost) rows last regardless of direction', async () => {
  const asc = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'all', sort: 'cost', dir: 'asc' });
  const desc = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'all', sort: 'cost', dir: 'desc' });
  const lastAsc = asc[asc.length - 1];
  const lastDesc = desc[desc.length - 1];
  assert.equal(lastAsc.totalCost.amount, null);
  assert.equal(lastDesc.totalCost.amount, null);
});

test('buildDealBoard: candidates that hard-fail qualification are excluded from the ranked results by default', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'camping' });
  assert.ok(rows.every((r) => r.candidateStatus !== 'EXCLUDED'));
  // Baker Campground is a documented CONDITIONAL_FAILED (no lake view, no water hookup) — it
  // should not appear in the default deal-desk results even though it's a real favorite.
  assert.ok(!rows.some((r) => r.destination.includes('Baker Campground')));
});

test('buildDealBoard: includeExcluded=true surfaces the excluded candidates instead of hiding them', async () => {
  const hidden = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'camping', includeExcluded: false });
  const shown = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'camping', includeExcluded: true });
  assert.ok(shown.length > hidden.length);
  const baker = shown.find((r) => r.destination.includes('Baker Campground'));
  assert.ok(baker);
  assert.equal(baker.candidateStatus, 'EXCLUDED');
});

test('buildDealBoard: default value sort tiers RECOMMENDED above VALIDATED above UNVERIFIED', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'all' });
  const statusRank = { RECOMMENDED: 0, STRETCH: 1, VALIDATED: 2, CANDIDATE: 3, UNVERIFIED: 4, RESEARCHING: 4 };
  for (let i = 1; i < rows.length; i++) {
    assert.ok(statusRank[rows[i - 1].candidateStatus] <= statusRank[rows[i].candidateStatus], `row ${i} broke the status tier ordering`);
  }
  // Shell Lake's lakefront tier is the one real RECOMMENDED-caliber candidate in today's data.
  assert.equal(rows[0].candidateStatus, 'RECOMMENDED');
});

test('buildDealBoard: with Duffel configured, a general destination row gets a real flight summary and real travel-time status', async () => {
  const originalToken = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_live_fake_for_unit_test';
  mock.method(flightsAdapter, 'searchFlights', async () => ({
    configured: true,
    error: null,
    source: 'Duffel',
    checkedAt: '2026-08-26T12:00:00.000Z',
    results: [require('../src/adapters/flights/mapFlightOffer').mapFlightOffer(buildMspLasRoundTripOffer(LIVE_OFFER))],
  }));

  try {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
    const withFlight = rows.find((r) => r.flightSummary && r.flightSummary.startsWith('Delta'));
    assert.ok(withFlight, 'expected at least one row to get a real flight summary');
    assert.match(withFlight.flightSummary, /nonstop/);
    assert.notEqual(withFlight.travelTimeStatus.status, 'UNVERIFIED');
    assert.equal(withFlight.travelTimeStatus.hours, 2.58);
    // Trip-level cost stays UNVERIFIED even with a real flight price — lodging isn't priced yet.
    assert.equal(withFlight.totalCost.amount, null);
    assert.equal(withFlight.candidateStatus, 'UNVERIFIED');
  } finally {
    if (originalToken === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = originalToken;
  }
});

test('buildDealBoard: a flight-search failure surfaces the real error, never a fabricated flight', async () => {
  const originalToken = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_live_fake_for_unit_test';
  mock.method(flightsAdapter, 'searchFlights', async () => ({
    configured: true,
    error: 'Duffel flight search failed: 422 Unprocessable — no availability',
    source: 'Duffel',
    checkedAt: '2026-08-26T12:00:00.000Z',
    results: [],
  }));

  try {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
    // Every row's summary is one of the honest placeholders (failure, no-airport, lookup-skipped)
    // — never a fabricated-looking flight description.
    assert.ok(rows.every((r) => r.flightSummary.startsWith('Unverified')));
    assert.ok(rows.some((r) => r.flightSummary.includes('flight search failed')));
    assert.ok(rows.every((r) => r.travelTimeStatus.status === 'UNVERIFIED'));
  } finally {
    if (originalToken === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = originalToken;
  }
});

test('buildDealBoard: with a flight found and Google Places configured, lodging gets a real property summary', async () => {
  await withEnv('DUFFEL_ACCESS_TOKEN', 'duffel_live_fake_for_unit_test', () => withEnv('GOOGLE_PLACES_API_KEY', 'fake-key-for-unit-test', async () => {
    mock.method(flightsAdapter, 'searchFlights', async () => ({
      configured: true,
      error: null,
      source: 'Duffel',
      checkedAt: '2026-08-26T12:00:00.000Z',
      results: [require('../src/adapters/flights/mapFlightOffer').mapFlightOffer(buildMspLasRoundTripOffer(LIVE_OFFER))],
    }));
    mock.method(hotelsAdapter, 'searchHotels', async () => ({
      configured: true,
      error: null,
      source: 'Google Places',
      checkedAt: '2026-08-26T12:00:00.000Z',
      results: buildPlacesSearchResponse().places.map(require('../src/adapters/hotels/mapPlaceResult').mapPlaceResult),
    }));

    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
    const withLodging = rows.find((r) => r.lodging.includes('propert'));
    assert.ok(withLodging, 'expected at least one row to get a real lodging summary');
    assert.match(withLodging.lodging, /Brown Palace Hotel/);
    assert.match(withLodging.lodging, /★/);
    assert.equal(withLodging.lodgingSource, 'Google Places');
    // Cost still stays UNVERIFIED — Places has no pricing at all.
    assert.equal(withLodging.totalCost.amount, null);
  }));
});

test('buildDealBoard: a lodging-search failure surfaces the real error, never a fabricated property', async () => {
  await withEnv('DUFFEL_ACCESS_TOKEN', 'duffel_live_fake_for_unit_test', () => withEnv('GOOGLE_PLACES_API_KEY', 'fake-key-for-unit-test', async () => {
    mock.method(flightsAdapter, 'searchFlights', async () => ({
      configured: true,
      error: null,
      source: 'Duffel',
      checkedAt: '2026-08-26T12:00:00.000Z',
      results: [require('../src/adapters/flights/mapFlightOffer').mapFlightOffer(buildMspLasRoundTripOffer(LIVE_OFFER))],
    }));
    mock.method(hotelsAdapter, 'searchHotels', async () => ({
      configured: true,
      error: 'Google Places search failed: 403 This API method requires billing to be enabled',
      source: 'Google Places',
      checkedAt: '2026-08-26T12:00:00.000Z',
      results: [],
    }));

    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
    assert.ok(rows.some((r) => r.lodging.includes('lodging search failed')));
    assert.ok(rows.every((r) => r.lodging.startsWith('Unverified')));
  }));
});

test('buildDealBoard: without a flight found, lodging never runs (no coordinates to anchor a search)', async () => {
  await withEnv('GOOGLE_PLACES_API_KEY', 'fake-key-for-unit-test', async () => {
    const searchSpy = mock.method(hotelsAdapter, 'searchHotels', async () => ({ configured: true, error: null, source: 'Google Places', checkedAt: 'x', results: [] }));
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: SUMMER_DATE, filter: 'roadtrip' });
    assert.equal(searchSpy.mock.callCount(), 0);
    assert.ok(rows.every((r) => r.lodging.startsWith('Unverified')));
  });
});

test('buildDealBoard: real-money protection — a second run within the cache window reuses results instead of calling the provider again', async () => {
  await withEnv('DUFFEL_ACCESS_TOKEN', 'duffel_live_fake_for_unit_test', async () => {
    const flightSpy = mock.method(flightsAdapter, 'searchFlights', async () => ({
      configured: true,
      error: null,
      source: 'Duffel',
      checkedAt: '2026-08-27T12:00:00.000Z',
      results: [require('../src/adapters/flights/mapFlightOffer').mapFlightOffer(buildMspLasRoundTripOffer(LIVE_OFFER))],
    }));

    await buildDealBoard({ profile: DEFAULT_PROFILE, filter: 'roadtrip', startDate: '2026-09-03' });
    const callsAfterFirstRun = flightSpy.mock.callCount();
    assert.ok(callsAfterFirstRun > 0, 'expected the first run to actually call the provider');

    const rowsSecondRun = await buildDealBoard({ profile: DEFAULT_PROFILE, filter: 'roadtrip', startDate: '2026-09-03' });
    assert.equal(flightSpy.mock.callCount(), callsAfterFirstRun, 'second run within the cache window must not call the provider again');
    const cachedRow = rowsSecondRun.find((r) => r.flightSummary.includes('cached this week'));
    assert.ok(cachedRow, 'expected a row to be honestly labeled as served from cache');
  });
});

test('buildDealBoard: real-money protection — an exhausted weekly budget stops live calls and reports it honestly, never a fabricated flight', async () => {
  const originalMax = process.env.MAX_FLIGHT_CALLS_PER_WEEK;
  process.env.MAX_FLIGHT_CALLS_PER_WEEK = '0'; // simulate an already-exhausted budget

  await withEnv('DUFFEL_ACCESS_TOKEN', 'duffel_live_fake_for_unit_test', async () => {
    const flightSpy = mock.method(flightsAdapter, 'searchFlights', async () => {
      throw new Error('should never be called — budget is exhausted');
    });

    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, filter: 'roadtrip', startDate: '2026-09-10' });
    assert.equal(flightSpy.mock.callCount(), 0);
    assert.ok(rows.some((r) => r.flightSummary.includes('call budget') && r.flightSummary.includes('reached')));
  });

  if (originalMax === undefined) delete process.env.MAX_FLIGHT_CALLS_PER_WEEK;
  else process.env.MAX_FLIGHT_CALLS_PER_WEEK = originalMax;
});
