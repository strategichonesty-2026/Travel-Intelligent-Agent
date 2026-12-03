/**
 * My Trips workspace views (vacation platform Phase 2, 2026-12-03): the "My Trip" and "History"
 * tabs of a trip report, the fuller side-by-side comparison, and the page that compares saved
 * trips. Owner only: none of this is rendered on a share link. Every dynamic value goes through esc().
 */

const { esc, money, statusBadge, safeHref } = require('./advisorViews');
const { STAGES, TRIP_TYPES } = require('../advisor/tripWorkspace');

const STATE_TEXT = { changed: 'Changed', same: 'No change', new: 'New option', gone: 'No longer offered', unavailable: 'Unavailable for these dates' };
const STATUS_ORDER = ['VERIFIED_LIVE', 'ADVERTISED', 'ESTIMATED', 'UNVERIFIED', 'UNAVAILABLE'];

function when(iso) {
  return iso ? esc(String(iso).replace('T', ' ').slice(0, 16)) : '—';
}

function choiceOf(trip, id) {
  if (trip.chosenOptionId === id) return { key: 'chosen', text: 'Chosen' };
  if ((trip.shortlist || []).includes(id)) return { key: 'shortlist', text: 'Shortlisted' };
  const r = (trip.rejected || []).find((x) => x.optionId === id);
  if (r) return { key: 'rejected', text: `Rejected${r.reason ? `: ${r.reason}` : ''}` };
  return null;
}

function choiceButtons(trip, o) {
  const c = choiceOf(trip, o.id);
  const btn = (choice, label, extra = '') => `<form method="post" action="/advisor/trips/${esc(trip.id)}/choice" class="inline"><input type="hidden" name="optionId" value="${esc(o.id)}"><input type="hidden" name="choice" value="${choice}">${extra}<button type="submit" class="btn-outline">${label}</button></form>`;
  const parts = [];
  if (c?.key !== 'shortlist' && c?.key !== 'chosen') parts.push(btn('shortlist', 'Shortlist'));
  if (c?.key !== 'chosen') parts.push(btn('choose', 'Choose this trip'));
  if (c?.key !== 'rejected') {
    parts.push(`<details class="inline-details"><summary class="btn-outline">Reject</summary><form method="post" action="/advisor/trips/${esc(trip.id)}/choice" class="stack quote-form"><input type="hidden" name="optionId" value="${esc(o.id)}"><input type="hidden" name="choice" value="reject"><label>Why? (optional) <input name="reason" maxlength="200" placeholder="Too far over budget"></label><button type="submit" class="btn-outline">Reject this option</button></form></details>`);
  }
  if (c) parts.push(btn('clear', 'Undo'));
  return parts.join(' ');
}

function optionRow(trip, o) {
  const c = choiceOf(trip, o.id);
  return `<tr class="${c ? `choice-${c.key}` : ''}" data-option="${esc(o.id)}">
    <th scope="row">${esc(o.shortName)}<br><span class="small muted">${esc(TRIP_TYPES[o.type] || o.type)}${o.dates.start ? ` · ${esc(o.dates.start)} · ${esc(o.dates.nights)} nights` : ''}</span></th>
    <td>${o.cost.totalLabel === 'at least' ? 'at least ' : ''}${money(o.cost.total)} ${statusBadge(o.cost.status)}</td>
    <td>${c ? `<span class="pill choice-pill">${esc(c.text)}</span>` : '<span class="muted small">No decision yet</span>'}</td>
    <td class="choice-actions">${choiceButtons(trip, o)}</td>
  </tr>`;
}

function editForm(trip) {
  const p = trip.profile || {};
  const types = p.preferences?.vacationTypes || [];
  return `<details id="edit-requirements"><summary>Change trip details (dates, travelers, budget, airport, trip types)</summary>
  <form method="post" action="/advisor/trips/${esc(trip.id)}/edit" class="stack quote-form">
    <p class="small muted">Only what you change is updated. Your shortlist, quotes, proposals and history stay. A budget change re-prices the saved research; other changes search again (with the same free sources and limits).</p>
    <label>Departure airport <input name="origin" maxlength="3" value="${esc(p.origin?.airport || '')}" placeholder="MSP"></label>
    <label>Adults <input name="adults" inputmode="numeric" maxlength="1" value="${esc(p.travelers?.adults ?? '')}"></label>
    <label>Children <input name="children" inputmode="numeric" maxlength="1" value="${esc(p.travelers?.children ?? 0)}"></label>
    <label>Earliest departure <input type="date" name="earliestDeparture" value="${esc(p.dates?.earliestDeparture || '')}"></label>
    <label>Latest return <input type="date" name="latestReturn" value="${esc(p.dates?.latestReturn || '')}"></label>
    <label>Nights <input name="nights" inputmode="numeric" maxlength="2" value="${esc(p.dates?.nights ?? '')}"></label>
    <label>Budget (USD) <input name="budget" inputmode="decimal" maxlength="10" value="${esc(p.budget?.amount ?? '')}"></label>
    <label>The budget is <select name="budgetScope"><option value="total_for_all_travelers"${p.budget?.scope !== 'per_person' ? ' selected' : ''}>Total for everyone</option><option value="per_person"${p.budget?.scope === 'per_person' ? ' selected' : ''}>Per person</option></select></label>
    <input type="hidden" name="typesSubmitted" value="1">
    <fieldset><legend>Trip types (none ticked = all kinds)</legend>${Object.entries(TRIP_TYPES).map(([k, v]) => `<label class="check"><input type="checkbox" name="types" value="${k}"${types.includes(k) ? ' checked' : ''}> ${esc(v)}</label>`).join('')}</fieldset>
    <button type="submit" class="btn-primary">Update my trip</button>
  </form></details>`;
}

/** The "My Trip" tab: stage, decisions on each option, edit, refresh, export. */
function myTripPanel(trip, { lastDiff = null } = {}) {
  const report = trip.report;
  const rejected = (trip.rejected || []).filter((r) => report.options.some((o) => o.id === r.optionId));
  return `<section class="panel-block" id="mytrip">
  <div class="mytrip-head">
    <div><h3>Where you are</h3>
    <form method="post" action="/advisor/trips/${esc(trip.id)}/stage" class="inline stage-form"><label>Trip stage <select name="stage">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}"${trip.stage === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label> <button type="submit" class="btn-outline">Update stage</button></form></div>
    <div class="mytrip-actions">
      <form method="post" action="/advisor/trips/${esc(trip.id)}/refresh" class="inline"><button type="submit" class="btn-primary">Refresh prices</button></form>
      <a class="btn-outline" href="/advisor/trips/${esc(trip.id)}/export" download>Export trip (file)</a>
    </div>
  </div>
  <p class="small muted">Refresh searches again with the same free sources. The earlier results are kept as a snapshot, so you can always compare (History tab). Prices keep their labels: an estimate or cached fare is never shown as a live price.</p>
  ${lastDiff ? diffView(lastDiff, { compact: true }) : ''}
  <h3>Your options</h3>
  <div class="table-wrap"><table class="simple mytrip-options"><thead><tr><th>Option</th><th>Total for the group</th><th>Your decision</th><th>Actions</th></tr></thead><tbody>
  ${report.options.map((o) => optionRow(trip, o)).join('')}
  </tbody></table></div>
  ${(trip.shortlist || []).length >= 2 ? `<p><a class="btn-outline" href="?tab=compare&amp;${trip.shortlist.map((id) => `pick=${encodeURIComponent(id)}`).join('&amp;')}">Compare my shortlist side by side</a></p>` : ''}
  ${rejected.length ? `<p class="small"><b>Rejected:</b> ${rejected.map((r) => `${esc(report.options.find((o) => o.id === r.optionId)?.shortName)}${r.reason ? ` (${esc(r.reason)})` : ''}`).join('; ')}.</p>` : ''}
  ${editForm(trip)}
  <h3>Decisions and changes</h3>
  ${(trip.decisions || []).length ? `<ol class="decision-log small" reversed>${trip.decisions.slice(-15).reverse().map((d) => `<li><span class="muted">${when(d.at)}</span> ${esc(d.text)}</li>`).join('')}</ol>` : '<p class="small muted">Nothing decided yet. Shortlist, reject or choose an option above.</p>'}
  </section>`;
}

function lineChangeRow(l) {
  return `<tr><td>${esc(l.label)}</td><td class="num">${l.from == null ? '—' : money(l.from)}</td><td class="num">${l.to == null ? '<span class="warn">not priced</span>' : money(l.to)}</td><td>${l.statusFrom ? statusBadge(l.statusFrom) : '—'} → ${l.statusTo ? statusBadge(l.statusTo) : '—'}</td><td class="small">${esc(l.freshness)}${l.observedTo ? ` <span class="muted">(${when(l.observedTo)})</span>` : ''}</td><td class="small">${esc(l.reason)}</td></tr>`;
}

/** What changed between two snapshots. */
function diffView(diff, { compact = false } = {}) {
  const counts = Object.entries(diff.counts).map(([k, v]) => `${v} ${STATE_TEXT[k].toLowerCase()}`).join(', ');
  return `<div class="diff-view" data-diff>
  <h3>${compact ? 'What changed in the last update' : 'Comparison'}</h3>
  <p class="small">From <b>${esc(diff.before.reason || 'snapshot')}</b> (${when(diff.before.takenAt)}) to <b>${esc(diff.after.reason || 'snapshot')}</b> (${when(diff.after.takenAt)}): ${esc(counts || 'no options')}.</p>
  ${diff.profileChanges.length ? `<p class="small"><b>Trip details changed:</b> ${diff.profileChanges.map((c) => `${esc(c.field)} ${esc(Array.isArray(c.from) ? c.from.join(', ') || 'all' : c.from)} → ${esc(Array.isArray(c.to) ? c.to.join(', ') || 'all' : c.to)}`).join('; ')}.</p>` : ''}
  <div class="table-wrap"><table class="simple diff-options"><thead><tr><th>Option</th><th>Result</th><th class="num">Before</th><th class="num">Now</th><th class="num">Change</th><th>Why</th></tr></thead><tbody>
  ${diff.options.map((o) => `<tr class="diff-${o.state}"><th scope="row">${esc(o.name)}</th><td><span class="pill">${esc(STATE_TEXT[o.state])}</span></td><td class="num">${o.before ? `${o.before.totalLabel === 'at least' ? 'at least ' : ''}${money(o.before.total)}` : '—'}</td><td class="num">${o.after ? `${o.after.totalLabel === 'at least' ? 'at least ' : ''}${money(o.after.total)}` : '—'}</td><td class="num">${o.totalChange == null ? '—' : `<span class="${o.totalChange > 0 ? 'neg' : o.totalChange < 0 ? 'pos' : ''}">${o.totalChange > 0 ? '+' : ''}${money(o.totalChange)}</span>`}</td><td class="small">${esc(o.reasons.join(' ') || (o.state === 'same' ? 'Same prices and sources.' : ''))}</td></tr>`).join('')}
  </tbody></table></div>
  ${compact ? '' : diff.options.filter((o) => o.lineChanges.length).map((o) => `<details><summary>${esc(o.name)}: ${o.lineChanges.length} cost item${o.lineChanges.length === 1 ? '' : 's'} changed</summary><div class="table-wrap"><table class="simple"><thead><tr><th>Item</th><th class="num">Before</th><th class="num">Now</th><th>Price status</th><th>Price date</th><th>Reason</th></tr></thead><tbody>${o.lineChanges.map(lineChangeRow).join('')}</tbody></table></div></details>`).join('')}
  </div>`;
}

/** The "History" tab: every saved snapshot and a comparison of any two. */
function historyPanel(trip, { a = null, b = null, diff = null } = {}) {
  const snaps = trip.snapshots || [];
  if (!snaps.length) return '<section class="panel-block" id="history"><p class="small">No saved snapshots yet. The first one is kept the next time you refresh prices or change the trip details.</p></section>';
  const opt = (sel) => snaps.map((s, i) => `<option value="${esc(s.id)}"${s.id === sel ? ' selected' : ''}>${i + 1}. ${when(s.takenAt)} · ${esc(s.reason || 'snapshot')}</option>`).join('');
  const defA = a || snaps[Math.max(0, snaps.length - 2)].id;
  const defB = b || snaps[snaps.length - 1].id;
  return `<section class="panel-block" id="history">
  <h3>Saved research snapshots</h3>
  <p class="small muted">Every refresh and every change keeps a copy of the earlier results. Snapshots are never overwritten (the first one and the latest ${20 - 1} are kept).</p>
  <div class="table-wrap"><table class="simple snapshots"><thead><tr><th>#</th><th>Taken</th><th>Why</th><th>Trip details</th><th>Options</th></tr></thead><tbody>
  ${snaps.map((s, i) => `<tr><td>${i + 1}</td><td>${when(s.takenAt)}</td><td>${esc(s.reason || '')}</td><td class="small">${esc(s.summary || '')}</td><td class="small">${s.options.map((o) => `${esc(o.name)}: ${o.totalLabel === 'at least' ? 'at least ' : ''}${money(o.total)}`).join('<br>')}</td></tr>`).join('')}
  </tbody></table></div>
  ${snaps.length >= 2 ? `<form method="get" class="snapshot-compare quote-form"><input type="hidden" name="tab" value="history"><label>Earlier <select name="a">${opt(defA)}</select></label><label>Later <select name="b">${opt(defB)}</select></label><button type="submit" class="btn-outline">Compare these two</button></form>` : ''}
  ${diff ? diffView(diff) : ''}
  </section>`;
}

/* ---------- fuller side-by-side comparison (Test B) ---------- */

function lineTotal(o, pred) {
  const ls = o.cost.lines.filter((l) => pred(l.key));
  if (!ls.length) return null;
  if (ls.some((l) => l.total == null)) return { total: null, lines: ls };
  return { total: ls.reduce((s, l) => s + l.total, 0), lines: ls };
}

function costCell(o, pred) {
  const r = lineTotal(o, pred);
  if (!r) return '<span class="muted">not needed</span>';
  if (r.total == null) return '<span class="warn">not priced</span>';
  const included = r.lines.every((l) => l.included);
  if (included) return 'Included in the price';
  const weakest = STATUS_ORDER.slice().reverse().find((s) => r.lines.some((l) => l.status === s)) || 'UNVERIFIED';
  const providers = [...new Set(r.lines.map((l) => l.evidence?.provider).filter(Boolean))];
  return `${money(r.total)} ${statusBadge(weakest)}${providers.length ? `<br><span class="small muted">${esc(providers.join(', '))}</span>` : ''}`;
}

function reliabilityCell(o) {
  const priced = o.cost.lines.filter((l) => l.total);
  const total = priced.reduce((s, l) => s + l.total, 0) || 1;
  const parts = STATUS_ORDER.filter((s) => o.cost.byStatus?.[s]).map((s) => `${statusBadge(s)} ${Math.round((o.cost.byStatus[s] / total) * 100)}%`);
  return `${parts.join('<br>') || '—'}`;
}

/** Extra comparison rows added under the existing compare table. */
function compareRows(report, opts, trip) {
  const row = (label, fn) => `<tr><th scope="row">${esc(label)}</th>${opts.map((o) => `<td>${fn(o)}</td>`).join('')}</tr>`;
  const exc = (o) => {
    const l = (o.cost.optionalLines || []).find((x) => x.key === 'excursions');
    const n = (o.activities || []).length;
    return `${l ? `${l.total == null ? 'not priced' : money(l.total)} ${statusBadge(l.status)} <span class="small muted">optional</span>` : '—'}${n ? `<br><span class="small">${n} tour${n === 1 ? '' : 's'} found</span>` : ''}`;
  };
  return [
    trip ? row('Your decision', (o) => { const c = choiceOf(trip, o.id); return c ? `<span class="pill choice-pill">${esc(c.text)}</span>` : '<span class="muted">—</span>'; }) : '',
    row('Flights', (o) => costCell(o, (k) => k === 'flights' || k === 'bags')),
    row('Hotel or cabin', (o) => costCell(o, (k) => k === 'accommodation' || k === 'pre_cruise_hotel')),
    row('Taxes, port fees, gratuities', (o) => costCell(o, (k) => ['port_taxes', 'service_charge', 'tourist_fee', 'resort_fee', 'tips'].includes(k))),
    row('Transfers', (o) => costCell(o, (k) => k.startsWith('transfer_'))),
    row('Activities', exc),
    row('Included', (o) => (o.included?.length ? `<span class="small">${esc(o.included.join(', '))}</span>` : '—')),
    row('Missing costs', (o) => (o.cost.missing.length ? `<span class="warn">${esc(o.cost.missing.map((m) => m.label).join(', '))}</span>` : 'None')),
    row('Not in the total', (o) => ((o.cost.notIncluded || []).length ? `<span class="small">${esc(o.cost.notIncluded.map((n) => n.label).join(', '))}</span>` : '—')),
    row('Potential range', (o) => (o.cost.range ? (o.cost.range.high == null ? `at least ${money(o.cost.range.low)}` : `${money(o.cost.range.low)} to ${money(o.cost.range.high)}`) : '—')),
    row('Price reliability (share of total)', reliabilityCell),
  ].join('');
}

/** Checkboxes to pick which options to compare. */
function pickForm(report, picks) {
  return `<form method="get" class="compare-pick"><input type="hidden" name="tab" value="compare"><span class="small">Compare: </span>${report.options.map((o) => `<label class="check"><input type="checkbox" name="pick" value="${esc(o.id)}"${!picks.length || picks.includes(o.id) ? ' checked' : ''}> ${esc(o.shortName)}</label>`).join(' ')} <button type="submit" class="btn-outline">Show</button></form>`;
}

/* ---------- comparing saved trips (My Trips page) ---------- */

function tripsComparePage({ user, rows, layout }) {
  const row = (label, fn) => `<tr><th scope="row">${esc(label)}</th>${rows.map((r) => `<td>${fn(r)}</td>`).join('')}</tr>`;
  const body = rows.length < 2 ? '<main class="narrow"><h1>Compare saved trips</h1><p>Tick at least two trips on <a href="/advisor/trips">My Trips</a>.</p></main>' : `<main class="narrow wide"><h1>Compare saved trips</h1>
  <p class="small muted">Each column shows the option you chose, else your first shortlisted option, else TIA's recommendation for that trip.</p>
  <div class="table-wrap"><table class="simple compare trips-compare"><thead><tr><th></th>${rows.map((r) => `<th scope="col"><a href="/advisor/trips/${esc(r.id)}">${esc(r.title)}</a></th>`).join('')}</tr></thead><tbody>
  ${row('Stage', (r) => esc(STAGES[r.stage] || r.stage))}
  ${row('Based on', (r) => esc(r.basis))}
  ${row('Option', (r) => (r.option ? esc(r.option.name) : '—'))}
  ${row('Dates', (r) => (r.option?.dates?.start ? `${esc(r.option.dates.start)} · ${esc(r.option.dates.nights)} nights` : '—'))}
  ${row('Room or cabin', (r) => esc(r.option?.accommodation || '—'))}
  ${row('Total for the group', (r) => (r.option ? `${r.option.totalLabel === 'at least' ? 'at least ' : ''}${money(r.option.total)} ${statusBadge(r.option.status)}` : '—'))}
  ${row('Potential range', (r) => (r.option?.range ? (r.option.range.high == null ? `at least ${money(r.option.range.low)}` : `${money(r.option.range.low)} to ${money(r.option.range.high)}`) : '—'))}
  ${row('Budget left', (r) => (r.option?.remaining == null ? '<span class="muted">unknown</span>' : `<span class="${r.option.remaining < 0 ? 'neg' : 'pos'}">${money(r.option.remaining)}</span>`))}
  ${row('Still needs a price', (r) => (r.option?.missing?.length ? `<span class="warn">${esc(r.option.missing.join(', '))}</span>` : 'nothing'))}
  ${row('Last updated', (r) => when(r.updatedAt))}
  </tbody></table></div></main>`;
  return layout({ title: 'Compare saved trips', body, user, active: 'trips' });
}

module.exports = { myTripPanel, historyPanel, diffView, compareRows, pickForm, tripsComparePage, choiceOf, safeHref };
