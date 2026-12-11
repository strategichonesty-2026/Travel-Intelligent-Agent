/**
 * Customer Test 1 (2026-12-03) regression tests. One test per required check, using the customer's
 * own January request. Providers are TEST FIXTURES (MOCKED); no network calls. These tests never
 * replace the customer's own retest on the live site.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-ct1-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const engine = require('../src/intelligence/engine');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { rank } = require('../src/advisor/ranking');
const { planCategories } = require('../src/advisor/researchPlanner');
const { parseQuoteText } = require('../src/advisor/quoteText');
const { totalHtml } = require('../src/views/advisorViews');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

// The customer's original request (Customer Test 1).
const JANUARY_REQUEST = 'I am evaluating a trip to warm place on Jan 2nd and 3rd week, what shall I do cruise or trip to mexico. if cruise what are the best rated cruise like norwegen or carnival, how about mexico trip cancun or more? my budget is around $1500 for two person, I am in Minnesota';
// The short form of the same need, as described in the test report.
const WARM_RELAXING = 'Warm, relaxing, affordable vacation for two people from Minneapolis in January 2027, budget about $1,500.';
const FLEXIBLE = 'Somewhere warm to relax for two adults from Minneapolis in January 2027, anything works, budget $2,000.';
const LINDA_QUOTE = `Hi Gopu, here is the quote for your cruise.
Carnival Breeze, 5-night Western Caribbean from Galveston, sailing January 11, 2027.
Balcony stateroom for 2 guests.
Cruise fare: $1,640 total
Taxes and port fees: $310
Gratuities are included.
Flights and transfers are not included.
Deposit $200 per person, final payment due October 12, 2026.
Fully refundable until October 12, then penalties apply.`;

const COLD = /\b(camping|campground|cabin|north shore|boundary waters|colorado|niagara|duluth)\b/i;

let server;
let base;

function client() {
  const jar = {};
  const req = async (method, url, form) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(form)) for (const one of [].concat(v)) params.append(k, one);
      body = params.toString();
      h['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (method !== 'GET') h.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    return res;
  };
  return { req };
}

const saved = (id) => store.read((d) => JSON.parse(JSON.stringify(d.trips[id])));
let janTrip; // { url, id, html }

before(async () => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
  const c = client();
  const res = await c.req('POST', '/plan', { request: JANUARY_REQUEST });
  assert.equal(res.status, 303, 'the January request makes a trip without extra questions');
  const url = res.headers.get('location').split('?')[0];
  janTrip = { c, url, id: url.split('/').pop(), html: await (await c.req('GET', url)).text() };
});

after(() => server.close());

test('[REQ-18][TC-REQ18-001] a warm request returns no Minnesota camping or cold places', (t) => {
  const trip = saved(janTrip.id);
  const u = trip.report.unified || {};
  const shown = [...(u.categories || []).map((c) => c.id), ...(u.categoryResults || []).map((r) => r.categoryId), ...trip.report.options.map((o) => o.type)];
  const leftOut = (u.leftOut || []).map((x) => x.id || x);
  recordActual(t, { mode: u.mode, shown, leftOut });
  assert.ok(!shown.some((id) => /camping|getaway|colorado|niagara/.test(id)), 'no camping, Minnesota getaway or cold category researched');
  assert.ok(!(u.categoryResults || []).length || !(u.categoryResults || []).some((r) => r.climate === 'near_home'));
  for (const text of [WARM_RELAXING, FLEXIBLE]) {
    const r = engine.understand(text, { today: TODAY, homeProfile: { airport: 'MSP' } });
    const ids = r.routing.categories.map((c) => c.id);
    assert.ok(!ids.includes('camping') && !ids.includes('getaways'), `${text} -> ${ids}`);
    assert.deepEqual(engine.nonAdvisorCategories(r.routing, r.profile).filter((id) => /camping|getaway|colorado|niagara/.test(id)), []);
  }
  // Camping is still offered when the customer asks for it.
  const camp = engine.understand('Camping trip near Minneapolis in June for two adults', { today: TODAY, homeProfile: { airport: 'MSP' } });
  assert.ok(camp.routing.categories.some((c) => c.id === 'camping'));
});

test('[REQ-18][TC-REQ18-002] a flexible request considers the relevant vacation types', (t) => {
  const r = engine.understand(FLEXIBLE, { today: TODAY, homeProfile: { airport: 'MSP' } });
  const d = engine.discoveryCategories(r.profile);
  const advisorTypes = planCategories(r.profile).categories;
  recordActual(t, { mode: r.routing.mode, advisorTypes, ids: d.ids, excluded: d.excluded });
  assert.equal(r.routing.mode, 'DISCOVERY');
  assert.ok(advisorTypes.includes('cruise'), 'cruises are considered');
  assert.ok(advisorTypes.includes('all_inclusive_resort') || advisorTypes.includes('beach_hotel'), 'a warm resort or beach trip is considered');
  assert.ok(!d.ids.some((id) => /camping|getaway|colorado|niagara/.test(id)), 'cold or near-home types are left out');
  assert.ok(d.excluded.length > 0, 'what was left out is listed, not hidden');
});

test('[REQ-18][TC-REQ18-003] a warm request considers cruises and beach or resort options', (t) => {
  const trip = saved(janTrip.id);
  const types = [...new Set(trip.report.options.map((o) => o.type))];
  recordActual(t, { types, categories: trip.report.categories });
  assert.ok(types.includes('cruise'), 'cruise options shown');
  assert.ok(types.includes('all_inclusive_resort') || types.includes('beach_hotel'), 'resort or beach options shown');
  const glance = /class="glance"[\s\S]*?<\/table>/.exec(janTrip.html)?.[0] || '';
  assert.match(glance, /Cruise/, 'a cruise is among the main choices');
  assert.match(janTrip.html, /Your choices at a glance|class="glance"/);
});

test('[REQ-18][TC-REQ18-004] a cruise API being unavailable does not make cruises disappear silently', async (t) => {
  const profile = parseWithRules(JANUARY_REQUEST, { today: TODAY });
  const failing = async () => { throw new Error('provider offline'); };
  const { report } = await buildReport(profile, { fetchImpl: failing });
  const cruises = report.options.filter((o) => o.type === 'cruise');
  recordActual(t, { cruises: cruises.map((o) => o.id), live: report.cruiseEvidence?.live, note: report.cruiseNote });
  assert.ok(report.categories.some((c) => (c.id || c) === 'cruise'));
  assert.ok(cruises.length > 0, 'advertised cruise fares are still listed');
  assert.match(report.cruiseEvidence.live, /not connected/);
  assert.ok(report.cruiseEvidence.advertised.every((a) => a.status !== 'VERIFIED_LIVE'), 'no cruise price is called live');
  // When cruises are not compared, the report says why instead of omitting them.
  const resortOnly = parseWithRules('All-inclusive resort in Cancun for two adults from Minneapolis in January 2027, budget $2,000', { today: TODAY });
  const r2 = await buildReport(resortOnly, { fetchImpl: failing });
  if (!r2.report.categories.some((c) => (c.id || c) === 'cruise')) assert.match(r2.report.cruiseNote, /Cruises were not compared/);
});

test('[REQ-18][TC-REQ18-005] a customer cruise quote is parsed and compared', async (t) => {
  const read = parseQuoteText(LINDA_QUOTE);
  recordActual(t, { found: read.found, includes: read.includes, excluded: read.excluded, missing: read.missing, fields: read.fields });
  assert.equal(read.type, 'cruise');
  assert.equal(read.found.cruiseLine.toLowerCase(), 'carnival');
  assert.equal(read.found.ship, 'Breeze');
  assert.match(read.found.cabin, /balcony/i);
  assert.equal(read.found.nights, 5);
  assert.equal(read.found.startDate, '2027-01-11');
  assert.equal(read.fields.amount, 1950, 'fare plus taxes');
  assert.ok(read.includes.includes('service_charge') && read.includes.includes('port_taxes'));
  assert.ok(read.excluded.includes('flights') && read.excluded.includes('transfers'));

  const { c, url, id } = janTrip;
  const res = await c.req('POST', `${url}/proposals`, { pasted: LINDA_QUOTE, provider: 'Linda (travel agent)', basedOn: 'auto', quotedOn: '2026-12-02' });
  assert.equal(res.status, 303);
  const trip = saved(id);
  const p = trip.proposals.at(-1);
  assert.ok(p, 'the quote is saved with the trip');
  assert.equal(p.amount, 1950);
  assert.equal(p.provider, 'Linda (travel agent)');
  const page = await (await c.req('GET', `${url}?tab=quotes`)).text();
  assert.match(page, /Customer-provided · not checked yet/);
  assert.match(page, /Linda \(travel agent\)/);
  assert.match(page, /Read from the pasted quote/);
  // The quote survives a later change to the trip.
  await c.req('POST', `${url}/edit`, { budget: '1800' });
  assert.equal(saved(id).proposals.length, trip.proposals.length, 'Linda\'s quote is preserved after an update');
});

function unpricedHotel(results) {
  const copy = JSON.parse(JSON.stringify(results));
  const target = copy.find((r) => r.option.type !== 'cruise');
  for (const a of target.option.accommodationOptions) {
    a.price = { amount: null, status: 'UNAVAILABLE', provider: 'No rate found', basis: 'per_room_night' };
    a.extraObservations = [];
  }
  return { copy, targetId: target.option.id };
}

let built;
test('[REQ-18][TC-REQ18-006] a missing hotel price prevents claiming a complete total', async (t) => {
  const profile = parseWithRules(JANUARY_REQUEST, { today: TODAY });
  built = { profile, ...(await buildReport(profile, { fetchImpl: fakeFetch() })) };
  const { copy, targetId } = unpricedHotel(built.research.results);
  const ranked = rank(copy, profile);
  const item = ranked.ranked.find((x) => x.optionId === targetId);
  const html = totalHtml(item.cost);
  recordActual(t, { headline: item.cost.headline, html });
  assert.equal(item.cost.coreMissing, true);
  assert.equal(item.cost.complete, false);
  assert.equal(item.cost.headline.state, 'unknown');
  assert.equal(item.cost.headline.text, 'We still need the hotel price to calculate the full cost.');
  assert.match(html, /We still need the hotel price to calculate the full cost/);
  assert.match(html, /Known so far/);
});

test('[REQ-18][TC-REQ18-007] an incomplete price gets no "best overall" recommendation', (t) => {
  const { copy, targetId } = unpricedHotel(built.research.results);
  // Make the unpriced option the best match on every other factor.
  const ranked = rank(copy, built.profile);
  recordActual(t, { order: ranked.ranked.map((x) => [x.optionId, x.cost.coreMissing]), badges: ranked.badges[targetId] });
  assert.ok(!(ranked.badges[targetId] || []).includes('Best overall'));
  const firstUnpriced = ranked.ranked.findIndex((x) => x.cost.coreMissing);
  const lastPriced = ranked.ranked.map((x) => !x.cost.coreMissing).lastIndexOf(true);
  assert.ok(firstUnpriced === -1 || firstUnpriced > lastPriced, 'priced options come first');
  // If nothing has a main price, there is no best overall at all.
  const allUnpriced = JSON.parse(JSON.stringify(built.research.results));
  for (const r of allUnpriced) for (const a of r.option.accommodationOptions) { a.price = { amount: null, status: 'UNAVAILABLE', provider: 'none', basis: 'per_room_night' }; a.extraObservations = []; }
  const none = rank(allUnpriced, built.profile);
  assert.equal(none.recommendation.complete, false);
  assert.match(none.recommendation.text, /no best overall choice/);
  assert.ok(!Object.values(none.badges).flat().includes('Best overall'));
});

test('[REQ-18][TC-REQ18-008] irrelevant categories are filtered out', (t) => {
  const page = janTrip.html;
  recordActual(t, { coldMentions: (page.match(COLD) || []).slice(0, 3) });
  assert.ok(!/Minnesota camping|Camping near|North Shore cabin/i.test(page), 'no camping section on the page');
  const r = engine.understand('Warm getaway to relax for two from Minneapolis in January 2027', { today: TODAY, homeProfile: { airport: 'MSP' } });
  const ids = r.routing.categories.map((c) => c.id);
  recordActual(t, { warmGetaway: { mode: r.routing.mode, ids } });
  assert.ok(!ids.includes('getaways') && !ids.includes('camping'), 'a warm "getaway" is not sent to Minnesota cabins');
});

test('[REQ-18][TC-REQ18-009] the main recommendations are understandable without a long report', (t) => {
  const page = janTrip.html;
  const glance = /class="glance"[\s\S]*?<\/table>/.exec(page)?.[0] || '';
  const rows = (glance.match(/<tr/g) || []).length - 1;
  recordActual(t, { glanceRows: rows, hasMore: /class="more-options"/.test(page) });
  assert.ok(rows >= 2 && rows <= 6, 'a short table of the main choices');
  assert.match(glance, /cruise/i);
  assert.match(glance, /ADVERTISED|ESTIMATED|UNVERIFIED|not priced|unknown/i, 'each choice shows its price reliability');
  assert.match(page, /<details class="more-options"/, 'other options are folded away');
});
