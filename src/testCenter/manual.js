/**
 * Manual Test Center (vacation platform Phase 1 + 2 release candidate, 2026-12-03).
 *
 * One page, site owner only, at /test-center/manual. Each scenario (A to H) is one collapsed line.
 * Opening it shows what to enter and click, what should happen, the test data, which data is
 * LIVE / SANDBOX / MOCKED / ESTIMATED on this server, the latest results with screenshots, and a
 * form to record a result (pass, fail, blocked) with defects and follow-ups.
 *
 * Storage: results go to the Test Center's own append-only history (manual_results.jsonl); nothing
 * is ever edited or deleted. Claude's rehearsal of each scenario (run locally with MOCKED
 * providers) ships with the code in docs/manual-test-center/ and is always labeled as such: it is
 * not the owner's result and never counts as one.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const shell = require('../views/shell');
const registry = require('../adapters/registry');
const { SCENARIOS, RESULT_STATUSES } = require('./catalog/manualScenarios');
const { newId } = require('./store');

const DOCS_DIR = path.join(__dirname, '..', '..', 'docs', 'manual-test-center');
const esc = shell.esc;
const STATUS_TEXT = { pass: 'Pass', fail: 'Fail', blocked: 'Blocked', not_run: 'Not run' };
const STATUS_CLS = { pass: 'ok', fail: 'bad', blocked: 'warn', not_run: '' };

function loadRehearsal() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'rehearsal.json'), 'utf8'));
  } catch {
    return { scenarios: {} };
  }
}

/** Which data each scenario uses on this server right now (never a test result). */
function dataModes(products) {
  if (!products.length) return [{ name: 'No outside data', mode: 'Uses only what is already saved on the trip' }];
  const providers = registry.list().filter((p) => p.products.some((x) => products.includes(x)));
  return providers.map((p) => {
    const s = String(p.state);
    let mode = 'OFF (not used)';
    if (/^SANDBOX/.test(s)) mode = 'SANDBOX (test data, never shown as a price)';
    else if (/^CONNECTED|^ON/.test(s)) mode = `LIVE source, price label: ${p.priceStatus}`;
    else if (/NOT AVAILABLE/.test(s)) mode = 'Not available to TIA';
    return { name: p.name, mode };
  }).concat([{ name: 'Planning allowances', mode: 'ESTIMATED (used when no source has a price)' }]);
}

function environmentName(env) {
  return env.RAILWAY_ENVIRONMENT_NAME || env.TIA_ENVIRONMENT || 'local';
}

function commitOf(env) {
  return (env.RAILWAY_GIT_COMMIT_SHA || env.APP_COMMIT_SHA || '').replace(/[^0-9a-f]/gi, '').slice(0, 12) || null;
}

function resultBlock(r, { label }) {
  return `<div class="man-result">
    <p><span class="ui-pill ${STATUS_CLS[r.status] || ''}">${esc(STATUS_TEXT[r.status] || r.status)}</span> <b>${esc(label)}</b> · ${esc(String(r.at || '').replace('T', ' ').slice(0, 16))} UTC${r.environment ? ` · ${esc(r.environment)}` : ''}${r.dataMode ? ` · data: ${esc(r.dataMode)}` : ''}${r.commit ? ` · version ${esc(r.commit)}` : ''}</p>
    ${r.actual ? `<p><b>What happened:</b> ${esc(r.actual)}</p>` : ''}
    ${r.defects ? `<p><b>Defects and follow-ups:</b> ${esc(r.defects)}</p>` : ''}
    ${(r.screenshots || []).length ? `<div class="man-shots">${r.screenshots.map((s) => `<a href="/test-center/manual/shots/${encodeURIComponent(s.file)}" target="_blank" rel="noopener"><img src="/test-center/manual/shots/${encodeURIComponent(s.file)}" alt="${esc(s.caption || 'screenshot')}" loading="lazy" width="320"></a><span class="small">${esc(s.caption || '')}</span>`).join('')}</div>` : ''}
  </div>`;
}

function renderScenario(sc, { owner, rehearsal }) {
  const latest = owner[owner.length - 1] || null;
  const status = latest ? latest.status : 'not_run';
  const modes = dataModes(sc.products);
  const body = `
    <div class="man-grid">
      <div><h3>What to do</h3>
      ${sc.request ? `<p><b>Type this:</b> <code>${esc(sc.request)}</code></p>` : ''}
      <ol>${sc.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
      <div><h3>What should happen</h3><ul>${sc.expected.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
    </div>
    <p><b>Test data:</b> ${esc(sc.testData)}</p>
    <h3>Data on this server right now</h3>
    <ul class="small">${modes.map((m) => `<li><b>${esc(m.name)}:</b> ${esc(m.mode)}</li>`).join('')}</ul>
    <p class="small muted">Automated checks for the same behavior (MOCKED providers): ${esc(sc.automated.join(', '))}. See the main Test Center for their latest results.</p>
    <h3>Your results</h3>
    ${owner.length ? owner.slice().reverse().map((r) => resultBlock(r, { label: r.tester ? `Result by ${r.tester}` : 'Owner result' })).join('') : '<p class="small">Not run by you yet.</p>'}
    <form method="post" action="/test-center/manual/${esc(sc.id)}/result" class="man-form">
      <fieldset><legend>Record your result</legend>
      ${RESULT_STATUSES.map((s, i) => `<label class="check"><input type="radio" name="status" value="${s}"${i === 0 ? ' required' : ''}> ${esc(STATUS_TEXT[s])}</label>`).join(' ')}</fieldset>
      <label>What happened <textarea name="actual" rows="3" maxlength="2000" placeholder="What you saw"></textarea></label>
      <label>Defects or follow-ups <textarea name="defects" rows="2" maxlength="2000" placeholder="Anything wrong or to do later"></textarea></label>
      <label>Your name <input name="tester" maxlength="60" placeholder="Gopu"></label>
      <button type="submit" class="ui-btn ui-btn-primary">Save result</button>
      <p class="small muted">Results are kept forever in the order they were saved. A new result never replaces an old one.</p>
    </form>
    <h3>Claude's rehearsal</h3>
    ${rehearsal ? resultBlock(rehearsal, { label: 'Claude rehearsal (not your result)' }) : '<p class="small">No rehearsal recorded.</p>'}`;
  return shell.section({
    id: `scenario-${sc.id}`,
    iconName: 'list',
    title: `${sc.id}. ${sc.title}`,
    summary: `${latest ? `Last run ${esc(String(latest.at).slice(0, 10))}` : 'Not run by you yet'}${rehearsal ? ` · Claude rehearsal: ${esc(STATUS_TEXT[rehearsal.status] || rehearsal.status)}` : ''}`,
    pill: STATUS_TEXT[status],
    pillCls: STATUS_CLS[status],
    body,
  });
}

function renderManualPage({ results, rehearsal, flash, env }) {
  const by = (id) => results.filter((r) => r.scenario === id);
  const counts = { pass: 0, fail: 0, blocked: 0, not_run: 0 };
  for (const sc of SCENARIOS) {
    const last = by(sc.id).at(-1);
    counts[last ? last.status : 'not_run'] += 1;
  }
  const body = `${shell.pageHero({ eyebrow: 'Site owner only', title: 'Manual Test Center', lede: 'Scenarios A to H for the Phase 1 + Phase 2 release candidate. Open a line to see what to do, what should happen, and to record your result.', theme: 'theme-ocean', size: 'compact', iconName: 'list' })}
  <div class="ui-page" id="manual-scenarios">
    ${flash ? `<div class="ui-notice" role="status"><p>${esc(flash)}</p></div>` : ''}
    <div class="ui-notice"><p><b>Your results:</b> ${counts.pass} pass, ${counts.fail} fail, ${counts.blocked} blocked, ${counts.not_run} not run · server: ${esc(environmentName(env))}${commitOf(env) ? ` · version ${esc(commitOf(env))}` : ''}. <a href="/test-center">Automated tests</a></p>
    <p class="small muted">Claude's rehearsal ran each scenario on a local copy with MOCKED provider data (${esc(rehearsal.ranAt || 'date not recorded')}). It shows what to expect; it is not a substitute for your check on the real website.</p></div>
    ${shell.sectionsBar('#manual-scenarios', SCENARIOS.length)}
    ${SCENARIOS.map((sc) => renderScenario(sc, { owner: by(sc.id), rehearsal: rehearsal.scenarios?.[sc.id] || null })).join('\n')}
  </div>
  <style>.man-grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.man-form{display:grid;gap:10px;max-width:560px;margin:12px 0}.man-form textarea,.man-form input[type=text],.man-form input:not([type]){width:100%}.man-form fieldset{border:1px solid #d7e2e6;border-radius:10px;padding:8px 12px}.man-result{border-left:4px solid #d7e2e6;padding:4px 12px;margin:10px 0}.man-shots{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}.man-shots a{display:block}.man-shots img{max-width:320px;width:100%;height:auto;border:1px solid #d7e2e6;border-radius:8px}.man-shots .small{display:block;max-width:320px}code{white-space:normal}</style>`;
  return shell.pageDocument({ title: 'Manual Test Center', body, header: { active: 'test-center', admin: true } });
}

/** Adds the manual routes to the Test Center router. `guard` is the site-owner check. */
function addManualRoutes(router, { store, env, guard, readLimiter, requireSameOrigin }) {
  const read = () => {
    try {
      return store.readLog('manual_results');
    } catch {
      return [];
    }
  };
  router.get('/test-center/manual', readLimiter, guard, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.send(renderManualPage({ results: read(), rehearsal: loadRehearsal(), flash: req.query.flash ? String(req.query.flash).slice(0, 160) : null, env }));
  });
  router.get('/test-center/manual/shots/:file', guard, (req, res) => {
    const file = String(req.params.file);
    if (!/^[a-z0-9-]+\.png$/.test(file)) return res.status(404).type('text/plain').send('Not found.');
    const p = path.join(DOCS_DIR, file);
    if (!fs.existsSync(p)) return res.status(404).type('text/plain').send('Not found.');
    res.set('Cache-Control', 'private, max-age=3600');
    return res.type('image/png').send(fs.readFileSync(p));
  });
  router.post('/test-center/manual/:id/result', guard, requireSameOrigin, express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
    const sc = SCENARIOS.find((s) => s.id === String(req.params.id));
    if (!sc) return res.status(404).type('text/plain').send('Unknown scenario.');
    const status = String(req.body?.status || '');
    if (!RESULT_STATUSES.includes(status)) return res.redirect(303, `/test-center/manual?flash=${encodeURIComponent('Pick pass, fail or blocked.')}#scenario-${sc.id}`);
    const clean = (v, n) => String(v || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);
    const modes = dataModes(sc.products).map((m) => m.mode.split(' ')[0]);
    store.ensureTable('manual_results');
    store.append('manual_results', {
      id: newId('man'), scenario: sc.id, status, actual: clean(req.body?.actual, 2000), defects: clean(req.body?.defects, 2000),
      tester: clean(req.body?.tester, 60) || null, at: new Date().toISOString(), environment: environmentName(env), commit: commitOf(env),
      dataMode: [...new Set(modes)].join(', '),
    });
    return res.redirect(303, `/test-center/manual?flash=${encodeURIComponent(`Result saved for scenario ${sc.id}.`)}#scenario-${sc.id}`);
  });
}

module.exports = { addManualRoutes, renderManualPage, dataModes, loadRehearsal, DOCS_DIR };
