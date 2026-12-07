/**
 * Beta test (2026-12-07) regression tests: the word "getaway" alone must not send a fly-to,
 * hotel/resort or mountain trip to the drive-distance Getaways tab. Drive-to getaways (cabins,
 * lake houses, RVs, drive limits) must still go there. Providers are TEST FIXTURES (MOCKED).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-getaway-routing-'));
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const engine = require('../src/intelligence/engine');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

// The beta tester's own request, word for word.
const MOUNTAIN_FLY_REQUEST = 'Two of us from Minneapolis–St. Paul, travelling in February 2027. We want 3 to 4 nights. We want adventure and outdoor activities. We would like a mountain getaway. We prefer to fly. We prefer a resort or hotel. Our maximum total budget is $2,000.';

const route = (text) => engine.understand(text, { today: TODAY, homeProfile: { airport: 'MSP' } }).routing;
const ids = (r) => r.categories.map((c) => c.id);

test('the mountain fly-to request is not sent to Getaways; it goes to the Colorado mountain trip', () => {
  const r = route(MOUNTAIN_FLY_REQUEST);
  assert.equal(r.mode, 'SINGLE');
  assert.deepEqual(ids(r), ['colorado']);
  assert.equal(r.target, '/?tab=colorado');
  assert.match(r.explanation, /mountain trip by plane/);
});

test('the mountain fly-to request keeps the budget, dates, travelers and origin', () => {
  const u = engine.understand(MOUNTAIN_FLY_REQUEST, { today: TODAY });
  assert.equal(u.profile.budget.amount, 2000);
  assert.equal(u.profile.origin.airport, 'MSP');
  assert.equal(u.profile.dates.month, 'February');
  assert.deepEqual(u.profile.dates.nightsRange, { min: 3, max: 4 });
  assert.ok(u.profile.preferences.stayTypes.includes('hotel'));
});

test('the mountain fly-to request researches flights from MSP and places to stay, not drive-to rentals', async () => {
  const out = await engine.run(MOUNTAIN_FLY_REQUEST, { today: TODAY, homeProfile: { airport: 'MSP' }, fetchImpl: fakeFetch, dataMode: 'MOCKED' });
  assert.deepEqual(out.results.map((r) => r.categoryId), ['colorado']);
  const items = out.results[0].items || [];
  assert.ok(items.length >= 1, 'at least one destination');
  const lines = items.flatMap((i) => (i.costLines || []).map((l) => l.item));
  assert.ok(lines.some((l) => /Flights MSP/.test(l)), `flight line expected, got ${lines}`);
  assert.ok(lines.some((l) => /Places to stay/.test(l)), `stay line expected, got ${lines}`);
});

test('other fly, hotel/resort, ski and destination getaways leave the Getaways tab', () => {
  const cases = [
    ['Ski getaway in January for two, flying out of MSP, budget $3,000', 'SINGLE', ['colorado']],
    ['A getaway for two in April, we will fly, budget $1,500', 'DISCOVERY', []],
    ['Resort getaway for two adults in March, budget $2,500', 'DISCOVERY', []],
    ['Florida getaway in February for two from Minneapolis', 'SINGLE', ['florida']],
  ];
  for (const [text, mode, want] of cases) {
    const r = route(text);
    assert.equal(r.mode, mode, text);
    assert.deepEqual(ids(r), want, text);
  }
});

test('drive-to getaways still go to the Getaways tab', () => {
  const cases = [
    'A cabin getaway within 2 hours of Minneapolis in October for two',
    'Weekend getaway we can drive to from St. Paul in September, budget $600',
    'RV getaway in northern Minnesota this summer for a family of four',
    'Lake house getaway for a family of four in June',
    'A quiet getaway for two in May',
    'Getaway to a mountain cabin we can drive to in October',
    'A drive-to getaway at a hotel near Duluth in August for two',
    'Fly fishing getaway near home in June, we will drive',
  ];
  for (const text of cases) {
    const r = route(text);
    assert.equal(r.mode, 'SINGLE', text);
    assert.deepEqual(ids(r), ['getaways'], text);
    assert.equal(r.target, '/?tab=getaways', text);
  }
});
