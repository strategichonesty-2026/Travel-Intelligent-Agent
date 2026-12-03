/**
 * Pre-launch request scenarios: incomplete (REQ-40), ambiguous or contradictory (REQ-41) and
 * negative/boundary (REQ-42) requests. Definitions live in src/testCenter/catalog/scenarios.js.
 * Every check is a plain code assertion on the request reader; no AI and no network.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../src/intelligence/engine');
const { INCOMPLETE, AMBIGUOUS, NEGATIVE, TODAY_ISO } = require('../../src/testCenter/catalog/scenarios');
const { recordActual, recordCase, warning } = require('../helpers/testCenter');

const TODAY = new Date(TODAY_ISO);

function actualOf(u) {
  const p = u.profile;
  return {
    mode: u.routing.mode,
    categories: u.routing.categories.map((c) => c.id),
    questions: u.questions.map((q) => q.field),
    conflicts: (u.conflicts || []).map((c) => c.code),
    adults: p.travelers.adults,
    children: p.travelers.children,
    budget: p.budget.amount,
    scope: p.budget.scope,
    nightlyBudget: p.nightlyBudget?.amount ?? null,
    nights: p.dates.nights ?? null,
    origin: p.origin?.airport ?? null,
    month: p.dates.month,
    year: p.dates.year,
    earliest: p.dates.earliestDeparture,
    latest: p.dates.latestReturn,
    destinations: p.preferences.destinations,
    types: p.preferences.vacationTypes,
    weather: p.preferences.weather,
    departureRegion: p.departureRegion,
    assumptions: u.assumptions,
  };
}

function check(spec, a) {
  const exact = ['mode', 'adults', 'children', 'budget', 'scope', 'nightlyBudget', 'nights', 'origin', 'month', 'year', 'earliest', 'latest', 'weather', 'departureRegion'];
  for (const k of exact) if (k in spec) assert.equal(a[k], spec[k], `${k}: expected ${JSON.stringify(spec[k])}, got ${JSON.stringify(a[k])}`);
  if (spec.categories) assert.deepEqual(a.categories, spec.categories, 'routed categories');
  for (const f of spec.asks || []) assert.ok(a.questions.includes(f), `must ask about ${f}; asked ${JSON.stringify(a.questions)}`);
  for (const f of spec.notAsks || []) assert.ok(!a.questions.includes(f), `must not ask about ${f}`);
  if (spec.oneQuestion) assert.equal(a.questions.length, 1, 'exactly one question');
  if (spec.conflicts) {
    if (spec.conflicts.length === 0) assert.deepEqual(a.conflicts, [], 'no conflicts expected');
    for (const c of spec.conflicts) assert.ok(a.conflicts.includes(c), `conflict ${c} expected; got ${JSON.stringify(a.conflicts)}`);
  }
  if (spec.destinations) {
    if (spec.destinations.length === 0) assert.deepEqual(a.destinations, [], 'no destination invented');
    for (const d of spec.destinations) assert.ok(a.destinations.includes(d), `destination ${d}; got ${JSON.stringify(a.destinations)}`);
  }
  for (const d of spec.notDestinations || []) assert.ok(!a.destinations.includes(d), `${d} must not be a destination`);
  if (spec.types) {
    if (spec.types.length === 0) assert.deepEqual(a.types, [], 'no trip type invented');
    for (const ty of spec.types) assert.ok(a.types.includes(ty), `trip type ${ty}; got ${JSON.stringify(a.types)}`);
  }
  if (spec.assumption) assert.ok(a.assumptions.some((x) => new RegExp(spec.assumption, 'i').test(x)), `an assumption must mention /${spec.assumption}/`);
  // Every conflict is also shown to the customer as a "Please check:" line.
  for (const c of a.conflicts) assert.ok(c && a.assumptions.some((x) => x.startsWith('Please check:')), 'conflicts are shown to the customer');
}

for (const group of [
  { req: 'REQ-40', items: INCOMPLETE },
  { req: 'REQ-41', items: AMBIGUOUS },
  { req: 'REQ-42', items: NEGATIVE.filter((x) => x.spec) },
]) {
  for (const sc of group.items) {
    test(`[${group.req}][${sc.id}] ${sc.name}`, (t) => {
      recordCase(t, { input: sc.input, expected: sc.expected, mode: 'NONE' });
      const u = engine.understand(sc.input, { today: TODAY });
      const a = actualOf(u);
      recordActual(t, a);
      check(sc.spec, a);
      if (sc.knownGap) warning(t, sc.knownGap);
    });
  }
}
