/**
 * Traveler acceptance tests (TIA-001 to TIA-012) on the Quality & Test Center.
 *
 * What is shown comes only from stored executions of those tests: the evidence record that
 * src/acceptance/runner.js built from the application's real answers. Nothing here creates a
 * status or an output. A test with no stored execution is NOT RUN.
 *
 * Where executions come from:
 *   CI      test/acceptance/tia.test.js runs the cases with test stand-ins for providers (MOCKED)
 *   server  the deployed app runs them against itself with real providers (LIVE): once after each
 *           deploy, and when an admin presses "Run again" on this page
 *
 * The inputs are the published scenarios and the outputs are public travel research, with
 * secrets redacted when stored, so this evidence is shown to everyone. Running tests is admin-only.
 */

const { CASES } = require('../acceptance/cases');
const { runSuite, toReport } = require('../acceptance/runner');
const { ingestReport } = require('./ingest');
const { esc } = require('./render');
const { icon } = require('../views/shell');

const STATUS = {
  pass: { cls: 'st-pass', label: 'PASS' },
  fail: { cls: 'st-fail', label: 'FAIL' },
  blocked: { cls: 'st-blocked', label: 'BLOCKED' },
  not_run: { cls: 'st-notrun', label: 'NOT RUN' },
};
const STATUS_FILTERS = [['all', 'All'], ['pass', 'Pass'], ['fail', 'Fail'], ['blocked', 'Blocked'], ['not_run', 'Not run']];
const MODE_FILTERS = [['all', 'Live and mocked'], ['LIVE', 'Live only'], ['MOCKED', 'Mocked only']];

const pill = (s) => `<span class="pill ${(STATUS[s] || STATUS.not_run).cls}">${(STATUS[s] || STATUS.not_run).label}</span>`;
const fmt = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '—');
const ms = (v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const short = (c) => (c ? String(c).slice(0, 7) : '—');
const pre = (v) => `<pre>${esc(typeof v === 'string' ? v : JSON.stringify(v, null, 2))}</pre>`;

/** The evidence record stored with one history entry (one run of one case), or null. */
function evidenceOf(entry) {
  const r = (entry?.results || []).find((x) => x.actual && x.actual.format === 'tia-evidence/v1');
  return r ? r.actual : null;
}

function entryView(h) {
  const ev = evidenceOf(h);
  return {
    runId: h.runId, status: h.status, executedAt: h.executedAt, commit: h.commit, branch: h.branch,
    environment: h.environment, source: h.source, changedFrom: h.changedFrom,
    dataMode: ev?.dataMode || 'unknown', durationMs: ev?.durationMs ?? h.durationMs, evidence: ev,
    error: (h.results || []).map((r) => r.error?.message || r.skipReason).find(Boolean) || null,
  };
}

/**
 * Builds the view from the Test Center summary (which reads stored runs). modeFilter 'LIVE' or
 * 'MOCKED' uses each case's latest execution in that data mode.
 */
function buildAcceptanceView(summary, { modeFilter = 'all' } = {}) {
  const req = summary.requirements.find((r) => r.id === 'REQ-14');
  const byId = new Map((req?.testCases || []).map((tc) => [tc.id, tc]));
  const rows = CASES.map((def) => {
    const tc = byId.get(def.id);
    const history = (tc?.history || []).map(entryView);
    const inMode = modeFilter === 'all' ? history : history.filter((h) => h.dataMode === modeFilter);
    const latest = inMode[0] || null;
    return { id: def.id, name: def.name, category: def.category, request: def.request, def, latest, history, status: latest ? latest.status : 'not_run' };
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  const executed = rows.filter((r) => r.latest);
  const last = executed.map((r) => r.latest).sort((a, b) => Date.parse(b.executedAt) - Date.parse(a.executedAt))[0] || null;
  const livePass = rows.filter((r) => r.history.find((h) => h.dataMode === 'LIVE')?.status === 'pass').length;
  const counts = { total: rows.length, pass: count('pass'), fail: count('fail'), blocked: count('blocked'), notRun: count('not_run') };
  // 100% only when every case's latest execution passed; any FAIL, BLOCKED or NOT RUN keeps it below.
  counts.completionPercent = counts.pass === counts.total ? 100 : Math.min(99, Math.floor((counts.pass / counts.total) * 100));
  return { rows, counts, last, livePass, modeFilter, categories: [...new Set(CASES.map((c) => c.category))] };
}

function filterRows(view, { status = 'all', category = 'all', q = '' } = {}) {
  const needle = q.toLowerCase();
  return view.rows.filter((r) => (status === 'all' || r.status === status)
    && (category === 'all' || r.category === category)
    && (!needle || [r.id, r.name, r.category, r.request].join(' ').toLowerCase().includes(needle)));
}

function kv(label, html) {
  return `<dt>${esc(label)}</dt><dd>${html}</dd>`;
}

function list(items, empty = '<span class="muted">None.</span>') {
  return items.length ? `<ul>${items.join('')}</ul>` : empty;
}

function modeBadge(mode) {
  const text = { LIVE: 'LIVE providers', MOCKED: 'MOCKED providers (test stand-ins)', CACHED: 'STORED COPY', NOT_CONFIGURED: 'NOT CONFIGURED', NOT_CALLED: 'NOT ASKED', LOCAL: 'LOCAL', ERROR: 'ERROR', STORED_RESEARCH: 'STORED RESEARCH' }[mode] || mode;
  return `<span class="mode mode-${esc(String(mode).toLowerCase())}">${esc(text)}</span>`;
}

function renderChecks(checks) {
  if (!checks?.length) return '<span class="muted">No checks recorded.</span>';
  return `<div class="table-wrap"><table class="hist checks">
    <thead><tr><th>#</th><th>Check</th><th>Expected</th><th>Actual</th><th>Result</th></tr></thead>
    <tbody>${checks.map((c) => `<tr><td>${c.n}</td><td class="wrapcell">${esc(c.description)}</td><td class="wrapcell">${esc(c.expected)}</td><td class="wrapcell">${esc(c.actual)}</td><td>${pill(c.pass ? 'pass' : 'fail')}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

function renderHistory(row) {
  if (!row.history.length) return '<span class="muted">No executions recorded.</span>';
  return `<div class="table-wrap"><table class="hist">
    <thead><tr><th>Executed</th><th>Status</th><th>Data</th><th>Where</th><th>Commit</th><th>Duration</th></tr></thead>
    <tbody>${row.history.slice(0, 12).map((h) => `<tr>
      <td>${fmt(h.executedAt)}</td>
      <td>${pill(h.status)}${h.changedFrom ? ` <span class="chg">was ${esc((STATUS[h.changedFrom] || {}).label || h.changedFrom)}</span>` : ''}</td>
      <td>${esc(h.dataMode)}</td><td>${esc(h.environment)}</td>
      <td class="mono">${esc(h.branch || '—')} @ ${esc(short(h.commit))}</td><td>${ms(h.durationMs)}</td></tr>`).join('')}</tbody>
  </table></div>${row.history.length > 12 ? `<p class="small muted">${row.history.length - 12} older execution(s) stored.</p>` : ''}`;
}

/** The 17 evidence items for one test, from its latest stored execution. */
function renderEvidence(row) {
  const h = row.latest;
  const e = h?.evidence;
  const def = row.def;
  const expectedExtraction = list(def.expectedExtraction.map(([l, v]) => `<li><b>${esc(l)}:</b> ${esc(v)}</li>`));
  const expectedRouting = `${esc(def.expectedRouting.mode)}${def.expectedRouting.categories?.length ? ` → ${esc(def.expectedRouting.categories.join(', '))}` : ''}${def.expectedRouting.text ? `<br><span class="small muted">${esc(def.expectedRouting.text)}</span>` : ''}`;
  if (!h) {
    return `<dl class="kv">
      ${kv('1. Test', `${esc(row.id)} · ${esc(row.name)}`)}
      ${kv('2. Request', `<q>${esc(row.request)}</q>`)}
      ${kv('4. Expected extraction', expectedExtraction)}
      ${kv('5. Expected routing', expectedRouting)}
      ${kv('7. Expected output', esc(def.expectedOutput))}
      ${kv('Status', 'NOT RUN: no stored execution of this test.')}
    </dl>`;
  }
  if (!e) {
    return `<dl class="kv">${kv('1. Test', `${esc(row.id)} · ${esc(row.name)}`)}${kv('Status', `${pill(h.status)} ${esc(h.error || '')}`)}${kv('Evidence', '<span class="muted">This execution stored no evidence record.</span>')}</dl>`;
  }
  const a = e.actualOutput || {};
  const routing = e.actualRouting;
  const errors = [...(e.errors || []), ...(e.warnings || []).map((w) => `Warning: ${w}`)];
  return `<dl class="kv">
    ${kv('Result', `${pill(e.status)} ${esc(e.statusReason)}`)}
    ${kv('1. Test', `${esc(e.caseId)} · ${esc(e.name)} <span class="tag">${esc(e.category)}</span>`)}
    ${kv('2. Request', `<q>${esc(e.request)}</q>`)}
    ${kv('3. Input sent to the app', list((e.input?.calls || []).map((c) => `<li class="mono">${esc(c.method)} ${esc(c.path)}</li>`)))}
    ${kv('4. Extracted data', `<div class="two"><div><div class="rlabel">Expected</div>${expectedExtraction}</div><div><div class="rlabel">Actual</div>${list((e.extracted || []).map((x) => `<li><b>${esc(x.label)}:</b> ${esc(x.value)}</li>`))}</div></div>`)}
    ${kv('5. Expected routing', expectedRouting)}
    ${kv('6. Actual routing', routing ? `${esc(routing.mode)}${routing.categories.length ? ` → ${esc(routing.categories.join(', '))}` : ''}<br><span class="small">${esc(routing.explanation || '')}</span><br><span class="small muted">Traveler landed on: <span class="mono">${esc(routing.landedOn)}</span></span>` : '<span class="fail-text">No routing returned.</span>')}
    ${kv('7. Expected output', esc(e.expectedOutput))}
    ${kv('8. Actual output', `${list((a.summaries || []).map((s) => `<li>${esc(s)}</li>`))}
      ${a.topResults?.length ? `<div class="table-wrap"><table class="hist"><thead><tr><th>Category</th><th>Result</th><th>Price</th><th>Label</th></tr></thead><tbody>${a.topResults.map((t) => `<tr><td>${esc(t.category)}</td><td class="wrapcell">${esc(t.name)}${t.limitations?.length ? `<br><span class="small muted">${esc(t.limitations.join(' · '))}</span>` : ''}</td><td>${esc(t.price)}</td><td>${esc(t.label)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${a.comparison?.length ? `<div class="rlabel">Comparison</div>${list(a.comparison.map((o) => `<li>#${esc(o.rank)} ${esc(o.name)}: ${o.total != null ? `${esc(o.totalLabel === 'at least' ? 'at least ' : '')}$${esc(Math.round(o.total).toLocaleString('en-US'))}` : 'no total'} (${esc(o.label)})${o.withinBudget === false ? ' · over budget' : ''}</li>`))}` : ''}
      ${a.recommendation ? `<p><b>Recommendation:</b> ${esc(a.recommendation)}</p>` : ''}
      ${a.questions?.length ? `<div class="rlabel">Questions asked</div>${list(a.questions.map((q) => `<li>${esc(q)}</li>`))}` : ''}`)}
    ${kv('9. Checks', renderChecks(e.checks))}
    ${kv('10. Services and providers', `<p>Data: ${modeBadge(e.dataMode)}</p>
      ${list((e.services || []).map((s) => `<li>${modeBadge(s.mode)} <b>${esc(s.name)}</b> <span class="small muted">(${esc(s.kind || '')})</span>: ${esc(s.detail || '')}</li>`))}
      ${list((e.providers || []).map((p) => `<li>${modeBadge(p.mode)} <b>${esc(p.name)}</b>: ${esc(p.calls)} call(s)${p.failed ? `, <span class="fail-text">${esc(p.failed)} failed</span>` : ''}${p.errors?.length ? ` (${esc(p.errors.join(', '))})` : ''}${p.note ? ` <span class="small muted">${esc(p.note)}</span>` : ''}</li>`), '<span class="muted">No external provider was called.</span>')}`)}
    ${kv('11. Sources and timestamps', list((e.sources || []).map((s) => `<li>${/^https:\/\//.test(s.url || '') ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : esc(s.label)}${s.checkedAt ? ` <span class="small muted">checked ${esc(String(s.checkedAt).slice(0, 10))}</span>` : ''}</li>`), '<span class="muted">No sources in this answer.</span>'))}
    ${kv('12. Errors and warnings', errors.length ? list(errors.map((x) => `<li>${esc(x)}</li>`)) : '<span class="muted">None.</span>')}
    ${kv('13. Executed at', fmt(e.executedAt))}
    ${kv('14. Duration', ms(e.durationMs))}
    ${kv('15. Environment and version', `${esc(e.environment)} · ${esc(h.source || '')} · version ${esc(e.appVersion || '—')} · commit <span class="mono">${esc(short(e.commit || h.commit))}</span>${h.branch ? ` on <span class="mono">${esc(h.branch)}</span>` : ''}`)}
    ${kv('16. Log', pre((e.log || []).join('\n')))}
    ${kv('17. History', renderHistory(row))}
  </dl>`;
}

function renderRow(row, { admin, runAction }) {
  const h = row.latest;
  return `
  <details class="req tia" id="acc-${esc(row.id)}" data-status="${esc(row.status)}">
    <summary>
      ${pill(row.status)}
      <span class="title"><span class="mono">${esc(row.id)}</span> ${esc(row.name)} <span class="small muted">· ${esc(row.category)}</span></span>
      <span class="when">${h ? esc(new Date(h.executedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })) : '—'}</span>
      <span class="chev" aria-hidden="true"></span>
    </summary>
    <div class="req-body">
      ${renderEvidence(row)}
      ${admin && runAction ? `<form method="post" action="${esc(runAction)}" class="runf"><input type="hidden" name="case" value="${esc(row.id)}"><button type="submit">Run ${esc(row.id)} again (live)</button></form>` : ''}
    </div>
  </details>`;
}

const ACCEPTANCE_CSS = `
  .tia-head { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:8px; }
  .mode { font-size:.68rem; font-weight:700; letter-spacing:.05em; padding:2px 7px; border-radius:6px; background:var(--border); color:var(--muted); white-space:nowrap; }
  .mode-live { background:rgba(95,110,69,.16); color:var(--olive); } .mode-mocked { background:rgba(63,110,122,.14); color:var(--teal); }
  .mode-error { background:rgba(161,63,63,.12); color:var(--red); } .mode-cached, .mode-stored_research { background:#f1ebde; color:var(--ink); }
  .two { display:grid; grid-template-columns:1fr 1fr; gap:10px; } .two ul { margin:0; padding-left:18px; }
  td.wrapcell { white-space:normal; min-width:140px; }
  table.checks td { vertical-align:top; }
  form.runf { margin-top:10px; } form.runf button, form.runall button { padding:6px 12px; border:1px solid var(--ink); border-radius:8px; background:var(--ink); color:var(--bg); font:inherit; cursor:pointer; min-height:40px; }
  .tile.blocked .tv { color:var(--amber); }
  @media (max-width: 640px) { .two { grid-template-columns:1fr; } }
`;

/**
 * Renders the section. opts: { admin, basePath, tstatus, tcat, tmode, q, running, runAction }.
 */
function renderAcceptanceSection(summary, opts = {}) {
  const { admin = false, basePath = '/test-center', tstatus = 'all', tcat = 'all', tmode = 'all', q = '', running = null, runAction = null } = opts;
  const view = buildAcceptanceView(summary, { modeFilter: tmode });
  const rows = filterRows(view, { status: tstatus, category: tcat, q });
  const c = view.counts;
  const tile = (label, value, cls = '') => `<div class="tile ${cls}"><div class="tv">${value}</div><div class="tl">${esc(label)}</div></div>`;
  const link = (params) => {
    const p = new URLSearchParams();
    const m = { tstatus, tcat, tmode, q, ...params };
    for (const [k, v] of Object.entries(m)) if (v && v !== 'all') p.set(k, v);
    const s = p.toString();
    return `${basePath}${s ? `?${s}` : ''}#acceptance`;
  };
  const accepted = view.livePass === c.total;
  const verdict = accepted
    ? '<div class="verdict ok">Accepted: all 12 traveler tests passed on live data.</div>'
    : `<div class="verdict no">Not accepted yet: ${view.livePass} of ${c.total} traveler tests have passed on live data${c.fail ? `; ${c.fail} failing` : ''}${c.blocked ? `; ${c.blocked} blocked by a provider` : ''}${c.notRun ? `; ${c.notRun} not run` : ''}.</div>`;
  return `
  <style>${ACCEPTANCE_CSS}</style>
  <details class="ui-sec" id="acceptance"${tstatus !== 'all' || tcat !== 'all' || tmode !== 'all' || q || running ? ' open' : ''}>
    <summary><span class="ui-sec-ic" aria-hidden="true">${icon('users')}</span><span class="ui-sec-title"><h2 id="acceptance-h">Traveler acceptance tests (TIA-001 to TIA-012)</h2><span class="ui-sec-sum">${accepted ? 'Accepted: all 12 passed on live data' : `${view.livePass} of ${c.total} passed on live data`}${view.last ? ` · last run ${esc(fmt(view.last.executedAt))}` : ''}</span></span><span class="ui-sec-side"><span class="ui-pill ${accepted ? 'ok' : (c.fail ? 'bad' : 'warn')}">${view.livePass}/${c.total}</span><span class="ui-sec-lbl"><span class="when-closed">Open</span><span class="when-open">Close</span></span></span></summary>
    <div class="ui-sec-body">
    <div class="tia-head">
      ${admin && runAction ? `<form method="post" action="${esc(runAction)}" class="runall"><button type="submit"${running ? ' disabled' : ''}>Run all 12 again (live)</button></form>` : ''}</div>
    <p class="small muted">Each test sends a traveler's sentence to the running app, exactly like the home page does, and checks what comes back. LIVE means real travel providers answered; MOCKED means test stand-ins were used (GitHub checks). A provider that fails makes a test BLOCKED, never PASS.</p>
    ${running ? `<div class="notice" role="status">A live run is in progress (started ${esc(fmt(running.startedAt))}, ${esc(running.ids.length)} test(s)). This page refreshes when results are stored.</div>` : ''}
    ${verdict}
    <div class="tiles" aria-label="Traveler test summary">
      ${tile('Tests', c.total)}
      ${tile('Pass', c.pass, 'pass')}
      ${tile('Fail', c.fail, 'fail')}
      ${tile('Blocked', c.blocked, 'blocked')}
      ${tile('Not run', c.notRun)}
      ${tile('Complete', `${c.completionPercent}%`)}
      ${tile('Last run', view.last ? `${esc(fmt(view.last.executedAt))}<br><span class="small muted">${esc(view.last.dataMode)}</span>` : 'Never', 'meta')}
      ${tile('Commit', view.last ? `<span class="mono">${esc(short(view.last.commit))}</span>` : '—', 'meta')}
    </div>
    <div class="controls">
      <nav class="chips" aria-label="Filter traveler tests by result">${STATUS_FILTERS.map(([id, label]) => `<a class="chip-f${tstatus === id ? ' on' : ''}" href="${esc(link({ tstatus: id }))}">${label}</a>`).join('')}</nav>
      <nav class="chips" aria-label="Filter by data">${MODE_FILTERS.map(([id, label]) => `<a class="chip-f${tmode === id ? ' on' : ''}" href="${esc(link({ tmode: id }))}">${label}</a>`).join('')}</nav>
      <form class="search" method="get" action="${esc(basePath)}#acceptance" role="search">
        ${tstatus !== 'all' ? `<input type="hidden" name="tstatus" value="${esc(tstatus)}">` : ''}
        ${tmode !== 'all' ? `<input type="hidden" name="tmode" value="${esc(tmode)}">` : ''}
        <input type="search" name="q" value="${esc(q)}" placeholder="Search test ID, name or request" aria-label="Search traveler tests">
        <select name="tcat" aria-label="Category"><option value="all">All categories</option>${view.categories.map((cat) => `<option${cat === tcat ? ' selected' : ''}>${esc(cat)}</option>`).join('')}</select>
        <button type="submit">Apply</button>
      </form>
    </div>
    <div id="tia-rows">${rows.map((r) => renderRow(r, { admin, runAction })).join('') || '<p class="muted">No traveler test matches this filter.</p>'}</div>
    </div>
  </details>`;
}

/* ---------- running the suite on the server ---------- */

/**
 * One run at a time. Runs the cases against this same app over HTTP with the in-memory
 * acceptance secret, then stores the report as a new run (history is never changed).
 */
function createAcceptanceRunner({ store, env = process.env }) {
  const state = { running: null, lastError: null, lastRunId: null };

  async function start({ baseUrl, token, ids = null, trigger = 'admin' }) {
    if (state.running) return { started: false, reason: 'A run is already in progress.' };
    const wanted = ids ? CASES.filter((c) => ids.includes(c.id)).map((c) => c.id) : CASES.map((c) => c.id);
    if (!wanted.length) return { started: false, reason: 'No such test.' };
    const startedAt = new Date().toISOString();
    state.running = { startedAt, ids: wanted, trigger };
    const commit = (env.RAILWAY_GIT_COMMIT_SHA || env.APP_COMMIT_SHA || '').replace(/[^0-9a-f]/gi, '').slice(0, 40) || null;
    const environment = env.RAILWAY_ENVIRONMENT_NAME ? `${env.RAILWAY_ENVIRONMENT_NAME} (deployed app)` : (env.NODE_ENV || 'local server');
    const version = env.APP_VERSION || null;
    const done = (async () => {
      try {
        const evidence = await runSuite({ baseUrl, token, environment, commit, version }, wanted);
        const report = toReport(evidence, {
          source: 'server', environment, commit, branch: env.RAILWAY_GIT_BRANCH || null, version, startedAt, finishedAt: new Date().toISOString(),
        });
        report.run.notes = `Traveler acceptance tests run by the deployed app (${trigger}).`;
        const out = ingestReport(store, report, { receivedVia: 'server' });
        state.lastRunId = out.run.id;
        state.lastError = null;
        return out;
      } catch (err) {
        state.lastError = err.message;
        console.error('[test-center] acceptance run failed:', err.message);
        return null;
      } finally {
        state.running = null;
      }
    })();
    return { started: true, ids: wanted, done };
  }

  /** True when this deployed commit already has a server-side acceptance run stored. */
  function hasServerRunFor(commit) {
    if (!commit) return false;
    return store.readLog('test_runs').some((r) => r.source === 'server' && r.commit && commit.startsWith(r.commit));
  }

  return { start, state, hasServerRunFor };
}

module.exports = { buildAcceptanceView, renderAcceptanceSection, createAcceptanceRunner, filterRows, evidenceOf, STATUS_FILTERS, MODE_FILTERS };
