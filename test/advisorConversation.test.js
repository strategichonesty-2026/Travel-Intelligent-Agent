const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-chat-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { handleMessage } = require('../src/advisor/conversation');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

let trip;

before(async () => {
  store.resetForTests();
  const profile = parseWithRules(BENCHMARK_REQUEST, { today: TODAY });
  const { report, research } = await buildReport(profile, { fetchImpl: fakeFetch() });
  trip = { id: 'fixture-trip-0001', profile, report, research, history: [] };
});

test('[REQ-10][TC-REQ10-001] budget change to $2,300 recalculates without restarting research', async (t) => {
  const f = fakeFetch();
  const { trip: updated, reply, change } = await handleMessage(trip, 'Our budget is now $2,300', { fetchImpl: f });
  recordActual(t, { reply, before: change.before, after: change.after, providerCalls: f.calls.length });
  assert.equal(updated.profile.budget.amount, 2300);
  assert.equal(f.calls.length, 0, 'no provider calls for a budget change');
  assert.deepEqual(updated.research, trip.research, 'research results reused');
  assert.match(reply, /budget \$2,000 → \$2,300/);
  const rec = updated.report.options.find((o) => o.id === updated.report.recommendation.optionId);
  assert.equal(rec.cost.budget, 2300);
  assert.equal(updated.history.length, 1);
  assert.equal(trip.history.length, 0, 'the original trip is not mutated');
});

test('[REQ-10][TC-REQ10-002] travelling one week later shifts dates and lists what changed', async (t) => {
  const f = fakeFetch();
  const { trip: updated, reply, change } = await handleMessage(trip, 'What if we travel one week later?', { fetchImpl: f });
  recordActual(t, { reply, changes: change.changes, from: trip.profile.dates.earliestDeparture, to: updated.profile.dates.earliestDeparture });
  const shift = (Date.parse(updated.profile.dates.earliestDeparture) - Date.parse(trip.profile.dates.earliestDeparture)) / 86400000;
  assert.equal(shift, 7);
  assert.ok(change.changes.some((c) => /date/i.test(c.field)));
  assert.match(reply, /^Updated: /);
  assert.ok(change.before && change.after, 'before and after are recorded');
});

test('[REQ-10] unknown questions without AI get an honest fallback, not an invented answer', async () => {
  const { reply, change } = await handleMessage(trip, 'Which ship has the best opera?', { fetchImpl: fakeFetch() });
  assert.equal(change.kind, 'unknown');
  assert.match(reply, /could not answer that one from verified data/);
});
