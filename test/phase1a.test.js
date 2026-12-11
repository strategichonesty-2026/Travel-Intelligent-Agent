/**
 * Phase 1A acceptance tests: one or more per fix, plus the Product Owner's January scenario
 * (2 travelers from Minnesota, warm place, January 2027) at the level the current app supports.
 */
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Buffer } = require('buffer');
const { createApp } = require('../src/app');
const { buildDealBoard } = require('../src/services/dealBoard');
const { DEFAULT_PROFILE } = require('../src/data/defaultProfile');
const flightsAdapter = require('../src/adapters/flights/flightsAdapter');
const { mapFlightOffer } = require('../src/adapters/flights/mapFlightOffer');
const { buildMspLasRoundTripOffer } = require('./fixtures/duffelOffer');
const { clearCacheForTests } = require('../src/services/liveDataCache');
const { resetBudgetForTests } = require('../src/services/callBudget');
const { discoverDestinations } = require('../src/domain/destinationDiscovery');
const { campgroundSeasonForTrip } = require('../src/domain/campgroundSeason');
const { isValidIsoDate } = require('../src/domain/tripDates');

const JANUARY_THURSDAY = '2027-01-14';

afterEach(() => {
  mock.restoreAll();
  clearCacheForTests();
  resetBudgetForTests();
});

async function withServer(fn, env = {}) {
  const saved = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const server = createApp().listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function withDuffelOffer(offer, fn) {
  const original = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_live_fake_for_unit_test';
  mock.method(flightsAdapter, 'searchFlights', async () => ({
    configured: true, error: null, source: 'Duffel', checkedAt: '2026-11-30T00:00:00.000Z', results: [mapFlightOffer(offer)],
  }));
  try {
    return await fn();
  } finally {
    if (original === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = original;
  }
}

// --- Fix 1: test-mode flight prices ---------------------------------------------------------

test('1A: a Duffel test-mode offer never shows a price, and is never labeled VERIFIED', async () => {
  await withDuffelOffer(buildMspLasRoundTripOffer({ live_mode: false }), async () => {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'warm' });
    const flightRows = rows.filter((r) => r.flightSource === 'Duffel');
    assert.ok(flightRows.length > 0);
    for (const r of flightRows) {
      assert.equal(r.flightPrice.amount, null);
      assert.notEqual(r.flightPrice.label, 'VERIFIED');
      assert.match(r.flightSummary, /test mode/);
      assert.doesNotMatch(r.flightSummary, /Delta/);
      assert.equal(r.travelTimeStatus.status, 'UNVERIFIED');
    }
  });
});

test('1A: an offer with no live_mode flag is not treated as a real price either', async () => {
  const offer = buildMspLasRoundTripOffer();
  delete offer.live_mode;
  await withDuffelOffer(offer, async () => {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'warm' });
    assert.ok(rows.every((r) => r.flightPrice?.label !== 'VERIFIED'));
  });
});

test('1A: a live-mode offer still shows its real price as VERIFIED', async () => {
  await withDuffelOffer(buildMspLasRoundTripOffer({ live_mode: true }), async () => {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'warm' });
    const priced = rows.find((r) => r.flightPrice?.amount != null);
    assert.ok(priced);
    assert.equal(priced.flightPrice.label, 'VERIFIED');
    assert.equal(priced.flightPrice.amount, 245.6);
  });
});

test('1A: the Discover page HTML shows no VERIFIED flight price for test-mode data', async () => {
  await withDuffelOffer(buildMspLasRoundTripOffer({ live_mode: false }), () => withServer(async (base) => {
    const html = await (await fetch(`${base}/?tab=discover&filter=warm&startDate=${JANUARY_THURSDAY}`)).text();
    assert.doesNotMatch(html, /flight only &middot; VERIFIED/);
    assert.match(html, /No flight price yet/);
  }));
});

// --- Fix 2: January is warm-escape season; warm-trip words are understood ------------------

test('1A: January + "mexico, beach, cruise" returns warm places, Mexico first, no camping', () => {
  const results = discoverDestinations({ startDate: JANUARY_THURSDAY, preferences: ['mexico', 'beach', 'cruise'] });
  assert.equal(results[0].category, 'mexico');
  assert.ok(results.every((r) => r.category !== 'camping'));
  assert.ok(results.every((r) => r.season === 'WARM_ESCAPE'));
});

test('1A: January + "warm weather" includes San Diego (previously missing its warm-resort tag)', () => {
  const names = discoverDestinations({ startDate: JANUARY_THURSDAY, preferences: ['warm weather'] }).map((r) => r.name);
  assert.ok(names.some((n) => n.startsWith('San Diego')));
});

// --- Fix 3: campground season of operation + winter ranking ---------------------------------

test('1A: campground season lookup — closed, open year-round, and unknown', () => {
  assert.equal(campgroundSeasonForTrip('lake-elmo-park-reserve-campground-washington-county-parks', '2027-01-14', '2027-01-17').status, 'CLOSED');
  assert.equal(campgroundSeasonForTrip('lake-elmo-park-reserve-campground-washington-county-parks', '2027-07-15', '2027-07-18').status, 'OPEN');
  // Park open year-round is not the same as these campsites being available: winter stays UNKNOWN.
  assert.equal(campgroundSeasonForTrip('jay-cooke-state-park', '2027-01-14', '2027-01-17').status, 'UNKNOWN');
  assert.equal(campgroundSeasonForTrip('jay-cooke-state-park', '2027-07-15', '2027-07-18').status, 'OPEN');
  assert.equal(campgroundSeasonForTrip('william-o-brien-state-park', '2027-01-14', '2027-01-17').status, 'UNKNOWN');
  // Partial first month ("April 24 - October 17") is UNKNOWN, not open.
  assert.equal(campgroundSeasonForTrip('lake-elmo-park-reserve-campground-washington-county-parks', '2027-04-08', '2027-04-11').status, 'UNKNOWN');
  // "Reservations accepted <months>" doesn't prove closure outside them.
  assert.equal(campgroundSeasonForTrip('lake-ahquabi-state-park-campground-iowa-dnr', '2027-01-14', '2027-01-17').status, 'UNKNOWN');
  assert.equal(campgroundSeasonForTrip('fish-lake-resort-and-campground', '2027-01-14', '2027-01-17').status, 'UNKNOWN');
  // A trip crossing from October into November touches a closed month.
  assert.equal(campgroundSeasonForTrip('lake-elmo-park-reserve-campground-washington-county-parks', '2027-10-29', '2027-11-01').status, 'CLOSED');
});

test('1A: in January, campgrounds closed for the season are excluded, never RECOMMENDED', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'camping', includeExcluded: true });
  for (const name of ['Shell Lake Municipal Campground — Lakefront', 'Pettibone Resort', 'Lake Elmo Park Reserve']) {
    const row = rows.find((r) => r.destination.startsWith(name));
    assert.ok(row, `expected ${name}`);
    assert.equal(row.candidateStatus, 'EXCLUDED');
    assert.match(row.seasonNote, /closed for the season/i);
  }
  assert.ok(rows.every((r) => r.candidateStatus !== 'RECOMMENDED' || r.seasonNote == null));
});

test('1A: in January, a camping-only search shows no closed campground by default', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'camping' });
  assert.ok(rows.every((r) => !/closed for the season/i.test(r.seasonNote || '')));
});

test('1A: the same campgrounds are still RECOMMENDED in July (no summer regression)', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: '2027-07-15', filter: 'camping' });
  const shell = rows.find((r) => r.destination.startsWith('Shell Lake Municipal Campground — Lakefront'));
  assert.ok(shell);
  assert.notEqual(shell.candidateStatus, 'EXCLUDED');
});

// --- The Product Owner's January scenario --------------------------------------------------

test('1A January scenario: "warm weather" search for Jan 14-17 2027 ranks warm destinations above all camping', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, preferences: ['warm weather'], filter: 'all' });
  const firstCamping = rows.findIndex((r) => r.tripType === 'CAMPING');
  const lastWarm = rows.map((r) => r.tripType).lastIndexOf('WARM_ESCAPE');
  assert.ok(lastWarm >= 0, 'expected warm destinations');
  assert.ok(firstCamping === -1 || firstCamping > lastWarm, 'camping must rank below every warm destination');
  assert.equal(rows[0].tripType, 'WARM_ESCAPE');
  assert.ok(rows.every((r) => r.candidateStatus !== 'RECOMMENDED' || r.tripType !== 'CAMPING'));
});

test('1A January scenario: choosing "camping" in January still lets open winter campgrounds rank normally', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, preferences: ['camping'], filter: 'all' });
  assert.ok(rows.every((r) => r.candidateStatus !== 'OFF_SEASON'));
});

// --- Fix 4: dates ---------------------------------------------------------------------------

test('1A: a Monday start shows the Thursday-Sunday dates actually searched, and says it adjusted them', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: '2027-01-11', filter: 'warm' });
  assert.ok(rows.every((r) => r.dates === '2027-01-14 → 2027-01-17'));
  assert.equal(rows.datesAdjusted, true);
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/?tab=discover&filter=warm&startDate=2027-01-11`)).text();
    assert.match(html, /Dates adjusted to your Thursday–Sunday trip pattern/);
  });
});

test('1A: isValidIsoDate accepts real dates only', () => {
  assert.equal(isValidIsoDate('2027-01-14'), true);
  for (const bad of ['banana', '2027-02-30', '2027-1-5', '', null, 20270114]) assert.equal(isValidIsoDate(bad), false);
});

test('1A: APIs reject invalid dates with 400', async () => {
  await withServer(async (base) => {
    for (const path of ['/recommendations', '/getaways']) {
      const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: 'banana' }) });
      assert.equal(res.status, 400, path);
    }
  });
});

test('1A: Discover page with an invalid date shows a note instead of erroring', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/?tab=discover&startDate=banana`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /is not a valid date/);
  });
});

// --- Fix 5: security ------------------------------------------------------------------------

test('1A: no campground with an unconfirmed winter season is RECOMMENDED or VALIDATED in January, even when camping is asked for', async () => {
  const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, preferences: ['camping'], filter: 'camping', includeExcluded: true });
  for (const r of rows) {
    assert.ok(!['RECOMMENDED', 'VALIDATED', 'STRETCH'].includes(r.candidateStatus), `${r.destination} is ${r.candidateStatus}`);
  }
  const jay = rows.find((r) => r.destination.startsWith('Jay Cooke'));
  if (jay && jay.candidateStatus !== 'EXCLUDED') assert.match(jay.seasonNote, /not confirmed open/);
});

test('1A: a duffel_test_ token never yields a VERIFIED price, even if an offer claims live_mode', async () => {
  const original = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_test_fake_for_unit_test';
  mock.method(flightsAdapter, 'searchFlights', async () => ({
    configured: true, error: null, source: 'Duffel', checkedAt: '2026-11-30T00:00:00.000Z', results: [mapFlightOffer(buildMspLasRoundTripOffer({ live_mode: true }))],
  }));
  try {
    const rows = await buildDealBoard({ profile: DEFAULT_PROFILE, startDate: JANUARY_THURSDAY, filter: 'warm' });
    assert.ok(rows.some((r) => r.flightSource === 'Duffel'));
    assert.ok(rows.every((r) => r.flightPrice?.amount == null && r.flightPrice?.label !== 'VERIFIED'));
  } finally {
    if (original === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = original;
  }
});

const auth = (pw) => ({ Authorization: `Basic ${Buffer.from(`admin:${pw}`).toString('base64')}` });

test('1A: profile changes are refused without the admin password', async () => {
  await withServer(async (base) => {
    const put = await fetch(`${base}/api/profile`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: base }, body: '{"travelers":9}' });
    assert.equal(put.status, 401);
    const wrong = await fetch(`${base}/api/profile`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: base, ...auth('wrong') }, body: '{"travelers":9}' });
    assert.equal(wrong.status, 401);
    const reset = await fetch(`${base}/api/profile/reset`, { method: 'POST', headers: { Origin: base } });
    assert.equal(reset.status, 401);
    const form = await fetch(`${base}/profile`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: 'travelers=9', redirect: 'manual' });
    assert.equal(form.status, 401);
    const view = await fetch(`${base}/?tab=profile`);
    assert.equal(view.status, 401);
    const profile = await (await fetch(`${base}/api/profile`)).json();
    assert.equal(profile.travelers, 2);
  }, { ADMIN_PASSWORD: 'secret-for-test' });
});

test('1A: with no ADMIN_PASSWORD configured, profile editing is off (fails closed)', async () => {
  await withServer(async (base) => {
    const put = await fetch(`${base}/api/profile`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: base, ...auth('') }, body: '{"travelers":9}' });
    assert.equal(put.status, 403);
    const html = await (await fetch(`${base}/?tab=profile`)).text();
    assert.match(html, /Profile editing is turned off/);
    assert.doesNotMatch(html, /class="profile-form"/);
  }, { ADMIN_PASSWORD: undefined });
});

test('1A: the profile form rejects a cross-site submission even with valid credentials', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://evil.example', ...auth('secret-for-test') },
      body: 'travelers=9',
      redirect: 'manual',
    });
    assert.equal(res.status, 403);
  }, { ADMIN_PASSWORD: 'secret-for-test' });
});

test('1A: JSON profile endpoints refuse cross-site or Origin-less requests, even with the right password', async () => {
  await withServer(async (base) => {
    const json = { 'Content-Type': 'application/json', ...auth('secret-for-test') };
    const cross = await fetch(`${base}/api/profile`, { method: 'PUT', headers: { ...json, Origin: 'https://evil.example' }, body: '{"travelers":9}' });
    assert.equal(cross.status, 403);
    const noOrigin = await fetch(`${base}/api/profile`, { method: 'PUT', headers: json, body: '{"travelers":9}' });
    assert.equal(noOrigin.status, 403);
    const resetCross = await fetch(`${base}/api/profile/reset`, { method: 'POST', headers: { ...auth('secret-for-test'), Origin: 'https://evil.example' } });
    assert.equal(resetCross.status, 403);
    const same = await fetch(`${base}/api/profile`, { method: 'PUT', headers: { ...json, Origin: base }, body: '{"travelers":3}' });
    assert.equal(same.status, 200);
    const resetSame = await fetch(`${base}/api/profile/reset`, { method: 'POST', headers: { ...auth('secret-for-test'), Origin: base } });
    assert.equal(resetSame.status, 200);
    assert.equal((await resetSame.json()).travelers, 2);
  }, { ADMIN_PASSWORD: 'secret-for-test' });
});

test('1A: the admin password never appears in responses or logs', async () => {
  const logged = [];
  mock.method(console, 'log', (...a) => logged.push(a.join(' ')));
  mock.method(console, 'error', (...a) => logged.push(a.map(String).join(' ')));
  await withServer(async (base) => {
    const bodies = [];
    for (const pw of ['secret-for-test', 'wrong-guess-123']) {
      for (const [path, method] of [['/api/profile', 'PUT'], ['/api/profile/reset', 'POST'], ['/?tab=profile', 'GET']]) {
        const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Origin: base, ...auth(pw) }, body: method === 'GET' ? undefined : '{"travelers":2}' });
        bodies.push(await res.text(), JSON.stringify([...res.headers]));
      }
    }
    const all = bodies.join('\n') + logged.join('\n');
    assert.doesNotMatch(all, /secret-for-test|wrong-guess-123/);
    assert.doesNotMatch(all, new RegExp(Buffer.from('admin:secret-for-test').toString('base64')));
  }, { ADMIN_PASSWORD: 'secret-for-test' });
});

test('1A: search APIs are rate limited per client', async () => {
  await withServer(async (base) => {
    let last;
    for (let i = 0; i < 4; i++) {
      last = await fetch(`${base}/recommendations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: '2027-01-14' }) });
    }
    assert.equal(last.status, 429);
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
  }, { LIVE_DATA_RATE_LIMIT_PER_MINUTE: '3' });
});
