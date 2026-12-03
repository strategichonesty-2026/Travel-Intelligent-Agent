const { buildReleaseGate } = require('./releaseGate');
const { REQUIREMENT_STATUS: RS, RESULT_STATUS, REQUIREMENT_GROUP } = require('./statuses');

/**
 * Everything the dashboard shows is computed here from stored records at request time. There are
 * no stored counts or stored requirement statuses, so nothing can drift from the real results.
 *
 * Requirement status (spec 19F), from the latest execution of each associated test case:
 *   FAIL     any associated test case's latest execution failed
 *   BLOCKED  otherwise, any latest execution is blocked
 *   NOT RUN  no associated test case has ever executed
 *   PENDING  some executed, but at least one required case has no result yet
 *   WARNING  every associated test case executed, none failed or blocked, at least one WARNING
 *   PASS     every associated test case's latest execution passed
 */

const SCOPES = ['all', 'deployed', 'main'];

function aggregateStatus(statuses) {
  if (statuses.includes(RESULT_STATUS.FAIL)) return RESULT_STATUS.FAIL;
  if (statuses.includes(RESULT_STATUS.BLOCKED)) return RESULT_STATUS.BLOCKED;
  if (statuses.includes(RESULT_STATUS.WARNING)) return RESULT_STATUS.WARNING;
  if (statuses.includes(RESULT_STATUS.PASS)) return RESULT_STATUS.PASS;
  return RESULT_STATUS.NOT_RUN;
}

function runTime(run) {
  return Date.parse(run.finishedAt) || Date.parse(run.ingestedAt) || 0;
}

function sameCommit(a, b) {
  return Boolean(a && b && (a.startsWith(b) || b.startsWith(a)));
}

function latestDeployment(versions) {
  const deps = versions.filter((v) => v.kind === 'deployment');
  return deps.length ? deps[deps.length - 1] : null;
}

function filterRuns(runs, scope, deployedCommit) {
  if (scope === 'deployed') return deployedCommit ? runs.filter((r) => sameCommit(r.commit, deployedCommit)) : [];
  if (scope === 'main') return runs.filter((r) => r.branch === 'main');
  return runs;
}

/** Builds per-test-case execution history (newest first) for the runs in scope. */
function buildHistories(runs, results) {
  const runById = new Map(runs.map((r) => [r.id, r]));
  const perCaseRun = new Map(); // caseKey -> runId -> results[]
  const adhocMeta = new Map();

  for (const res of results) {
    if (!runById.has(res.runId)) continue;
    const keys = res.testCaseIds && res.testCaseIds.length
      ? res.testCaseIds
      : (res.requirementIds && res.requirementIds.length ? [`adhoc:${res.file || ''}::${res.name}`] : []);
    for (const key of keys) {
      if (key.startsWith('adhoc:') && !adhocMeta.has(key)) {
        adhocMeta.set(key, { id: key, name: res.name, file: res.file, requirementIds: res.requirementIds, category: res.category, adhoc: true });
      }
      if (!perCaseRun.has(key)) perCaseRun.set(key, new Map());
      const byRun = perCaseRun.get(key);
      if (!byRun.has(res.runId)) byRun.set(res.runId, []);
      byRun.get(res.runId).push(res);
    }
  }

  const histories = new Map();
  for (const [key, byRun] of perCaseRun) {
    const entries = [...byRun.entries()].map(([runId, rs]) => {
      const run = runById.get(runId);
      const statuses = rs.map((r) => r.status);
      return {
        runId,
        status: aggregateStatus(statuses),
        executedAt: run.finishedAt,
        commit: run.commit,
        branch: run.branch,
        environment: run.environment,
        source: run.source,
        ciRunUrl: run.ciRunUrl,
        verification: run.kind === 'manual' ? 'manual' : 'automated',
        reviewer: run.reviewer,
        durationMs: rs.reduce((s, r) => s + (r.durationMs || 0), 0),
        counts: {
          total: rs.length,
          pass: statuses.filter((s) => s === 'pass').length,
          fail: statuses.filter((s) => s === 'fail').length,
          blocked: statuses.filter((s) => s === 'blocked').length,
          not_run: statuses.filter((s) => s === 'not_run').length,
          warning: statuses.filter((s) => s === 'warning').length,
        },
        results: rs,
      };
    }).sort((a, b) => runTime(runById.get(b.runId)) - runTime(runById.get(a.runId)));
    entries.forEach((e, i) => {
      const prev = entries[i + 1];
      e.changedFrom = prev && prev.status !== e.status ? prev.status : null;
    });
    histories.set(key, entries);
  }
  return { histories, adhocMeta };
}

function requirementStatus(caseStates) {
  const latest = caseStates.map((c) => (c.latest ? c.latest.status : RESULT_STATUS.NOT_RUN));
  if (latest.includes(RESULT_STATUS.FAIL)) return RS.FAIL;
  if (latest.includes(RESULT_STATUS.BLOCKED)) return RS.BLOCKED;
  const executed = latest.filter((s) => s !== RESULT_STATUS.NOT_RUN).length;
  if (executed === 0) return RS.NOT_RUN;
  if (executed < latest.length) return RS.PENDING;
  if (latest.includes(RESULT_STATUS.WARNING)) return RS.WARNING;
  return RS.PASS;
}

function buildSummary(store, { scope = 'all', env = process.env } = {}) {
  const safeScope = SCOPES.includes(scope) ? scope : 'all';
  const requirements = [...store.readDefinitions('requirements')].sort((a, b) => a.number - b.number);
  const testCases = store.readDefinitions('test_cases');
  const fixtures = store.readDefinitions('fixtures');
  const allRuns = [...store.readLog('test_runs')].sort((a, b) => runTime(a) - runTime(b));
  const results = store.readLog('test_results');
  const versions = store.readLog('app_versions');
  const evidence = store.readLog('evidence');

  const deployment = latestDeployment(versions);
  const deployedCommit = deployment?.commit || null;
  const runs = filterRuns(allRuns, safeScope, deployedCommit);
  const { histories, adhocMeta } = buildHistories(runs, results);

  const caseState = (tc) => {
    const history = histories.get(tc.id) || [];
    return { ...tc, history, latest: history[0] || null };
  };

  const reqViews = requirements.map((req) => {
    const catalogued = testCases.filter((tc) => tc.requirementIds.includes(req.id)).map(caseState);
    const adhoc = [...adhocMeta.values()].filter((a) => a.requirementIds.includes(req.id)).map(caseState);
    const cases = [...catalogued, ...adhoc];
    const status = requirementStatus(cases);
    const executedTimes = cases.filter((c) => c.latest).map((c) => Date.parse(c.latest.executedAt));
    const manual = cases.filter((c) => c.latest && c.latest.verification === 'manual');
    return {
      ...req,
      status,
      lastExecutedAt: executedTimes.length ? new Date(Math.max(...executedTimes)).toISOString() : null,
      testCases: cases,
      automationKind: manual.length ? (manual.length === cases.filter((c) => c.latest).length ? 'manual' : 'mixed') : 'automated',
      manualReviewers: [...new Set(manual.map((c) => c.latest.reviewer).filter(Boolean))],
      caseCounts: {
        total: cases.length,
        pass: cases.filter((c) => c.latest?.status === 'pass').length,
        fail: cases.filter((c) => c.latest?.status === 'fail').length,
        blocked: cases.filter((c) => c.latest?.status === 'blocked').length,
        notRun: cases.filter((c) => !c.latest || c.latest.status === 'not_run').length,
        warning: cases.filter((c) => c.latest?.status === 'warning').length,
      },
    };
  });

  const dod = reqViews.filter((r) => r.group === REQUIREMENT_GROUP.DEFINITION_OF_DONE);
  const count = (s) => dod.filter((r) => r.status === s).length;
  const counts = {
    total: dod.length,
    passed: count(RS.PASS),
    failed: count(RS.FAIL),
    pending: count(RS.PENDING),
    blocked: count(RS.BLOCKED),
    notRun: count(RS.NOT_RUN),
    warning: count(RS.WARNING),
  };
  counts.completionPercent = counts.total ? Math.round((counts.passed / counts.total) * 100) : 0;

  const latestRun = runs.length ? runs[runs.length - 1] : null;
  const latestAutomated = [...runs].reverse().find((r) => r.kind === 'automated') || null;

  // Release readiness (spec 19G).
  const allCases = testCases.map(caseState);
  const latestStatuses = allCases.filter((c) => c.latest).map((c) => c.latest.status);
  const failedCases = allCases.filter((c) => c.latest?.status === 'fail');
  const blockedCases = allCases.filter((c) => c.latest?.status === 'blocked');
  const warningCases = allCases.filter((c) => c.latest?.status === 'warning');
  const securityCases = allCases.filter((c) => c.category === 'security');
  const securityExecuted = securityCases.filter((c) => c.latest && c.latest.status !== 'not_run');
  let securityStatus = RS.NOT_RUN;
  if (securityCases.some((c) => c.latest?.status === 'fail')) securityStatus = RS.FAIL;
  else if (securityCases.some((c) => c.latest?.status === 'blocked')) securityStatus = RS.BLOCKED;
  else if (securityExecuted.length && securityExecuted.length < securityCases.length) securityStatus = RS.PENDING;
  else if (securityCases.some((c) => c.latest?.status === 'warning')) securityStatus = RS.WARNING;
  else if (securityExecuted.length) securityStatus = RS.PASS;
  const reqPriority = new Map(requirements.map((r) => [r.id, r.priority]));
  const criticalFailures = failedCases.filter((c) => c.requirementIds.some((id) => reqPriority.get(id) === 'critical'));

  const executedCount = latestStatuses.filter((s) => s !== 'not_run').length;
  const reasons = [];
  if (counts.failed) reasons.push(`${counts.failed} acceptance requirement(s) failing`);
  if (counts.notRun + counts.pending) reasons.push(`${counts.notRun + counts.pending} acceptance requirement(s) not fully tested`);
  if (counts.blocked) reasons.push(`${counts.blocked} acceptance requirement(s) blocked`);
  if (counts.warning) reasons.push(`${counts.warning} acceptance requirement(s) passing with known limitations (WARNING)`);
  if (criticalFailures.length) reasons.push(`${criticalFailures.length} critical test case(s) failing`);
  if (securityStatus !== RS.PASS) reasons.push(`security tests ${securityStatus}`);
  if (latestAutomated && latestAutomated.totals.fail) reasons.push(`latest automated run has ${latestAutomated.totals.fail} failing test(s)`);

  const readiness = {
    ready: reasons.length === 0 && counts.passed === counts.total && counts.total > 0,
    reasons,
    acceptanceCompletion: `${counts.passed} of ${counts.total}`,
    automatedPassRate: executedCount ? Math.round((latestStatuses.filter((s) => s === 'pass').length / executedCount) * 100) : null,
    testCasesExecuted: executedCount,
    testCasesTotal: testCases.length,
    failedTestCases: failedCases.map((c) => ({ id: c.id, name: c.name })),
    blockedTestCases: blockedCases.map((c) => ({ id: c.id, name: c.name })),
    warningTestCases: warningCases.map((c) => ({ id: c.id, name: c.name, reasons: [...new Set(c.latest.results.flatMap((r) => r.warnings || []))].slice(0, 3) })),
    securityStatus,
    criticalFailures: criticalFailures.map((c) => ({ id: c.id, name: c.name })),
    latestRegression: latestAutomated ? {
      runId: latestAutomated.id, finishedAt: latestAutomated.finishedAt, totals: latestAutomated.totals,
      commit: latestAutomated.commit, branch: latestAutomated.branch, environment: latestAutomated.environment,
    } : null,
    latestDeployment: deployment,
  };

  // Recent runs with what changed against each test case's previous execution.
  const recentRuns = [...runs].reverse().slice(0, 25).map((run) => {
    const changes = [];
    for (const [key, entries] of histories) {
      const e = entries.find((x) => x.runId === run.id);
      if (e && e.changedFrom) changes.push({ testCase: key, from: e.changedFrom, to: e.status });
    }
    return { ...run, changes };
  });

  const runningCommit = deployedCommit;
  let appliesTo;
  if (!latestRun) appliesTo = 'No test executions recorded yet.';
  else if (sameCommit(runningCommit, latestRun.commit)) appliesTo = 'Latest results were produced from the commit that is currently deployed.';
  else appliesTo = `Latest results come from ${latestRun.branch ? `branch ${latestRun.branch}` : 'an unknown branch'}${latestRun.commit ? ` at ${latestRun.commit.slice(0, 7)}` : ''} (${latestRun.environment}), which is not confirmed to be the deployed version.`;

  const out = {
    generatedAt: new Date().toISOString(),
    scope: safeScope,
    counts,
    lastExecution: latestRun ? { runId: latestRun.id, finishedAt: latestRun.finishedAt, commit: latestRun.commit, branch: latestRun.branch, environment: latestRun.environment, source: latestRun.source, ciRunUrl: latestRun.ciRunUrl } : null,
    runningVersion: { commit: runningCommit, version: deployment?.version || null, deployedAt: deployment?.seenAt || null },
    appliesTo,
    readiness,
    requirements: reqViews,
    recentRuns,
    fixtures,
    evidence,
    totalRunsStored: allRuns.length,
    latestRunId: allRuns.length ? allRuns[allRuns.length - 1].id : null,
    env: { onRailway: Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_NAME) },
  };
  // One combined beta release gate across both workstreams (2026-12, Phase B).
  out.releaseGate = buildReleaseGate(out);
  return out;
}

module.exports = { buildSummary, requirementStatus, aggregateStatus, SCOPES };
