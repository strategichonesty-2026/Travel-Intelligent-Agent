const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-plan-'));
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { planCategories, selectCandidates } = require('../src/advisor/researchPlanner');
const { rank } = require('../src/advisor/ranking');
const { buildItinerary, buildMap } = require('../src/advisor/itinerary');
const catalog = require('../src/data/advisorCatalog');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

const profile = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
let built;

before(async () => {
  store.resetForTests();
  built = await buildReport(profile, { fetchImpl: fakeFetch() });
});

test('[REQ-02][TC-REQ02-001] research planner selects several vacation categories', (t) => {
  const { categories, reasons } = planCategories(profile);
  recordActual(t, { categories, reasons });
  const ids = categories;
  assert.ok(ids.includes('cruise'));
  assert.ok(ids.includes('all_inclusive_resort'));
  assert.ok(ids.length >= 2);
  const { candidates } = selectCandidates(profile);
  assert.ok(candidates.length >= 3);
});

test('[REQ-02][TC-REQ02-002] benchmark returns at least three options across two categories', (t) => {
  const { report } = built;
  const types = [...new Set(report.options.map((o) => o.type))];
  recordActual(t, { options: report.options.map((o) => ({ id: o.id, type: o.type, rank: o.rank, score: o.score, total: o.cost.total, status: o.cost.status })), recommendation: report.recommendation.optionId });
  assert.ok(report.options.length >= 3);
  assert.ok(types.includes('cruise') && types.includes('all_inclusive_resort'));
  assert.ok(report.recommendation.optionId);
  assert.ok(report.sources.length > 0, 'every report lists its sources');
});

test('[REQ-02][TC-REQ02-003] failing weather and image providers degrade gracefully', async (t) => {
  store.resetForTests();
  const { report } = await buildReport(profile, { fetchImpl: fakeFetch({ commons: 'fail', weather: 'fail' }) });
  recordActual(t, { options: report.options.length, images: report.options.map((o) => o.images.status), climate: report.options.map((o) => o.climate.available) });
  assert.ok(report.options.length >= 3, 'the plan still completes');
  assert.ok(report.options.every((o) => o.images.images.length === 0 && o.images.status !== 'FOUND'));
  assert.ok(report.options.every((o) => o.climate.available === false));
  assert.ok(report.recommendation.optionId);
  // Flights without a live provider are estimates or unavailable, never VERIFIED_LIVE.
  assert.ok(report.options.every((o) => o.flight.status !== 'VERIFIED_LIVE'));
});

test('[REQ-08][TC-REQ08-001] ranking is not by price alone', (t) => {
  const { report } = built;
  const cheapest = [...report.options].filter((o) => o.cost.total != null).sort((a, b) => a.cost.total - b.cost.total)[0];
  recordActual(t, { recommended: report.recommendation.optionId, cheapest: cheapest.id, factors: report.options[0].factors });
  assert.notEqual(report.options[0].id, cheapest.id, 'the cheapest (unpriced-fare) option is not automatically first');
  assert.ok(Object.keys(report.weights).length >= 6, 'several weighted factors');
  assert.ok(report.weights.budget < 50, 'price is one factor among several');
});

test('[REQ-08][TC-REQ08-002] recommendation explains why it wins and its compromises', (t) => {
  const { text } = built.report.recommendation;
  recordActual(t, { text });
  assert.match(text, /My recommendation is /);
  assert.match(text, /Trade-offs:/);
  assert.match(text, /runner-up/i);
  assert.match(text, /\$[\d,]+/);
});

test('[REQ-08][TC-REQ08-003] affiliate commission does not change the ranking', (t) => {
  const base = rank(built.research.results, profile);
  const withAffiliate = built.research.results.map((r, i) => ({
    ...r,
    option: { ...r.option, affiliate: { commissionPct: i === built.research.results.length - 1 ? 30 : 0, sponsored: true }, sponsored: true, commissionPct: 30 },
  }));
  const after = rank(withAffiliate, profile);
  const order = (x) => x.ranked.map((r) => `${r.optionId}:${r.score}`);
  recordActual(t, { before: order(base), after: order(after), policy: base.rankingPolicy });
  assert.deepEqual(order(after), order(base));
  assert.match(base.rankingPolicy, /No commissions or paid placement/);
});

test('[REQ-09][TC-REQ09-001] day-by-day itinerary covers every night', (t) => {
  const counts = built.research.results.map((r) => {
    const it = buildItinerary(r, profile);
    return { id: r.option.id, nights: r.dates.nights, days: it.days.length, dates: it.days.map((d) => d.date) };
  });
  recordActual(t, counts.map(({ id, nights, days }) => ({ id, nights, days })));
  for (const c of counts) {
    assert.ok(c.days >= c.nights + 1, `${c.id}: ${c.days} days for ${c.nights} nights`);
    assert.equal(new Set(c.dates).size, c.dates.length, `${c.id}: no duplicate days`);
  }
});

test('[REQ-09][TC-REQ09-002] map uses real coordinates and no invented travel times', (t) => {
  const maps = built.research.results.map((r) => buildMap(r, profile));
  recordActual(t, maps.map((m) => ({ points: m.points.map((p) => p.key), lines: m.lines.map((l) => l.label) })));
  for (const m of maps) {
    assert.ok(m.points.length >= 2);
    for (const p of m.points) {
      assert.ok(catalog.PLACES[p.key], `${p.key} comes from the coordinates table`);
      assert.ok(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
    }
    for (const l of m.lines) {
      assert.match(l.label, /straight line/);
      assert.equal(l.durationMinutes, undefined);
    }
    assert.match(m.attribution, /OpenStreetMap/);
  }
});

test('[REQ-12][TC-REQ12-003] repeated plans reuse cached photos and weather instead of calling providers again', async (t) => {
  store.resetForTests();
  const first = fakeFetch();
  await buildReport(profile, { fetchImpl: first });
  const second = fakeFetch();
  await buildReport(profile, { fetchImpl: second });
  recordActual(t, { firstCalls: first.calls.length, secondCalls: second.calls.length });
  assert.ok(first.calls.length > 0);
  assert.equal(second.calls.length, 0);
});
