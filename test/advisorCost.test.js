const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-cost-'));

const { calculateTripCost, multiplier } = require('../src/advisor/costCalculator');
const { assess, reconcile, STATUS } = require('../src/advisor/evidence');
const { parseWithRules } = require('../src/advisor/intentParser');
const catalog = require('../src/data/advisorCatalog');
const { BENCHMARK_REQUEST, TODAY, recordActual } = require('./fixtures/advisorFixtures');

const profile = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
const msc = catalog.OPTIONS.find((o) => o.id === 'msc-seaside-bahamas-3n');
const RESEARCH_DAY = Date.parse('2026-12-01T12:00:00Z');

// TEST FIXTURE option: a simple product with controlled prices.
function fixtureOption(overrides = {}) {
  return {
    id: 'fixture', type: 'all_inclusive_resort', shortName: 'Fixture Resort', flightRoute: 'XXX', defaultNights: 4,
    included: ['Room', 'All meals', 'Airport transfers'],
    accommodationOptions: [{ id: 'std', label: 'Standard', tags: [], price: { amount: 200, currency: 'USD', basis: 'per_room_per_night', status: 'ADVERTISED', provider: 'Fixture', sourceUrl: 'https://example.com/fixture', observedAt: '2026-12-01T00:00:00Z', maxAgeDays: 7 } }],
    feeObservations: [],
    ...overrides,
  };
}

test('[REQ-06][TC-REQ06-001] per-person versus total pricing', (t) => {
  const ctx = { party: { adults: 2, children: 1 }, nights: 4, rides: 2, bags: 2 };
  const got = {
    per_person: multiplier('per_person', ctx), total: multiplier('total', ctx), per_room: multiplier('per_room', ctx),
    per_person_per_night: multiplier('per_person_per_night', ctx), per_room_per_night: multiplier('per_room_per_night', ctx), per_bag_one_way: multiplier('per_bag_one_way', ctx),
  };
  recordActual(t, got);
  assert.deepEqual(got, { per_person: 3, total: 1, per_room: 1, per_person_per_night: 12, per_room_per_night: 4, per_bag_one_way: 4 });
  const pp = { ...profile, budget: { amount: 1000, currency: 'USD', scope: 'per_person' } };
  assert.equal(calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile: pp, now: RESEARCH_DAY }).budget, 2000, 'per-person budget becomes a party total');
});

test('[REQ-06][TC-REQ06-002] taxes, port fees and mandatory gratuities are included', (t) => {
  const c = calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile, now: RESEARCH_DAY });
  const service = c.lines.find((l) => l.key === 'service_charge');
  const taxes = c.lines.find((l) => l.key === 'port_taxes');
  recordActual(t, { service, taxes: { status: taxes.status, total: taxes.total }, total: c.total, complete: c.complete });
  assert.equal(service.total, 17 * 2 * 3, '$17 x 2 guests x 3 nights');
  assert.equal(service.mandatory, true);
  assert.equal(taxes.status, STATUS.UNVERIFIED, 'unclear taxes are flagged, not assumed zero');
  assert.equal(c.complete, false);
  assert.equal(c.totalLabel, 'at least');
});

test('[REQ-06][TC-REQ06-003] items included in a package are not double counted', (t) => {
  const option = fixtureOption({ feeObservations: [
    { key: 'resort_fee', label: 'Resort fee', amount: 10, currency: 'USD', basis: 'per_room_per_night', status: 'ESTIMATED', observedAt: '2026-12-01T00:00:00Z' },
    { key: 'resort_fee', label: 'Resort fee (duplicate listing)', amount: 10, currency: 'USD', basis: 'per_room_per_night', status: 'ESTIMATED', observedAt: '2026-12-01T00:00:00Z' },
  ] });
  const c = calculateTripCost({ option, accommodationId: 'std', profile, now: RESEARCH_DAY });
  const keys = c.lines.map((l) => l.key);
  recordActual(t, c.lines.map((l) => ({ key: l.key, total: l.total })));
  assert.equal(keys.filter((k) => k === 'resort_fee').length, 1, 'duplicate fee charged once');
  const transferLines = c.lines.filter((l) => l.key.startsWith('transfer_'));
  assert.ok(transferLines.length >= 2, 'one line per transfer leg');
  assert.ok(transferLines.every((l) => l.total === 0), 'transfers included in package cost nothing extra');
  assert.ok(!keys.includes('meals'), 'meals not added for an all-inclusive');
});

test('[REQ-06][TC-REQ06-004] currency handling: other currencies are flagged, never silently mixed', (t) => {
  const option = fixtureOption();
  option.accommodationOptions[0].price = { ...option.accommodationOptions[0].price, currency: 'EUR' };
  const c = calculateTripCost({ option, accommodationId: 'std', profile, now: RESEARCH_DAY });
  const line = c.lines.find((l) => l.key === 'accommodation');
  recordActual(t, { status: line.status, total: line.total, note: line.note });
  assert.equal(line.total, null);
  assert.equal(line.status, STATUS.UNVERIFIED);
  assert.match(line.note, /EUR; not converted/);
  assert.equal(c.complete, false);
});

test('[REQ-06][TC-REQ06-005] budget check uses the complete cost, not the base fare', (t) => {
  const option = fixtureOption({ type: 'cruise', nights: 3, departurePort: 'X', included: ['Cabin'] });
  option.accommodationOptions[0].price = { amount: 1000, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'Fixture', observedAt: '2026-12-01T00:00:00Z', maxAgeDays: 7, taxesIncluded: true };
  const c = calculateTripCost({ option, accommodationId: 'std', profile, now: RESEARCH_DAY });
  recordActual(t, { baseFare: 2000, total: c.total, budget: c.budget, withinBudget: c.withinBudget });
  assert.ok(c.total > 2000, 'extras push the total above the base fare');
  assert.notEqual(c.withinBudget, true, 'a $2,000 base fare is never within a $2,000 total budget');
});

test('[REQ-07][TC-REQ07-001] every price line carries exactly one known verification status', (t) => {
  const valid = new Set(Object.values(STATUS));
  const statuses = [];
  for (const o of catalog.OPTIONS) {
    for (const a of o.accommodationOptions) {
      const c = calculateTripCost({ option: o, accommodationId: a.id, profile, now: RESEARCH_DAY });
      for (const l of [...c.lines, ...c.optionalLines]) {
        assert.ok(valid.has(l.status), `${o.id}/${l.key} has status ${l.status}`);
        statuses.push(l.status);
      }
    }
  }
  recordActual(t, [...new Set(statuses)]);
});

test('[REQ-07][TC-REQ07-002] estimates and Duffel test-mode data are never shown as VERIFIED LIVE', (t) => {
  // No catalog observation claims to be live.
  for (const o of catalog.OPTIONS) {
    for (const a of o.accommodationOptions) assert.notEqual(a.price.status, STATUS.VERIFIED_LIVE);
  }
  // A test-mode flight is never passed to the cost engine as verified (see researchPlanner.searchFlight).
  const c = calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile, now: RESEARCH_DAY });
  const flights = c.lines.find((l) => l.key === 'flights');
  recordActual(t, { flightStatus: flights.status });
  assert.equal(flights.status, STATUS.ESTIMATED);
  assert.equal(assess({ amount: 10, status: 'ESTIMATED' }).effectiveStatus, STATUS.ESTIMATED, 'an estimate is never upgraded');
});

test('[REQ-07][TC-REQ07-003] stale prices are flagged and a stale live price is no longer shown as live', (t) => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const live = assess({ amount: 300, currency: 'USD', status: 'VERIFIED_LIVE', observedAt: '2026-12-18T00:00:00Z', maxAgeDays: 1 }, { now });
  const adv = assess({ amount: 300, currency: 'USD', status: 'ADVERTISED', observedAt: '2026-12-01T00:00:00Z', maxAgeDays: 7 }, { now });
  recordActual(t, { live: { stale: live.stale, effectiveStatus: live.effectiveStatus }, advertised: { stale: adv.stale, effectiveStatus: adv.effectiveStatus } });
  assert.equal(live.stale, true);
  assert.equal(live.effectiveStatus, STATUS.ADVERTISED);
  assert.equal(adv.stale, true);
  assert.equal(adv.effectiveStatus, STATUS.ADVERTISED);
});

test('[REQ-07][TC-REQ07-004] conflicting provider prices are shown as a discrepancy and the higher one is budgeted', (t) => {
  const r = reconcile([
    { amount: 379, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'Provider A', observedAt: '2026-12-01T00:00:00Z', maxAgeDays: 7 },
    { amount: 412, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'Provider B', observedAt: '2026-12-01T00:00:00Z', maxAgeDays: 7 },
  ], { now: RESEARCH_DAY });
  recordActual(t, { chosen: r.chosen.amount, discrepancy: r.discrepancy });
  assert.equal(r.chosen.amount, 412);
  assert.equal(r.discrepancy.min, 379);
  assert.equal(r.discrepancy.max, 412);
  assert.match(r.discrepancy.note, /Provider A .* vs .*Provider B/);
});

test('[REQ-07] a more trustworthy status wins over a cheaper weaker one', () => {
  const r = reconcile([
    { amount: 900, currency: 'USD', status: 'ESTIMATED', provider: 'Estimate' },
    { amount: 950, currency: 'USD', status: 'VERIFIED_LIVE', provider: 'Live', observedAt: new Date(RESEARCH_DAY).toISOString(), maxAgeDays: 1 },
  ], { now: RESEARCH_DAY });
  assert.equal(r.chosen.provider, 'Live');
});

test('[REQ-05][TC-REQ05-001] ocean-view and balcony totals and their difference are shown for the cruise', (t) => {
  const ov = calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile, now: RESEARCH_DAY });
  const bal = calculateTripCost({ option: msc, accommodationId: 'balcony', profile, now: RESEARCH_DAY });
  const ovFare = ov.lines.find((l) => l.key === 'accommodation');
  const balFare = bal.lines.find((l) => l.key === 'accommodation');
  recordActual(t, { oceanView: ov.total, balcony: bal.total, difference: Math.round(bal.total - ov.total) });
  assert.equal(ovFare.total, 319 * 2);
  assert.equal(balFare.total, 379 * 2);
  assert.ok(bal.total > ov.total);
  // Difference = fare difference plus the contingency on it.
  assert.equal(Math.round(bal.total - ov.total), Math.round((379 - 319) * 2 * 1.08));
});

test('[REQ-05][REQ-07][TC-REQ05-002] missing accommodation categories are marked, not invented', (t) => {
  const riu = catalog.OPTIONS.find((o) => o.id === 'riu-cancun-ai');
  const c = calculateTripCost({ option: riu, accommodationId: 'balcony', profile, now: RESEARCH_DAY });
  const line = c.lines.find((l) => l.key === 'accommodation');
  recordActual(t, { status: line.status, total: line.total, remaining: c.remaining, coreMissing: c.coreMissing });
  assert.equal(line.total, null);
  assert.equal(line.status, STATUS.UNVERIFIED);
  assert.equal(c.coreMissing, true);
  assert.equal(c.remaining, null, 'no budget-remaining figure without the main price');
});

test('[REQ-06] optional items are only added when selected, and contingency is included', () => {
  const base = calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile, now: RESEARCH_DAY });
  const withIns = calculateTripCost({ option: msc, accommodationId: 'ocean_view', profile, selections: { insurance: true }, now: RESEARCH_DAY });
  assert.ok(base.lines.some((l) => l.key === 'contingency' && l.total > 0));
  assert.ok(withIns.total > base.total);
  assert.equal(Math.round((withIns.total - base.total) * 100) / 100, base.optionalLines.find((l) => l.key === 'insurance').total);
});
