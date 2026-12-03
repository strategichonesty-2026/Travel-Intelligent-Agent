const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-parser-'));
delete process.env.ANTHROPIC_API_KEY;

const { parseWithRules, parseTravelRequest } = require('../src/advisor/intentParser');
const aiClient = require('../src/advisor/aiClient');
const usageMeter = require('../src/advisor/usageMeter');
const { BENCHMARK_REQUEST, TODAY, recordActual } = require('./fixtures/advisorFixtures');

test('[REQ-01][TC-REQ01-001] benchmark request is parsed into a structured trip profile', (t) => {
  const p = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
  recordActual(t, { origin: p.origin, travelers: p.travelers, budget: p.budget, dates: p.dates, preferences: p.preferences, constraints: p.constraints });
  assert.equal(p.origin.airport, 'MSP');
  assert.deepEqual([p.travelers.adults, p.travelers.children], [2, 0]);
  assert.deepEqual(p.budget, { amount: 2000, currency: 'USD', scope: 'total_for_all_travelers', flex: 'firm' });
  assert.equal(p.dates.month, 'January');
  assert.equal(p.dates.year, 2027);
  assert.equal(p.dates.earliestDeparture, '2027-01-01');
  assert.equal(p.dates.latestReturn, '2027-01-31');
  assert.ok(p.preferences.vacationTypes.includes('cruise'));
  assert.ok(p.preferences.vacationTypes.includes('all_inclusive_resort'));
  assert.deepEqual(p.preferences.accommodation.sort(), ['balcony', 'ocean_view']);
  assert.ok(p.preferences.food.includes('spicy'));
  assert.ok(p.preferences.activities.includes('beach'));
  assert.ok(p.preferences.activities.includes('relaxation'));
  assert.equal(p.constraints.firstTimeCruiser, true);
  assert.ok(p.preferences.destinations.includes('cancun'));
});

test('[REQ-01][TC-REQ01-002] no clarification question when essential details are present', async (t) => {
  const r = await parseTravelRequest(BENCHMARK_REQUEST, { today: TODAY, allowAi: false });
  recordActual(t, { questions: r.questions, errors: r.errors });
  assert.deepEqual(r.questions, []);
  assert.deepEqual(r.errors, []);
});

test('[REQ-01][TC-REQ01-003] exactly one clarification question when the departure city is missing', async (t) => {
  const r = await parseTravelRequest('Two adults, warm beach trip in January 2027, $2,000 total, all-inclusive.', { today: TODAY, allowAi: false });
  recordActual(t, r.questions);
  assert.equal(r.questions.length, 1);
  assert.equal(r.questions[0].field, 'origin');
});

test('[REQ-01] Phase 0 scenario wording: weeks 2–3, "2 people", Minnesota, cruise vs Mexico', () => {
  const p = parseWithRules('2 people from Minnesota, warm place, January 2027 weeks 2 or 3, about $1,500, cruise vs Mexico', { today: TODAY });
  assert.equal(p.origin.airport, 'MSP');
  assert.equal(p.travelers.adults, 2);
  assert.equal(p.budget.amount, 1500);
  assert.equal(p.dates.earliestDeparture, '2027-01-08');
  assert.ok(p.dates.latestReturn >= '2027-01-21');
  assert.ok(p.preferences.vacationTypes.includes('cruise'));
  assert.ok(p.preferences.vacationTypes.includes('all_inclusive_resort'), 'naming Mexico adds resorts');
});

test('[REQ-01] per-person budgets, families, explicit nights and missing year are understood', () => {
  const p = parseWithRules('Family of four from Chicago, 5 nights in March, $800 per person, beach hotel', { today: TODAY });
  assert.equal(p.origin.airport, 'ORD');
  assert.deepEqual([p.travelers.adults, p.travelers.children], [2, 2]);
  assert.deepEqual(p.budget, { amount: 800, currency: 'USD', scope: 'per_person', flex: 'unknown' });
  assert.equal(p.dates.nights, 5);
  assert.equal(p.dates.year, 2027);
  assert.ok(p.assumptions.some((a) => a.includes('Family of 4')));
  assert.ok(p.assumptions.some((a) => a.includes('No year given')));
});

test('[REQ-01] currency symbols and "1.5k" budgets', () => {
  assert.deepEqual(parseWithRules('from Toronto in February, C$3,000 total for two adults', { today: TODAY }).budget, { amount: 3000, currency: 'CAD', scope: 'total_for_all_travelers', flex: 'unknown' });
  assert.equal(parseWithRules('2 adults from MSP, March, budget $1.5k', { today: TODAY }).budget.amount, 1500);
});

test('[REQ-01][REQ-12] AI extraction is skipped when no key is set and the rules result is used', async () => {
  const r = await parseTravelRequest(BENCHMARK_REQUEST, { today: TODAY, allowAi: true });
  assert.equal(r.ai.used, false);
  assert.match(r.ai.reason, /AI is off/);
  assert.equal(r.profile.extractedBy, 'rules');
});

test('[REQ-12] AI hard cap: a call that would exceed the monthly cap is refused before it is made', async () => {
  let calls = 0;
  aiClient.setClientForTests({ beta: { messages: { create: async () => { calls += 1; return { content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'end_turn' }; } } } });
  process.env.AI_MONTHLY_CAP_USD = '0.01';
  try {
    usageMeter.recordAiSpend(0.0099);
    const r = await aiClient.extractTripProfile(BENCHMARK_REQUEST, { today: TODAY });
    assert.equal(r.ok, false);
    assert.match(r.reason, /cap/);
    assert.equal(calls, 0, 'provider must not be called once the cap would be exceeded');
  } finally {
    delete process.env.AI_MONTHLY_CAP_USD;
    aiClient.setClientForTests(null);
  }
});

test('[REQ-01] AI result is validated and merged with rules; spend is recorded', async () => {
  const fake = {
    origin_airport: 'MSP', origin_city: 'Minneapolis', adults: 2, children: 0, budget_amount: 2000, budget_currency: 'USD', budget_scope: 'total_for_all_travelers',
    earliest_departure: '2027-01-01', latest_return: '2027-01-31', nights: null, vacation_types: ['cruise', 'all_inclusive_resort'], accommodation: ['ocean_view', 'balcony'],
    food: ['spicy'], activities: ['beach', 'relaxation'], destinations: ['cancun'], first_time_cruiser: true,
  };
  aiClient.setClientForTests({ beta: { messages: { create: async (req) => {
    assert.equal(req.output_config.format.type, 'json_schema');
    return { content: [{ type: 'text', text: JSON.stringify(fake) }], usage: { input_tokens: 800, output_tokens: 200 }, stop_reason: 'end_turn' };
  } } } });
  const before = usageMeter.aiSpentThisMonth();
  try {
    const r = await parseTravelRequest(BENCHMARK_REQUEST, { today: TODAY, allowAi: true });
    assert.equal(r.ai.used, true);
    assert.equal(r.profile.extractedBy, 'ai+rules');
    assert.equal(r.profile.dates.month, 'January', 'rules fill the month label the AI does not return');
    assert.ok(usageMeter.aiSpentThisMonth() > before);
  } finally {
    aiClient.setClientForTests(null);
  }
});
