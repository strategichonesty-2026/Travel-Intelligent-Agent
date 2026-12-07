/**
 * Regression tests for the two beta customer reports of 2026-12-06 (fixtures in
 * test/fixtures/customerReports/). Providers are TEST FIXTURES (MOCKED); no network calls.
 * These tests check the actual extracted profile, routing, geography and counts, not wording only.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-reports-'));
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const engine = require('../src/intelligence/engine');
const { requestPanel } = require('../src/views/intelligenceViews');
const { parseWithRules } = require('../src/advisor/intentParser');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const REPORTS = require('./fixtures/customerReports/reports-2026-12-06.json');

const HOME = { airport: 'MSP', homeZip: '55449' };
const NORTH_SHORE_TOWNS = /Two Harbors|Beaver Bay|Silver Bay|Schroeder|Tofte|Lutsen|Grand Marais/;
const run = (text) => engine.run(text, { today: TODAY, homeProfile: HOME, fetchImpl: fakeFetch, dataMode: 'MOCKED' });

/* ---------------- Camping: North Shore, July 2027 ---------------- */

test('camping report: the year after a comma is kept and never called an assumption', () => {
  const p = parseWithRules(REPORTS.camping.request, { today: TODAY });
  assert.equal(p.dates.month, 'July');
  assert.equal(p.dates.year, 2027);
  assert.ok(!p.assumptions.some((a) => /No year given/.test(a)), p.assumptions.join(' | '));
});

test('camping report: North Shore is recognised as the destination, not just Minnesota', () => {
  const p = parseWithRules(REPORTS.camping.request, { today: TODAY });
  assert.deepEqual(p.preferences.regions, ['north_shore']);
  for (const town of ['Two Harbors', 'Silver Bay', 'Tofte', 'Lutsen', 'Grand Marais']) {
    assert.deepEqual(parseWithRules(`camping near ${town} in August 2027`, { today: TODAY }).preferences.regions, ['north_shore'], town);
  }
  assert.deepEqual(parseWithRules('camping in Minnesota in July 2027', { today: TODAY }).preferences.regions, []);
});

test('camping report: best matches are all on the North Shore; Wisconsin and distant Minnesota are not a match', async () => {
  const out = await run(REPORTS.camping.request);
  assert.deepEqual(out.understanding.routing.categories.map((c) => c.id), ['camping']);
  const r = out.results[0];
  const best = r.items.filter((i) => i.group === 'best');
  assert.ok(best.length >= 1, 'at least one North Shore match');
  for (const i of best) assert.match(i.location, NORTH_SHORE_TOWNS, i.name);
  for (const i of r.items.filter((x) => x.group === 'alternative')) {
    assert.ok(NORTH_SHORE_TOWNS.test(i.location) || /Near the North Shore, but not on it/.test(i.limitations.join(' ')), `${i.name} must be on the North Shore or labelled as near it`);
  }
  const shown = r.items.map((i) => i.location).join(' | ');
  for (const wrong of ['Floodwood', 'Lino Lakes', 'Maple Plain', 'Lake Elmo', 'Ortonville', ', WI']) assert.ok(!shown.includes(wrong), `${wrong} must not be shown as a match`);
  assert.ok(r.notMatches.some((n) => /Floodwood/.test(n.location)), 'Floodwood is listed as not a match');
  assert.ok(r.notMatches.some((n) => /WI/.test(n.location)), 'Wisconsin is listed as not a match');
});

test('camping report: the count in the summary equals the records that pass everything asked', async () => {
  const r = (await run(REPORTS.camping.request)).results[0];
  const best = r.items.filter((i) => i.group === 'best');
  assert.equal(r.groups.best, best.length);
  assert.match(r.summary, new RegExp(`^${best.length} researched campgrounds? match`));
  for (const i of best) {
    assert.ok(Object.values(i.matches).every((v) => v === true || v === null), `${i.name}: no requirement may fail`);
    assert.equal(i.matches.region, true, i.name);
    assert.equal(i.matches.open, true, `${i.name}: open in July is confirmed`);
  }
  assert.ok(!/meet every requirement you gave/.test(r.summary), 'old wording is gone');
  const notMatchCount = Number(/(\d+) other researched campgrounds? (is|are) not a match/.exec(r.summary)[1]);
  assert.equal(notMatchCount, r.notMatches.length);
});

test('camping report: saved camping style is shown as saved preferences, not hidden requirements', async () => {
  const r = (await run(REPORTS.camping.request)).results[0];
  assert.match(r.summary, /saved camping style/);
  assert.match(r.summary, /does not remove any result/);
  for (const i of r.items) {
    assert.ok(i.why.some((w) => /saved camping style/.test(w)), i.name);
    assert.ok(!i.limitations.some((l) => /water hookup|electric|showers|waterfront/i.test(l)), `${i.name}: saved style must not become a limitation`);
  }
  assert.ok(!r.items.some((i) => i.why.some((w) => /CONDITIONAL_FAILED|INSUFFICIENT_EVIDENCE|Qualification:/.test(w))), 'no internal codes');
});

test('camping report: no two-night default, drive times from home, not MSP', async () => {
  const out = await run(REPORTS.camping.request);
  const r = out.results[0];
  assert.equal(out.understanding.profile.dates.nights, null);
  assert.ok(r.items.every((i) => i.tripCost == null), 'no trip total without a length');
  assert.ok(r.followUps.some((q) => /How many nights/.test(q)));
  assert.equal(out.understanding.profile.origin, null, 'no airport origin for a drive trip');
  assert.deepEqual(out.understanding.profile.driveFrom, { zip: '55449', source: 'profile' });
  assert.ok(out.understanding.assumptions.some((a) => /Drive times are from your home \(55449\)/.test(a)));
  assert.ok(!out.understanding.assumptions.some((a) => /MSP/.test(a)));
});

test('camping report: season, published rate and availability are kept apart', async () => {
  const r = (await run(REPORTS.camping.request)).results[0];
  assert.match(r.summary, /not live availability/);
  for (const i of r.items.filter((x) => x.matches.open === true)) {
    assert.ok(i.why.some((w) => /does not mean a site is free/.test(w)), i.name);
  }
  for (const i of r.items.filter((x) => x.price.amount != null)) assert.match(i.price.note, /not live availability/, i.name);
});

test('camping report: every best match carries sources and a research date', async () => {
  const r = (await run(REPORTS.camping.request)).results[0];
  for (const i of r.items.filter((x) => x.group === 'best')) {
    assert.ok(i.sources.length >= 1, `${i.name} has sources`);
    assert.ok(i.checkedAt, `${i.name} has a research date`);
    assert.ok(i.links.length >= 1, `${i.name} has an official link`);
  }
});

test('camping report: the page shows Best matches, Possible alternatives and Not a match', async () => {
  const html = requestPanel(await run(REPORTS.camping.request));
  assert.match(html, /Best matches \(\d+\)/);
  assert.match(html, /Possible alternatives \(\d+\)/);
  assert.match(html, /Appendix: research details/);
  assert.match(html, /Not a match \(\d+\)/);
  assert.match(html, /Where:<\/b> North Shore of Lake Superior, Minnesota/);
  assert.match(html, /Driving from:<\/b> home \(55449\)/);
  assert.ok(!/No year given/.test(html));
});

test('camping without a region still works as before (whole state)', async () => {
  const r = (await run('Camping in Minnesota next July for two adults, tent site near a lake')).results[0];
  assert.ok(r.items.length >= 1);
  assert.ok(r.items.every((i) => !/, WI/.test(i.location)), 'only Minnesota places are matches or alternatives');
});

/* ---------------- Mountain getaway, fly, hotel, $2,000 ---------------- */

test('mountain report: keeps flying, hotel or resort, $2,000 and 3 to 4 nights', () => {
  const u = engine.understand(REPORTS.mountain.request, { today: TODAY, homeProfile: HOME });
  assert.deepEqual(u.routing.categories.map((c) => c.id), ['colorado']);
  assert.equal(u.profile.budget.amount, 2000);
  assert.equal(u.profile.budget.scope, 'total_for_all_travelers');
  assert.deepEqual(u.profile.dates.nightsRange, { min: 3, max: 4 });
  assert.equal(u.profile.dates.month, 'February');
  assert.equal(u.profile.dates.year, 2027);
  assert.deepEqual(u.profile.preferences.stayTypes.sort(), ['hotel', 'resort']);
  assert.equal(u.profile.origin.airport, 'MSP');
});

test('mountain report: no RV, campsite or farm-stay providers as results', async () => {
  const out = await run(REPORTS.mountain.request);
  const text = JSON.stringify(out.results);
  for (const p of ['RVshare', 'Outdoorsy', 'RVezy', 'Harvest Hosts', 'Hipcamp', 'Campspot', 'KOA']) assert.ok(!text.includes(p), p);
});

test('mountain report: asks about the mountain destination and the exact dates', async () => {
  const r = (await run(REPORTS.mountain.request)).results[0];
  assert.match(r.followUps[0], /mountain place in mind, or would you like me to suggest some/);
  assert.ok(r.followUps.some((q) => /Which dates in February/.test(q) && /exact dates/.test(q)));
});

test('mountain report: budget breakdown is honest and adds up', async () => {
  const r = (await run(REPORTS.mountain.request)).results[0];
  const top = r.items[0];
  const known = top.costLines.filter((l) => l.amount != null).reduce((s, l) => s + l.amount, 0);
  assert.equal(top.tripCost.amount, known);
  assert.ok(top.costLines.some((l) => /^Flights MSP/.test(l.item) && l.amount == null && l.label === 'UNVERIFIED'), 'no invented flight price');
  assert.ok(top.costLines.some((l) => /hotel or resort \(3 to 4 nights\)/.test(l.item) && l.amount == null), 'no invented hotel price; 3 to 4 nights kept');
  assert.match(r.summary, /Your budget: \$2,000 total/);
  assert.match(r.summary, new RegExp(`Known so far: \\$${known}`));
  assert.match(r.summary, new RegExp(`leaves about \\$${(2000 - known).toLocaleString('en-US')}`));
});

test('mountain report: plain season words and no winter-closed sights in a February outline', async () => {
  const r = (await run(REPORTS.mountain.request)).results[0];
  const top = r.items[0];
  assert.ok(!JSON.stringify(top.why).includes('WARM_ESCAPE'));
  assert.ok(!top.itinerary.some((d) => /Trail Ridge Road/.test(d.title)), 'Trail Ridge Road closes in winter');
});

test('"3-4 nights" is a length, not a negative number or a date range', () => {
  const p = parseWithRules('Two of us from Minneapolis, February 2027 for 3-4 nights, budget $2,000', { today: TODAY });
  assert.deepEqual(p.dates.nightsRange, { min: 3, max: 4 });
  assert.equal(p.dates.flexible, true);
  assert.equal(p.dates.label, 'February 2027 (flexible)');
  assert.deepEqual(p.conflicts || [], []);
  assert.ok((parseWithRules('-2 adults to Mexico in March', { today: TODAY }).conflicts || []).some((c) => c.code === 'NEGATIVE_NUMBER'), 'a real negative number is still caught');
  assert.equal(parseWithRules('February 3-4 for two', { today: TODAY }).dates.label, 'February 3–4, 2027');
});

/* ---------------- April Colorado mountain trip ---------------- */

test('April Colorado report: no winter-closed road in the outline, no internal wording, budget kept', async () => {
  const out = await run(REPORTS.coloradoApril.request);
  assert.deepEqual(out.understanding.routing.categories.map((c) => c.id), ['colorado']);
  const r = out.results[0];
  const top = r.items[0];
  assert.ok(!top.itinerary.some((d) => /Trail Ridge Road/.test(d.title)), 'Trail Ridge Road is closed in April');
  assert.ok(!JSON.stringify(r).includes("traveler's defined peak seasons"), 'no internal season text');
  assert.ok(!JSON.stringify(r).includes('WARM_ESCAPE'));
  assert.match(r.summary, /Your budget: \$1,000 total/);
  assert.equal(out.understanding.profile.dates.nights, 2);
  assert.equal(out.understanding.profile.dates.month, 'April');
});

/* ---------------- San Francisco road trip ---------------- */

const intake = require('../src/routes/intake');
const { unknownPlace } = require('../src/routes/advisor');
const { cleanRequest } = require('../src/routes/requestCleanup');

async function firstSteps(text) {
  const c = cleanRequest(text, TODAY);
  const parsed = parseWithRules(c.text, { today: TODAY });
  const place = unknownPlace(parsed, c.text);
  const state = intake.startState(parsed, c.text, { now: TODAY, pastDate: c.pastDate, unknownPlace: place });
  return { c, parsed, place, state, step: intake.nextStep(state, TODAY) };
}

test('San Francisco report: the named city is kept, never swapped for Cancun or a cruise', async () => {
  const parse = (t, now) => Promise.resolve({ profile: parseWithRules(t, { today: now }) });
  const { place, state, step } = await firstSteps(REPORTS.sanFrancisco.request);
  assert.equal(place, 'San Francisco, CA');
  assert.equal(step.field, 'past', 'the past date (March 2026) is asked about first, never changed silently');
  let next = await intake.turn(state, { answer: 'yes' }, { now: TODAY, parse });
  assert.equal(next.step.field, 'unknown');
  assert.match(next.step.text, /San Francisco, CA/);
  assert.deepEqual(next.step.chips.map((c) => c.value), ['links', 'note', 'closest'], 'search links come first; other places only if asked');
  next = await intake.turn(next.state, { answer: 'links' }, { now: TODAY, parse });
  assert.equal(next.step.kind, 'links');
  assert.match(next.step.text, /will not swap it/);
  assert.ok(next.step.links.every((l) => /San%20Francisco|San Francisco/.test(l.url + l.label)));
  assert.ok(next.step.links.some((l) => /maps\/dir/.test(l.url)), 'driving directions for a road trip');
  assert.ok(!/Cancun|Canc[uú]n|cruise/i.test(JSON.stringify(next.step)));
});

test('San Francisco report: a road trip with no place asks where to drive instead of suggesting flights or cruises', () => {
  const u = engine.understand('road trip for two in May 2027, budget $1,500', { today: TODAY, homeProfile: HOME });
  assert.equal(u.routing.mode, 'CLARIFY');
  assert.match(u.routing.question, /Where would you like to drive to/);
});

test('a place going to is not read as the departure city ("fly to Seattle")', () => {
  const p = parseWithRules('fly to Seattle in June 2027 for 2', { today: TODAY });
  assert.notEqual(p.origin?.city, 'Seattle');
  assert.equal(unknownPlace(p, 'fly to Seattle in June 2027 for 2'), 'Seattle');
  assert.equal(unknownPlace(parseWithRules('trip to Denver, in March 2027', { today: TODAY }), 'trip to Denver, in March 2027'), null, 'Denver is covered by Colorado');
});

/* ---------------- Five new scenarios ---------------- */

const S = Object.fromEntries(REPORTS.newScenarios.map((x) => [x.id, x.request]));

test('S1 cruise from Florida: cruise page, 5 to 7 nights, $2,500 and Florida departure kept', () => {
  const u = engine.understand(S.S1, { today: TODAY, homeProfile: HOME });
  assert.deepEqual(u.routing.categories.map((c) => c.id), ['cruise']);
  assert.deepEqual(u.profile.dates.nightsRange, { min: 5, max: 7 });
  assert.equal(u.profile.budget.amount, 2500);
  assert.equal(u.profile.departureRegion, 'florida');
  assert.ok(!u.profile.preferences.destinations.includes('florida'), 'Florida is the departure, not the destination');
});

test('S2 Chicago hotel by car: Chicago is kept and nothing else is suggested', async () => {
  const { place, step } = await firstSteps(S.S2);
  assert.equal(place, 'Chicago');
  assert.equal(step.field, 'unknown');
  assert.match(step.text, /Chicago/);
  assert.ok(!/Cancun|cruise|beach/i.test(step.text));
  assert.equal(engine.understand(S.S2, { today: TODAY, homeProfile: HOME }).routing.mode, 'CLARIFY', 'a drive with no known place is never planned as a beach hotel');
});

test('S3 RV to the Black Hills: the place is kept, not dropped', async () => {
  const { place, step } = await firstSteps(S.S3);
  assert.equal(place, 'Black Hills');
  assert.equal(step.field, 'unknown');
});

test('S4 misspelled Cancun in January: read correctly and sent to Mexico with the budget', () => {
  const u = engine.understand(cleanRequest(S.S4, TODAY).text, { today: TODAY, homeProfile: HOME });
  assert.deepEqual(u.routing.categories.map((c) => c.id), ['mexico']);
  assert.equal(u.profile.dates.month, 'January');
  assert.equal(u.profile.dates.year, 2027);
  assert.equal(u.profile.budget.amount, 1800);
  assert.ok(u.profile.preferences.destinations.includes('cancun'));
});

test('S5 "I want a vacation": one friendly question and no recommendations', async () => {
  const { step } = await firstSteps(S.S5);
  assert.equal(step.kind, 'ask');
  assert.ok(step.text.length < 200);
  assert.equal(engine.understand(S.S5, { today: TODAY, homeProfile: HOME }).routing.mode, 'CLARIFY');
});

/* ---------------- Utah report (revised utah.pdf, 2026-12-07) ---------------- */

test('Utah report: Utah is kept even without "to" or "visit", and never swapped for a cruise or Cancun', async () => {
  for (const text of [
    'Utah trip for 2 adults from MSP in April 2027, budget $1,000',
    'two of us, april 2027, utah, hiking, $1000',
    'we want to visit Utah in April 2027, 2 adults, $1000',
  ]) {
    const { place, step } = await firstSteps(text);
    assert.match(String(place), /utah/i, text);
    assert.equal(step.field, 'unknown', text);
    assert.match(step.text, /Utah/i, text);
    assert.ok(!/Cancun|Canc[uú]n|cruise|Miami/i.test(JSON.stringify(step)), text);
  }
});
