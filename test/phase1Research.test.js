/**
 * Phase 1 (2026-12-03): wider research from free sources, customer quotes and the fuller cost
 * engine. Every provider here is a clearly labeled TEST FIXTURE (MOCKED); no network calls.
 */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-phase1-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const { clearCacheForTests } = require('../src/services/liveDataCache');
const { resetBudgetForTests } = require('../src/services/callBudget');
const registry = require('../src/adapters/registry');
const { gatedCall } = require('../src/adapters/providerGate');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport, assemble } = require('../src/advisor/planService');
const { calculateTripCost } = require('../src/advisor/costCalculator');
const quotes = require('../src/advisor/quotes');
const catalog = require('../src/data/advisorCatalog');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, jsonResponse, recordActual } = require('./fixtures/advisorFixtures');

const profile = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });

/* ---------- TEST FIXTURES: provider replies ---------- */

// One recent fare for every day of the requested month (price 300 + day), plus a cheaper fare far
// outside the window that must NOT be picked.
function travelpayoutsReply(dest, month) {
  const rows = Array.from({ length: 28 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    const r = String(Math.min(28, i + 8)).padStart(2, '0');
    return { origin: 'MSP', destination: dest, price: 300 + i + 1, airline: 'SY', departure_at: `${month}-${d}T07:00:00-06:00`, return_at: `${month}-${r}T19:00:00-05:00`, transfers: 0, link: `/search/MSP${d}01${dest}${r}011?t=fixture` };
  });
  rows.push({ origin: 'MSP', destination: dest, price: 99, airline: 'F9', departure_at: '2027-03-20T07:00:00-06:00', return_at: '2027-03-24T19:00:00-05:00', transfers: 1, link: '/search/far-away-date' });
  return { success: true, currency: 'usd', data: rows };
}
const VIATOR_DESTINATIONS = { data: [
  { destinationId: 631, destinationName: 'Cancun', destinationType: 'CITY' },
  { destinationId: 4413, destinationName: 'Cozumel', destinationType: 'CITY' },
  { destinationId: 662, destinationName: 'Miami', destinationType: 'CITY' },
  { destinationId: 761, destinationName: 'Nassau', destinationType: 'CITY' },
] };
function viatorProducts(destId) {
  return { totalCount: 3, products: [
    { productCode: `FX${destId}A`, title: 'TEST FIXTURE snorkel tour', productUrl: `https://www.viator.com/tours/fixture-${destId}-a`, pricing: { summary: { fromPrice: 60 }, currency: 'USD' }, reviews: { combinedAverageRating: 4.8, totalReviews: 900 } },
    { productCode: `FX${destId}B`, title: 'TEST FIXTURE ruins day trip', productUrl: `https://www.viator.com/tours/fixture-${destId}-b`, pricing: { summary: { fromPrice: 110 }, currency: 'USD' }, reviews: { combinedAverageRating: 4.7, totalReviews: 400 } },
    { productCode: `FX${destId}C`, title: 'TEST FIXTURE catamaran', productUrl: `https://www.viator.com/tours/fixture-${destId}-c`, pricing: { summary: { fromPrice: 140 }, currency: 'USD' }, reviews: { combinedAverageRating: 4.9, totalReviews: 1200 } },
  ] };
}
function liteapiReply(hotelName) {
  return {
    data: [{ hotelId: 'lpFX1', roomTypes: [{ offerId: 'o1', rates: [
      { name: 'Deluxe Ocean View', boardName: 'All Inclusive', retailRate: { total: [{ amount: 2480, currency: 'USD' }] }, cancellationPolicies: { refundableTag: 'RFN' } },
      { name: 'Standard', boardName: 'All Inclusive', retailRate: { total: [{ amount: 2210, currency: 'USD' }] }, cancellationPolicies: { refundableTag: 'NRFN' } },
    ] }] }],
    hotels: [{ id: 'lpFX1', name: hotelName || 'Fixture Beach Hotel' }],
  };
}

/** Routes the three Phase 1 providers to fixtures (or failures); everything else to fakeFetch. */
function phase1Fetch({ fail = false } = {}) {
  const base = fakeFetch();
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.travelpayouts.com/') || u.startsWith('https://api.viator.com/') || u.startsWith('https://api.liteapi.travel/')) {
      calls.push({ url: u, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null, method: init.method || 'GET' });
      if (fail) return jsonResponse({ message: 'TEST FIXTURE: provider down' }, 503);
      if (u.startsWith('https://api.travelpayouts.com/')) return jsonResponse(travelpayoutsReply(new URL(u).searchParams.get('destination'), new URL(u).searchParams.get('departure_at')));
      if (u.endsWith('/v1/taxonomy/destinations')) return jsonResponse(VIATOR_DESTINATIONS);
      if (u.endsWith('/products/search')) return jsonResponse(viatorProducts(JSON.parse(init.body).filtering.destination));
      if (u.endsWith('/hotels/rates')) return jsonResponse(liteapiReply(JSON.parse(init.body).hotelName));
    }
    return base(url, init);
  };
  fn.calls = calls;
  return fn;
}

function withKeys(keys, fn) {
  const saved = {};
  for (const k of Object.keys(keys)) { saved[k] = process.env[k]; process.env[k] = keys[k]; }
  return Promise.resolve().then(fn).finally(() => {
    for (const k of Object.keys(keys)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });
}

const KEYS = { TRAVELPAYOUTS_TOKEN: 'fixture-tp-token', VIATOR_API_KEY: 'fixture-viator-key', LITEAPI_KEY: 'sand_fixture-key' };

beforeEach(() => {
  clearCacheForTests();
  resetBudgetForTests();
  store.resetForTests();
});

test('[REQ-16][TC-REQ16-001] provider registry lists every source with its state, access, cost and terms date', (t) => {
  const off = registry.list();
  const byId = Object.fromEntries(off.map((p) => [p.id, p]));
  recordActual(t, off.map((p) => ({ id: p.id, state: p.state, products: p.products, termsCheckedAt: p.termsCheckedAt })));
  for (const id of ['duffel', 'travelpayouts', 'liteapi', 'viator', 'catalog', 'customer_quotes', 'cruise_partner', 'booking_com']) assert.ok(byId[id], `${id} is listed`);
  for (const p of off) {
    assert.ok(p.access && p.cost && p.priceStatus, `${p.id} states access, cost and price status`);
    assert.match(p.termsCheckedAt, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(byId.travelpayouts.state, 'OFF');
  assert.equal(byId.viator.state, 'OFF');
  assert.equal(byId.liteapi.state, 'OFF');
  assert.equal(byId.cruise_partner.state, 'NOT AVAILABLE');
  return withKeys(KEYS, () => {
    const on = Object.fromEntries(registry.list().map((p) => [p.id, p]));
    assert.equal(on.travelpayouts.state, 'CONNECTED');
    assert.match(on.liteapi.state, /^SANDBOX/);
    assert.ok(!JSON.stringify(registry.list()).includes('fixture-viator-key'), 'keys are never shown');
  });
});

test('[REQ-16][TC-REQ16-002] recent Aviasales fares are ADVERTISED per traveler, matched to the dates, and replace the estimate', async (t) => {
  await withKeys({ TRAVELPAYOUTS_TOKEN: KEYS.TRAVELPAYOUTS_TOKEN }, async () => {
    const f = phase1Fetch();
    const { report } = await buildReport(profile, { fetchImpl: f });
    const tpCalls = f.calls.filter((c) => c.url.includes('travelpayouts'));
    const resort = report.options.find((o) => o.id === 'riu-cancun-ai');
    const line = resort.cost.lines.find((l) => l.key === 'flights');
    recordActual(t, { calls: tpCalls.length, firstUrl: tpCalls[0]?.url, flightLine: { status: line.status, unit: line.unitAmount, basis: line.basis, total: line.total, provider: line.evidence.provider, source: line.evidence.sourceUrl } });
    assert.ok(tpCalls.length >= 1);
    assert.ok(!tpCalls.some((c) => c.url.includes('fixture-tp-token')), 'token is sent in a header, not the URL');
    assert.equal(tpCalls[0].headers['X-Access-Token'], KEYS.TRAVELPAYOUTS_TOKEN);
    assert.equal(line.status, 'ADVERTISED');
    assert.notEqual(line.status, 'VERIFIED_LIVE');
    const day = Number(resort.dates.start.slice(8, 10));
    assert.equal(line.unitAmount, 300 + day, 'the fare on the travel date is used, not the cheaper one months later');
    assert.equal(line.basis, 'per_person');
    assert.equal(line.total, (300 + day) * 2);
    assert.match(line.evidence.sourceUrl, /^https:\/\/www\.aviasales\.com\/search\//);
    assert.ok(resort.providerChecks.some((c) => c.provider.includes('Travelpayouts') && c.status === 'FOUND'));
  });
});

test('[REQ-16][TC-REQ16-003] Viator tours are listed with links and price the optional excursion line as ADVERTISED', async (t) => {
  await withKeys({ VIATOR_API_KEY: KEYS.VIATOR_API_KEY }, async () => {
    const f = phase1Fetch();
    const { report } = await buildReport(profile, { fetchImpl: f });
    const resort = report.options.find((o) => o.id === 'riu-cancun-ai');
    const exc = resort.cost.optionalLines.find((l) => l.key === 'excursions');
    const search = f.calls.find((c) => c.url.endsWith('/products/search') && c.body.filtering.destination === '631');
    recordActual(t, { activities: resort.activities.map((a) => ({ title: a.title, fromPrice: a.fromPrice, url: a.url })), excursionLine: { status: exc.status, unit: exc.unitAmount, total: exc.total, provider: exc.evidence.provider }, headers: { accept: search.headers.Accept, key: Boolean(search.headers['exp-api-key']) } });
    assert.equal(search.headers.Accept, 'application/json;version=2.0');
    assert.ok(search, 'Cancun destination id from Viator\'s own list is searched');
    assert.equal(f.calls.filter((c) => c.url.endsWith('/v1/taxonomy/destinations')).length, 1, 'destination list is fetched once and reused');
    assert.equal(resort.activities.length, 3);
    assert.ok(resort.activities.every((a) => a.url.startsWith('https://www.viator.com/') && a.status === 'ADVERTISED'));
    assert.equal(exc.status, 'ADVERTISED');
    assert.equal(exc.unitAmount, 110, 'middle price, not the cheapest');
    assert.equal(exc.total, 220);
    assert.ok(!resort.cost.lines.some((l) => l.key === 'excursions'), 'excursions stay optional and are not in the total');
  });
});

test('[REQ-16][TC-REQ16-004] LiteAPI sandbox rates are never shown as prices; a production key gives VERIFIED_LIVE', async (t) => {
  const sandbox = await withKeys({ LITEAPI_KEY: 'sand_fixture-key' }, () => buildReport(profile, { fetchImpl: phase1Fetch() }));
  const sbResort = sandbox.report.options.find((o) => o.id === 'riu-cancun-ai');
  const sbLine = sbResort.cost.lines.find((l) => l.key === 'accommodation');
  clearCacheForTests();
  resetBudgetForTests();
  const live = await withKeys({ LITEAPI_KEY: 'prod_fixture-key' }, () => buildReport(profile, { fetchImpl: phase1Fetch() }));
  const lvResort = live.report.options.find((o) => o.id === 'riu-cancun-ai');
  const firstAcc = lvResort.accommodation[0];
  const lvLine = firstAcc.cost.lines.find((l) => l.key === 'accommodation');
  recordActual(t, { sandbox: { check: sbResort.providerChecks, status: sbLine.status, provider: sbLine.evidence?.provider }, production: { status: lvLine.status, total: lvLine.total, provider: lvLine.evidence.provider } });
  assert.ok(sbResort.providerChecks.some((c) => c.provider === 'LiteAPI' && c.status === 'SANDBOX_ONLY'));
  assert.ok(!/LiteAPI/.test(sbLine.evidence?.provider || ''), 'sandbox rate is not used as a price');
  assert.match(sandbox.report.providers.hotels, /sandbox/i);
  assert.equal(lvLine.status, 'VERIFIED_LIVE');
  assert.equal(lvLine.total, 2210, 'cheapest room for the whole stay');
  assert.match(lvLine.evidence.provider, /LiteAPI/);
  assert.ok(!live.report.options.filter((o) => o.type === 'cruise').some((o) => o.providerChecks.some((c) => c.provider === 'LiteAPI')), 'cruises are never searched as hotels');
});

test('[REQ-16][TC-REQ16-005] provider failures and spent weekly limits never break the plan or invent prices', async (t) => {
  const failed = await withKeys(KEYS, () => buildReport(profile, { fetchImpl: phase1Fetch({ fail: true }) }));
  const resort = failed.report.options.find((o) => o.id === 'riu-cancun-ai');
  let called = false;
  const capped = await gatedCall({ provider: 'FixtureProviderNoBudget', cacheKey: `fixture:${Date.now()}`, ttlMs: 1000, weeklyCap: 0, call: () => { called = true; return 1; } });
  recordActual(t, { options: failed.report.options.length, checks: resort.providerChecks, flightStatus: resort.cost.lines.find((l) => l.key === 'flights').status, capped: capped.status, calledAfterCap: called });
  assert.ok(failed.report.options.length >= 3, 'plan still completes');
  assert.ok(resort.providerChecks.length >= 3);
  assert.ok(resort.providerChecks.every((c) => c.status === 'ERROR' && /503/.test(c.note)));
  assert.equal(resort.cost.lines.find((l) => l.key === 'flights').status, 'ESTIMATED', 'falls back to the labeled planning fare');
  assert.equal(resort.activities.length, 0);
  assert.equal(capped.status, 'BUDGET_EXHAUSTED');
  assert.equal(called, false, 'no call is made once the weekly limit is spent');
});

test('[REQ-16][TC-REQ16-006] cost engine adds seats, Wi-Fi, drinks, rental car and a low-to-high range without counting unknowns', (t) => {
  const cruise = catalog.OPTIONS.find((o) => o.id === 'carnival-breeze-galveston-5n');
  const beach = catalog.OPTIONS.find((o) => o.id === 'miami-beach-flight-hotel');
  const resort = catalog.OPTIONS.find((o) => o.id === 'riu-cancun-ai');
  const cc = calculateTripCost({ option: cruise, profile, nights: 5 });
  const bc = calculateTripCost({ option: beach, profile, nights: 5 });
  const bcCar = calculateTripCost({ option: beach, profile, nights: 5, selections: { rental_car: true } });
  const rc = calculateTripCost({ option: resort, profile, nights: 5 });
  const keys = (c) => c.optionalLines.map((l) => l.key);
  recordActual(t, { cruiseOptional: keys(cc), beachOptional: keys(bc), resortOptional: keys(rc), cruiseRange: cc.range, beachRange: bc.range, carAdded: bcCar.total - bc.total });
  assert.ok(['seats', 'wifi', 'drinks', 'excursions', 'insurance'].every((k) => keys(cc).includes(k)));
  assert.ok(['seats', 'rental_car', 'car_fuel'].every((k) => keys(bc).includes(k)));
  assert.ok(!keys(rc).includes('rental_car') && !keys(rc).includes('wifi'));
  const wifi = cc.optionalLines.find((l) => l.key === 'wifi');
  assert.equal(wifi.status, 'ESTIMATED');
  assert.equal(wifi.total, 20 * 2 * 5);
  assert.equal(bcCar.total - bc.total, (55 + 25) * 5, 'choosing the car adds car and fuel for each day');
  for (const c of [cc, bc, rc]) {
    assert.equal(c.range.low, c.total);
    if (c.missing.length) assert.equal(c.range.high, null, 'unknown top of range when an essential has no price');
    else assert.ok(c.range.high > c.range.low);
    assert.ok(c.notIncluded.every((n) => n.label && n.reason));
  }
  assert.ok(bc.missing.length > 0 && bc.range.high === null, 'Miami hotel has no verified rate, so the range top is unknown');
  assert.ok(bc.notIncluded.some((n) => n.reason === 'No price found yet'));
});

test('[REQ-16][TC-REQ16-007] quotes are validated, used for the trip, and only the owner sees and changes them', async (t) => {
  // Unit: validation and preference over a general advertised price.
  const opts = catalog.OPTIONS;
  assert.equal(quotes.validate({ optionId: 'nope' }, opts).ok, false);
  assert.equal(quotes.validate({ optionId: 'riu-cancun-ai', target: 'accommodation:ocean_view', amount: 'abc', basis: 'total', provider: 'Agent' }, opts).ok, false);
  assert.equal(quotes.validate({ optionId: 'riu-cancun-ai', target: 'accommodation:ocean_view', amount: '100', basis: 'total', provider: 'Agent', quotedOn: '2999-01-01' }, opts).ok, false);
  assert.equal(quotes.validate({ optionId: 'riu-cancun-ai', target: 'accommodation:ocean_view', amount: '100', basis: 'total', provider: 'Agent', sourceUrl: 'javascript:alert(1)' }, opts).ok, false);

  // Integration through the real pages.
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const jar = {};
  const req = async (method, url, form, j = jar) => {
    const h = { Cookie: Object.entries(j).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
    if (method !== 'GET') h.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); j[pair.slice(0, i)] = pair.slice(i + 1); }
    return res;
  };
  try {
    const planRes = await req('POST', '/advisor/plan', { request: BENCHMARK_REQUEST });
    const tripUrl = planRes.headers.get('location').split('?')[0];
    const tripId = tripUrl.split('/').pop();
    const before = store.read((d) => d.trips[tripId]).report.options.find((o) => o.id === 'riu-cancun-ai');
    const beforeLine = before.accommodation.find((a) => a.id === 'ocean_view').cost.lines.find((l) => l.key === 'accommodation');

    const page = await (await req('GET', `${tripUrl}?tab=budget`)).text();
    assert.match(page, /Prices you were quoted/);
    assert.match(page, /name="target_pick"/);

    const add = await req('POST', `${tripUrl}/quotes`, { target_pick: 'riu-cancun-ai|accommodation:ocean_view', amount: '1,980', currency: 'USD', basis: 'total', provider: 'Linda (travel agent)', quotedOn: '2026-12-02', note: 'private note: holds until Friday' });
    assert.equal(add.status, 303);
    assert.match(decodeURIComponent(add.headers.get('location')), /Quote saved/);
    const saved = store.read((d) => d.trips[tripId]);
    const after = saved.report.options.find((o) => o.id === 'riu-cancun-ai');
    const afterLine = after.accommodation.find((a) => a.id === 'ocean_view').cost.lines.find((l) => l.key === 'accommodation');

    const bad = await req('POST', `${tripUrl}/quotes`, { target_pick: 'riu-cancun-ai|accommodation:ocean_view', amount: '-5', basis: 'total', provider: 'X' });
    assert.match(decodeURIComponent(bad.headers.get('location')), /Quote not saved/);

    // Another visitor cannot add a quote to this trip.
    const stranger = await req('POST', `${tripUrl}/quotes`, { target_pick: 'riu-cancun-ai|accommodation:ocean_view', amount: '1', basis: 'total', provider: 'X' }, {});
    assert.equal(stranger.status, 404);

    // Share link: the price is used but the quote list and the private note are not shown.
    const share = await req('POST', `${tripUrl}/share`, {});
    const token = new URL(share.headers.get('location'), base).searchParams.get('share');
    const shared = await (await fetch(`${base}/advisor/s/${token}?tab=budget`)).text();

    const del = await req('POST', `${tripUrl}/quotes/0/delete`, {});
    const removed = store.read((d) => d.trips[tripId]);
    const restoredLine = removed.report.options.find((o) => o.id === 'riu-cancun-ai').accommodation.find((a) => a.id === 'ocean_view').cost.lines.find((l) => l.key === 'accommodation');

    recordActual(t, { before: { status: beforeLine.status, total: beforeLine.total }, withQuote: { status: afterLine.status, total: afterLine.total, provider: afterLine.evidence.provider }, sharedShowsNote: shared.includes('private note'), sharedShowsQuoteForm: shared.includes('Prices you were quoted'), afterRemoval: { status: restoredLine.status, total: restoredLine.total }, history: removed.history.map((h) => h.kind) });
    assert.equal(afterLine.status, 'ADVERTISED');
    assert.equal(afterLine.total, 1980);
    assert.match(afterLine.evidence.provider, /Your quote from Linda/);
    assert.equal(saved.quotes.length, 1);
    assert.ok(!shared.includes('private note'), 'private note never reaches the share link');
    assert.ok(!shared.includes('Prices you were quoted'));
    assert.equal(del.status, 303);
    assert.equal(removed.quotes.length, 0);
    assert.equal(restoredLine.status, beforeLine.status);
    assert.equal(restoredLine.total, beforeLine.total);
    assert.ok(removed.history.some((h) => h.kind === 'quote_added') && removed.history.some((h) => h.kind === 'quote_removed'));
  } finally {
    server.close();
  }
});

test('[REQ-16][TC-REQ16-008] the report says which providers were checked for each option', async (t) => {
  await withKeys(KEYS, async () => {
    const { report, research } = await buildReport(profile, { fetchImpl: phase1Fetch() });
    const again = assemble(profile, research, {});
    const views = require('../src/views/advisorViews');
    const html = views.dashboardPage({ trip: { id: 'fixture', title: 'Fixture', report, saved: false }, user: null, tab: 'sources', readOnly: true });
    recordActual(t, { providers: report.providers, checks: report.options.map((o) => ({ id: o.id, checks: o.providerChecks.map((c) => `${c.provider}:${c.status}`) })) });
    assert.match(report.providers.activities, /Viator/);
    assert.match(report.providers.flights, /Aviasales/);
    assert.match(html, /Provider checks for this trip/);
    assert.deepEqual(again.options.map((o) => o.id).sort(), report.options.map((o) => o.id).sort(), 're-assembling stored research needs no provider calls');
    // The catalog itself is never changed by provider results.
    assert.ok(!catalog.OPTIONS.some((o) => o.extraFlightObservations || o.excursionObservations));
  });
});

before(() => {
  clearCacheForTests();
  resetBudgetForTests();
});
after(() => {
  clearCacheForTests();
  resetBudgetForTests();
});
