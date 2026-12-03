/**
 * TC-TQC-017: one combined beta release gate (2026-12, pre-launch Phase B). Pure checks on
 * hand-built summaries (TEST DATA), so every rule is deterministic.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReleaseGate, GATE_STATUS, AUTOMATED } = require('../../src/testCenter/releaseGate');
const { recordActual, recordCase } = require('../helpers/testCenter');

const ALL_IDS = [...new Set(AUTOMATED.flatMap((d) => d.requirementIds))];
const req = (id, status = 'PASS') => ({ id, status, lastExecutedAt: '2026-12-03T00:00:00Z', caseCounts: { total: 2, pass: status === 'PASS' ? 2 : 0, warning: status === 'WARNING' ? 2 : 0 } });
const summary = ({ ids = ALL_IDS, override = {}, live = true } = {}) => ({
  requirements: ids.map((id) => req(id, override[id])),
  runningVersion: { commit: 'abcdef1234567890' },
  recentRuns: live ? [{ source: 'server', commit: 'abcdef1234567890', finishedAt: '2026-12-03T01:00:00Z', totals: { total: 12, pass: 12, fail: 0, blocked: 0 } }] : [],
});
const byId = (gate) => Object.fromEntries(gate.items.map((i) => [i.id, i.status]));

test('[TQC-01][TC-TQC-017] One combined beta release gate covers both workstreams', async (t) => {
  recordCase(t, { input: 'Hand-built summaries: everything passing; REQ-16/17 missing; privacy failing; no live run', expected: 'Never READY while analytics, insights and sign-off are open; missing requirements NOT BUILT; failures FAIL; analytics may start only when privacy and security pass', mode: 'NONE' });
  const full = buildReleaseGate(summary());
  const missing = buildReleaseGate(summary({ ids: ALL_IDS.filter((id) => id !== 'REQ-16' && id !== 'REQ-17') }));
  const privacyFail = buildReleaseGate(summary({ override: { 'REQ-47': 'FAIL', 'REQ-40': 'WARNING' } }));
  const noLive = buildReleaseGate(summary({ live: false }));
  const limitsOn = buildReleaseGate(summary(), { TRIP_LIMITS: 'on' });
  const limitsOff = buildReleaseGate(summary(), {});
  recordActual(t, { full: byId(full), fullVerdict: full.verdict, missing: byId(missing), privacyFail: byId(privacyFail) });

  const ids = full.items.map((i) => i.id);
  for (const id of ['core', 'requests', 'resilience', 'security', 'usability', 'privacy', 'backup', 'vacation-phase1', 'vacation-phase2', 'customer-test-1', 'live', 'analytics', 'insights', 'privacy-review', 'owner-signoff', 'photos', 'plan-limits']) assert.ok(ids.includes(id), id);
  // All tests pass, but analytics/insights are not built and people have not signed off: not ready.
  assert.equal(full.ready, false);
  for (const i of full.items.filter((x) => x.kind === 'automated' || x.kind === 'live')) assert.equal(i.status, GATE_STATUS.PASS, i.id);
  assert.equal(byId(full).analytics, GATE_STATUS.NOT_BUILT);
  assert.equal(byId(full)['owner-signoff'], GATE_STATUS.OPEN);
  assert.equal(full.analyticsMayStart, true);
  assert.equal(byId(missing)['vacation-phase1'], GATE_STATUS.NOT_BUILT);
  assert.equal(byId(missing)['vacation-phase2'], GATE_STATUS.NOT_BUILT);
  assert.equal(byId(privacyFail).privacy, GATE_STATUS.FAIL);
  assert.equal(byId(privacyFail).requests, GATE_STATUS.PASS, 'WARNING counts as passing with a known limitation');
  assert.equal(privacyFail.analyticsMayStart, false);
  assert.equal(byId(noLive).live, GATE_STATUS.OPEN);
  // Release checklist kept visible during the UI build: photos (person check) and plan limits (setting).
  assert.equal(byId(full).photos, GATE_STATUS.OPEN);
  assert.equal(byId(limitsOn)['plan-limits'], GATE_STATUS.PASS);
  assert.equal(byId(limitsOff)['plan-limits'], GATE_STATUS.OPEN);
});
