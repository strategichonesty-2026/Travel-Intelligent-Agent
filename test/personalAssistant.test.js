/**
 * Personal executive travel assistant (2026-12-03): natural language, one adaptive question at a
 * time, budget-first recommendations, choices instead of sales pitches, honest evidence. Providers
 * are TEST FIXTURES (MOCKED); no network calls. These never replace the customer's own test.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-pa-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { rank } = require('../src/advisor/ranking');
const { budgetFitOf } = require('../src/advisor/costCalculator');
const { nextQuestion } = require('../src/advisor/nextQuestion');
const { handleMessage } = require('../src/advisor/conversation');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

const JANUARY = 'I am evaluating a trip to warm place on Jan 2nd and 3rd week, what shall I do cruise or trip to mexico. if cruise what are the best rated cruise like norwegen or carnival, how about mexico trip cancun or more? my budget is around $1500 for two person, I am in Minnesota';
const parse = (t) => parseWithRules(t, { today: TODAY });
const fetchImpl = fakeFetch();
const reportFor = async (text) => ({ profile: parse(text), ...(await buildReport(parse(text), { fetchImpl })) });

let server;
let base;
before(() => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

/* ---------- A. Natural language ---------- */

test('[REQ-19][TC-REQ19-001] an informal, incomplete request is understood without a set format', (t) => {
  const p = parse(JANUARY);
  recordActual(t, { origin: p.origin, dates: p.dates.label, budget: p.budget, types: p.preferences.vacationTypes, places: p.preferences.destinations, brands: p.preferences.cruiseLines });
  assert.equal(p.origin.airport, 'MSP', '"I am in Minnesota" is where the trip starts');
  assert.ok(!p.preferences.destinations.includes('minnesota'), 'home state is not a destination');
  assert.equal(p.dates.earliestDeparture, '2027-01-08', 'weeks 2 and 3 of January');
  assert.equal(p.travelers.adults, 2);
  assert.equal(p.budget.amount, 1500);
  assert.deepEqual(p.preferences.vacationTypes.sort(), ['all_inclusive_resort', 'cruise']);
  assert.ok(p.preferences.wantsRatings);
});

test('[REQ-19][TC-REQ19-002] spelling mistakes and shorthand are read correctly', (t) => {
  const p = parse('we want a crusie to the carribean, 2 ppl, buget 3k, norwegen or carnaval');
  recordActual(t, { types: p.preferences.vacationTypes, places: p.preferences.destinations, adults: p.travelers.adults, budget: p.budget.amount, brands: p.preferences.cruiseLines, note: p.assumptions[0] });
  assert.ok(p.preferences.vacationTypes.includes('cruise'));
  assert.ok(p.preferences.destinations.includes('caribbean'));
  assert.equal(p.travelers.adults, 2);
  assert.equal(p.budget.amount, 3000);
  assert.deepEqual(p.preferences.cruiseLines.sort(), ['carnival', 'norwegian']);
  assert.match(p.assumptions[0], /"crusie" as "cruise"/, 'each correction is shown to the customer');
});

test('[REQ-19][TC-REQ19-003] several destinations and trip types in one message', (t) => {
  const p = parse('cruise or all-inclusive in Cancun or Jamaica in February for 2 from Chicago');
  recordActual(t, { types: p.preferences.vacationTypes, places: p.preferences.destinations });
  assert.ok(p.preferences.vacationTypes.includes('cruise') && p.preferences.vacationTypes.includes('all_inclusive_resort'));
  assert.ok(p.preferences.destinations.includes('cancun') && p.preferences.destinations.includes('jamaica'));
});

test('[REQ-19][TC-REQ19-004] positive and negative intent: exclusions are respected', async (t) => {
  const p = parse('somewhere warm in January for 2 from Minneapolis, no cruises please, not Mexico, budget $2000');
  const { report } = await buildReport(p, { fetchImpl });
  recordActual(t, { exclusions: p.preferences.exclusions, types: p.preferences.vacationTypes, shown: report.options.map((o) => o.id) });
  assert.deepEqual(p.preferences.exclusions.sort(), ['cruise', 'mexico']);
  assert.ok(!report.options.some((o) => o.type === 'cruise'), 'no cruise shown');
  assert.ok(!report.options.some((o) => o.type !== 'cruise' && /canc|riu/i.test(o.id)), 'no Mexico resort shown');
  const camp = parse('warm getaway in March for 2 from MSP, dont want camping or cabins');
  assert.deepEqual(camp.preferences.exclusions.sort(), ['cabin', 'campground']);
});

test('[REQ-19][TC-REQ19-005] contradictory preferences are asked about, not guessed', (t) => {
  const p = parse('we hate cruises but want a cruise');
  recordActual(t, { conflicts: p.conflicts.map((c) => c.code), exclusions: p.preferences.exclusions });
  assert.ok(p.conflicts.some((c) => c.code === 'CRUISE_YES_AND_NO'));
  assert.deepEqual(p.preferences.exclusions, []);
});

test('[REQ-19][TC-REQ19-006] the customer changes their mind and earlier context is kept', async (t) => {
  const { profile, report, research } = await reportFor(JANUARY);
  let trip = { profile, report, research, quotes: [], history: [] };
  ({ trip } = await handleMessage(trip, 'No cruises', { fetchImpl }));
  recordActual(t, { types: trip.profile.preferences.vacationTypes, exclusions: trip.profile.preferences.exclusions, budget: trip.profile.budget, origin: trip.profile.origin.airport });
  assert.ok(!trip.profile.preferences.vacationTypes.includes('cruise'));
  assert.ok(!trip.report.options.some((o) => o.type === 'cruise'));
  assert.equal(trip.profile.budget.amount, 1500, 'budget kept');
  assert.equal(trip.profile.origin.airport, 'MSP', 'departure kept');
  assert.equal(trip.profile.dates.earliestDeparture, '2027-01-08', 'dates kept');
  ({ trip } = await handleMessage(trip, 'add cruises', { fetchImpl }));
  assert.ok(trip.report.options.some((o) => o.type === 'cruise'), 'changing back works');
});

/* ---------- B. Adaptive questionnaire ---------- */

test('[REQ-19][TC-REQ19-007] one question at a time, in order of importance', (t) => {
  const qs = ['somewhere warm', 'January', '2 adults in January', '2 adults in January from Chicago', '2 adults in January from Chicago, budget $3000'].map((x) => nextQuestion(parse(x))?.field);
  recordActual(t, { qs });
  assert.deepEqual(qs, ['dates', 'travelers', 'origin', 'budget', 'budget_flex']);
});

test('[REQ-19][TC-REQ19-008] an unclear budget gets the maximum-or-target question', (t) => {
  const q = nextQuestion(parse(JANUARY));
  recordActual(t, { q });
  assert.equal(q.field, 'budget_flex');
  assert.match(q.question, /Is \$1,500 your maximum total budget, or a target you could stretch/);
  assert.equal(nextQuestion(parse('max budget $1500 for 2 from MSP in January, cruise'))?.field !== 'budget_flex', true, 'a stated maximum is not asked again');
});

test('[REQ-19][TC-REQ19-009] missing traveler count and unclear trip type are asked', () => {
  assert.equal(nextQuestion(parse('beach in January from Chicago'))?.field, 'travelers');
  assert.equal(nextQuestion(parse('vacation for 2 in January from Chicago, max $3000'))?.field, 'trip_type');
});

test('[REQ-19][TC-REQ19-010] answered and skipped questions are never asked again', async (t) => {
  const { profile, report, research } = await reportFor(JANUARY);
  let trip = { profile, report, research, quotes: [], history: [] };
  ({ trip } = await handleMessage(trip, '$1,500 is my maximum', { fetchImpl }));
  const afterAnswer = nextQuestion(trip.profile, trip.report);
  ({ trip } = await handleMessage(trip, `Skip this question (${afterAnswer.field.replace('_', ' ')})`, { fetchImpl }));
  const afterSkip = nextQuestion(trip.profile, trip.report);
  recordActual(t, { flex: trip.profile.budget.flex, afterAnswer: afterAnswer.field, skipped: trip.profile.skipped, afterSkip: afterSkip?.field, reply: trip.history.at(-1).reply });
  assert.equal(trip.profile.budget.flex, 'firm');
  assert.notEqual(afterAnswer.field, 'budget_flex');
  assert.ok(trip.profile.skipped.includes(afterAnswer.field));
  assert.notEqual(afterSkip?.field, afterAnswer.field);
});

/* ---------- C. Budget ---------- */

test('[REQ-19][TC-REQ19-011] firm, target and flexible budgets are told apart', (t) => {
  const flex = ['max budget $2000', 'under $1,800 total', 'budget around $1500', 'about $2k', '$2000, we can stretch a bit', 'budget $2000'].map((x) => parse(`${x} for 2 in January`).budget.flex);
  recordActual(t, { flex });
  assert.deepEqual(flex, ['firm', 'firm', 'target', 'target', 'flexible', 'unknown']);
});

test('[REQ-19][TC-REQ19-012] remaining and over-budget amounts are calculated correctly', () => {
  const within = budgetFitOf({ budgetTotal: 2000, flex: 'firm', total: 1750.5, people: 2, coreMissing: false, missing: 0, currency: 'USD' });
  assert.equal(within.state, 'within');
  assert.equal(within.remaining, 249.5);
  assert.equal(within.perPerson, 875.25);
  const over = budgetFitOf({ budgetTotal: 1500, flex: 'target', total: 1811.16, people: 2, coreMissing: false, missing: 1, currency: 'USD' });
  assert.equal(over.state, 'over');
  assert.equal(over.overBy, 311.16);
  assert.equal(over.overPct, 21);
  assert.match(over.text, /About \$311 above your \$1,500 budget \(a little more once the missing costs have a price\)/);
  const unknown = budgetFitOf({ budgetTotal: 1500, flex: 'firm', total: 900, people: 2, coreMissing: true, missing: 1, currency: 'USD' });
  assert.equal(unknown.state, 'unknown', 'never called affordable while the main price is missing');
  assert.equal(unknown.remaining, null);
});

test('[REQ-19][TC-REQ19-013] options below budget come first and are the only "Best overall"', async (t) => {
  const { report } = await reportFor('cruise or resort in January from Minneapolis for 2 adults, max budget $4000');
  const order = report.options.map((o) => [o.id, o.cost.budgetFit.state, o.badges]);
  recordActual(t, { order });
  const best = report.options.filter((o) => o.badges.includes('Best overall'));
  assert.equal(best.length, 1);
  assert.ok(['within', 'within_so_far'].includes(best[0].cost.budgetFit.state));
  const firstOver = report.options.findIndex((o) => o.cost.budgetFit.state === 'over');
  const lastWithin = report.options.map((o) => ['within', 'within_so_far'].includes(o.cost.budgetFit.state)).lastIndexOf(true);
  assert.ok(firstOver === -1 || firstOver > lastWithin);
});

test('[REQ-19][TC-REQ19-014] nothing fits: said honestly, no best overall, closest shown with the overrun', async (t) => {
  const { report } = await reportFor(JANUARY);
  recordActual(t, { summary: report.choices.summary, rec: report.recommendation.text, badges: report.options.map((o) => [o.id, o.badges]) });
  assert.equal(report.choices.nothingFits, true);
  assert.match(report.choices.summary, /We haven't found a complete vacation within \$1,500 yet\. But we have a few ideas we can explore\./);
  assert.ok(!report.options.some((o) => o.badges.includes('Best overall')));
  assert.match(report.recommendation.text, /no best overall choice/);
  assert.match(report.recommendation.text, /about \$311 above your budget/);
  assert.equal(report.recommendation.complete, false);
});

test('[REQ-19][TC-REQ19-015] a flexible budget shows what a little more buys, a firm one does not', async (t) => {
  const flexible = await reportFor(JANUARY.replace('around $1500', 'around $1500, we can stretch a bit'));
  const firm = await reportFor(JANUARY.replace('around $1500', 'max $1500'));
  const stretch = (r) => r.report.options.filter((o) => o.badges.includes('Best if you can stretch')).map((o) => o.id);
  recordActual(t, { flexible: stretch(flexible), firm: stretch(firm) });
  assert.equal(stretch(flexible).length, 1);
  assert.equal(stretch(firm).length, 0);
});

test('[REQ-19][TC-REQ19-016] missing main prices, taxes and optional expenses are kept apart', async (t) => {
  const { report } = await reportFor(JANUARY);
  const unpriced = report.options.filter((o) => o.cost.coreMissing);
  const msc = report.options.find((o) => o.id === 'msc-seaside-bahamas-3n');
  recordActual(t, { unpriced: unpriced.map((o) => o.cost.headline.text), mscMissing: msc.cost.missing.map((m) => m.label), upgrades: report.choices.upgrades.map((u) => u.text) });
  assert.ok(unpriced.every((o) => /^We still need the (hotel|flight|cruise fare)( and (hotel|flight|cruise fare))? prices? to calculate the full cost\.$/.test(o.cost.headline.text)));
  assert.ok(msc.cost.missing.some((m) => /tax|port/i.test(m.label)), 'unpriced taxes and port fees are listed as missing');
  assert.ok(report.choices.upgrades.length > 0 && report.choices.upgrades.every((u) => u.optional && u.extraCost > 0));
  assert.ok(report.choices.upgrades.every((u) => !msc.cost.lines.some((l) => l.label === u.label)), 'optional extras are not in the total');
});

/* ---------- D. Recommendations ---------- */

test('[REQ-19][TC-REQ19-017] choices, not sales: ways to save, optional upgrades with their cost, keep the plan', async (t) => {
  const { report } = await reportFor(JANUARY);
  const c = report.choices;
  recordActual(t, { tips: c.stay.tips.map((x) => x.kind), upgrades: c.upgrades.map((u) => [u.label, u.extraCost, u.worthIt]), keep: c.keep?.name });
  assert.ok(c.stay.tips.some((x) => x.kind === 'shorter') && c.stay.tips.some((x) => x.kind === 'dates'));
  assert.ok(c.upgrades.some((u) => /balcony/i.test(u.label)));
  assert.ok(c.upgrades.every((u) => /Optional/.test(u.text)));
  assert.ok(c.keep.mustPay.length > 0 && c.keep.unverified.length > 0);
  const salesy = /\b(hurry|limited time|book now|don'?t miss|only \d+ left|act fast|best deal)\b/i;
  assert.ok(![report.recommendation.text, ...c.upgrades.map((u) => u.text)].some((x) => salesy.test(x)), 'no pressure language');
});

test('[REQ-19][TC-REQ19-018] requested cruise lines are researched or marked unavailable, never dropped', async (t) => {
  const { report } = await reportFor(JANUARY);
  recordActual(t, { brands: report.choices.brands });
  const byId = Object.fromEntries(report.choices.brands.map((b) => [b.id, b]));
  assert.equal(byId.carnival.state, 'researched');
  assert.equal(byId.norwegian.state, 'not_available');
  assert.match(byId.norwegian.text, /we could not research Norwegian sailings/);
  assert.match(byId.norwegian.text, /will not guess/);
  assert.match(byId.norwegian.text, /add it under Advisor Quotes/);
});

test('[REQ-19][TC-REQ19-019] customer ratings are kept apart from TIA match scores', async (t) => {
  const { report } = await reportFor(JANUARY);
  recordActual(t, { ratings: report.choices.ratings });
  assert.equal(report.choices.ratings.asked, true);
  assert.equal(report.choices.ratings.available, false);
  assert.match(report.choices.ratings.text, /How well this matches your preferences.* not a customer rating/);
});

test('[REQ-19][TC-REQ19-020] trip lengths are shown, and no ranking input is commercial', async (t) => {
  const built = await reportFor(JANUARY);
  assert.ok(built.report.options.every((o) => Number.isInteger(o.dates.nights)));
  const plain = rank(built.research.results, built.profile);
  const paid = rank(built.research.results.map((r) => ({ ...r, option: { ...r.option, affiliate: { commissionPct: 50 }, bookingValue: 99999 } })), built.profile);
  recordActual(t, { plain: plain.ranked.map((x) => x.optionId), paid: paid.ranked.map((x) => x.optionId) });
  assert.deepEqual(paid.ranked.map((x) => x.optionId), plain.ranked.map((x) => x.optionId));
});

/* ---------- E. Customer experience ---------- */

test('[REQ-19][TC-REQ19-021] full report: what we understood, short table and details are kept behind the first screen', async (t) => {
  const jar = {};
  const req = async (method, url, form) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
    if (method !== 'GET') h.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    return res;
  };
  const res = await req('POST', '/plan', { request: JANUARY });
  const url = res.headers.get('location').split('?')[0];
  const page = await (await req('GET', url)).text();
  // Test 5.1: the short first screen (with the one question as the next step) comes first, then
  // the full report, folded: what we understood, the table, the advice and the details.
  const main = page.slice(page.indexOf('id="first-screen"'));
  const order = ['Your trip', 'Your next step', 'See all ', 'What I understood', 'Your choices at a glance', 'My recommendation', 'Ways to stay within your'].map((x) => main.indexOf(x));
  recordActual(t, { order });
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), 'first screen first, then the folded full report in its usual order');
  assert.match(page, /Is \$1,500 your maximum total budget/, 'the one question is the next step');
  assert.match(page, /\$1,500 for everyone \(\$750 per person\), a target/);
  assert.match(page, /<details class="more-options"><summary>Ways to stay within/);
  assert.match(page, /not a customer rating/);

  // Answering the question updates the same trip and keeps everything else (save and resume).
  const ans = await req('POST', `${url}/messages?tab=overview&from=question`, { message: '$1,500 is my maximum' });
  assert.match(ans.headers.get('location'), /answered=1#first-screen/);
  const page2 = await (await req('GET', url)).text();
  assert.match(page2, /a firm maximum/);
  assert.doesNotMatch(page2, /Is \$1,500 your maximum total budget/, 'the answered question is not asked again');
  const saved = store.read((d) => d.trips[url.split('/').pop()]);
  assert.equal(saved.profile.budget.flex, 'firm');
  assert.equal(saved.profile.origin.airport, 'MSP');
  assert.deepEqual(saved.profile.preferences.cruiseLines.sort(), ['carnival', 'norwegian']);
});
