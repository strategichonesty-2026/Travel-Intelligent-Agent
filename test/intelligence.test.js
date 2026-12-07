/**
 * Unified Advisor homepage and shared intelligence engine (REQ-13). Providers are replaced by the
 * labelled test fixtures in test/fixtures/advisorFixtures.js; nothing here calls the network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-intel-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const { createApp } = require('../src/app');
const { parseWithRules } = require('../src/advisor/intentParser');
const { routeRequest, MODE } = require('../src/intelligence/routing');
const engine = require('../src/intelligence/engine');
const { CATEGORIES } = require('../src/intelligence/categories');
const REQUESTS = require('../src/acceptance/requests');
const { fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

const TODAY = new Date('2026-12-02T12:00:00Z');
let server;
let base;

function browser() {
  const jar = {};
  return {
    async req(method, url, { form } = {}) {
      const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) {
        body = new URLSearchParams(form).toString();
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
      if (method !== 'GET') headers.Origin = base;
      const res = await fetch(`${base}${url}`, { method, headers, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie?.() || []) {
        const [kv] = c.split(';');
        const i = kv.indexOf('=');
        jar[kv.slice(0, i)] = kv.slice(i + 1);
      }
      return { res, text: await res.text() };
    },
  };
}

before(async () => {
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('[REQ-13] request reader: nightly budget, drive limit, weekend, night ranges and departure region', () => {
  const cabin = parseWithRules(REQUESTS['TIA-001'], { today: TODAY });
  assert.equal(cabin.nightlyBudget.amount, 200);
  assert.equal(cabin.budget.amount, null, '$200 per night must not be read as a $200 trip total');
  assert.equal(cabin.constraints.maxDriveMinutes, 90);
  assert.equal(cabin.origin.airport, 'MSP');
  assert.deepEqual(cabin.preferences.features, ['quiet', 'waterfront']);
  const camp = parseWithRules(REQUESTS['TIA-002'], { today: TODAY });
  assert.equal(camp.dates.nights, 2);
  assert.equal(camp.origin, null, 'a "Minnesota campground" is where they go, not where they leave from');
  const cruise = parseWithRules(REQUESTS['TIA-009'], { today: TODAY });
  assert.deepEqual(cruise.dates.nightsRange, { min: 5, max: 7 });
  assert.equal(cruise.departureRegion, 'florida');
  assert.ok(!cruise.preferences.destinations.includes('florida'), 'departing from Florida is not a Florida trip');
});

test('[REQ-13] routing: every TIA request goes to the expected place', (t) => {
  const expected = {
    'TIA-001': ['SINGLE', 'getaways'], 'TIA-002': ['SINGLE', 'camping'], 'TIA-003': ['SINGLE', 'colorado'], 'TIA-004': ['SINGLE', 'niagara'],
    'TIA-005': ['SINGLE', 'mexico'], 'TIA-006': ['SINGLE', 'socal'], 'TIA-007': ['SINGLE', 'florida'], 'TIA-008': ['SINGLE', 'southwest'],
    'TIA-009': ['SINGLE', 'cruise'], 'TIA-010': ['MULTI', 'mexico,florida,cruise'], 'TIA-011': ['DISCOVERY', ''], 'TIA-012': ['CLARIFY', ''],
  };
  const actual = {};
  for (const [id, text] of Object.entries(REQUESTS)) {
    const r = routeRequest(text, parseWithRules(text, { today: TODAY }));
    actual[id] = [r.mode, r.categories.map((c) => c.id).join(',')];
  }
  recordActual(t, actual);
  assert.deepEqual(actual, expected);
});

test('[REQ-13] the original warm-trip benchmark still stays in the Advisor as a comparison', () => {
  const text = 'Warm trip for 2 people from Minnesota in January 2027 weeks 2 to 3, about $1,500, cruise vs Mexico vs other warm spots';
  const r = routeRequest(text, parseWithRules(text, { today: TODAY }));
  assert.equal(r.mode, MODE.MULTI);
  assert.deepEqual(r.categories.map((c) => c.id).sort(), ['cruise', 'mexico']);
});

test('[REQ-13] engine: a missing departure city uses the Profile home airport and says so; a vague request invents nothing', () => {
  const u = engine.understand(REQUESTS['TIA-010'], { today: TODAY, homeProfile: { airport: 'MSP' } });
  assert.equal(u.profile.origin.airport, 'MSP');
  assert.equal(u.profile.origin.source, 'profile');
  assert.ok(u.assumptions.some((a) => /home airport/.test(a)));
  const vague = engine.understand(REQUESTS['TIA-012'], { today: TODAY, homeProfile: { airport: 'MSP' } });
  assert.equal(vague.routing.mode, MODE.CLARIFY);
  assert.equal(vague.profile.origin, null);
  assert.equal(vague.questions.length, 1);
});

test('[REQ-13] homepage: request box, examples, all nine categories, My trips; no public Test Center link', async () => {
  const { res, text } = await browser().req('GET', '/');
  assert.equal(res.status, 200);
  assert.match(text, /<textarea id="request" name="request"/);
  assert.match(text, /Plan My Trip/);
  assert.match(text, /data-example=/);
  for (const c of CATEGORIES) assert.match(text, new RegExp(`href="/\\?tab=${c.id}"`));
  assert.match(text, /href="\/advisor\/trips"/);
  // 2026-12: the Quality & Test Center is for the site owner only, so visitors get no link to it.
  assert.doesNotMatch(text, /href="\/test-center"/);
});

test('[REQ-13] existing category addresses keep working, including old deal-desk links without a tab', async () => {
  const b = browser();
  for (const tab of ['camping', 'mexico', 'getaways', 'cruise', 'discover']) {
    const { res, text } = await b.req('GET', `/?tab=${tab}`);
    assert.equal(res.status, 200, tab);
    assert.match(text, /Let's Go Somewhere/);
  }
  const legacy = await b.req('GET', '/?filter=camping');
  assert.match(legacy.text, /class="deal-table"/, '/?filter=camping still opens the deal desk');
});

test('[REQ-13] single-category request is carried to the tab with everything understood and a way back', async (t) => {
  const b = browser();
  let posted = await b.req('POST', '/plan', { form: { request: REQUESTS['TIA-001'] } });
  // Missing essentials: friendly one-at-a-time questions first (at most two), then the plan.
  for (let i = 0; i < 3 && posted.res.status === 200; i++) {
    const state = ((posted.text.match(/name="state" value="([^"]*)"/) || [])[1] || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    assert.ok(state, 'a question step carries its state');
    posted = await b.req('POST', '/plan/step', { form: { state, answer_text: /When are you thinking/.test(posted.text) ? 'March' : 'suggest ideas' } });
  }
  assert.equal(posted.res.status, 303);
  const loc = posted.res.headers.get('location');
  assert.match(loc, /^\/\?tab=getaways&q=/, String(loc));
  const page = await b.req('GET', loc);
  recordActual(t, { redirect: loc.slice(0, 40) });
  assert.match(page.text, /Your request/);
  assert.match(page.text, /under \$200 per night/);
  assert.match(page.text, /within 90 minutes/);
  assert.match(page.text, /Back to the Advisor/);
  assert.match(page.text, /name="locationQuery" value="[^"]*waterfront/, 'the tab form is prefilled, so nothing is typed twice');
});

test('[REQ-13] unclear request gets exactly one question and no results', async () => {
  const { res, text } = await browser().req('POST', '/plan', { form: { request: REQUESTS['TIA-012'] } });
  assert.equal(res.status, 200);
  assert.match(text, /Do you have a place or kind of trip in mind/, 'one friendly question, one at a time');
  assert.equal((text.match(/class="lgs-agent-say"/g) || []).length, 1);
  assert.doesNotMatch(text, /trip-card/);
});

test('[REQ-13] multi-category request becomes one Advisor report; a category search can be saved as a trip', async () => {
  const b = browser();
  const posted = await b.req('POST', '/plan', { form: { request: `${REQUESTS['TIA-010']} Leaving from MSP.` } });
  assert.equal(posted.res.status, 303);
  assert.match(posted.res.headers.get('location'), /^\/advisor\/trips\//);
  const report = await b.req('GET', posted.res.headers.get('location'));
  assert.match(report.text, /Compared with the same assumptions/);
  const saved = await b.req('POST', '/advisor/trips/from-category', { form: { request: REQUESTS['TIA-003'], category: 'colorado' } });
  assert.equal(saved.res.status, 303);
  const trip = await b.req('GET', saved.res.headers.get('location'));
  assert.equal(trip.res.status, 200);
  assert.match(trip.text, /data-tab="itinerary"/);
  assert.doesNotMatch(trip.text, /data-tab="flights"/, 'sections without content are hidden');
  const list = await b.req('GET', '/advisor/trips');
  assert.equal((list.text.match(/data-trip-card=/g) || []).length, 2);
});

test('[REQ-13] Cruise tab shows the Advisor\'s researched cruises instead of an empty page', async () => {
  const { text } = await browser().req('GET', '/?tab=cruise');
  assert.match(text, /Researched by the Advisor/);
  assert.match(text, /MSC Seaside/);
  assert.match(text, /Advertised price/);
});

test('[REQ-13] a connected flight provider that was not asked is listed as NOT_CALLED, so estimated flights are explained', () => {
  const trace = engine.createTrace(async () => ({ ok: true }), 'LIVE');
  process.env.DUFFEL_ACCESS_TOKEN = 'duffel_test_only_placeholder_value';
  try {
    const rows = engine.summarizeProviders(trace, []);
    const duffel = rows.find((r) => /Duffel/.test(r.name));
    assert.equal(duffel.mode, 'NOT_CALLED');
    assert.match(duffel.note, /exact travel dates/);
  } finally {
    delete process.env.DUFFEL_ACCESS_TOKEN;
  }
  assert.equal(engine.summarizeProviders(engine.createTrace(async () => ({ ok: true }), 'LIVE'), []).find((r) => /Duffel/.test(r.name)).mode, 'NOT_CONFIGURED');
});
