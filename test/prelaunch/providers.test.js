/**
 * Pre-launch provider and internal failure scenarios (REQ-43). Every provider is a MOCKED
 * stand-in (TEST DATA); nothing here touches the network. Each test starts from empty storage so
 * cached photos or weather from another test can never hide a failure.
 */
const { test, beforeEach, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
require('./helpers'); // temporary DATA_DIR before any store is used
const store = require('../../src/advisor/store');
const usageMeter = require('../../src/advisor/usageMeter');
const imageService = require('../../src/advisor/imageService');
const climateService = require('../../src/advisor/climateService');
const { buildReport } = require('../../src/advisor/planService');
const { parseWithRules } = require('../../src/advisor/intentParser');
const engine = require('../../src/intelligence/engine');
const evidence = require('../../src/advisor/evidence');
const { calculateTripCost } = require('../../src/advisor/costCalculator');
const catalog = require('../../src/data/advisorCatalog');
const duffelClient = require('../../src/adapters/duffel/duffelClient');
const flightsAdapter = require('../../src/adapters/flights/flightsAdapter');
const { tryConsumeBudget } = require('../../src/services/callBudget');
const { buildMspLasRoundTripOffer } = require('../fixtures/duffelOffer');
const { BENCHMARK_REQUEST, TODAY, commonsCategoryResponse, jsonResponse } = require('../fixtures/advisorFixtures');
const { recordActual, recordCase } = require('../helpers/testCenter');

const MOCKED = 'MOCKED';
// A real catalog subject, so the image service really asks the (MOCKED) photo provider.
const OPT = catalog.OPTIONS[0];
const SUBJECT = { type: OPT.type, id: OPT.id, name: OPT.shortName, imageSpecs: OPT.images };
const POINT = { name: 'TEST DATA Cancun', lat: 21.16, lon: -86.85 };
const WINDOW = { start: '2027-01-10', end: '2027-01-17' };

beforeEach(() => {
  store.resetForTests();
  delete process.env.DUFFEL_ACCESS_TOKEN;
  process.env.PROVIDER_TIMEOUT_MS = '12000';
});
afterEach(() => mock.restoreAll());

/** fetch stand-in: each provider answers with the given behaviour. */
function providerFetch({ commons = 'ok', archive = 'ok', marine = 'ok' } = {}) {
  const calls = [];
  const answer = async (how, url, ok) => {
    if (how === 'ok') return ok();
    if (how === 'throw') throw new Error('TEST DATA: connect ECONNREFUSED');
    if (how === 'hang') return new Promise(() => {});
    if (how === 'empty') return jsonResponse({});
    if (how === '500') return jsonResponse({ error: 'TEST DATA server error' }, 500);
    if (how === '503') return jsonResponse({}, 503);
    if (how === 'badjson') return { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); } };
    if (typeof how === 'function') return how(url);
    throw new Error(`unknown behaviour ${how}`);
  };
  const fn = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://commons.wikimedia.org/')) {
      const cat = decodeURIComponent(new URL(u).searchParams.get('gcmtitle') || '').replace(/^Category:/, '');
      return answer(commons, u, () => jsonResponse(commonsCategoryResponse(cat, 3)));
    }
    if (u.startsWith('https://archive-api.open-meteo.com/')) {
      return answer(archive, u, () => jsonResponse({ daily: { temperature_2m_max: [28.4, 28.1, 27.9], temperature_2m_min: [22.0, 21.8, 22.3], precipitation_sum: [0.4, 1.2, 0] } }));
    }
    if (u.startsWith('https://marine-api.open-meteo.com/')) {
      return answer(marine, u, () => jsonResponse({ daily: { sea_surface_temperature_max: [26.5, 26.4, 26.6] } }));
    }
    throw new Error(`TEST DATA: unexpected network call ${u}`);
  };
  fn.calls = calls;
  return fn;
}

const benchmark = () => parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
const noNaN = (v) => !JSON.stringify(v).includes('NaN') && !JSON.stringify(v).includes('null°');

test('[REQ-43][TC-PRV-001] Photo provider unreachable', async (t) => {
  recordCase(t, { input: 'Wikimedia Commons throws ECONNREFUSED', expected: 'plan completes; photos ERROR; no crash', mode: MOCKED });
  const { report } = await buildReport(benchmark(), { fetchImpl: providerFetch({ commons: 'throw' }) });
  const statuses = report.options.map((o) => o.images.status);
  recordActual(t, { options: report.options.length, imageStatuses: statuses });
  assert.ok(report.options.length >= 3);
  assert.ok(statuses.every((s) => s === 'ERROR'));
  assert.ok(report.options.every((o) => o.images.images.length === 0));
});

test('[REQ-43][TC-PRV-002] Photo provider returns nothing', async (t) => {
  recordCase(t, { input: 'Wikimedia Commons answers with no files', expected: 'no stand-in photo', mode: MOCKED });
  const fetchImpl = providerFetch({ commons: 'empty' });
  const r = await imageService.getImagesForSubject(SUBJECT, { fetchImpl });
  recordActual(t, { ...r, providerCalls: fetchImpl.calls.length });
  assert.ok(fetchImpl.calls.length > 0, 'the photo provider was really asked');
  assert.equal(r.status, 'NONE');
  assert.deepEqual(r.images, []);
});

test('[REQ-43][TC-PRV-003] Photo provider returns HTTP 500', async (t) => {
  recordCase(t, { input: 'Wikimedia Commons HTTP 500', expected: 'no photos; error logged for the admin', mode: MOCKED });
  const r = await imageService.getImagesForSubject(SUBJECT, { fetchImpl: providerFetch({ commons: '500' }) });
  const errors = usageMeter.recentProviderErrors(10);
  recordActual(t, { status: r.status, images: r.images.length, errors });
  assert.equal(r.images.length, 0);
  assert.ok(['ERROR', 'NONE'].includes(r.status));
  assert.ok(errors.some((e) => e.provider === 'Wikimedia Commons'), 'error logged');
});

test('[REQ-43][TC-PRV-004] Photo provider returns broken JSON', async (t) => {
  recordCase(t, { input: 'Wikimedia Commons body is not JSON', expected: 'no crash, no photos', mode: MOCKED });
  const fetchImpl = providerFetch({ commons: 'badjson' });
  const r = await imageService.getImagesForSubject(SUBJECT, { fetchImpl });
  recordActual(t, { status: r.status, images: r.images.length, providerCalls: fetchImpl.calls.length });
  assert.ok(fetchImpl.calls.length > 0, 'the photo provider was really asked');
  assert.equal(r.images.length, 0);
  assert.ok(['ERROR', 'NONE'].includes(r.status));
});

test('[REQ-43][TC-PRV-005] Photo with a license that does not allow commercial use', async (t) => {
  recordCase(t, { input: 'Commons files licensed CC BY-NC 4.0 and CC BY-ND 4.0', expected: 'both rejected', mode: MOCKED });
  for (const license of ['CC BY-NC 4.0', 'CC BY-ND 4.0']) {
    store.resetForTests();
    const fetchImpl = providerFetch({ commons: (u) => jsonResponse(commonsCategoryResponse(decodeURIComponent(new URL(u).searchParams.get('gcmtitle')), 3, { license })) });
    const r = await imageService.getImagesForSubject(SUBJECT, { fetchImpl });
    recordActual(t, { license, images: r.images.length, status: r.status, providerCalls: fetchImpl.calls.length });
    assert.ok(fetchImpl.calls.length > 0, 'the photo provider was really asked');
    assert.equal(r.images.length, 0, `${license} must be rejected`);
  }
});

test('[REQ-43][TC-PRV-006] Weather provider returns HTTP 503', async (t) => {
  recordCase(t, { input: 'Open-Meteo archive and marine HTTP 503', expected: 'available:false with a reason', mode: MOCKED });
  const c = await climateService.getClimate(POINT, WINDOW, { fetchImpl: providerFetch({ archive: '503', marine: '503' }), now: TODAY.getTime() });
  recordActual(t, c);
  assert.equal(c.available, false);
  assert.ok(c.reason && c.reason.length > 5);
});

test('[REQ-43][TC-PRV-007] Weather provider returns a body without data', async (t) => {
  recordCase(t, { input: 'Open-Meteo answers {} ', expected: 'unavailable; no NaN or made-up temperature', mode: MOCKED });
  const c = await climateService.getClimate(POINT, WINDOW, { fetchImpl: providerFetch({ archive: 'empty', marine: 'empty' }), now: TODAY.getTime() });
  recordActual(t, c);
  assert.equal(c.available, false);
  assert.ok(noNaN(c));
});

test('[REQ-43][TC-PRV-008] Weather provider returns text and nulls instead of numbers', async (t) => {
  recordCase(t, { input: 'temperature arrays hold "hot", null and one real number', expected: 'bad values ignored; no NaN', mode: MOCKED });
  const weird = () => jsonResponse({ daily: { temperature_2m_max: ['hot', null, 28], temperature_2m_min: [null, 'cold', 22], precipitation_sum: ['x', null, 0] } });
  const c = await climateService.getClimate(POINT, WINDOW, { fetchImpl: providerFetch({ archive: weird, marine: () => jsonResponse({ daily: { sea_surface_temperature_max: ['warm', null] } }) }), now: TODAY.getTime() });
  recordActual(t, c);
  assert.ok(noNaN(c), 'no NaN anywhere');
  if (c.available) {
    for (const v of Object.values(c).filter((x) => typeof x === 'number')) assert.ok(Number.isFinite(v));
  }
});

test('[REQ-43][TC-PRV-009] Weather provider never answers', async (t) => {
  process.env.PROVIDER_TIMEOUT_MS = '150';
  recordCase(t, { input: 'Open-Meteo never answers; provider time limit 150 ms', expected: 'labeled timeout fallback; plan completes', mode: MOCKED });
  const started = Date.now();
  const { report } = await buildReport(benchmark(), { fetchImpl: providerFetch({ archive: 'hang', marine: 'hang' }) });
  const ms = Date.now() - started;
  const reasons = [...new Set(report.options.map((o) => o.climate.reason))];
  recordActual(t, { ms, reasons, options: report.options.length });
  assert.ok(report.options.length >= 3);
  assert.ok(report.options.every((o) => o.climate.available === false));
  assert.ok(reasons.some((r) => /timed out/i.test(r)));
  assert.ok(ms < 8000, `finished in ${ms} ms`);
});

test('[REQ-43][TC-PRV-010] Photo provider never answers', async (t) => {
  process.env.PROVIDER_TIMEOUT_MS = '150';
  recordCase(t, { input: 'Wikimedia Commons never answers; provider time limit 150 ms', expected: 'labeled timeout fallback; plan completes', mode: MOCKED });
  const started = Date.now();
  const { report } = await buildReport(benchmark(), { fetchImpl: providerFetch({ commons: 'hang' }) });
  const ms = Date.now() - started;
  recordActual(t, { ms, imageStatuses: report.options.map((o) => o.images.status) });
  assert.ok(report.options.every((o) => o.images.status === 'ERROR' && o.images.images.length === 0));
  assert.ok(ms < 8000, `finished in ${ms} ms`);
});

test('[REQ-43][TC-PRV-011] Every provider fails at once', async (t) => {
  recordCase(t, { input: 'Commons throws, Open-Meteo 503, no flight provider', expected: 'options still listed; nothing labeled verified live', mode: MOCKED });
  const { report } = await buildReport(benchmark(), { fetchImpl: providerFetch({ commons: 'throw', archive: '503', marine: '503' }) });
  const statuses = report.options.flatMap((o) => (o.cost?.lines || []).map((l) => l.status));
  recordActual(t, { options: report.options.length, statusCounts: statuses.reduce((m, s) => ({ ...m, [s]: (m[s] || 0) + 1 }), {}), recommendation: Boolean(report.recommendation) });
  assert.ok(report.options.length >= 3);
  assert.ok(!statuses.includes('VERIFIED_LIVE'), 'no price may be verified live without a live provider');
  assert.ok(report.recommendation, 'a recommendation is still made, from labeled estimates');
});

test('[REQ-43][TC-PRV-012] Provider failures are recorded for the admin', async (t) => {
  recordCase(t, { input: 'Open-Meteo throws during a plan', expected: 'provider error log names Open-Meteo', mode: MOCKED });
  await buildReport(benchmark(), { fetchImpl: providerFetch({ archive: 'throw', marine: 'throw' }) });
  const errors = usageMeter.recentProviderErrors(50);
  recordActual(t, errors.slice(0, 3));
  assert.ok(errors.some((e) => e.provider === 'Open-Meteo' && e.at && e.message));
});

test('[REQ-43][TC-PRV-013] Flight provider network error', async (t) => {
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_test_TEST_DATA';
  recordCase(t, { input: 'Duffel client throws a network error', expected: 'no flights; real error; nothing made up', mode: MOCKED });
  mock.method(duffelClient, 'searchFlightOffers', async () => { throw new Error('TEST DATA: socket hang up'); });
  const r = await flightsAdapter.searchFlights({ origin: 'MSP', destination: 'CUN', departDate: '2027-01-10', returnDate: '2027-01-17', travelers: 2 });
  recordActual(t, r);
  assert.equal(r.configured, true);
  assert.deepEqual(r.results, []);
  assert.match(r.error, /socket hang up/);
});

test('[REQ-43][TC-PRV-014] Flight offer missing its price', async (t) => {
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_test_TEST_DATA';
  recordCase(t, { input: 'Duffel offer with total_amount removed', expected: 'price null, never 0', mode: MOCKED });
  const offer = buildMspLasRoundTripOffer();
  delete offer.total_amount;
  mock.method(duffelClient, 'searchFlightOffers', async () => ({ offers: [offer] }));
  const r = await flightsAdapter.searchFlights({ origin: 'MSP', destination: 'LAS', departDate: '2027-01-10', returnDate: '2027-01-17' });
  recordActual(t, { totalPrice: r.results[0].totalPrice });
  assert.equal(r.results[0].totalPrice, null);
});

test('[REQ-43][TC-PRV-015] Flight offer in another currency', async (t) => {
  recordCase(t, { input: 'A flight price of 900 EUR for a USD budget', expected: 'kept as EUR; the line is Unverified and not added to the USD total', mode: MOCKED });
  const offer = buildMspLasRoundTripOffer();
  offer.total_currency = 'EUR';
  const mapped = require('../../src/adapters/flights/mapFlightOffer').mapFlightOffer(offer);
  const option = catalog.OPTIONS.find((o) => o.type !== 'cruise') || catalog.OPTIONS[0];
  const cost = calculateTripCost({ option, accommodationId: option.accommodations?.[0]?.id, profile: benchmark(), flightObservation: { amount: 900, currency: 'EUR', basis: 'total', status: 'VERIFIED_LIVE', provider: 'TEST DATA airline', observedAt: TODAY.toISOString(), maxAgeDays: 1 }, now: TODAY.getTime() });
  const flights = cost.lines.find((l) => l.key === 'flights');
  recordActual(t, { mappedCurrency: mapped.currency, flightLine: { status: flights.status, total: flights.total, note: flights.note } });
  assert.equal(mapped.currency, 'EUR');
  assert.equal(flights.status, 'UNVERIFIED');
  assert.equal(flights.total, null);
  assert.match(flights.note, /EUR/);
});

test('[REQ-43][TC-PRV-016] Stale live price', async (t) => {
  recordCase(t, { input: 'VERIFIED_LIVE price observed 3 days ago, freshness 1 day', expected: 'shown as Advertised, not Verified live', mode: MOCKED });
  const a = evidence.assess({ amount: 500, currency: 'USD', basis: 'total', status: 'VERIFIED_LIVE', observedAt: new Date(TODAY.getTime() - 3 * 86400000).toISOString(), maxAgeDays: 1 }, { now: TODAY.getTime() });
  recordActual(t, a);
  assert.equal(a.effectiveStatus, 'ADVERTISED');
  assert.equal(a.stale, true);
  assert.equal(a.label, 'Advertised price');
});

test('[REQ-43][TC-PRV-017] Missing price', async (t) => {
  recordCase(t, { input: 'Advertised observation with amount null', expected: 'Unverified, never a number', mode: MOCKED });
  const a = evidence.assess({ amount: null, currency: 'USD', basis: 'total', status: 'ADVERTISED', observedAt: TODAY.toISOString() }, { now: TODAY.getTime() });
  recordActual(t, a);
  assert.equal(a.effectiveStatus, 'UNVERIFIED');
  assert.equal(a.amount, null);
});

test('[REQ-43][TC-PRV-018] Providers listed are only the ones actually contacted', async (t) => {
  recordCase(t, { input: 'Unified search with MOCKED providers', expected: 'every provider listed with calls was really called; none invented', mode: MOCKED });
  const fetchImpl = providerFetch();
  const run = await engine.run('TEST DATA warm beach trip from Minneapolis for 2 in January 2027 under $3000', { today: TODAY, fetchImpl, dataMode: 'MOCKED' });
  const calledHosts = new Set(fetchImpl.calls.map((u) => new URL(u).host));
  const listed = run.providers.filter((p) => p.calls > 0);
  const claimed = run.providers.map((p) => ({ name: p.name, mode: p.mode, calls: p.calls }));
  recordActual(t, { calledHosts: [...calledHosts], claimed });
  const tracedCalls = run.providerCalls.length;
  assert.equal(tracedCalls, fetchImpl.calls.length, 'every traced call is a real call and vice versa');
  assert.equal(listed.reduce((n, p) => n + p.calls, 0), fetchImpl.calls.length);
  for (const p of run.providers.filter((x) => x.calls === 0)) assert.ok(['CACHED', 'NOT_CONFIGURED', 'NOT_CALLED'].includes(p.mode), `${p.name} has no calls so must say so (${p.mode})`);
  for (const p of listed) assert.equal(p.mode === 'ERROR' ? 'ERROR' : p.mode, p.failed === p.calls ? 'ERROR' : 'MOCKED');
});

test('[REQ-43][TC-PRV-019] Two providers disagree on a price', async (t) => {
  recordCase(t, { input: 'Two ADVERTISED prices, $800 and $950', expected: '$950 used; disagreement shown', mode: MOCKED });
  const r = evidence.reconcile([
    { amount: 800, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'TEST DATA A', observedAt: TODAY.toISOString() },
    { amount: 950, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'TEST DATA B', observedAt: TODAY.toISOString() },
  ], { now: TODAY.getTime() });
  recordActual(t, { chosen: r.chosen.amount, discrepancy: r.discrepancy });
  assert.equal(r.chosen.amount, 950);
  assert.ok(r.discrepancy);
  assert.match(r.discrepancy.note, /disagree/);
});

test('[REQ-43][TC-PRV-020] Weekly provider call limit reached', async (t) => {
  const provider = `TEST-DATA-provider-${process.pid}-${Date.now()}`;
  recordCase(t, { input: `${provider} with a limit of 2 calls`, expected: 'third call refused', mode: MOCKED });
  const results = [tryConsumeBudget(provider, 2), tryConsumeBudget(provider, 2), tryConsumeBudget(provider, 2)];
  recordActual(t, results);
  assert.deepEqual(results.map((r) => r.allowed), [true, true, false]);
  assert.equal(results[2].remaining, 0);
});
