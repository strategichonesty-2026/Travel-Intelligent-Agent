const { REQUIREMENT_STATUS: RS, REQUIREMENT_GROUP } = require('./statuses');
const shell = require('../views/shell');

/**
 * Server-rendered Product Quality & Test Center page. Uses native <details>/<summary> so every
 * row is collapsed on load, expands directly underneath when clicked, and several can be open at
 * once, with no client framework. The only script (assets/testCenter.client.js) polls for new
 * runs and keeps open rows open across the automatic refresh.
 */

// 2026-12 redesign: the shared palette (src/public/ui/site.css).
const BG = '#F5F1E7';
const CARD = '#FFFFFF';
const INK = '#25231E';
const MUTED = '#6B6A63';
const BORDER = '#E8E2D3';
const CLAY = '#B05535';
const OLIVE = '#2F6B45';
const RED = '#A23B2E';
const TEAL = '#1B5666';
const AMBER = '#8A5A0B';

const STATUS_STYLE = {
  [RS.PASS]: { cls: 'st-pass', label: 'PASS' },
  [RS.FAIL]: { cls: 'st-fail', label: 'FAIL' },
  [RS.BLOCKED]: { cls: 'st-blocked', label: 'BLOCKED' },
  [RS.PENDING]: { cls: 'st-pending', label: 'PENDING' },
  [RS.NOT_RUN]: { cls: 'st-notrun', label: 'NOT RUN' },
  [RS.WARNING]: { cls: 'st-warning', label: 'WARNING' },
  warning: { cls: 'st-warning', label: 'WARNING' },
  pass: { cls: 'st-pass', label: 'PASS' },
  fail: { cls: 'st-fail', label: 'FAIL' },
  blocked: { cls: 'st-blocked', label: 'BLOCKED' },
  not_run: { cls: 'st-notrun', label: 'NOT RUN' },
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pass', label: 'Passed', status: RS.PASS },
  { id: 'fail', label: 'Failed', status: RS.FAIL },
  { id: 'pending', label: 'Pending', status: RS.PENDING },
  { id: 'warning', label: 'Warning', status: RS.WARNING },
  { id: 'blocked', label: 'Blocked', status: RS.BLOCKED },
  { id: 'not_run', label: 'Not run', status: RS.NOT_RUN },
  { id: 'automated', label: 'Automated' },
  { id: 'manual', label: 'Manual' },
];

const SCOPE_LABEL = { all: 'All recorded runs', deployed: 'Deployed commit only', main: 'main branch only' };

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pill(status) {
  const s = STATUS_STYLE[status] || STATUS_STYLE[RS.NOT_RUN];
  return `<span class="pill ${s.cls}">${s.label}</span>`;
}

function fmtDate(iso, { short = false, compact = false } = {}) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  if (short) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (compact) return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}<br><span class="small muted">${d.toISOString().slice(11, 16)} UTC</span>`;
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function shortCommit(c) {
  return c ? c.slice(0, 7) : '—';
}

function fmtMs(ms) {
  if (ms == null) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

function json(v) {
  return esc(JSON.stringify(v, null, 2));
}

function matchesFilter(req, filter) {
  const f = FILTERS.find((x) => x.id === filter);
  if (!f || f.id === 'all') return true;
  if (f.status) return req.status === f.status;
  if (f.id === 'manual') return req.automationKind !== 'automated';
  if (f.id === 'automated') return req.automationKind !== 'manual';
  return true;
}

function matchesSearch(req, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  const hay = [req.id, req.title, ...req.testCases.flatMap((tc) => [tc.id, tc.name])].join(' ').toLowerCase();
  return hay.includes(needle);
}

function renderCaseHistory(tc, admin) {
  if (!tc.history.length) return '<p class="muted small">No executions recorded.</p>';
  const rows = tc.history.slice(0, 10).map((h) => `
    <tr>
      <td>${fmtDate(h.executedAt)}</td>
      <td>${pill(h.status)}${h.changedFrom ? ` <span class="chg">was ${esc((STATUS_STYLE[h.changedFrom] || {}).label || h.changedFrom)}</span>` : ''}</td>
      <td>${esc(h.environment)}${h.verification === 'manual' ? ` · manual${h.reviewer ? ` (${esc(h.reviewer)})` : ''}` : ''}</td>
      <td class="mono">${esc(h.branch || '—')} @ ${esc(shortCommit(h.commit))}</td>
      <td>${fmtMs(h.durationMs)}</td>
      ${admin ? `<td>${h.ciRunUrl ? `<a href="${esc(h.ciRunUrl)}" target="_blank" rel="noopener">CI run</a>` : '—'}</td>` : ''}
    </tr>`).join('');
  return `
    <div class="table-wrap"><table class="hist">
      <thead><tr><th>Executed</th><th>Status</th><th>Environment</th><th>Branch @ commit</th><th>Duration</th>${admin ? '<th>CI</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${tc.history.length > 10 ? `<p class="muted small">${tc.history.length - 10} older execution(s) stored.</p>` : ''}`;
}

function renderActual(tc, admin) {
  const latest = tc.latest;
  if (!latest) return '<span class="muted">Not available: no execution recorded.</span>';
  if (!admin) return '<span class="muted">Restricted. <a href="/test-center/admin">Sign in</a> to view actual output and errors.</span>';
  const parts = [];
  const c = latest.counts;
  if (c.total > 1) parts.push(`<p>${c.pass} of ${c.total} matched test(s) passed${c.fail ? `, ${c.fail} failed` : ''}${c.blocked ? `, ${c.blocked} blocked` : ''}${c.not_run ? `, ${c.not_run} skipped` : ''}.</p>`);
  for (const r of latest.results.slice(0, 40)) {
    const bits = [];
    if (r.actual != null) bits.push(`<pre>${json(r.actual)}</pre>`);
    if (r.error) bits.push(`<pre class="err">${esc(r.error.message || '')}${r.error.stack ? `\n\n${esc(r.error.stack)}` : ''}</pre>`);
    if (r.skipReason) bits.push(`<p class="small">Reason: ${esc(r.skipReason)}</p>`);
    if (r.warnings && r.warnings.length) bits.push(`<p class="small warn">Known limitation: ${r.warnings.map(esc).join(' · ')}</p>`);
    if (r.providerMode) bits.push(`<p class="small">Providers: <span class="mono">${esc(r.providerMode)}</span></p>`);
    if (r.input != null) bits.push(`<p class="small">Input:</p><pre>${json(r.input)}</pre>`);
    if (r.expected != null) bits.push(`<p class="small">Expected:</p><pre>${json(r.expected)}</pre>`);
    if (c.total > 1 || bits.length) {
      parts.push(`<div class="res-line">${pill(r.status)} <span class="mono small">${esc(r.file || '')}</span> ${esc(r.name)}${bits.join('')}</div>`);
    }
  }
  if (latest.results.length > 40) parts.push(`<p class="muted small">${latest.results.length - 40} more result(s) in this run.</p>`);
  return parts.length ? parts.join('') : '<span class="muted">The test passed and recorded no extra output.</span>';
}

function renderTestCase(tc, admin, fixturesById) {
  const latest = tc.latest;
  const fixture = tc.fixtureId ? fixturesById.get(tc.fixtureId) : null;
  return `
  <details class="tc" id="${esc(tc.id)}">
    <summary>
      <span class="mono tc-id">${esc(tc.adhoc ? 'Extra test' : tc.id)}</span>
      <span class="tc-name">${esc(tc.name)}</span>
      ${pill(latest ? latest.status : 'not_run')}
      <span class="when">${fmtDate(latest?.executedAt, { short: true })}</span>
    </summary>
    <div class="tc-body">
      <dl class="kv">
        <dt>Test case ID</dt><dd class="mono">${esc(tc.id)}</dd>
        <dt>Purpose</dt><dd>${esc(tc.purpose || (tc.adhoc ? 'Test tagged with this requirement by its author.' : '—'))}</dd>
        <dt>Category</dt><dd>${esc(tc.category || '—')} · ${tc.adhoc ? 'automated' : esc(tc.automation)}${!tc.adhoc && !tc.automated ? ' · <span class="warn">no automated test in the repository yet</span>' : ''}</dd>
        ${tc.adhoc ? `<dt>Source</dt><dd class="mono">${esc(tc.file || '—')}</dd>` : ''}
        <dt>Input / fixture</dt><dd>${fixture ? `<span class="mono">${esc(fixture.id)}</span> ${esc(fixture.label)}${admin ? '' : ' (data restricted)'}` : esc(tc.input || '—')}</dd>
        <dt>Expected result</dt><dd>${esc(tc.expected || '—')}</dd>
        <dt>Status</dt><dd>${pill(latest ? latest.status : 'not_run')}${latest?.verification === 'manual' ? ` <span class="badge">Manually verified${latest.reviewer ? ` by ${esc(latest.reviewer)}` : ''}</span>` : ''}</dd>
        <dt>Executed</dt><dd>${fmtDate(latest?.executedAt)}</dd>
        <dt>Environment</dt><dd>${esc(latest?.environment || '—')}</dd>
        <dt>Version / commit</dt><dd class="mono">${latest ? `${esc(latest.branch || '—')} @ ${esc(shortCommit(latest.commit))}` : '—'}</dd>
        <dt>Duration</dt><dd>${fmtMs(latest?.durationMs)}</dd>
      </dl>
      <h5>Actual result</h5>
      <div class="actual">${renderActual(tc, admin)}</div>
      <h5>Execution history</h5>
      ${renderCaseHistory(tc, admin)}
    </div>
  </details>`;
}

function renderFixture(fx) {
  const d = fx.data || {};
  const row = (label, value) => `<dt>${esc(label)}</dt><dd>${typeof value === 'string' ? esc(value) : `<pre>${json(value)}</pre>`}</dd>`;
  return `
  <div class="fixture">
    <div class="fixture-label">${esc(fx.label)}</div>
    <p class="small muted">${esc(fx.description)} Test data only, kept apart from customer data.</p>
    <dl class="kv">
      ${row('Test customer request', d.customerRequest)}
      ${row('Travelers', d.travelers)}
      ${row('Origin airport', d.originAirport)}
      ${row('Travel dates', d.travelDates)}
      ${row('Budget', d.budget)}
      ${row('Destination preferences', d.destinationPreferences)}
      ${row('Expected extracted preferences', d.expectedExtractedPreferences)}
      ${row('Expected cost calculations', d.expectedCostCalculations)}
      ${row('Expected images and sources', d.expectedImages)}
      ${row('Expected booking links', d.expectedBookingLinks)}
      ${row('Provider responses (sanitized fixtures)', d.providerResponses)}
    </dl>
  </div>`;
}

function renderEvidence(req, summary, admin) {
  if (!admin) return '<p class="muted small">Evidence (logs, screenshots, API summaries, security scans, CI links) is restricted. <a href="/test-center/admin">Sign in</a> to open it.</p>';
  const caseIds = new Set(req.testCases.map((tc) => tc.id));
  const runIds = new Set(req.testCases.flatMap((tc) => tc.history.map((h) => h.runId)));
  const items = summary.evidence.filter((e) => (e.testCaseId ? caseIds.has(e.testCaseId) : runIds.has(e.runId))).slice(-30).reverse();
  const ciLinks = [...new Map(req.testCases.flatMap((tc) => tc.history).filter((h) => h.ciRunUrl).map((h) => [h.ciRunUrl, h])).values()].slice(0, 5);
  if (!items.length && !ciLinks.length) return '<p class="muted small">No evidence recorded for this requirement yet.</p>';
  const evLines = items.map((e) => {
    const link = e.storedFile || e.text ? `/test-center/admin/evidence/${encodeURIComponent(e.id)}` : e.url;
    return `<li><span class="tag">${esc(e.type.replace(/_/g, ' '))}</span> ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)} <span class="muted small">${fmtDate(e.createdAt)}${e.testCaseId ? ` · ${esc(e.testCaseId)}` : ''}</span></li>`;
  });
  const ciLines = ciLinks.map((h) => `<li><span class="tag">ci run</span> <a href="${esc(h.ciRunUrl)}" target="_blank" rel="noopener">GitHub Actions run for ${esc(shortCommit(h.commit))}</a> <span class="muted small">${fmtDate(h.executedAt)}</span></li>`);
  return `<ul class="evidence">${[...evLines, ...ciLines].join('')}</ul>`;
}

function renderRequirement(req, summary, admin) {
  const fixturesById = new Map(summary.fixtures.map((f) => [f.id, f]));
  const fixtureIds = [...new Set(req.testCases.map((tc) => tc.fixtureId).filter(Boolean))];
  const fixtures = fixtureIds.map((id) => fixturesById.get(id)).filter(Boolean);
  return `
  <details class="req" id="${esc(req.id)}" data-req="${esc(req.id)}" data-status="${esc(req.status)}">
    <summary>
      <span class="num">${req.group === REQUIREMENT_GROUP.TEST_CENTER ? 'TC' : req.number}</span>
      <span class="title">${esc(req.title)}</span>
      ${pill(req.status)}
      <span class="when" title="Most recent execution">${fmtDate(req.lastExecutedAt, { short: true })}</span>
      <span class="chev" aria-hidden="true"></span>
    </summary>
    <div class="req-body">
      <section>
        <h4>Requirement information</h4>
        <dl class="kv">
          <dt>Requirement ID</dt><dd class="mono">${esc(req.id)}</dd>
          <dt>Description</dt><dd>${esc(req.description)}</dd>
          <dt>Acceptance criteria</dt><dd><ul>${req.acceptanceCriteria.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></dd>
          <dt>Implementation status</dt><dd>${esc(req.implementationStatus.replace(/_/g, ' '))}${req.implementationNote ? ` <span class="muted small">(${esc(req.implementationNote)})</span>` : ''}</dd>
          <dt>Test status</dt><dd>${pill(req.status)} <span class="small muted">${req.caseCounts.pass} passed, ${req.caseCounts.fail} failed, ${req.caseCounts.blocked} blocked, ${req.caseCounts.warning || 0} warning, ${req.caseCounts.notRun} not run of ${req.caseCounts.total} test case(s)</span>${req.manualReviewers.length ? ` <span class="badge">Manually verified by ${esc(req.manualReviewers.join(', '))}</span>` : ''}</dd>
          <dt>Priority</dt><dd>${esc(req.priority)}</dd>
          <dt>Module</dt><dd>${esc(req.module)}</dd>
          <dt>Code / API components</dt><dd>${req.components.map((c) => `<span class="mono chip">${esc(c)}</span>`).join(' ')}</dd>
        </dl>
      </section>
      <section>
        <h4>Test cases (${req.testCases.length})</h4>
        ${req.testCases.map((tc) => renderTestCase(tc, admin, fixturesById)).join('') || '<p class="muted">No test cases defined.</p>'}
      </section>
      ${fixtures.length ? `<section><h4>Test data</h4>${admin ? fixtures.map(renderFixture).join('') : `<p class="muted small">Uses ${fixtures.map((f) => `<span class="mono">${esc(f.id)}</span>`).join(', ')}. Test data is restricted. <a href="/test-center/admin">Sign in</a> to inspect it.</p>`}</section>` : ''}
      <section>
        <h4>Evidence</h4>
        ${renderEvidence(req, summary, admin)}
      </section>
    </div>
  </details>`;
}

function renderReadiness(summary) {
  const r = summary.readiness;
  const reg = r.latestRegression;
  const verdict = r.ready
    ? '<div class="verdict ok">Release ready: every acceptance requirement passed and no test fails.</div>'
    : `<div class="verdict no">Not production-ready${r.reasons.length ? `: ${esc(r.reasons.join('; '))}` : ''}.</div>`;
  const cell = (label, value) => `<div class="rcell"><div class="rlabel">${esc(label)}</div><div class="rvalue">${value}</div></div>`;
  return shell.section({
    id: 'readiness', iconName: 'shield', title: 'Release readiness', cls: 'readiness',
    summary: r.ready ? 'Release ready: every acceptance requirement passed and no test fails' : `Not production-ready${r.reasons.length ? `: ${esc(r.reasons.slice(0, 2).join('; '))}${r.reasons.length > 2 ? '…' : ''}` : ''}`,
    pill: r.ready ? 'Ready' : 'Not ready', pillCls: r.ready ? 'ok' : 'bad',
    body: `
    ${verdict}
    <div class="rgrid">
      ${cell('Acceptance completion', esc(r.acceptanceCompletion))}
      ${cell('Automated pass rate', r.automatedPassRate == null ? '—' : `${r.automatedPassRate}% <span class="small muted">of ${r.testCasesExecuted} executed case(s); ${r.testCasesTotal - r.testCasesExecuted} never run</span>`)}
      ${cell('Failed test cases', r.failedTestCases.length ? r.failedTestCases.map((c) => `<a href="#${esc(c.id)}" class="mono">${esc(c.id)}</a>`).join(' ') : '0')}
      ${cell('Test cases with warnings', r.warningTestCases && r.warningTestCases.length ? r.warningTestCases.map((c) => `<span class="mono">${esc(c.id)}</span>`).join(' ') : '0')}
      ${cell('Blocked test cases', r.blockedTestCases.length ? r.blockedTestCases.map((c) => `<span class="mono">${esc(c.id)}</span>`).join(' ') : '0')}
      ${cell('Security tests', pill(r.securityStatus))}
      ${cell('Critical failing tests', r.criticalFailures.length ? `<span class="fail-text">${r.criticalFailures.length}</span>` : '0')}
      ${cell('Latest regression run', reg ? `${reg.totals.pass}/${reg.totals.total} passed${reg.totals.fail ? `, <span class="fail-text">${reg.totals.fail} failed</span>` : ''}${reg.totals.blocked ? `, ${reg.totals.blocked} blocked` : ''} <span class="small muted">${fmtDate(reg.finishedAt)} · ${esc(reg.environment)} · ${esc(reg.branch || '—')} @ ${esc(shortCommit(reg.commit))}</span>` : 'No run recorded')}
      ${cell('Latest deployment', r.latestDeployment ? `<span class="mono">${esc(shortCommit(r.latestDeployment.commit))}</span> <span class="small muted">since ${fmtDate(r.latestDeployment.seenAt)}</span>` : '<span class="muted">Not reported by the host</span>')}
    </div>
    <p class="small muted">${esc(summary.appliesTo)} Critical defects are counted from failing test cases on critical requirements; there is no separate defect tracker.</p>
`,
  });
}

const GATE_CLS = { PASS: 'st-pass', FAIL: 'st-fail', OPEN: 'st-pending', 'NOT BUILT': 'st-notrun' };

function renderReleaseGate(summary) {
  const g = summary.releaseGate;
  if (!g) return '';
  const rows = g.items.map((i) => `<tr>
      <td><span class="pill ${GATE_CLS[i.status] || ''}">${esc(i.status)}</span></td>
      <td>${esc(i.title)}${i.requirementIds ? ` <span class="small muted mono">${esc(i.requirementIds.length > 3 ? `${i.requirementIds[0]} to ${i.requirementIds[i.requirementIds.length - 1]}` : i.requirementIds.join(', '))}</span>` : ''}</td>
      <td class="small">${esc(i.detail || '')}${i.lastExecutedAt ? ` <span class="muted">Last tested ${fmtDate(i.lastExecutedAt)}.</span>` : ''}</td>
      <td class="small muted">${esc({ automated: 'Automated tests', live: 'Live providers', later: 'Not built yet', manual: 'Person checks', setting: 'Server setting' }[i.kind] || i.kind)}</td>
    </tr>`).join('');
  return shell.section({
    id: 'release-gate', iconName: 'shield', title: 'Beta release gate', cls: 'readiness',
    summary: esc(g.verdict), pill: g.ready ? 'Ready' : 'Not ready', pillCls: g.ready ? 'ok' : 'bad',
    body: `<div class="verdict ${g.ready ? 'ok' : 'no'}">${esc(g.verdict)}.</div>
    <p class="small">One list for both workstreams. An item passes only from recorded test results; nothing is assumed complete. Customer analytics may start: <strong>${g.analyticsMayStart ? 'yes, privacy and security pass' : 'no, privacy and security must pass first'}</strong>.</p>
    <div class="table-wrap"><table class="hist"><thead><tr><th>Status</th><th>Item</th><th>Evidence</th><th>Checked by</th></tr></thead><tbody>${rows}</tbody></table></div>`,
  });
}

function renderRuns(summary, admin) {
  if (!summary.recentRuns.length) return '<p class="muted">No test runs have been recorded. Every requirement shows NOT RUN until real results are ingested.</p>';
  const rows = summary.recentRuns.map((run) => {
    const regress = run.changes.filter((c) => c.to === 'fail').length;
    const fixed = run.changes.filter((c) => c.from === 'fail' && c.to === 'pass').length;
    return `<tr>
      <td>${fmtDate(run.finishedAt)}</td>
      <td>${esc(run.kind)}${run.reviewer ? ` (${esc(run.reviewer)})` : ''}</td>
      <td>${esc(run.environment)}</td>
      <td class="mono">${esc(run.branch || '—')} @ ${esc(shortCommit(run.commit))}</td>
      <td>${run.totals.pass}/${run.totals.total}${run.totals.fail ? ` <span class="fail-text">${run.totals.fail} failed</span>` : ''}${run.totals.blocked ? ` ${run.totals.blocked} blocked` : ''}</td>
      <td>${run.changes.length ? `${regress ? `<span class="fail-text">${regress} newly failing</span> ` : ''}${fixed ? `${fixed} fixed ` : ''}${run.changes.length - regress - fixed ? `${run.changes.length - regress - fixed} other` : ''}` : '<span class="muted">no change</span>'}</td>
      ${admin ? `<td>${run.ciRunUrl ? `<a href="${esc(run.ciRunUrl)}" target="_blank" rel="noopener">CI run</a>` : '—'}</td>` : ''}
    </tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="hist runs">
    <thead><tr><th>Finished</th><th>Kind</th><th>Environment</th><th>Branch @ commit</th><th>Tests passed</th><th>Change vs previous</th>${admin ? '<th>CI</th>' : ''}</tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="small muted">${summary.totalRunsStored} run(s) stored in total. Runs are append-only and are never overwritten.</p>`;
}

/** Test-case level counts, from the latest stored execution of each test case on the page. */
function testCounts(summary) {
  const seen = new Map();
  for (const r of summary.requirements) for (const tc of r.testCases) if (!seen.has(tc.id)) seen.set(tc.id, tc.latest ? tc.latest.status : 'not_run');
  const all = [...seen.values()];
  const n = (st) => all.filter((x) => x === st).length;
  return { total: all.length, pass: n('pass'), fail: n('fail'), blocked: n('blocked'), warning: n('warning'), notRun: all.length - n('pass') - n('fail') - n('blocked') - n('warning') };
}

/** "Site owner only" page for visitors (2026-12): same shared header, no test data at all. */
function renderDenied({ passwordSet }) {
  const body = `${shell.pageHero({ eyebrow: 'Site owner only', title: 'Quality & Test Center', lede: 'This area shows the app\'s test results and evidence. It is only for the site owner.', theme: 'theme-ocean', size: 'compact', iconName: 'lock' })}
  <div class="ui-page">
    <div class="ui-empty">
      ${shell.icon('lock')}
      <strong>Sign in as the site owner to continue</strong>
      <p>${passwordSet ? 'Use the admin password in the sign-in box your browser shows, or sign in with an Advisor account that has admin access.' : 'Admin access is turned off on this server because no admin password is set.'}</p>
      <a class="ui-btn ui-btn-ocean" href="/">${shell.icon('arrowLeft')} Back to the Advisor</a>
    </div>
  </div>`;
  return shell.pageDocument({ title: 'Site owner only', body, header: { active: 'test-center', admin: false } });
}

function renderPage(summary, { admin = false, filter = 'all', q = '', storage, pollMs = 30000, basePath = '/test-center', acceptanceHtml = '' } = {}) {
  const c = summary.counts;
  const visible = summary.requirements.filter((r) => matchesFilter(r, filter) && matchesSearch(r, q));
  const dod = visible.filter((r) => r.group === REQUIREMENT_GROUP.DEFINITION_OF_DONE);
  const self = visible.filter((r) => r.group === REQUIREMENT_GROUP.TEST_CENTER);
  const qs = (params) => {
    const p = new URLSearchParams();
    const merged = { scope: summary.scope, filter, q, ...params };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === 'scope' && v === 'all') && !(k === 'filter' && v === 'all')) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  const tile = (label, value, cls = '') => `<div class="tile ${cls}"><div class="tv">${value}</div><div class="tl">${esc(label)}</div></div>`;
  const last = summary.lastExecution;
  const tcount = testCounts(summary);
  const storageNote = storage && !storage.persistent
    ? `<div class="notice">Results are stored on this server's local disk${summary.env.onRailway ? ', which Railway wipes on every deploy. Attach a volume and set TEST_CENTER_DATA_DIR to keep history across releases' : ''}.</div>`
    : '';

  return `<!doctype html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Product Quality &amp; Test Center · Travel Intelligence Agent</title>
${shell.headAssets()}
<style>
  :root { --bg:${BG}; --card:${CARD}; --ink:${INK}; --muted:${MUTED}; --border:${BORDER}; --clay:${CLAY}; --olive:${OLIVE}; --red:${RED}; --teal:${TEAL}; --amber:${AMBER}; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); }
  .wrap a { color: var(--teal); }
  .mono { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: .86em; }
  .muted { color: var(--muted); } .small { font-size: .82rem; } .warn { color: var(--amber); }
  .wrap { max-width: 1240px; margin: 0 auto; padding: 22px 16px 56px; }
  .notice { background:#fbecd9; border:1px solid #ecc99a; color:#6a4a12; padding:8px 12px; border-radius:8px; margin-bottom:14px; font-size:.88rem; }
  .update { display:none; background:var(--teal); color:#fff; padding:8px 12px; border-radius:8px; margin-bottom:14px; }
  .update.show { display:block; }
  .tiles { display:grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap:10px; margin-bottom:14px; }
  .ui-sec .tiles .tile { box-shadow:none; border:1px solid var(--border); }
  .ui-sec h3.group:first-child { margin-top:0; }
  .tiles.tests .tile { border-top:4px solid var(--teal); }
  .tile { background:var(--card); border:0; border-radius:14px; padding:12px 14px; min-width:0; box-shadow:0 6px 18px rgba(18,63,75,.07); }
  .tv { font-family: var(--serif, Georgia, serif); font-size:1.6rem; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color: #123F4B; }
  .tl { font-size:.75rem; color:var(--muted); text-transform:uppercase; letter-spacing:.06em; }
  .tile.pass .tv { color:var(--olive); } .tile.fail .tv { color:var(--red); } .tile.pending .tv { color:var(--amber); } .tile.blocked .tv { color:var(--clay); }
  .tile.meta .tv { font-size:.95rem; font-weight:600; padding-top:2px; white-space:normal; line-height:1.25; }
  .panel { background:var(--card); border:0; border-radius:18px; padding:16px 18px; margin-bottom:16px; box-shadow:0 10px 30px rgba(18,63,75,.08); }
  .panel h2 { margin:0 0 8px; font-size:1.35rem; }
  .verdict { padding:8px 12px; border-radius:8px; font-weight:600; margin-bottom:10px; }
  .verdict.ok { background:rgba(95,110,69,.14); color:var(--olive); } .verdict.no { background:rgba(161,63,63,.1); color:var(--red); }
  .rgrid { display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:8px 16px; }
  .rlabel { font-size:.74rem; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
  .rvalue { overflow-wrap:anywhere; }
  .fail-text { color:var(--red); font-weight:600; }
  .controls { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:4px 0 12px; }
  .chips { display:flex; gap:6px; overflow-x:auto; padding-bottom:2px; max-width:100%; }
  .chip-f { white-space:nowrap; text-decoration:none; color:var(--ink); border:1px solid var(--border); background:var(--card); border-radius:999px; padding:4px 11px; font-size:.85rem; }
  .chip-f { min-height:36px; display:inline-flex; align-items:center; font-weight:600; }
  .chip-f.on { background:#123F4B; color:#fff; border-color:#123F4B; }
  form.search { display:flex; flex-wrap:wrap; gap:6px; flex:1 1 220px; min-width:0; }
  form.search input[type=search] { flex:1 1 180px; min-width:0; padding:6px 12px; min-height:38px; border:1.5px solid var(--border); border-radius:999px; background:#fff; font:inherit; }
  form.search button, form.search select { padding:6px 12px; min-height:38px; border:1px solid #123F4B; border-radius:999px; background:#123F4B; color:#fff; font:inherit; font-weight:600; }
  form.search select { background:#fff; color:var(--ink); border-color:var(--border); flex:0 1 auto; min-width:0; max-width:100%; }
  h3.group { font-family: var(--sans, sans-serif); font-size:.8rem; text-transform:uppercase; letter-spacing:.1em; color:var(--muted); margin:22px 0 8px; }
  details.req { background:var(--card); border:1px solid var(--border); border-radius:14px; margin-bottom:8px; box-shadow:0 2px 8px rgba(18,63,75,.04); }
  details.req[open] { box-shadow:0 10px 30px rgba(18,63,75,.09); }
  details.req > summary { list-style:none; display:flex; align-items:center; gap:10px; padding:10px 12px; cursor:pointer; min-height:44px; }
  details > summary::-webkit-details-marker { display:none; }
  .num { flex:0 0 26px; height:26px; border-radius:50%; background:#123F4B; color:#fff; display:flex; align-items:center; justify-content:center; font-size:.78rem; font-weight:700; }
  .title { flex:1 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:600; }
  .when { flex:0 0 auto; color:var(--muted); font-size:.82rem; min-width:46px; text-align:right; }
  .chev { flex:0 0 auto; width:8px; height:8px; border-right:2px solid var(--muted); border-bottom:2px solid var(--muted); transform:rotate(45deg); margin:0 4px 4px; transition:transform .15s; }
  details[open] > summary .chev { transform:rotate(-135deg); margin-bottom:-2px; }
  .pill { flex:0 0 auto; font-size:.7rem; font-weight:700; letter-spacing:.05em; padding:3px 8px; border-radius:999px; white-space:nowrap; }
  .st-pass { background:var(--olive); color:#f4f1e8; } .st-fail { background:var(--red); color:#fff; }
  .st-blocked { background:rgba(181,88,58,.18); color:var(--clay); } .st-warning { background:rgba(154,106,20,.22); color:var(--amber); } .tile.warning .tv { color:var(--amber); } .st-pending { background:rgba(154,106,20,.15); color:var(--amber); }
  .st-notrun { background:var(--border); color:var(--muted); }
  .req-body { border-top:1px solid var(--border); padding:6px 14px 14px; }
  .req-body h4 { margin:14px 0 6px; font-size:.95rem; } .req-body h5 { margin:12px 0 4px; font-size:.82rem; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
  dl.kv { display:grid; grid-template-columns: 190px 1fr; gap:4px 14px; margin:0; }
  dl.kv dt { color:var(--muted); font-size:.85rem; } dl.kv dd { margin:0; min-width:0; overflow-wrap:anywhere; }
  dl.kv ul { margin:0; padding-left:18px; }
  .chip { background:#f1ebde; border-radius:6px; padding:1px 6px; display:inline-block; margin:1px 0; }
  details.tc { border:1px solid var(--border); border-radius:8px; margin:6px 0; background:#fff; }
  details.tc > summary { list-style:none; display:flex; gap:8px; align-items:center; padding:7px 10px; cursor:pointer; }
  .tc-id { flex:0 0 auto; color:var(--muted); } .tc-name { flex:1 1 auto; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tc-body { padding:4px 12px 12px; border-top:1px dashed var(--border); }
  pre { background:#f6f2e9; border:1px solid var(--border); border-radius:6px; padding:8px; overflow:auto; max-height:320px; font-size:.78rem; white-space:pre-wrap; word-break:break-word; margin:4px 0; }
  pre.err { background:#fbeeee; border-color:#e6c4c4; }
  .res-line { margin:4px 0; }
  .badge { background:rgba(63,110,122,.14); color:var(--teal); border-radius:6px; padding:1px 6px; font-size:.78rem; }
  .chg { font-size:.75rem; color:var(--muted); }
  .table-wrap { overflow-x:auto; max-width:100%; }
  table.hist { border-collapse:collapse; width:100%; font-size:.84rem; }
  table.hist th, table.hist td { text-align:left; padding:5px 8px; border-bottom:1px solid var(--border); white-space:nowrap; }
  table.hist th { font-size:.72rem; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
  .fixture { border:1px dashed var(--clay); border-radius:8px; padding:10px 12px; background:#fffaf3; }
  .fixture-label { font-weight:700; color:var(--clay); font-size:.85rem; letter-spacing:.04em; }
  ul.evidence { padding-left:0; list-style:none; margin:0; } ul.evidence li { padding:3px 0; }
  .tag { font-size:.7rem; text-transform:uppercase; letter-spacing:.05em; background:#f1ebde; padding:1px 6px; border-radius:5px; color:var(--muted); }
  .wrap > footer { margin-top:28px; font-size:.82rem; color:var(--muted); }
  @media (max-width: 640px) {
    .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    form.search { flex-wrap: wrap; }
    form.search input[type=search] { flex: 1 1 100%; }
    form.search select { flex: 1 1 auto; min-width: 0; }
    .tv { font-size:1.15rem; }
    dl.kv { grid-template-columns: 1fr; } dl.kv dt { margin-top:6px; }
    details.req > summary { gap:7px; padding:9px 10px; }
    .when { min-width:40px; font-size:.75rem; }
    .tc-id { display:none; }
  }
  body.page-test-center form.runall button, body.page-test-center form.runf button { background:#B05535; border-color:#B05535; color:#fff; border-radius:999px; font-weight:700; padding:8px 18px; }
  body.page-test-center form.runall button:disabled { opacity:.6; cursor:progress; }
</style>
</head>
<body class="ui page-test-center" data-latest-run="${esc(summary.latestRunId || '')}" data-poll-ms="${Number(pollMs) || 30000}" data-status-url="/api/test-center/status">
${shell.siteHeader({ active: 'test-center', admin: true })}
<main id="main">
${shell.pageHero({ eyebrow: admin ? 'Site owner only · signed in as admin' : 'Site owner only', title: 'Quality & Test Center', lede: 'Every result here comes from a real, stored test run. Open any row to see the test data, the expected and actual results, the checks and the evidence.', theme: 'theme-ocean', size: 'compact', iconName: 'clipboard' })}
<div class="wrap">
  <div class="update" id="update-banner" role="status">New test results were recorded. Refreshing…</div>
  ${storageNote}
  <h3 class="group">Tests (latest stored result of each test case)</h3>
  <section class="tiles tests" aria-label="Test summary">
    ${tile('Total tests', tcount.total)}
    ${tile('Passed', tcount.pass, 'pass')}
    ${tile('Failed', tcount.fail, 'fail')}
    ${tile('Blocked', tcount.blocked, 'blocked')}
    ${tile('Warning', tcount.warning, 'warning')}
    ${tile('Not run', tcount.notRun)}
    ${tile('Last execution', last ? fmtDate(last.finishedAt, { compact: true }) : 'Never', 'meta')}
    ${tile('App version', last ? `<span class="mono">${esc(shortCommit(last.commit))}</span>${summary.runningVersion.commit ? ` <span class="small muted">deployed ${esc(shortCommit(summary.runningVersion.commit))}</span>` : ''}` : (summary.runningVersion.commit ? `<span class="small muted">deployed</span> <span class="mono">${esc(shortCommit(summary.runningVersion.commit))}</span>` : '—'), 'meta')}
  </section>
  <h3 class="group">Acceptance requirements</h3>
  <section class="tiles" aria-label="Acceptance summary">
    ${tile('Requirements', c.total)}
    ${tile('Passed', c.passed, 'pass')}
    ${tile('Failed', c.failed, 'fail')}
    ${tile('Pending', c.pending, 'pending')}
    ${tile('Blocked', c.blocked, 'blocked')}
    ${tile('Warning', c.warning || 0, 'warning')}
    ${tile('Not run', c.notRun)}
    ${tile('Complete', `${c.completionPercent}%`)}
  </section>
  ${shell.sectionsBar('#tc-sections', self.length ? 5 : 4)}
  <div id="tc-sections">
  ${renderReadiness(summary)}
  ${renderReleaseGate(summary)}
  ${acceptanceHtml}
  ${shell.section({
    id: 'all-requirements', iconName: 'list', title: 'All requirements', open: filter !== 'all' || Boolean(q),
    summary: `${c.passed} of ${c.total} passed${c.failed ? ` · ${c.failed} failing` : ''}${c.blocked ? ` · ${c.blocked} blocked` : ''}${c.warning ? ` · ${c.warning} with warnings` : ''}${c.notRun ? ` · ${c.notRun} not run` : ''}`,
    pill: `${c.completionPercent}%`, pillCls: c.failed ? 'bad' : (c.completionPercent === 100 ? 'ok' : 'warn'),
    body: `<div class="controls">
    <nav class="chips" aria-label="Filter requirements">
      ${FILTERS.map((f) => `<a class="chip-f${f.id === filter ? ' on' : ''}" href="${basePath}${qs({ filter: f.id })}">${esc(f.label)}</a>`).join('')}
    </nav>
    <form class="search" method="get" action="${basePath}" role="search">
      ${filter !== 'all' ? `<input type="hidden" name="filter" value="${esc(filter)}">` : ''}
      <input type="search" name="q" value="${esc(q)}" placeholder="Search requirement ID or test name" aria-label="Search requirement ID or test name">
      <select name="scope" aria-label="Which runs to use">
        ${Object.entries(SCOPE_LABEL).map(([k, v]) => `<option value="${k}"${summary.scope === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}
      </select>
      <button type="submit">Apply</button>
    </form>
  </div>
  <h3 class="group">Definition of Done acceptance requirements</h3>
  <div id="requirements">
    ${dod.map((r) => renderRequirement(r, summary, admin)).join('') || '<p class="muted">No requirement matches this filter.</p>'}
  </div>`,
  })}
  ${self.length ? shell.section({
    id: 'self-checks', iconName: 'clipboard', title: 'Test Center self-checks', open: filter !== 'all' || Boolean(q),
    summary: `${self.length} checks of the Test Center itself (spec 19J)`, pill: String(self.length),
    body: self.map((r) => renderRequirement(r, summary, admin)).join(''),
  }) : ''}
  ${shell.section({
    id: 'run-history', iconName: 'clock', title: 'Test run history', summary: last ? `Last run ${esc(fmtDate(last.finishedAt, { compact: true }))}` : 'No runs recorded yet',
    body: renderRuns(summary, admin),
  })}
  </div>
  <footer>
    Every status on this page is computed from stored test executions. Nothing is entered by hand: results come from the automated suite (<span class="mono">npm run test:report</span>, locally or in GitHub Actions) or from a documented manual verification with a reviewer and evidence. With no recorded execution a requirement shows NOT RUN.
  </footer>
</div>
</main>
${shell.siteFooter()}
<script src="/test-center/assets/test-center.js" defer></script>
</body>
</html>`;
}

module.exports = { renderPage, renderDenied, testCounts, FILTERS, esc };
