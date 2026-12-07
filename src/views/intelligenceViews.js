/**
 * "Your request" panel shown at the top of a category tab when the traveler arrived from the
 * Advisor homepage (/?tab=<category>&q=<request>). Shows what was understood, the category's
 * research results with honest price labels, sources and limitations, which services and
 * providers were used, and a way back to the Advisor. Uses the dashboard's own CSS classes.
 */

const PRICE_STYLE = {
  VERIFIED: 'lbl-verified', ADVERTISED: 'lbl-advertised', ESTIMATED: 'lbl-estimated', UNVERIFIED: 'lbl-unverified',
};

const MODE_STYLE = {
  LIVE: 'lbl-verified', MOCKED: 'lbl-estimated', STORED_RESEARCH: 'lbl-advertised', LINKS_ONLY: 'lbl-unverified',
  NOT_CONFIGURED: 'lbl-unverified', NOT_CALLED: 'lbl-unverified', ERROR: 'lbl-error', LOCAL: 'lbl-advertised', CACHED: 'lbl-advertised',
};

const MODE_TEXT = {
  LIVE: 'LIVE', MOCKED: 'MOCKED (test data)', STORED_RESEARCH: 'STORED RESEARCH', LINKS_ONLY: 'SEARCH LINKS ONLY',
  NOT_CONFIGURED: 'NOT CONNECTED', NOT_CALLED: 'NOT ASKED', ERROR: 'ERROR', LOCAL: 'IN APP', CACHED: 'STORED COPY',
};

const FEATURE_TEXT = { quiet: 'quiet', waterfront: 'waterfront', near_lake: 'near a lake', comfortable_stay: 'comfortable place to stay', reasonable_stay: 'reasonably priced place to stay' };
const STAY_TEXT = { cabin: 'cabin', campground: 'campground', rv: 'RV', vacation_rental: 'vacation rental', farm_stay: 'farm stay', hotel: 'hotel', resort: 'resort' };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) ? esc(u) : null;
}

function money(n) {
  return n == null ? null : `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

const { getRegion } = require('../intelligence/regions');

function priceBadge(label) {
  return `<span class="lbl ${PRICE_STYLE[label] || 'lbl-unverified'}">${esc(require('../advisor/evidence').plainLabel(label || 'UNVERIFIED'))}</span>`;
}

/** Plain-English list of what the engine understood, one chip per fact. */
function understoodFacts(profile) {
  const f = [];
  if (profile.origin) f.push(['From', `${profile.origin.city || profile.origin.airport} (${profile.origin.airport})${profile.origin.source === 'profile' ? ', from your Profile' : ''}`]);
  if (profile.driveFrom) f.push(['Driving from', `home (${profile.driveFrom.zip})`]);
  if (profile.travelers?.adults) f.push(['Travelers', `${profile.travelers.adults} ${profile.travelers.adults === 1 ? 'person' : 'people'}${profile.travelers.children ? ` + ${profile.travelers.children} children` : ''}`]);
  if (profile.dates?.label) f.push(['When', profile.dates.label]);
  if (profile.dates?.nightsRange) f.push(['Length', `${profile.dates.nightsRange.min} to ${profile.dates.nightsRange.max} nights`]);
  else if (profile.dates?.days) f.push(['Length', `${profile.dates.days} days (${profile.dates.nights} nights)`]);
  else if (profile.dates?.weekend) f.push(['Length', 'a weekend (2 nights)']);
  else if (profile.dates?.nights) f.push(['Length', `${profile.dates.nights} nights`]);
  if (profile.budget?.amount != null) f.push(['Budget', `${money(profile.budget.amount)} ${profile.budget.scope === 'per_person' ? 'per person' : 'total'}`]);
  if (profile.nightlyBudget?.amount != null) f.push(['Budget', `under ${money(profile.nightlyBudget.amount)} per night`]);
  if (profile.constraints?.maxDriveMinutes) f.push(['Drive', `within ${profile.constraints.maxDriveMinutes} minutes`]);
  if (profile.departureRegion) f.push(['Departing from', profile.departureRegion.charAt(0).toUpperCase() + profile.departureRegion.slice(1)]);
  const stays = (profile.preferences?.stayTypes || []).map((s) => STAY_TEXT[s] || s);
  if (stays.length) f.push(['Stay', stays.join(', ')]);
  const feats = (profile.preferences?.features || []).map((x) => FEATURE_TEXT[x] || x);
  if (feats.length) f.push(['Wants', feats.join(', ')]);
  const acts = (profile.preferences?.activities || []).map((a) => a.replace(/_/g, ' '));
  if (acts.length) f.push(['Activities', acts.join(', ')]);
  const regions = (profile.preferences?.regions || []).map((r) => getRegion(r)?.label || r);
  if (regions.length) f.push(['Where', regions.join(', ')]);
  const dests = (profile.preferences?.destinations || []).map((d) => d.replace(/_/g, ' '));
  if (dests.length) f.push(['Places named', dests.join(', ')]);
  return f;
}

function itemCard(it) {
  const amount = it.price?.amount != null ? `${it.price.totalLabel === 'at least' ? 'at least ' : ''}${money(it.price.amount)} <small>${esc(it.price.basis || '')}</small>` : 'No price';
  return `<article class="card req-item">
    <div class="card-head"><h3>${esc(it.name)}</h3>${priceBadge(it.price?.label)}</div>
    ${it.location ? `<p class="loc">${esc(it.location)}</p>` : ''}
    <p class="req-price">${amount}</p>
    ${it.price?.note ? `<p class="disclaimer">${esc(it.price.note)}</p>` : ''}
    ${it.tripCost?.amount != null ? `<p class="disclaimer">Trip estimate: ${it.tripCost.totalLabel === 'at least' ? 'at least ' : ''}${money(it.tripCost.amount)} ${priceBadge(it.tripCost.label)} ${esc(it.tripCost.note || '')}</p>` : ''}
    ${(it.why || []).length ? `<ul class="req-why">${it.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${(it.limitations || []).length ? `<ul class="req-limits">${it.limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    ${(it.costLines || []).length ? `<details><summary>Cost breakdown (${it.costLines.length})</summary><table class="req-costs">${it.costLines.map((l) => `<tr><td>${esc(l.item)}</td><td class="num">${l.amount != null ? money(l.amount) : '—'}</td><td>${priceBadge(l.label)}</td></tr>`).join('')}</table></details>` : ''}
    <div class="req-links">${(it.links || []).map((l) => (safeUrl(l.url) ? `<a class="btn-sm-outline" href="${safeUrl(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>` : '')).join('')}</div>
    ${it.checkedAt ? `<p class="mini">Checked ${esc(String(it.checkedAt).slice(0, 10))}</p>` : ''}
  </article>`;
}

/** Results split into Best matches, Possible alternatives and Not a match (names only). */
function groupedItems(result) {
  const best = result.items.filter((i) => i.group === 'best');
  const alt = result.items.filter((i) => i.group === 'alternative');
  const notMatch = result.notMatches || [];
  return `
    <h3 class="req-h3">Best matches (${best.length})</h3>
    ${best.length ? `<div class="grid">${best.slice(0, 3).map(itemCard).join('')}</div>${best.length > 3 ? `<details class="req-more"><summary>${best.length - 3} more best matches</summary><div class="grid">${best.slice(3).map(itemCard).join('')}</div></details>` : ''}` : '<p class="sub">None confirmed yet. See the possible alternatives below.</p>'}
    ${alt.length ? `<details class="req-more"${best.length ? '' : ' open'}><summary>Possible alternatives (${alt.length})</summary><p class="sub">Nothing rules these out, but something you asked is not confirmed. Each card says what.</p><div class="grid">${alt.map(itemCard).join('')}</div></details>` : ''}
    ${notMatch.length ? `<details class="req-notmatch"><summary>Not a match (${notMatch.length})</summary><ul>${notMatch.map((n) => `<li><b>${esc(n.name)}</b>: ${esc(n.reason)}</li>`).join('')}</ul></details>` : ''}`;
}

function providersLine(run) {
  const rows = [
    ...run.services.filter((s) => s.kind !== 'shared engine').map((s) => ({ name: s.name, mode: s.mode, detail: s.detail })),
    ...run.providers.map((p) => ({ name: p.name, mode: p.mode, detail: p.note || `${p.calls} call(s)${p.failed ? `, ${p.failed} failed` : ''}` })),
  ];
  return `<details class="req-providers"><summary>Services and providers used (${rows.length})</summary><ul>${rows.map((r) => `<li><span class="lbl ${MODE_STYLE[r.mode] || 'lbl-unverified'}">${esc(MODE_TEXT[r.mode] || r.mode)}</span> <b>${esc(r.name)}</b> ${esc(r.detail || '')}</li>`).join('')}</ul></details>`;
}

/**
 * run: engine.run() result for this tab. saveAction: form action for "Save to My trips" (or null).
 */
function requestPanel(run, { saveAction = null } = {}) {
  const u = run.understanding;
  const result = run.results[0];
  const facts = understoodFacts(u.profile);
  const back = `/?q=${encodeURIComponent(u.request)}`;
  const followUps = [...(result?.followUps || [])];
  return `
  <section class="req-panel" aria-labelledby="req-h">
    <div class="req-top">
      <h2 id="req-h">Your request</h2>
      <a class="btn-sm-outline" href="${esc(back)}">&larr; Back to the Advisor</a>
    </div>
    <blockquote class="req-quote">${esc(u.request)}</blockquote>
    <div class="facts">${facts.map(([k, v]) => `<span class="fact fact-unk"><b>${esc(k)}:</b> ${esc(v)}</span>`).join('')}</div>
    ${u.assumptions.length ? `<p class="disclaimer">Assumed: ${u.assumptions.map(esc).join(' ')}</p>` : ''}
    <p class="sub">${esc(u.routing.explanation)}</p>
    ${followUps.length ? `<p class="req-follow"><b>To make this exact:</b> ${followUps.map(esc).join(' ')}</p>` : ''}
    ${result ? `
    <h3 class="req-h3">What I found in ${esc(result.label)}</h3>
    <p>${esc(result.summary)}</p>
    ${result.groups ? groupedItems(result) : `<div class="grid">${result.items.slice(0, 9).map(itemCard).join('')}</div>
    ${result.items.length > 9 ? `<p class="sub">${result.items.length - 9} more are listed in the tab below.</p>` : ''}`}
    ${(result.costs || []).length && !result.items.some((i) => (i.costLines || []).length) ? '' : ''}
    ${(result.itinerary || []).length ? `<h3 class="req-h3">Suggested day-by-day outline</h3><ol class="req-itin">${result.itinerary.map((d) => `<li><b>Day ${esc(d.day)}: ${esc(d.title)}</b> ${esc(d.detail)}</li>`).join('')}</ol><p class="disclaimer">${esc(result.itinerary[0].label)}</p>` : ''}
    ${(result.otherPlaces || []).length ? `<h3 class="req-h3">Other places in ${esc(result.label)}</h3><div class="grid">${result.otherPlaces.slice(0, 4).map(itemCard).join('')}</div>` : ''}
    ` : `<p class="flags">Research could not run: ${esc(run.warnings.join(' '))}</p>`}
    <details class="req-appendix"><summary>Appendix: research details</summary>${providersLine(run)}</details>
    <div class="req-actions">
      ${saveAction ? `<form method="post" action="${esc(saveAction)}"><input type="hidden" name="request" value="${esc(u.request)}"><input type="hidden" name="category" value="${esc(result?.categoryId || '')}"><button class="submit-btn" type="submit">Save to My trips</button></form>` : ''}
      <a class="btn-sm-outline" href="${esc(back)}">Change the request</a>
    </div>
  </section>`;
}

const PANEL_CSS = `
  .req-panel { background: #fffdf8; border: 1px solid #e3dac8; border-radius: 6px; padding: 20px; margin: 0 0 28px; }
  .req-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .req-top h2 { margin: 0; }
  .req-quote { margin: 12px 0; padding: 10px 14px; border-left: 4px solid #b5583a; background: #f7f3ea; font-size: 15px; }
  .req-h3 { font-size: 14px; text-transform: uppercase; letter-spacing: .05em; margin: 22px 0 10px; }
  .req-price { font-family: 'Space Mono', monospace; font-size: 18px; font-weight: 700; margin: 6px 0; }
  .req-why, .req-limits { margin: 8px 0; padding-left: 18px; font-size: 12px; }
  .req-limits li { color: #a13f3f; }
  .req-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .req-costs { width: 100%; font-size: 12px; border-collapse: collapse; margin-top: 6px; }
  .req-costs td { padding: 3px 4px; border-bottom: 1px solid #e3dac8; vertical-align: top; }
  .req-costs .num { font-family: 'Space Mono', monospace; text-align: right; white-space: nowrap; }
  .req-itin { font-size: 13px; padding-left: 20px; }
  .req-follow { background: rgba(63,110,122,.1); padding: 8px 12px; border-radius: 4px; font-size: 13px; }
  .facts .fact { display: inline-block; margin: 0 12px 6px 0; }
  .req-notmatch ul { font-size: 12px; padding-left: 18px; }
  .req-providers ul { list-style: none; padding: 0; }
  .req-providers li { margin: 4px 0; font-size: 12px; }
  .req-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 16px; align-items: center; }
  .lbl { font-family: 'Space Mono', monospace; font-size: 10px; font-weight: 700; padding: 3px 7px; border-radius: 4px; white-space: nowrap; display: inline-block; }
  .lbl-verified { background: #6b7a4f; color: #f4f1e8; }
  .lbl-advertised { background: rgba(63,110,122,.16); color: #3f6e7a; }
  .lbl-estimated { background: rgba(181,88,58,.14); color: #b5583a; }
  .lbl-unverified { background: #e3dac8; color: #6d6455; }
  .lbl-error { background: #a13f3f; color: #f9eeee; }
  .home-nav { display: flex; gap: 14px; flex-wrap: wrap; font-family: 'Space Mono', monospace; font-size: 11px; }
  .home-nav a { color: #b5583a; text-decoration: none; }
  @media (max-width: 600px) { main { padding: 0 16px !important; } .masthead { padding: 24px 16px 0 !important; } .grid { grid-template-columns: 1fr !important; } }
`;

module.exports = { requestPanel, understoodFacts, PANEL_CSS, esc };
