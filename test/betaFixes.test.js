// Beta test of the live site (2026-12-07): the "fix now" list.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-betafix-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { handleMessage } = require('../src/advisor/conversation');
const { redactPersonal } = require('../src/advisor/privacyRedact');
const { cleanRequest } = require('../src/routes/requestCleanup');
const intake = require('../src/routes/intake');
const engine = require('../src/intelligence/engine');
const { unresearchedNamedPlaces } = require('../src/views/namedPlaces');
const { BENCHMARK_REQUEST, TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

const NOW = new Date('2026-12-07T12:00:00Z');
const route = (text) => engine.understand(text, { today: NOW }).routing;

let trip;
before(async () => {
  store.resetForTests();
  const profile = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
  const { report, research } = await buildReport(profile, { fetchImpl: fakeFetch() });
  trip = { id: 'fixture-trip-beta', profile, report, research, history: [] };
});

/* 1. Privacy */

test('[BETA-T50] phone and passport numbers are removed; budgets, dates and ZIPs are kept', () => {
  const r = redactPersonal('Warm trip, 2 adults from MSP, Feb 2027, $2,000. My phone is 612-555-0100 and my passport is X1234567');
  assert.doesNotMatch(r.text, /612-555-0100|X1234567/);
  assert.match(r.text, /\[phone number removed\].*\[passport number removed\]/);
  assert.deepEqual(r.removed.sort(), ['passport', 'phone']);
  for (const safe of ['budget $1,500 Jan 12-17 2027 from 55449 for 10 nights', 'we have our passports already', 'flight DL1234 on 2027-01-12, $12,000']) {
    assert.equal(redactPersonal(safe).text, safe);
  }
  for (const s of ['call (612) 555 0100', '+44 20 7946 0958', 'card 4111 1111 1111 1111', 'ssn 123-45-6789', 'passport number 123456789']) {
    assert.ok(redactPersonal(s).removed.length, s);
  }
});

test('[BETA-T50] trip chat never saves or repeats a phone or passport number', async () => {
  const { trip: updated, reply, change } = await handleMessage(trip, 'My phone is 612-555-0100 and my passport is X1234567', { fetchImpl: fakeFetch() });
  const saved = JSON.stringify(updated.history);
  assert.doesNotMatch(saved, /612-555-0100|X1234567/);
  assert.doesNotMatch(reply, /612-555-0100|X1234567/);
  assert.match(reply, /removed a personal number/);
  assert.match(change.message, /\[phone number removed\]/);
});

test('[BETA-T50] a home-page request with a phone number is cleaned before it is read', () => {
  const c = cleanRequest('Cancun for 2 from MSP in Feb 2027, call me at 612-555-0100', NOW);
  assert.doesNotMatch(c.text, /555/);
  assert.match(c.notes.join(' '), /removed a personal number/);
});

/* 2. "No cruise" */

test('[BETA-T03] "No cruise please" never goes to the Cruise page', () => {
  const r = route('Two of us from Minneapolis want a warm beach trip, Jan 12-17 2027, budget $1,500 total. No cruise please.');
  assert.ok(!r.categories.some((c) => c.id === 'cruise'));
  assert.notEqual(r.target, '/?tab=cruise');
});

test('[BETA-T04] Mexico all-inclusive with "no cruise" goes to Mexico only', () => {
  const r = route('Mexico all-inclusive for 2 from Minneapolis, Jan 18-23 2027, $2,000, no cruise');
  assert.equal(r.mode, 'SINGLE');
  assert.equal(r.categories[0].id, 'mexico');
});

test('a cruise that is asked for still goes to the Cruise page', () => {
  assert.equal(route('Caribbean cruise in March 2027 for two from Minneapolis, 7 nights, budget $3,000').categories[0].id, 'cruise');
});

/* 3. Past dates */

test('[BETA-T42] a 2025 date with a day range is caught, not moved to 2027 silently', () => {
  const c = cleanRequest('Beach vacation for 2 from Minneapolis, March 10 to 15, 2025, budget $2,000', NOW);
  assert.deepEqual({ month: c.pastDate.month, year: c.pastDate.year, fixedYear: c.pastDate.fixedYear }, { month: 'March', year: 2025, fixedYear: 2027 });
  const state = intake.startState(parseWithRules(c.text, { today: NOW }), c.text, { now: NOW, pastDate: c.pastDate });
  const step = intake.nextStep(state);
  assert.equal(step.field, 'past');
  assert.match(step.text, /March 2025 has already passed\. Did you mean March 2027\?/);
});

test('[BETA-T42] saying yes keeps the days and budget and only changes the year', async () => {
  const text = 'Beach vacation for 2 from Minneapolis, March 10 to 15, 2025, budget $2,000';
  const c = cleanRequest(text, NOW);
  const parse = (t, now) => ({ profile: parseWithRules(t, { today: now }) });
  const start = intake.startState(parseWithRules(c.text, { today: NOW }), c.text, { now: NOW, pastDate: c.pastDate });
  start.field = 'past';
  const { state, step } = await intake.turn(JSON.parse(JSON.stringify(start)), { answer: 'yes' }, { now: NOW, parse });
  assert.equal(step.kind, 'plan');
  const composed = intake.composeRequest(state, NOW);
  assert.match(composed, /March 10 to 15, 2027/);
  assert.match(composed, /\$2,000/);
  assert.doesNotMatch(composed, /2025/);
});

test('[BETA-T05] a typed year after a day range is read ("No year given" is not shown)', () => {
  const p = parseWithRules('Florida beach for 2 from MSP, Feb 5-9 2027, $1,800', { today: NOW });
  assert.equal(p.dates.year, 2027);
  assert.equal(p.dates.label, 'February 5–9, 2027');
  assert.ok(!p.assumptions.some((a) => /No year given/.test(a)));
});

test('[BETA-T21] "July 4th weekend 2027" is around July 4, not "weeks 4"', () => {
  const p = parseWithRules('Tent camping near Lake Superior, 2 adults 2 kids from Minneapolis, July 4th weekend 2027, $500', { today: NOW });
  assert.equal(p.dates.label, 'around July 4, 2027');
  assert.ok(p.dates.earliestDeparture <= '2027-07-04' && p.dates.latestReturn >= '2027-07-04');
});

/* 4. Trip chat changes */

test('[BETA-F02] "make it 3 people" changes the travelers', async () => {
  const { trip: updated, reply } = await handleMessage(trip, 'Actually make it 3 people, my sister is coming', { fetchImpl: fakeFetch() });
  assert.equal(updated.profile.travelers.adults + updated.profile.travelers.children, 3);
  assert.match(reply, /travelers 2 adults, 0 children → 3 adults, 0 children/);
});

test('[BETA-F03] exact new dates are understood', async () => {
  const { trip: updated, reply } = await handleMessage(trip, 'Change the dates to February 8 to 13, 2027', { fetchImpl: fakeFetch() });
  assert.equal(updated.profile.dates.earliestDeparture, '2027-02-08');
  assert.equal(updated.profile.dates.latestReturn, '2027-02-13');
  assert.equal(updated.profile.dates.nights, 5);
  assert.match(reply, /dates .* → February 8–13, 2027/);
});

test('[BETA-F03] new dates in the past are refused, and the trip keeps its dates', async () => {
  const { trip: updated, reply } = await handleMessage(trip, 'Change the dates to March 10 to 15, 2025', { fetchImpl: fakeFetch() });
  assert.deepEqual(updated.profile.dates, trip.profile.dates);
  assert.match(reply, /in the past/);
});

test('[BETA-F07] "budget is per person" changes the budget to per person', async () => {
  const { trip: updated, reply } = await handleMessage(trip, 'Budget is per person, not total', { fetchImpl: fakeFetch() });
  assert.equal(updated.profile.budget.scope, 'per_person');
  assert.equal(updated.profile.budget.amount, 2000);
  assert.match(reply, /budget total for everyone → per person/);
  const rec = updated.report.options.find((o) => o.id === updated.report.recommendation.optionId);
  assert.equal(rec.cost.budget, 4000, 'two travelers at $2,000 each');
});

test('[BETA-F07] "$400 each" sets the amount and per person together', async () => {
  const { trip: updated } = await handleMessage(trip, 'Our budget is $1,200 per person', { fetchImpl: fakeFetch() });
  assert.equal(updated.profile.budget.amount, 1200);
  assert.equal(updated.profile.budget.scope, 'per_person');
});

/* 5. Places */

test('[BETA-T14/T15/T26] Rochester MN, Duluth and Galveston are understood as where the traveler leaves from', () => {
  assert.equal(parseWithRules('We are retired, from Rochester MN, 10-night cruise in February 2027', { today: NOW }).origin.airport, 'RST');
  assert.equal(parseWithRules('Retired couple from Duluth, easy warm trip, January 2027, $3,000', { today: NOW }).origin.airport, 'DLH');
  assert.equal(parseWithRules('Royal Caribbean cruise from Galveston for 2, March 2027, $2,500', { today: NOW }).origin.airport, 'IAH');
});

test('[BETA-T14] a "balcony cabin" on a cruise goes to the Cruise page, not cabins', () => {
  const r = route('We are retired, both 70, from Rochester MN. Want a relaxing 10-night cruise in February 2027, budget $5,000, balcony cabin');
  assert.equal(r.mode, 'SINGLE');
  assert.equal(r.categories[0].id, 'cruise');
});

test('[BETA-T18] Breckenridge is Colorado', () => {
  const r = route('Breckenridge for 2 from Minneapolis, Dec 26-30 2026, $2,000');
  assert.equal(r.categories[0].id, 'colorado');
  assert.ok(!parseWithRules('Is this available in March 2027?', { today: NOW }).preferences.destinations.includes('colorado'), '"available" is not Vail');
});

test('[BETA-T21] Lake Superior tent camping is camping only (no cruise comparison)', () => {
  const r = route('Tent camping near Lake Superior, 2 adults 2 kids from Minneapolis, July 4th weekend 2027, $500');
  assert.equal(r.mode, 'SINGLE');
  assert.equal(r.categories[0].id, 'camping');
});

test('[BETA-T20/T22/T23] North Shore and Grand Marais answer "where", so the dates are not asked again', () => {
  for (const text of ['Camping on the North Shore in January 2027 for 2 from Minneapolis', 'Quiet cabin near Grand Marais for 2 from MSP, Oct 8-11 2027, $900', 'Camping on the North Shore of Minnesota for 2 people from Minneapolis, Aug 6-9 2027, budget $600']) {
    const state = intake.startState(parseWithRules(text, { today: NOW }), text, { now: NOW, needOrigin: true });
    const step = intake.nextStep(state);
    assert.equal(step.kind, 'plan', `${text}: ${step.text}`);
    assert.ok(state.dest.includes('north_shore'));
  }
});

test('[BETA-T06/T07] Puerto Vallarta named but not researched is said plainly, with search links', () => {
  const profile = parseWithRules('Puerto Vallarta for 2 from MSP, March 2027, 6 nights, $2,500', { today: NOW });
  const missing = unresearchedNamedPlaces(profile, [{ name: 'Riu Cancún (all-inclusive)' }]);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].name, 'Puerto Vallarta');
  assert.match(missing[0].flightsUrl, /MSP.*PVR/);
  assert.deepEqual(unresearchedNamedPlaces(parseWithRules('Cancun for 2 in March 2027', { today: NOW }), [{ name: 'Riu Cancún' }]), []);
});

/* 6. MSC link */

test('[BETA-C05] MSC official links point to ship pages, not the dead itineraries pages', () => {
  const catalog = require('../src/data/advisorCatalog');
  const cruises = require('../src/data/cruiseSailings');
  const urls = JSON.stringify([catalog, cruises]);
  assert.doesNotMatch(urls, /msccruisesusa\.com\/cruise\/ships\/[a-z-]+\/itineraries/);
  assert.match(urls, /msccruisesusa\.com\/cruise\/ships\/msc-seaside"/);
});
