/**
 * One combined beta release gate (2026-12, pre-launch Phase B; directive item 6).
 *
 * Brings both workstreams into a single yes/no answer: the original acceptance requirements, the
 * pre-launch QA, privacy and backup requirements, the vacation-assistant phases built in the other
 * thread (REQ-16, REQ-17, REQ-18), customer analytics and insights (not built yet), a live run on the
 * deployed version, and the owner's own sign-off.
 *
 * Nothing is assumed: an item passes only from recorded test results (computed by summary.js), and
 * a requirement that is not in the catalog yet shows NOT BUILT. Items that cannot be tested by a
 * machine (legal review, owner sign-off) stay OPEN until recorded as manual verification.
 */

const { REQUIREMENT_STATUS: RS } = require('./statuses');

const GATE_STATUS = Object.freeze({ PASS: 'PASS', FAIL: 'FAIL', OPEN: 'OPEN', NOT_BUILT: 'NOT BUILT' });

const AUTOMATED = [
  { id: 'core', title: 'Original acceptance requirements', requirementIds: Array.from({ length: 15 }, (_, i) => `REQ-${String(i + 1).padStart(2, '0')}`) },
  { id: 'requests', title: 'Real customer requests: incomplete, unclear and wrong input', requirementIds: ['REQ-40', 'REQ-41', 'REQ-42'] },
  { id: 'resilience', title: 'Provider failures and crash recovery', requirementIds: ['REQ-43', 'REQ-44'] },
  { id: 'security', title: 'Security and customer isolation', requirementIds: ['REQ-45'] },
  { id: 'usability', title: 'Request form usability (phone and keyboard)', requirementIds: ['REQ-46'] },
  { id: 'privacy', title: 'Privacy, consent, export and account deletion', requirementIds: ['REQ-47'] },
  { id: 'backup', title: 'Backups and recovery from a damaged or lost file', requirementIds: ['REQ-48'] },
  { id: 'vacation-phase1', title: 'Vacation assistant phase 1: wider research, quotes, full cost', requirementIds: ['REQ-16'] },
  { id: 'vacation-phase2', title: 'Vacation assistant phase 2: My Trips (shortlist, compare, export)', requirementIds: ['REQ-17'] },
  { id: 'customer-test-1', title: 'Customer Test 1 fixes (warm options, cruises, honest totals, pasted quotes)', requirementIds: ['REQ-18'] },
];

// Built in later phases; listed so the gate cannot read READY before they exist and are tested.
const NOT_YET_BUILT = [
  { id: 'analytics', title: 'Customer analytics events (consent and opt-out honored, nothing sensitive captured)', note: 'Phase C. Starts only after privacy and security pass.' },
  { id: 'insights', title: 'Customer Insights and Improvement Center (admin only)', note: 'Phase D.' },
];

const MANUAL = [
  // Release requirements the owner asked to keep visible during the UI build (2026-12-03).
  { id: 'photos', title: 'Destination photos load on the live site', note: 'Open: on live, 19 of 26 destination photos failed to load (Wikimedia warm-up). Checked by a person on the live site.' },
  { id: 'privacy-review', title: 'Privacy page reviewed (owner, or a lawyer if chosen)', note: 'Person check. Recording it in the Test Center comes with the final gate step (Phase F); until then it stays OPEN.' },
  { id: 'owner-signoff', title: 'Owner sign-off to open the beta', note: 'Gopu decides. Recorded with Phase F; nothing opens the beta automatically.' },
];

function itemFromRequirements(def, byId) {
  const reqs = def.requirementIds.map((id) => byId.get(id)).filter(Boolean);
  if (reqs.length < def.requirementIds.length) {
    const missing = def.requirementIds.filter((id) => !byId.has(id));
    return { ...def, status: GATE_STATUS.NOT_BUILT, detail: `Not in this version yet: ${missing.join(', ')}.` };
  }
  const statuses = reqs.map((r) => r.status);
  const passing = statuses.filter((s) => s === RS.PASS || s === RS.WARNING).length;
  const warnings = statuses.filter((s) => s === RS.WARNING).length;
  let status = GATE_STATUS.PASS;
  if (statuses.includes(RS.FAIL)) status = GATE_STATUS.FAIL;
  else if (passing < statuses.length) status = GATE_STATUS.OPEN;
  const cases = reqs.reduce((n, r) => n + r.caseCounts.total, 0);
  const passedCases = reqs.reduce((n, r) => n + r.caseCounts.pass + r.caseCounts.warning, 0);
  const lastRun = reqs.map((r) => r.lastExecutedAt).filter(Boolean).sort().pop() || null;
  return {
    ...def,
    status,
    detail: `${passing} of ${statuses.length} requirement(s) pass${warnings ? ` (${warnings} with known limitations)` : ''}; ${passedCases} of ${cases} test case(s) pass.`,
    lastExecutedAt: lastRun,
  };
}

/** Live check: an acceptance run on the server, for the commit that is deployed, with no failures. */
function liveItem(summary) {
  const base = { id: 'live', title: 'Live-provider acceptance run on the deployed version' };
  const deployed = summary.runningVersion?.commit;
  if (!deployed) return { ...base, status: GATE_STATUS.OPEN, detail: 'The host has not reported which version is deployed.' };
  const run = summary.recentRuns.find((r) => r.source === 'server' && r.commit && deployed.startsWith(r.commit.slice(0, 7)));
  if (!run) return { ...base, status: GATE_STATUS.OPEN, detail: 'No live run recorded for the deployed version yet.' };
  if (run.totals.fail) return { ...base, status: GATE_STATUS.FAIL, detail: `${run.totals.fail} live test(s) failed.`, lastExecutedAt: run.finishedAt };
  const notFull = run.totals.pass + (run.totals.warning || 0) < run.totals.total;
  return { ...base, status: notFull ? GATE_STATUS.OPEN : GATE_STATUS.PASS, detail: `${run.totals.pass} of ${run.totals.total} live test(s) passed${run.totals.blocked ? `, ${run.totals.blocked} blocked` : ''}.`, lastExecutedAt: run.finishedAt };
}

/** Monthly trip-plan limits: paused while the owner tests; must be back on (TRIP_LIMITS=on) for the beta. */
function limitsItem(env) {
  const base = { id: 'plan-limits', title: 'Trip-plan limits turned back on (TRIP_LIMITS=on)' };
  const on = String(env.TRIP_LIMITS || '').toLowerCase() === 'on';
  return on
    ? { ...base, status: GATE_STATUS.PASS, detail: 'TRIP_LIMITS=on on this server.' }
    : { ...base, status: GATE_STATUS.OPEN, detail: 'Limits are paused for testing. Set TRIP_LIMITS=on in Railway before inviting testers.' };
}

function buildReleaseGate(summary, env = process.env) {
  const byId = new Map(summary.requirements.map((r) => [r.id, r]));
  const items = [
    ...AUTOMATED.map((d) => ({ ...itemFromRequirements(d, byId), kind: 'automated' })),
    { ...liveItem(summary), kind: 'live' },
    { ...limitsItem(env), kind: 'setting' },
    ...NOT_YET_BUILT.map((d) => ({ ...d, kind: 'later', status: GATE_STATUS.NOT_BUILT, detail: d.note })),
    ...MANUAL.map((d) => ({ ...d, kind: 'manual', status: GATE_STATUS.OPEN, detail: d.note })),
  ];
  const blocking = items.filter((i) => i.status !== GATE_STATUS.PASS);
  // Directive rule: customer analytics may not launch until privacy and security pass.
  const privacyAndSecurity = items.filter((i) => i.id === 'privacy' || i.id === 'security');
  return {
    ready: blocking.length === 0,
    verdict: blocking.length === 0 ? 'Ready for beta' : `Not ready for beta: ${blocking.length} of ${items.length} item(s) open`,
    analyticsMayStart: privacyAndSecurity.length === 2 && privacyAndSecurity.every((i) => i.status === GATE_STATUS.PASS),
    items,
  };
}

module.exports = { buildReleaseGate, GATE_STATUS, AUTOMATED, NOT_YET_BUILT, MANUAL };
