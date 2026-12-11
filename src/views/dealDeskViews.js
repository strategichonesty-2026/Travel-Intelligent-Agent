/**
 * Redesigned deal-desk pages (2026-12): Discover, Camping, Getaways, the six destination pages,
 * Cruise and Profile. Presentation only. src/routes/dashboard.js still gathers every piece of
 * data and builds every link exactly as before; these functions only lay it out.
 *
 * Rules kept from the old pages: every value goes through esc(); booking and source links open
 * the provider in a new tab; price, evidence, qualification and booking labels are shown as the
 * services return them (never upgraded); failed requirements and missing evidence stay visible.
 */

const shell = require('./shell');
const photos = require('./pagePhotos');
const { STAY_TYPE, GETAWAY_STAY_SOURCES } = require('../data/getawayStaySources');
const { COMBO_STATUS } = require('../domain/bookingStatus');
const { normalizePreferenceTags } = require('../domain/destinationDiscovery');

const { esc, icon } = shell;

function isUrl(str) {
  return /^https?:\/\//i.test(String(str || ''));
}

function money(n) {
  const v = Number(n);
  // A unit price keeps its cents ($18.50, never $18.5 or a rounded $19).
  const cents = Math.abs(v - Math.round(v)) >= 0.005;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
}

const PORT_NAME = { PORTMIAMI: 'Miami', GALVESTON: 'Galveston', PORTCANAVERAL: 'Port Canaveral', FORTLAUDERDALE: 'Fort Lauderdale' };

function titleCase(s) {
  return String(s || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ---------------- labels ---------------- */

const { labelFor: plainLabel, waterfrontLabel, confidenceLabel, requirementText, requirementsSentence, priceNote } = require('./plainWords');

function lbl(text, cls = 'neutral', title = '') {
  return `<span class="ui-lbl ${esc(cls)}"${title ? ` title="${esc(title)}"` : ''}>${esc(plainLabel(text))}</span>`;
}

const VERDICT = {
  QUALIFIED: { text: 'Great match', cls: 'ok-solid', title: 'Has everything in your saved camping style.' },
  CONDITIONAL_FAILED: { text: 'Not a match', cls: 'bad-solid', title: 'Something from your saved camping style is missing.' },
  INSUFFICIENT_EVIDENCE: { text: 'Needs a check', cls: 'neutral', title: 'We have not confirmed every item of your saved camping style yet.' },
};

const BOOKING = {
  BOOKING_READY: { cls: 'ok', title: 'A checked booking link is available.' },
  CHECK_AVAILABILITY: { cls: 'info', title: 'A real provider page exists; check dates and availability there. Never shown as booked.' },
  RESEARCH_ONLY: { cls: 'neutral', title: 'Research only: no live availability from this source. Use the link to search yourself.' },
  MONITOR: { cls: 'warn', title: 'Worth watching; not bookable yet.' },
};

const BUDGET = {
  EXCEPTIONAL_VALUE: 'ok-solid', WITHIN_PREFERRED: 'ok', STRETCH_BUDGET: 'warn', PREMIUM_VALUE: 'warn', AT_MAXIMUM: 'bad', OVER_BUDGET: 'bad-solid', UNVERIFIED: 'neutral',
};
const TRAVEL_TIME = { PREFERRED: 'ok', STRETCH_TRAVEL_TIME: 'warn', LONG_TRAVEL_TIME: 'bad', EXCLUDED: 'bad-solid', UNVERIFIED: 'neutral' };
const CANDIDATE = {
  RECOMMENDED: { cls: 'ok-solid', title: 'Fits your season, budget and travel-time limits with real data.' },
  STRETCH: { cls: 'warn', title: 'Works if you allow a stretch on budget or travel time.' },
  VALIDATED: { cls: 'info', title: 'Checked against real data, but not a top pick.' },
  CANDIDATE: { cls: 'neutral', title: 'A possible idea; not yet checked with live prices.' },
  UNVERIFIED: { cls: 'neutral', title: 'Key facts could not be checked yet.' },
  RESEARCHING: { cls: 'neutral', title: 'Still being researched.' },
  OFF_SEASON: { cls: 'neutral', title: 'Out of season for your dates.' },
  EXCLUDED: { cls: 'bad-solid', title: 'Fails a hard limit (budget, travel time or qualification), so it is not ranked.' },
};
const EVIDENCE_TITLE = 'How sure we are. High: an official source. Medium: a trusted listing. Low: not confirmed.';
const PRICE_LABEL = { VERIFIED: 'ok', VERIFIED_LIVE: 'ok', ADVERTISED: 'info', ESTIMATED: 'warn', UNVERIFIED: 'neutral', UNAVAILABLE: 'bad' };
const PRICE_TITLE = {
  VERIFIED: 'Checked with the travel company just now. Still confirmed only when you book.', VERIFIED_LIVE: 'Checked with the travel company just now. Still confirmed only when you book.',
  ADVERTISED: 'The price the company shows. It may have changed. Taxes and fees may be extra.',
  ESTIMATED: 'Our best guess. The real price comes at booking.', UNVERIFIED: "We couldn't check this one.",
  UNAVAILABLE: 'The provider says it is not available.',
};

function bookingLbl(status) {
  const s = BOOKING[status] || BOOKING.RESEARCH_ONLY;
  return lbl(String(status || 'RESEARCH_ONLY').replace(/_/g, ' '), s.cls, s.title);
}

function priceLbl(status) {
  return lbl(status || 'UNVERIFIED', PRICE_LABEL[status] || 'neutral', PRICE_TITLE[status] || '');
}

function emptyState(title, text, iconName = 'search', action = '') {
  return `<div class="ui-empty">${icon(iconName)}<strong>${esc(title)}</strong>${text ? `<p>${text}</p>` : ''}${action}</div>`;
}

function hero(pageId, opts) {
  return shell.pageHero({ photo: photos.pagePhoto(pageId), theme: photos.themeFor(pageId), iconName: photos.iconFor(pageId), ...opts });
}

/* ================= Discover ================= */

const PREF_ICON = {
  camping: 'tent', scenery: 'mountain', waterfront: 'wave', hiking: 'hike', swimming: 'swim', fishing: 'fish',
  'warm weather': 'sun', beach: 'umbrella', mexico: 'palm', relaxation: 'heart', 'road trip': 'road',
};

const QUICK = {
  all: { cls: 'act-best', icon: 'star', desc: 'Every idea, ranked by value for your dates' },
  camping: { cls: 'act-camp', icon: 'tent', desc: 'Researched campgrounds within driving range' },
  warm: { cls: 'act-warm', icon: 'sun', desc: 'Beaches and sunshine when it is cold at home' },
  roadtrip: { cls: 'act-road', icon: 'car', desc: 'Scenic drives and mountain trips' },
};

const TRIP_TYPE_TEXT = { CAMPING: 'Camping', ROAD_TRIP: 'Road trip', WARM_ESCAPE: 'Warm getaway', CRUISE: 'Cruise', OUTDOOR: 'Outdoors' };

function dealCard(row) {
  const cand = CANDIDATE[row.candidateStatus] || CANDIDATE.UNVERIFIED;
  const isCamp = row.sourceCategory === 'camping';
  const photo = isCamp ? null : photos.destinationPhoto(row.id, row.sourceCategory);
  const media = isCamp
    ? `<div class="ui-band theme-forest">${icon('tent')}<span class="ui-band-text">Campground · no verified photo</span></div>`
    : shell.mediaFigure(photo, { theme: photos.themeFor(row.sourceCategory), iconName: photos.iconFor(row.sourceCategory), fallbackText: row.destination });
  const cost = row.totalCost.amount != null
    ? `<span class="ui-price">$${esc(row.totalCost.amount.toLocaleString())}</span> ${lbl(row.totalCost.label, PRICE_LABEL[row.totalCost.label] || 'warn', 'How this total was worked out')}`
    : `<span class="ui-price"><small>Not priced yet</small></span> ${lbl('UNVERIFIED', 'neutral', PRICE_TITLE.UNVERIFIED)}`;
  return `<article class="ui-card deal-card" id="deal-${esc(row.id)}">
    <span class="ui-rank" title="Rank in this list">#${esc(row.rank)}</span>
    ${media}
    <div class="ui-card-body">
      <div class="ui-badges">${lbl(row.candidateStatus.replace(/_/g, ' '), cand.cls, cand.title)}<span class="ui-lbl neutral">${esc(TRIP_TYPE_TEXT[row.tripType] || row.tripType.replace(/_/g, ' '))}</span></div>
      <h3 class="ui-card-title"><a href="${esc(row.detailHref)}">${esc(row.destination)}</a></h3>
      ${row.seasonNote ? `<p class="ui-note-warn">${icon('alert')} ${esc(row.seasonNote)}</p>` : ''}
      <dl class="ui-facts">
        <div><dt>Dates</dt><dd>${esc(row.dates)}</dd></div>
        <div><dt>Length</dt><dd>${esc(row.duration)}</dd></div>
        <div><dt>${isCamp ? 'Drive' : 'Getting there'}</dt><dd>${esc(plainLabel(row.flightSummary))}</dd></div>
        <div><dt>Travel time</dt><dd>${lbl(row.travelTimeStatus.label, TRAVEL_TIME[row.travelTimeStatus.status] || 'neutral')}${row.travelTimeStatus.hours != null ? ` <span class="ui-tiny ui-muted">${esc(row.travelTimeStatus.hours)}h</span>` : ''}</dd></div>
      </dl>
      <div class="ui-price-row">${cost}<span class="ui-note">Budget: ${lbl(row.budgetStatus.label, BUDGET[row.budgetStatus.status] || 'neutral')}</span></div>
      <div class="ui-badges"><span class="ui-lbl neutral" title="Value score: how well price, season and preferences line up (higher is better)">Value ${row.valueScore != null ? esc(row.valueScore) : '—'}</span><span class="ui-lbl neutral" title="${esc(EVIDENCE_TITLE)}">How sure we are: ${esc(confidenceLabel(row.evidenceStatus))}</span>${bookingLbl(row.bookingStatus)}</div>
      <details class="ui-more"><summary>More details</summary><div class="ui-more-body">
        <ul>
          <li><b>Stay:</b> ${esc(plainLabel(row.lodging))}${row.lodgingSource && row.lodgingCheckedAt ? ` <span class="ui-muted">(source: ${esc(row.lodgingSource)}, checked ${esc(row.lodgingCheckedAt.slice(0, 16).replace('T', ' '))} UTC)</span>` : ''}</li>
          ${row.flightPrice?.amount != null ? `<li><b>Flight only:</b> $${esc(row.flightPrice.amount.toLocaleString())} flight only &middot; ${esc(row.flightPrice.label)}</li>` : ''}
          ${row.flightSource && row.flightCheckedAt ? `<li><b>Flight source:</b> ${esc(row.flightSource)}, checked ${esc(row.flightCheckedAt.slice(0, 16).replace('T', ' '))} UTC</li>` : ''}
          ${row.totalCost.amount != null && row.totalCost.label ? `<li><b>Total cost label:</b> ${esc(plainLabel(row.totalCost.label))}</li>` : ''}
          <li><b>Budget:</b> ${esc(plainLabel(row.budgetStatus.label))}</li>
        </ul>
      </div></details>
      <div class="ui-card-foot">
        <a class="ui-btn ui-btn-outline ui-btn-sm" href="${esc(row.detailHref)}">Open details</a>
        ${row.bookingUrl ? `<a class="ui-btn ui-btn-primary ui-btn-sm ui-ext" href="${esc(row.bookingUrl)}" target="_blank" rel="noopener">Book</a>` : ''}
      </div>
    </div>
  </article>`;
}

const SORTABLE_COLUMNS = [
  { key: null, label: 'Rank' }, { key: null, label: 'Destination' }, { key: null, label: 'Status' }, { key: null, label: 'Dates' },
  { key: null, label: 'Duration' }, { key: null, label: 'Flight' }, { key: null, label: 'Lodging/Camping' }, { key: 'cost', label: 'Total Cost' },
  { key: null, label: 'Budget' }, { key: 'travelTime', label: 'Travel Time' }, { key: 'value', label: 'Value' }, { key: null, label: 'How sure we are' },
  { key: null, label: 'Booking' }, { key: null, label: 'Action' },
];

function dealRow(row) {
  const cand = CANDIDATE[row.candidateStatus] || CANDIDATE.UNVERIFIED;
  const costText = row.totalCost.amount != null ? `$${row.totalCost.amount.toLocaleString()}` : 'Not priced yet';
  return `
  <tr>
    <td class="num">${row.rank}</td>
    <td class="dest"><a href="${esc(row.detailHref)}">${esc(row.destination)}</a><span class="mini">${esc(row.tripType.replace(/_/g, ' '))}</span>${row.seasonNote ? `<span class="mini">${esc(row.seasonNote)}</span>` : ''}</td>
    <td>${lbl(row.candidateStatus.replace(/_/g, ' '), cand.cls, cand.title)}</td>
    <td>${esc(row.dates)}</td>
    <td>${esc(row.duration)}</td>
    <td>${esc(plainLabel(row.flightSummary))}${row.flightPrice?.amount != null ? `<span class="mini">$${row.flightPrice.amount.toLocaleString()} flight only &middot; ${row.flightPrice.label}</span>` : ''}${row.flightSource && row.flightCheckedAt ? `<span class="mini">source: ${esc(row.flightSource)} &middot; checked ${esc(row.flightCheckedAt.slice(0, 16).replace('T', ' '))} UTC</span>` : ''}</td>
    <td>${esc(plainLabel(row.lodging))}${row.lodgingSource && row.lodgingCheckedAt ? `<span class="mini">source: ${esc(row.lodgingSource)} &middot; checked ${esc(row.lodgingCheckedAt.slice(0, 16).replace('T', ' '))} UTC</span>` : ''}</td>
    <td class="num">${costText}<span class="mini">${row.totalCost.label !== 'UNVERIFIED' ? esc(plainLabel(row.totalCost.label)) : ''}</span></td>
    <td>${lbl(row.budgetStatus.label, BUDGET[row.budgetStatus.status] || 'neutral')}</td>
    <td>${lbl(row.travelTimeStatus.label, TRAVEL_TIME[row.travelTimeStatus.status] || 'neutral')}${row.travelTimeStatus.hours != null ? `<span class="mini">${row.travelTimeStatus.hours}h</span>` : ''}</td>
    <td class="num">${row.valueScore != null ? row.valueScore : '—'}</td>
    <td>${esc(confidenceLabel(row.evidenceStatus))}</td>
    <td>${bookingLbl(row.bookingStatus)}</td>
    <td>${row.bookingUrl ? `<a class="ui-btn ui-btn-primary ui-btn-sm" href="${esc(row.bookingUrl)}" target="_blank" rel="noopener">Book</a>` : `<a class="ui-btn ui-btn-outline ui-btn-sm" href="${esc(row.detailHref)}">View</a>`}</td>
  </tr>`;
}

function dealTable(rows, { sort, dir, sortHref }) {
  return `<div class="ui-table-wrap"><table class="deal-table">
    <thead><tr>${SORTABLE_COLUMNS.map((c) => {
    if (!c.key) return `<th>${esc(c.label)}</th>`;
    const active = sort === c.key;
    const arrow = active ? (dir === 'asc' ? ' ↑' : ' ↓') : '';
    return `<th><a class="sort-link${active ? ' active' : ''}" href="${sortHref(c.key)}">${esc(c.label)}${arrow}</a></th>`;
  }).join('')}</tr></thead>
    <tbody>${rows.length ? rows.map(dealRow).join('') : `<tr><td colspan="${SORTABLE_COLUMNS.length}" class="empty">No candidates matched this filter/date/preference combination.</td></tr>`}</tbody>
  </table></div>`;
}

function pagination({ page, totalPages, totalRows, pageStart, pageEnd, pageHref }) {
  if (totalRows === 0) return '';
  return `<nav class="ui-pager pagination" aria-label="Pages">
    <span class="page-info">Showing ${pageStart}–${pageEnd} of ${totalRows}</span>
    <div class="page-links">
      ${page > 1 ? `<a class="page-link" href="${pageHref(page - 1)}">← Previous</a>` : '<span class="page-link disabled">← Previous</span>'}
      <span class="page-current">Page ${page} of ${totalPages}</span>
      ${page < totalPages ? `<a class="page-link" href="${pageHref(page + 1)}">Next →</a>` : '<span class="page-link disabled">Next →</span>'}
    </div>
  </nav>`;
}

const SORTS = [['value', 'Best value'], ['cost', 'Total cost'], ['travelTime', 'Travel time']];

function discoverPage(d) {
  const { profile, filter, sort, dir, startDate, selectedPrefs, pageRows, excludedCount, includeExcluded, invalidDateNote, datesAdjustedNote, pager, quickActions, preferenceOptions, href } = d;
  const kept = pageRows.filter((r) => r.candidateStatus !== 'EXCLUDED');
  const excluded = pageRows.filter((r) => r.candidateStatus === 'EXCLUDED');
  const prefSummary = selectedPrefs.length ? selectedPrefs.join(', ') : 'no preferences chosen';
  const sortBar = `<nav class="ui-seg" aria-label="Sort results">${SORTS.map(([key, label]) => {
    const on = sort === key;
    return `<a class="${on ? 'is-on' : ''}" href="${href.sortHref(key)}"${on ? ' aria-current="true"' : ''}>${esc(label)}${on ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}</a>`;
  }).join('')}</nav>`;
  const toggle = excludedCount || includeExcluded
    ? `<a class="ui-btn ui-btn-ghost ui-btn-sm" href="${href.toggleExcludedHref()}">${includeExcluded ? 'hide excluded' : `show ${excludedCount} excluded`}</a>`
    : '';

  const topPick = kept[0];
  const ideasSummary = kept.length
    ? `${pager.totalRows} idea${pager.totalRows === 1 ? '' : 's'} · top pick: ${esc(topPick.destination)}${topPick.totalCost.amount != null ? ` ($${esc(topPick.totalCost.amount.toLocaleString())})` : ''}`
    : 'Nothing matched these dates and preferences';
  const sections = [
    shell.section({
      id: 'refine', iconName: 'filter', title: 'Refine your search', summary: `${esc(startDate || 'Next trip dates')} · ${esc(prefSummary)}`, pill: 'Change', cls: 'ui-search',
      body: `<form class="trip-form" method="get" data-loading>
          <input type="hidden" name="tab" value="discover" />
          <input type="hidden" name="filter" value="${esc(filter)}" />
          <div class="ui-form-row">
            <label class="ui-field w-date">Trip start date <input type="date" name="startDate" value="${esc(startDate)}" placeholder="defaults to next ${esc(profile.flight.outboundDay)}" /><small>Empty means your next ${esc(profile.flight.outboundDay)}.</small></label>
          </div>
          <fieldset class="ui-fieldset">
            <legend>Preferences</legend>
            <div class="ui-chips">
              ${preferenceOptions.map((p) => `<label class="ui-chip chip"><input type="checkbox" name="preferences" value="${esc(p)}" ${selectedPrefs.includes(p) ? 'checked' : ''} />${icon(PREF_ICON[p] || 'star')} ${esc(p)}<span class="tick" aria-hidden="true">✓</span></label>`).join('')}
            </div>
          </fieldset>
          <div class="ui-form-actions">
            <button type="submit" class="ui-btn ui-btn-primary submit-btn">${icon('search')} Refine search</button>
            <span class="ui-loading" role="status"><span class="ui-spinner"></span> Ranking trips…</span>
          </div>
        </form>`,
    }),
    shell.section({
      id: 'ranked', iconName: 'list', title: 'Ranked ideas for you', summary: ideasSummary, pill: `${kept.length} shown`, pillCls: kept.length ? 'ok' : '', open: Boolean(d.resultsOpen),
      body: `${invalidDateNote}
      ${datesAdjustedNote}
      <div class="ui-toolbar">${sortBar}${toggle}</div>
      ${kept.length ? `<div class="ui-grid deal-grid">${kept.map(dealCard).join('')}</div>` : emptyState('No trips matched', 'Try a different start date, fewer preferences or another kind of trip above.', 'compass')}
      ${pagination(pager)}`,
    }),
  ];
  if (excluded.length) {
    sections.push(shell.section({
      id: 'excluded', iconName: 'x', title: 'Excluded candidates', summary: 'They fail a hard limit (budget, travel time or camping qualification); kept so nothing is hidden', pill: `${excluded.length}`, pillCls: 'bad', cls: 'excluded-panel',
      body: `<p class="ui-note">These fail a hard limit (budget, travel time or camping qualification), so they are not ranked. They stay here so nothing is hidden.</p>
        <div class="ui-grid">${excluded.map(dealCard).join('')}</div>`,
    }));
  }
  sections.push(shell.section({
    iconName: 'sort', title: 'Compare in a table', summary: 'All columns side by side, sortable', pill: `${pageRows.length} rows`, cls: 'table-view',
    body: dealTable(pageRows, { sort, dir, sortHref: href.sortHref }),
  }));
  sections.push(shell.section({
    iconName: 'info', title: 'How this list works', summary: 'Where ideas come from, how prices are labeled, what is excluded',
    body: `<p class="sub">You don't need a destination. This board looks across our camping research and our suggested places. It scores each by season, how well it matches you and, for camping, real cost. Flight prices show only when the travel company's live system gives them. Otherwise you'll see "No price yet". Hotels show names and ratings, not prices. Anything over your budget, travel time or must-haves is left out below${excludedCount || includeExcluded ? ` &mdash; <a href="${href.toggleExcludedHref()}">${includeExcluded ? 'hide excluded' : `show ${excludedCount} excluded`}</a>` : ''}.</p>`,
  }));

  return `
  ${hero('discover', { eyebrow: 'Discover', title: 'Find your next trip', lede: 'Pick a kind of trip, then open what you need. Ideas are ranked by season, preferences and real cost where we have it.', size: 'compact' })}
  <div class="ui-page" id="discover-sections">
    <section class="ui-section" aria-labelledby="quick-h">
      <h2 id="quick-h" class="sr-only">What are you looking for?</h2>
      <div class="ui-actions quick-actions">
        ${quickActions.map((a) => {
    const q = QUICK[a.filter];
    return `<a class="ui-action quick-action ${q.cls}${filter === a.filter ? ' is-active active' : ''}" href="${a.href}"${filter === a.filter ? ' aria-current="true"' : ''}><span class="ui-action-icon">${icon(q.icon)}</span><strong>${esc(a.label)}</strong><span class="desc">${esc(q.desc)}</span></a>`;
  }).join('')}
        <a class="ui-action" href="/advisor/trips"><span class="ui-action-icon">${icon('heart')}</span><strong>View Saved Trips</strong><span class="desc">Trips you planned and saved</span></a>
      </div>
    </section>
    ${shell.sectionsBar('#discover-sections', sections.length)}
    ${sections.join('\n')}
  </div>`;
}

/* ================= Camping ================= */

function amenity(label, iconName, status, detail) {
  const cls = status === 'YES' ? 'yes' : status === 'NO' ? 'no' : 'unk';
  const word = status === 'YES' ? 'Yes' : status === 'NO' ? 'No' : 'Not checked yet';
  return `<div class="ui-amen-item ${cls}" title="${esc(label)}: ${esc(word)}${detail ? ` (${esc(detail)})` : ''}">${icon(iconName)}<span>${esc(label)}</span><span class="st">${status === 'YES' ? '✓' : status === 'NO' ? '✗' : '?'} ${esc(word)}</span>${detail ? `<span class="detail">${esc(detail)}</span>` : ''}</div>`;
}

function waterfrontState(status) {
  const qualifying = status === 'DIRECT_WATERFRONT' || status === 'LAKE_VIEW';
  const known = status && status !== 'UNKNOWN';
  return qualifying ? 'YES' : known ? 'NO' : 'UNKNOWN';
}

function renderSource(s) {
  return isUrl(s) ? `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(s)}</a>` : esc(s);
}

const REQ_TEXT = {
  waterfrontStatus: 'Waterfront site (direct waterfront or lake view)',
  drivingHoursFrom55449: 'Drive time from home',
};

function campCard(c, booking, admin = false) {
  const v = VERDICT[c.qualification.verdict] || VERDICT.INSUFFICIENT_EVIDENCE;
  const failed = c.qualification.failedRequirements;
  const unresolved = c.qualification.unresolvedRequirements;
  const flags = failed.concat(unresolved);
  const bath = c.bathhouse || {};
  const wf = waterfrontState(c.waterfrontStatus);
  const band = { QUALIFIED: 'theme-forest', CONDITIONAL_FAILED: 'theme-sunset', INSUFFICIENT_EVIDENCE: 'theme-sand' }[c.qualification.verdict] || 'theme-sand';
  const rate = c.nightlyRate?.amount != null ? `<span class="ui-price">$${esc(c.nightlyRate.amount)}<small>/${esc(c.nightlyRate.unit || 'night')}</small></span>` : '<span class="ui-price"><small>No price yet</small></span>';
  const checks = [
    ['Waterfront', wf, c.waterfrontStatus ? waterfrontLabel(c.waterfrontStatus) : ''], ['Site water hookup', c.waterHookup], ['Site electric hookup', c.electricHookup, c.electricAmperage && c.electricAmperage !== 'UNKNOWN' ? c.electricAmperage : ''],
    ['Bathhouse flush toilets', bath.flushToilets], ['Bathhouse hot/cold water', bath.hotColdWater], ['Bathhouse hot showers', bath.hotShowers],
    ['Drive time known', typeof c.drivingHoursFrom55449 === 'number' ? 'YES' : 'UNKNOWN', typeof c.drivingHoursFrom55449 === 'number' ? `~${c.drivingHoursFrom55449}h` : ''],
  ];
  const checkIcon = (st) => (st === 'YES' ? `<span class="yes">${icon('check')}</span>` : st === 'NO' ? `<span class="no">${icon('x')}</span>` : `<span class="unk">${icon('question')}</span>`);
  const sources = c.verification?.sources || [];
  return `<article class="ui-card camp-card" data-filter-item data-name="${esc(`${c.resolvedName} ${c.location || ''}`)}" data-qualified="${c.qualification.verdict === 'QUALIFIED' ? 'yes' : 'no'}" data-waterfront="${wf === 'YES' ? 'yes' : 'no'}" data-bookable="${booking?.bookingUrl ? 'yes' : 'no'}">
    <div class="ui-band ${band}">${icon('tent')}<span class="ui-band-text">Campground · no verified photo</span></div>
    <div class="ui-card-body">
      <div class="ui-card-top"><h3 class="ui-card-title">${esc(c.resolvedName)}</h3>${lbl(v.text, v.cls, v.title)}</div>
      ${c.ambiguous ? `<p class="ui-note-warn">${icon('alert')} ${esc(c.ambiguityNote)}</p>` : ''}
      <p class="ui-card-sub">${icon('pin')} ${esc(c.location || 'location unknown')} <span>${icon('car')} ${typeof c.drivingHoursFrom55449 === 'number' ? `~${esc(c.drivingHoursFrom55449)}h from 55449` : 'distance unknown'}</span></p>
      <div class="ui-amen" aria-label="Site amenities">
        ${amenity('Waterfront', 'wave', wf, c.waterfrontStatus && c.waterfrontStatus !== 'UNKNOWN' ? waterfrontLabel(c.waterfrontStatus) : '')}
        ${amenity('Water', 'drop', c.waterHookup)}
        ${amenity('Electric', 'bolt', c.electricHookup, c.electricAmperage && c.electricAmperage !== 'UNKNOWN' ? c.electricAmperage : '')}
        ${amenity('Sewer', 'pipe', c.sewerHookup)}
        ${amenity('Showers', 'shower', bath.hotShowers)}
      </div>
      ${flags.length ? `<p class="ui-note-bad flags">${icon('alert')} ${esc(requirementsSentence(flags))}</p>` : ''}
      <div class="ui-price-row">${rate}<span class="ui-lbl neutral" title="${esc(EVIDENCE_TITLE)}">How sure we are: ${esc(confidenceLabel(c.verification?.confidence))}</span><span class="ui-note">Checked ${esc((c.verification?.verifiedAt || '').slice(0, 10) || 'date unknown')}</span></div>
      ${booking ? `<div class="ui-badges">${bookingLbl(booking.bookingStatus)}</div>
      ${booking.priceDisclaimer ? `<p class="ui-note">${esc(priceNote(booking.priceDisclaimer))}</p>` : ''}` : ''}
      ${c.qualification.verdict === 'QUALIFIED' ? `<details class="ui-more ok"><summary>Why it's a good match</summary><div class="ui-more-body"><ul class="ui-checklist">${checks.map(([k, st, det]) => `<li>${checkIcon(st)} <span>${esc(k)}${det ? ` <span class="ui-muted">(${esc(det)})</span>` : ''}</span></li>`).join('')}</ul></div></details>` : ''}
      ${failed.length ? `<details class="ui-more bad"><summary>What's missing <span class="count">${failed.length}</span></summary><div class="ui-more-body"><ul>${failed.map((f) => `<li>${esc(requirementText(f))}</li>`).join('')}</ul></div></details>` : ''}
      ${unresolved.length ? `<details class="ui-more warn"><summary>Not checked yet <span class="count">${unresolved.length}</span></summary><div class="ui-more-body"><ul>${unresolved.map((u) => `<li>${esc(REQ_TEXT[u] || u)}</li>`).join('')}</ul><p class="ui-note">It stays a "Needs a check" until we confirm these.</p></div></details>` : ''}
      <details class="ui-more"><summary>Where this came from (${sources.length})</summary><div class="ui-more-body"><ul>${sources.map((s) => `<li>${renderSource(s)}</li>`).join('')}</ul>${c.verification?.notes && admin ? `<p class="ui-note notes">${esc(c.verification.notes)}</p>` : ''}</div></details>
      <div class="ui-card-foot">
        ${booking?.bookingUrl ? `<a class="ui-btn ui-btn-primary ui-btn-sm ui-ext" href="${esc(booking.bookingUrl)}" target="_blank" rel="noopener">${esc(booking.buttonLabel || 'View')}</a>` : `<span class="ui-no-link">${icon('info')} ${c.noReservationReason ? esc(c.noReservationReason) : 'No validated booking link'}</span>`}
      </div>
    </div>
  </article>`;
}

function campGroup(id, title, sub, cards, emptyText, { iconName = 'tent', pillCls = '', names = [] } = {}) {
  const summary = cards.length
    ? `${cards.length} campground${cards.length === 1 ? '' : 's'}${names.length ? ` · ${esc(names.slice(0, 2).join(', '))}${names.length > 2 ? ` and ${names.length - 2} more` : ''}` : ''}`
    : esc(emptyText);
  return shell.section({
    id, iconName, title, summary, pill: String(cards.length), pillCls: cards.length ? pillCls : '', attrs: 'data-filter-group',
    body: `<p class="ui-note">${sub}</p>
    ${cards.length ? `<div class="ui-grid">${cards.join('')}</div>` : ''}
    <div data-filter-empty ${cards.length ? 'hidden' : ''}>${emptyState('Nothing here', emptyText, 'tent')}</div>`,
  });
}

function campingPage({ favorites, discoveries, qualified, ranked, rest, bookingById, admin = false }) {
  const card = (c) => campCard(c, bookingById[c.id], admin);
  return `
  ${hero('camping', { eyebrow: 'Camping', title: 'Waterfront camping near home', lede: 'Campgrounds checked site by site against your saved camping style (from your Profile): waterfront, water, electric and hot showers. Nothing is called a match without evidence.', size: 'compact' })}
  <div class="ui-page" id="camp-list">
    <p class="sub ui-muted">${favorites.length} researched favorites &middot; ${discoveries.length} similar discoveries &middot; ${qualified.length} meet your saved camping style</p>
    <div class="ui-tiles">
      <div class="ui-tile"><span class="v">${favorites.length}</span><span class="k">Researched favorites</span></div>
      <div class="ui-tile ok"><span class="v">${qualified.length}</span><span class="k">Meet your saved camping style</span></div>
      <div class="ui-tile"><span class="v">${discoveries.length}</span><span class="k">Similar discoveries</span></div>
    </div>
    ${shell.sectionsBar('#camp-list', 4)}
    ${shell.section({
    id: 'camp-filter', iconName: 'filter', title: 'Filter campgrounds', summary: 'Search by name or place; show only good matches, waterfront or bookable', attrs: 'data-filter-section hidden',
    body: `<div data-filter-panel="#camp-list" hidden>
        <div class="ui-form-row">
          <label class="ui-field grow">Search by name or place <input type="search" data-filter="text" placeholder="e.g. Shell Lake, Wisconsin" /></label>
        </div>
        <fieldset class="ui-fieldset"><legend>Show only</legend>
          <div class="ui-chips">
            <label class="ui-chip"><input type="checkbox" data-filter="qualified" />${icon('check')} Good match</label>
            <label class="ui-chip"><input type="checkbox" data-filter="waterfront" />${icon('wave')} Waterfront</label>
            <label class="ui-chip"><input type="checkbox" data-filter="bookable" />${icon('external')} Has a booking link</label>
          </div>
        </fieldset>
        <div class="ui-form-actions"><button type="button" class="ui-btn ui-btn-ghost ui-btn-sm" data-filter-reset>Clear filters</button><span class="ui-note" data-filter-count role="status"></span></div>
      </div>`,
  })}
    ${campGroup('ranked', 'Best matches', 'These have every must-have, ranked by value.', ranked.map(card), 'None of these have every must-have yet.', { iconName: 'star', pillCls: 'ok', names: ranked.map((c) => c.resolvedName) })}
    ${campGroup('favorites', 'Rest of favorite list', 'Your saved favorites that are not a full match yet. Each card says what is missing.', rest.map(card), 'No other favorites.', { iconName: 'heart', pillCls: 'warn', names: rest.map((c) => c.resolvedName) })}
    ${campGroup('discoveries', 'Similar discoveries', 'Campgrounds found that are similar to your favorites.', discoveries.map(card), 'No similar discoveries yet.', { iconName: 'search', names: discoveries.map((c) => c.resolvedName) })}
  </div>`;
}

/* ================= Getaways ================= */

const STAY = {
  [STAY_TYPE.RV_RENTAL]: { label: 'RV Rental', icon: 'rv', desc: 'Rent an RV or camper van' },
  [STAY_TYPE.CAMPSITE]: { label: 'Campsite', icon: 'tent', desc: 'Tent and RV sites' },
  [STAY_TYPE.VACATION_RENTAL]: { label: 'Cabin / Vacation Rental', icon: 'cabin', desc: 'Cabins, lake homes, cottages' },
  [STAY_TYPE.FARM_STAY]: { label: 'Farm Stay', icon: 'leaf', desc: 'Farms, homesteads, agritourism' },
};

const COMBO = {
  [COMBO_STATUS.CONFIRMED]: { cls: 'ok-solid', label: 'Confirmed' },
  [COMBO_STATUS.PARTIALLY_CONFIRMED]: { cls: 'info', label: 'Partially confirmed' },
  [COMBO_STATUS.MANUAL_COORDINATION]: { cls: 'neutral', label: 'Requires manual coordination' },
};

const API_TIER_TEXT = {
  NONE: 'No live availability: search link only',
  AFFILIATE_ONLY: 'No live availability: search link only (affiliate feed exists, not connected)',
  PARTNER_GATED: 'Live search needs partner approval: search link for now',
};

function getawayCard(c) {
  const st = STAY[c.stayType] || { label: c.stayType, icon: 'cabin' };
  return `<article class="ui-card getaway-card">
    <div class="ui-band theme-lake">${icon(st.icon)}<span class="ui-band-text">${esc(st.label)}</span></div>
    <div class="ui-card-body">
      <div class="ui-card-top"><h3 class="ui-card-title">${esc(c.sourceName)}</h3>${bookingLbl(c.bookingStatus)}</div>
      <p class="ui-card-sub">${esc(st.label)}${c.name ? ` &middot; ${esc(c.name)}` : ''}</p>
      ${c.description ? `<p>${esc(c.description)}</p>` : ''}
      <p class="ui-note">${icon('info')} ${esc(c.bookingStatusReason || '')}</p>
      <div class="ui-card-foot">
        ${c.deepLink ? `<a class="ui-btn ui-btn-outline ui-btn-sm ui-ext" href="${esc(c.deepLink)}" target="_blank" rel="noopener">${c.linkType === 'OFFICIAL_BOOKING' ? 'View on Recreation.gov' : `Search on ${esc(c.sourceName)}`}</a>` : `<span class="ui-no-link">${icon('info')} No link available</span>`}
      </div>
    </div>
  </article>`;
}

function getawaysPage({ startDate, endDate, locationQuery, maxDriveHours, selectedStayTypes, hasSearched, candidates, comboStatus }) {
  const combo = comboStatus ? (COMBO[comboStatus] || COMBO[COMBO_STATUS.MANUAL_COORDINATION]) : null;
  const directory = GETAWAY_STAY_SOURCES.map((s) => `<article class="ui-card provider-card">
      <div class="ui-card-body">
        <div class="ui-card-top"><h3 class="ui-card-title">${esc(s.name)}</h3>${lbl('For planning only', 'neutral', BOOKING.RESEARCH_ONLY.title)}</div>
        <p class="ui-card-sub">${s.stayTypes.map((t) => `${icon(STAY[t].icon)} ${esc(STAY[t].label)}`).join(' &nbsp; ')}</p>
        <p class="ui-note">${esc(API_TIER_TEXT[s.apiTier] || API_TIER_TEXT.NONE)} · ${esc(s.domain)}</p>
      </div>
    </article>`).join('');
  const searchSummary = hasSearched
    ? `${esc(startDate || 'any date')}${endDate ? ` to ${esc(endDate)}` : ''}${locationQuery ? ` · ${esc(locationQuery)}` : ''}${maxDriveHours != null ? ` · up to ${esc(maxDriveHours)}h drive` : ''}`
    : 'Pick dates to start; place, drive time and stay types are optional';
  const sections = [
    shell.section({
      id: 'ga-search', iconName: 'search', title: 'Search getaways', summary: searchSummary, pill: hasSearched ? 'Change' : 'Start here', pillCls: hasSearched ? '' : 'info',
      body: `<form class="trip-form" method="get" data-loading>
          <input type="hidden" name="tab" value="getaways" />
          <div class="ui-form-row">
            <label class="ui-field w-date">${icon('calendar')} Start date <input type="date" name="startDate" value="${esc(startDate)}" /></label>
            <label class="ui-field w-date">${icon('calendar')} End date <input type="date" name="endDate" value="${esc(endDate)}" /></label>
            <label class="ui-field grow">${icon('pin')} Location <input type="text" name="locationQuery" value="${esc(locationQuery)}" placeholder="e.g. Minnesota, Hayward WI" /></label>
            <label class="ui-field w-num">${icon('car')} Max drive (hours) <input type="number" name="maxDriveHours" value="${maxDriveHours != null ? esc(maxDriveHours) : ''}" min="1" step="0.5" /></label>
          </div>
          <fieldset class="ui-fieldset">
            <legend>Stay types (all if none checked)</legend>
            <div class="ui-staytypes">
              ${Object.values(STAY_TYPE).map((t) => `<label class="ui-staytype chip"><input type="checkbox" name="stayTypes" value="${esc(t)}" ${selectedStayTypes.includes(t) ? 'checked' : ''} /><span class="st-icon">${icon(STAY[t].icon)}</span><strong>${esc(STAY[t].label)}</strong><span class="desc">${esc(STAY[t].desc)}</span></label>`).join('')}
            </div>
          </fieldset>
          <div class="ui-form-actions">
            <button type="submit" class="ui-btn ui-btn-primary submit-btn">${icon('search')} Find getaways</button>
            <span class="ui-loading" role="status"><span class="ui-spinner"></span> Searching…</span>
          </div>
        </form>
        <p class="sub ui-note" style="margin-top:12px">Every candidate is an honest search link unless Recreation.gov is sourcing it directly (shown as CHECK AVAILABILITY, never confirmed booked). See TECH_DECISION.md's "Flexible Getaway Finder" entry for the full provider research behind this.</p>`,
    }),
    shell.section({
      id: 'ga-results', iconName: 'list', title: hasSearched ? 'Places to look' : 'Results', summary: hasSearched ? `${candidates.length} result${candidates.length === 1 ? '' : 's'}${locationQuery ? ` near ${esc(locationQuery)}` : ''}${combo ? ` · RV + campsite combo: ${esc(combo.label)}` : ''}` : 'Search to see results', pill: hasSearched ? String(candidates.length) : '', pillCls: candidates.length ? 'ok' : '', open: hasSearched,
      body: `${combo ? `<p class="sub">RV + campsite combo: ${lbl(combo.label, combo.cls)}</p>` : ''}
      ${!hasSearched
    ? emptyState('Enter a start date above to search.', 'Add an end date, a place and a drive limit to narrow it down.', 'calendar')
    : candidates.length === 0
      ? emptyState('No candidates matched this search.', 'Try a wider drive time or another stay type.', 'search')
      : `<div class="ui-grid">${candidates.map(getawayCard).join('')}</div>`}`,
    }),
    shell.section({
      id: 'ga-providers', iconName: 'globe', title: 'Provider directory', summary: 'Who we search and what they offer (research only, no live availability)', pill: String(GETAWAY_STAY_SOURCES.length),
      body: `<p class="ui-note">None of these sites gives the app live availability, so they are research only: the app builds a search link and you check dates and prices on the site.</p>
        <div class="ui-grid" style="margin-top:12px">${directory}</div>`,
    }),
  ];
  return `
  ${hero('getaways', { eyebrow: 'Getaways', title: 'Cabins, lakes and short drives', lede: 'Driving-distance getaways across RV rentals, campsites, cabins and farm stays. Just pick dates; no destination needed.', size: 'compact' })}
  <div class="ui-page" id="ga-sections">
    ${shell.sectionsBar('#ga-sections', sections.length)}
    ${sections.join('\n')}
  </div>`;
}

/* ================= Destination pages ================= */

const INTRO = {
  colorado: 'Rocky Mountain road trips, scenic drives and hiking.',
  niagara: 'Waterfalls, lakes and waterfront towns on the Great Lakes.',
  mexico: 'Cancún, the Riviera Maya and Puerto Vallarta: beaches and all-inclusive resorts.',
  socal: 'The San Diego coastline and the Palm Springs desert.',
  florida: 'Beaches, Miami, Orlando and the Gulf Coast.',
  southwest: 'Desert scenery, Phoenix, Scottsdale and Las Vegas.',
};

function fitLevel(score) {
  if (score >= 75) return { text: 'Great time to go', cls: 'ok' };
  if (score >= 50) return { text: 'Good time to go', cls: 'info' };
  if (score >= 30) return { text: 'Shoulder season', cls: 'warn' };
  return { text: 'Off season', cls: 'bad' };
}

/**
 * Winter in the Colorado mountains is snow season, not an "off" or "shoulder" season. The frozen
 * season model scores warm places for a Minnesota winter, so for Colorado from December to March
 * the page shows plain winter wording instead of that score (owner report 2026-12-07).
 */
function winterMountainFit(categoryId, startDate) {
  const m = Number(String(startDate || '').slice(5, 7));
  return categoryId === 'colorado' && [12, 1, 2, 3].includes(m);
}

const SNOW_SEASON = { text: 'Ski and snow season', cls: 'info' };

function destinationCard(d, prefTags, categoryId, startDate = '') {
  const snow = winterMountainFit(categoryId, startDate);
  const fit = snow ? SNOW_SEASON : fitLevel(d.seasonalFitScore);
  const matched = d.tags.filter((t) => prefTags.includes(t));
  return `<article class="ui-card dest-card">
    ${shell.mediaFigure(photos.destinationPhoto(d.id, categoryId), { theme: photos.themeFor(categoryId), iconName: photos.iconFor(categoryId), fallbackText: d.name })}
    <div class="ui-card-body">
      <div class="ui-card-top"><h3 class="ui-card-title">${esc(d.name)}</h3>${snow ? '' : `<span class="ui-lbl ocean score" title="Best time to go: score from 0 to 100 for your dates">${d.seasonalFitScore}</span>`}</div>
      <p class="ui-card-sub">${icon('pin')} ${esc(d.region)}</p>
      ${snow ? '' : `<div class="ui-meter" aria-label="Best time to go: ${d.seasonalFitScore} of 100"><span style="width:${Math.max(0, Math.min(100, Number(d.seasonalFitScore) || 0))}%"></span></div>`}
      <div class="ui-badges">${lbl(fit.text, fit.cls, 'Seasonal priority for your dates')}${prefTags.length ? (matched.length ? lbl(`Matches ${matched.length} of your preferences`, 'ok', matched.join(', ')) : lbl('No preference match', 'neutral', 'None of the preferences chosen on Discover match this place')) : ''}</div>
      <p>${esc(snow ? 'Winter in the mountains: skiing, snowshoeing, hot springs and snowy scenery. Some high roads close in winter (Trail Ridge Road is closed to through travel), so check what is open. Ask the Advisor for a mountain trip to see real towns.' : d.seasonalFitScore >= 70 ? 'A good season for your dates.' : d.seasonalFitScore >= 40 ? 'A fair season for your dates.' : 'Not a strong season for your dates: check the weather and what is open.')}</p>
      <div class="ui-chips ui-tags">${d.tags.map((t) => `<span class="ui-lbl ${matched.includes(t) ? 'ok' : 'neutral'}">${esc(titleCase(String(t).replace(/-/g, '_')))}</span>`).join('')}</div>
      ${d.hurricaneRiskNote ? `<p class="ui-notice warn">${icon('alert')}<span>${esc(d.hurricaneRiskNote)}</span></p>` : ''}
      <details class="ui-more"><summary>About this idea</summary><div class="ui-more-body"><p class="disclaimer">Suggested place. We haven't checked it in detail. You can't book it here.</p>${d.airportCode ? `<p>Nearest major airport: <b>${esc(d.airportCode)}</b></p>` : ''}</div></details>
    </div>
  </article>`;
}

function bestPhoto(option) {
  const imgs = photos.optionPhotos(option);
  return imgs.find((i) => i.match === 'EXACT_SUBJECT') || imgs.find((i) => i.match === 'DESTINATION') || null;
}

function advisorOptionCard(o, researchedAt) {
  const prices = o.accommodationOptions.map((a) => a.price).filter((p) => p && p.amount != null);
  const lowest = prices.length ? prices.reduce((a, b) => (b.amount < a.amount ? b : a)) : null;
  const status = lowest ? lowest.status : 'UNVERIFIED';
  const isCruise = o.type === 'cruise';
  const length = isCruise ? `${o.nights} nights · sailings ${o.sailings.join(', ')}` : `${o.defaultNights} nights planned`;
  const theme = isCruise ? 'theme-sea' : 'theme-beach';
  const basis = lowest ? String(lowest.basis).replace(/_/g, ' ') : '';
  return `<article class="ui-card option-card">
    ${shell.mediaFigure(bestPhoto(o), { theme, iconName: isCruise ? 'ship' : 'umbrella', fallbackText: isCruise ? 'No verified photo of this ship yet' : 'No verified photo of this property yet' })}
    <div class="ui-card-body">
      <div class="ui-card-top"><h3 class="ui-card-title">${esc(o.name)}</h3>${priceLbl(status)}</div>
      <p class="ui-card-sub loc">${icon(isCruise ? 'ship' : 'bed')} ${esc(o.operator || '')} &middot; ${esc(length)}</p>
      ${isCruise ? `<dl class="ui-facts">
        <div><dt>Cruise line</dt><dd>${esc(o.operator || '—')}</dd></div>
        <div><dt>Departs from</dt><dd>${esc(o.departurePort ? (PORT_NAME[o.departurePort] || titleCase(o.departurePort)) : '—')}</dd></div>
        <div><dt>Nights</dt><dd>${esc(o.nights)}</dd></div>
        <div><dt>Sailing dates</dt><dd>${esc((o.sailings || []).join(', ') || '—')}</dd></div>
      </dl>
      ${(o.portsOfCall || []).length ? `<p class="ui-note">${icon('pin')} Ports: ${esc(o.portsOfCall.map((p) => `Day ${p.day} ${p.label}`).join(' · '))}</p>` : ''}` : ''}
      <div class="ui-price-row req-price">${lowest ? `<span class="ui-price">from $${esc(lowest.amount)} <small>${esc(basis)}</small></span>` : '<span class="ui-price"><small>No researched price</small></span>'}${lowest?.basis === 'per_person' ? '<span class="ui-note">Per person. Multiply by your travelers.</span>' : ''}</div>
      ${lowest?.note ? `<p class="ui-note disclaimer">${esc(lowest.note)}</p>` : ''}
      <ul class="req-why">${(o.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
      ${(o.excluded || []).length ? `<p class="ui-note-warn">${icon('alert')} Not included: ${esc(o.excluded.join(', '))}</p>` : ''}
      <details class="ui-more warn"><summary>Limitations <span class="count">${(o.limitations || []).length}</span></summary><div class="ui-more-body"><ul class="req-limits">${(o.limitations || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div></details>
      <details class="ui-more"><summary>Fare evidence and sources</summary><div class="ui-more-body">
        <ul>${o.accommodationOptions.map((a) => `<li>${esc(a.label)}: ${a.price?.amount != null ? `${money(a.price.amount)} ${esc(String(a.price.basis || '').replace(/_/g, ' '))}` : 'no price'} ${priceLbl(a.price?.status)}${a.price?.provider ? ` <span class="ui-muted">· ${esc(a.price.provider)}</span>` : ''}</li>`).join('')}</ul>
        ${(o.feeObservations || []).map((f) => `<p class="ui-note">${esc(f.label)}: ${money(f.amount)} ${esc(String(f.basis).replace(/_/g, ' '))} ${priceLbl(f.status)} ${esc(f.note || '')}</p>`).join('')}
        ${o.sailingSource?.note ? `<p class="ui-note">Departure dates: ${esc(o.sailingSource.note)}</p>` : ''}
        ${o.portsSource?.note ? `<p class="ui-note">Ports: ${esc(o.portsSource.note)}</p>` : ''}
      </div></details>
      <div class="ui-links req-links">${(o.bookingLinks || []).map((b) => (isUrl(b.url) ? `<a class="ui-link-out" href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.label)}</a>` : '')).join('')}${lowest?.sourceUrl && isUrl(lowest.sourceUrl) ? `<a class="ui-link-out" href="${esc(lowest.sourceUrl)}" target="_blank" rel="noopener">Price source</a>` : ''}</div>
      <p class="ui-note mini">Checked ${esc(lowest?.observedAt || researchedAt)}. Want the full price with flights and fees? Plan it on the home page.</p>
    </div>
  </article>`;
}

function advisorOptionsSection(options, researchedAt, { title = 'Researched by the Advisor', id = 'researched', iconName = 'sparkle' } = {}) {
  if (!options.length) return '';
  const names = options.map((o) => o.name);
  return shell.section({
    id, iconName, title, summary: `${options.length} option${options.length === 1 ? '' : 's'} with labeled prices · ${esc(names.slice(0, 2).join(', '))}${names.length > 2 ? ` and ${names.length - 2} more` : ''}`, pill: String(options.length), pillCls: 'info',
    body: `<p class="sub ui-muted">The same researched options the Advisor uses, with each price labeled. <a href="/">Describe your trip on the home page</a> to get the complete cost for your group and dates.</p>
    <div class="ui-grid two">${options.map((o) => advisorOptionCard(o, researchedAt)).join('')}</div>`,
  });
}

function planCta(label) {
  return `<div class="ui-panel ui-cta">
    <div><h2>Plan or compare a complete ${esc(label)} trip</h2><p class="ui-muted">Tell the Advisor who is going, when and your budget. It compares options side by side with the full cost and labeled prices.</p></div>
    <a class="ui-btn ui-btn-primary" href="/?q=${encodeURIComponent(`Plan a ${label} trip for two adults`)}">${icon('sparkle')} Plan with the Advisor</a>
  </div>`;
}

/**
 * With a request on the page, the old "Plan with the Advisor" button sent people to the home page
 * with a generic sentence, which came straight back here (owner report 2026-12-07: it looked
 * greyed out and did nothing useful). It now goes back to the matching sailings, or to the
 * Advisor with the customer's own words to change them.
 */
function requestCta(request) {
  return `<div class="ui-panel ui-cta">
    <div><h2>Your cruise plan</h2><p class="ui-muted">Your matching sailings, budget tables and tips are at the top of this page. Change your words to try another month, length or budget.</p></div>
    <div class="ui-links"><a class="ui-btn ui-btn-primary" href="#cr-trip">${icon('ship')} See my matching sailings</a><a class="ui-btn ui-btn-outline" href="/?q=${encodeURIComponent(request)}">Change the request</a></div>
  </div>`;
}

function destinationPage({ tabId, label, items, startDate, selectedPrefs, advisorOptions, researchedAt, discoverHref }) {
  const prefTags = normalizePreferenceTags(selectedPrefs);
  const sorted = [...items].sort((a, b) => b.seasonalFitScore - a.seasonalFitScore);
  const best = sorted[0];
  const sections = [
    shell.section({
      id: 'ideas', iconName: 'compass', title: `Places in ${label}`, summary: sorted.length ? `${sorted.length} idea${sorted.length === 1 ? '' : 's'} · best season fit: ${esc(best.name)} (${esc((winterMountainFit(tabId, startDate) ? SNOW_SEASON : fitLevel(best.seasonalFitScore)).text.toLowerCase())})` : 'No catalog entries yet', pill: String(sorted.length), pillCls: sorted.length ? 'ok' : '',
      body: `<p class="ui-note">Best season fit first. Destination photos show the area, not a specific hotel or resort.</p>
      ${sorted.length ? `<div class="ui-grid">${sorted.map((d) => destinationCard(d, prefTags, tabId, startDate)).join('')}</div>` : emptyState('No catalog entries for this category yet.', '', 'compass')}`,
    }),
  ];
  const researched = advisorOptionsSection(advisorOptions, researchedAt);
  if (researched) sections.push(researched);
  return `
  ${hero(tabId, { eyebrow: 'Destination', title: label, lede: `${esc(INTRO[tabId] || '')}`, size: 'compact', actions: `<a class="ui-btn ui-btn-primary" href="#ideas">See the ideas</a><a class="ui-btn ui-btn-light" href="/?q=${encodeURIComponent(`Plan a ${label} trip for two adults`)}">Plan with the Advisor</a>` })}
  <div class="ui-page" id="dest-sections">
    <div class="ui-notice">${icon('calendar')}<p class="sub">Best time to go is worked out for ${esc(startDate)} &mdash; change the date on the <a href="${esc(discoverHref)}">Discover tab</a> to see how it shifts.${selectedPrefs.length ? ` Your preferences: ${esc(selectedPrefs.join(', '))}.` : ''}</p></div>
    ${shell.sectionsBar('#dest-sections', sections.length)}
    ${sections.join('\n')}
    ${planCta(label)}
  </div>`;
}

function cruisePage({ options, researchedAt, request = '' }) {
  const sections = [
    shell.section({
      id: 'cruise-prices', iconName: 'info', title: 'How to read cruise prices', summary: 'What "Listed price", "Live price" and "No price yet" mean; what fares usually leave out',
      body: `<ul class="ui-checklist"><li>${lbl('ADVERTISED', 'info', PRICE_TITLE.ADVERTISED)} ${esc(PRICE_TITLE.ADVERTISED)}</li><li>${lbl('VERIFIED', 'ok', PRICE_TITLE.VERIFIED)} ${esc(PRICE_TITLE.VERIFIED)}</li><li>${lbl('UNVERIFIED', 'neutral', PRICE_TITLE.UNVERIFIED)} ${esc(PRICE_TITLE.UNVERIFIED)}</li></ul><p>Fares usually leave out flights, tips, drinks and excursions.</p>`,
    }),
  ];
  if (options.length) sections.push(advisorOptionsSection(options, researchedAt, { iconName: 'ship' }));
  return `
  ${hero('cruise', { eyebrow: 'Cruise', title: 'Find the right cruise', lede: 'Researched sailings with the line, ship, nights, ports and every fare clearly labeled.', size: 'compact' })}
  <div class="ui-page" id="cruise-sections">
    ${shell.sectionsBar('#cruise-sections', sections.length)}
    ${sections.join('\n')}
    ${options.length || request ? '' : emptyState('No cruise line data has been researched yet', 'Nothing here fabricates itineraries or pricing without a real source.', 'ship')}
    ${request ? requestCta(request) : planCta('cruise')}
  </div>`;
}

/* ================= Profile ================= */

function field(label, name, value, { type = 'text', step, hint, min } = {}) {
  return `<label class="ui-field field"><span>${esc(label)}</span><input type="${type}" name="${esc(name)}" value="${esc(value)}" ${step ? `step="${step}"` : ''} ${min != null ? `min="${min}"` : ''} ${type === 'number' ? 'inputmode="decimal"' : ''} />${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
}

function boolField(label, name, value, hint) {
  return `<label class="ui-field field"><span>${esc(label)}</span><select name="${esc(name)}"><option value="true" ${value ? 'selected' : ''}>ON</option><option value="false" ${!value ? 'selected' : ''}>OFF</option></select>${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
}

function profileSection(id, iconName, title, explain, summary, fields) {
  return shell.section({
    id, iconName, title, summary: summary ? `Now: ${summary}` : esc(explain), cls: 'profile-section',
    body: `<p class="ui-muted profile-explain">${esc(explain)}</p>
    <div class="profile-grid">${fields}</div>`,
  });
}

function profileForm(profile, saved) {
  const b = profile.budget;
  const tt = profile.travelTime;
  const tl = profile.tripLength;
  const f = profile.flight;
  return `
  ${saved ? `<div class="ui-notice ok" role="status">${icon('check')}<p class="saved-note"><b>Profile saved.</b> Your changes are used for every new search.</p></div>` : ''}
  <form class="profile-form" method="post" action="/profile" id="profile-sections">
    ${shell.sectionsBar('#profile-sections', 7)}
    ${profileSection('basics', 'users', 'Basics', 'Who is traveling and where you start from.', `${esc(profile.travelers)} travelers · home ${esc(profile.homeZip)} · ${esc(profile.airport)} · ${esc(profile.roomCount)} room(s)`,
    `${field('Travelers', 'travelers', profile.travelers, { type: 'number', min: 1 })}
      ${field('Home ZIP', 'homeZip', profile.homeZip)}
      ${field('Primary airport', 'airport', profile.airport, { hint: 'Three-letter code, e.g. MSP' })}
      ${field('Room count', 'roomCount', profile.roomCount, { type: 'number', min: 1 })}
      ${field('Preferred bed', 'preferredBed', profile.preferredBed)}
      ${field('Rental car', 'rentalCar', profile.rentalCar)}
      ${field('Food budget / person / day ($, estimated)', 'foodBudgetPerPersonPerDay', profile.foodBudgetPerPersonPerDay, { type: 'number', min: 0 })}`)}
    ${profileSection('budget', 'dollar', 'Budget', 'Total trip budget for the group. A stretch lets slightly pricier trips still show.', `Preferred Budget [ $${esc(b.preferred.min)} — $${esc(b.preferred.max)} ] · Allow Stretch [ ${b.stretch.enabled ? 'ON' : 'OFF'} ] · Stretch Max [ $${esc(b.stretch.max)} ] · Absolute Max [ $${esc(b.absoluteMax)} ]`,
    `${field('Preferred min ($)', 'budget.preferred.min', b.preferred.min, { type: 'number', min: 0 })}
      ${field('Preferred max ($)', 'budget.preferred.max', b.preferred.max, { type: 'number', min: 0 })}
      ${boolField('Allow stretch', 'budget.stretch.enabled', b.stretch.enabled, 'ON shows trips up to the stretch maximum')}
      ${field('Stretch max ($)', 'budget.stretch.max', b.stretch.max, { type: 'number', min: 0 })}
      ${field('Absolute max ($)', 'budget.absoluteMax', b.absoluteMax, { type: 'number', min: 0, hint: 'Never shown above this' })}`)}
    ${profileSection('travel-time', 'clock', 'Travel time', 'How long you are willing to travel each way, in hours.', `Preferred [ ${esc(tt.preferred)}h ] · Allow Stretch [ ${tt.stretch.enabled ? 'ON' : 'OFF'} ] · Stretch [ ${esc(tt.stretch.max)}h ] · Absolute Max [ ${esc(tt.absoluteMax)}h ]`,
    `${field('Preferred (hours)', 'travelTime.preferred', tt.preferred, { type: 'number', step: '0.5', min: 0 })}
      ${boolField('Allow stretch', 'travelTime.stretch.enabled', tt.stretch.enabled)}
      ${field('Stretch max (hours)', 'travelTime.stretch.max', tt.stretch.max, { type: 'number', step: '0.5', min: 0 })}
      ${field('Absolute max (hours)', 'travelTime.absoluteMax', tt.absoluteMax, { type: 'number', step: '0.5', min: 0 })}`)}
    ${profileSection('trip-length', 'calendar', 'Trip length', 'How many nights you like to be away.', `${esc(tl.preferred)} nights preferred · ${esc(tl.stretch.min)} to ${esc(tl.stretch.max)} with a stretch · ${esc(tl.max)} at most`,
    `${field('Preferred nights', 'tripLength.preferred', tl.preferred, { type: 'number', min: 1 })}
      ${field('Stretch min nights', 'tripLength.stretch.min', tl.stretch.min, { type: 'number', min: 1 })}
      ${field('Stretch max nights', 'tripLength.stretch.max', tl.stretch.max, { type: 'number', min: 1 })}
      ${field('Max nights', 'tripLength.max', tl.max, { type: 'number', min: 1 })}`)}
    ${profileSection('flight', 'plane', 'Flight schedule', 'The flight pattern we look for when a trip needs flights.', `${esc(f.preferredType)} · up to ${esc(f.maxConnections)} connection(s) · out ${esc(f.outboundDay)} after ${esc(f.outboundDepartAfter)} · back ${esc(f.returnDay)} by ${esc(f.returnArrivalTarget)}`,
    `${field('Preferred flight type', 'flight.preferredType', f.preferredType)}
      ${field('Max connections (when materially better)', 'flight.maxConnections', f.maxConnections, { type: 'number', min: 0 })}
      ${field('Outbound day', 'flight.outboundDay', f.outboundDay)}
      ${field('Outbound departs after', 'flight.outboundDepartAfter', f.outboundDepartAfter)}
      ${field('Return day', 'flight.returnDay', f.returnDay)}
      ${field('Return arrival target', 'flight.returnArrivalTarget', f.returnArrivalTarget)}`)}
    ${profileSection('vehicle', 'fuel', 'Vehicle & fuel', 'Used only for ESTIMATED camping drive costs.', `${esc(profile.vehicle.mpg)} MPG · $${esc(profile.vehicle.fuelPricePerGallon)} per gallon`,
    `${field('Vehicle MPG', 'vehicle.mpg', profile.vehicle.mpg, { type: 'number', min: 1 })}
      ${field('Fuel price ($/gal)', 'vehicle.fuelPricePerGallon', profile.vehicle.fuelPricePerGallon, { type: 'number', step: '0.01', min: 0 })}`)}
    <div class="ui-panel profile-actions">
      <button type="submit" class="ui-btn ui-btn-primary submit-btn">${icon('check')} Save changes</button>
      <a class="ui-btn ui-btn-ghost" href="/?tab=profile">Cancel</a>
      <span class="ui-note">Cancel throws away unsaved edits and shows your saved profile.</span>
    </div>
    ${shell.section({
    id: 'camping-style', iconName: 'tent', title: 'Camping style profile', summary: `Learned from your examples · ${Object.keys(profile.campingPreferences).length} preferences`, cls: 'camping-prefs',
    body: `<ul>
      ${Object.entries(profile.campingPreferences).map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join('')}
    </ul>
    <p class="ui-note disclaimer">A dedicated UI for editing these individually is planned for a later phase; for now, PUT partial updates to /api/profile (e.g. {"campingPreferences":{"riverfront":"strongly_preferred"}}).</p>`,
  })}
  </form>`;
}

function profilePage({ profile, saved, state }) {
  let body;
  if (state === 'off') body = `<div class="ui-notice bad">${icon('lock')}<p class="flags">Profile editing is turned off because no admin password is set on the server (ADMIN_PASSWORD).</p></div>`;
  else body = profileForm(profile, saved);
  return `
  ${hero('profile', { eyebrow: 'Profile', title: 'Your travel profile', lede: 'These settings shape every search: who travels, budget, travel time, trip length, flights and driving costs.', size: 'compact' })}
  <div class="ui-page profile-page">${body}</div>`;
}

/* ================= page styles (only what the shared stylesheet does not cover) ================= */

const PAGE_CSS = `
  .ui-meter { height: 8px; border-radius: 999px; background: var(--sand); overflow: hidden; }
  .ui-meter span { display: block; height: 100%; background: linear-gradient(90deg, var(--ocean-3), var(--ocean)); }
  .ui-tags { gap: 5px; }
  .ui-cta { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; background: linear-gradient(135deg, #fff, #FBF3EA); border-left: 5px solid var(--coral); }
  .ui-cta h2 { margin: 0 0 4px; font-size: 1.5rem; }
  .ui-cta p { margin: 0; }
  .ui-staytypes { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
  .ui-staytype { position: relative; display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; align-items: center; padding: 14px; border-radius: 16px; border: 2px solid var(--sand); background: #fff; cursor: pointer; min-height: 72px; }
  .ui-staytype input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .ui-staytype .st-icon { grid-row: span 2; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--sand-2); color: var(--ocean); }
  .ui-staytype .st-icon .ic { width: 24px; height: 24px; }
  .ui-staytype strong { font-size: .95rem; }
  .ui-staytype .desc { font-size: .8rem; color: var(--muted); }
  .ui-staytype:hover { border-color: var(--ocean-3); }
  .ui-staytype:has(input:checked) { border-color: var(--ocean); background: #EEF4F5; }
  .ui-staytype:has(input:checked) .st-icon { background: var(--ocean); color: #fff; }
  .ui-staytype:has(input:focus-visible) { outline: 3px solid #E9A23B; outline-offset: 2px; }
  .table-view .ui-table-wrap { box-shadow: none; border: 1px solid var(--sand); }
  .deal-table { white-space: nowrap; }
  .deal-table .dest { white-space: normal; min-width: 170px; }
  .deal-table .dest a { font-weight: 700; color: var(--ink); }
  .deal-table .empty { color: var(--muted); }
  .sub { margin: 0 0 6px; }
  .profile-page .ui-panel { margin-bottom: 10px; }
  .ui-cta { margin-top: 6px; }
  .ui-cta h2 { font-size: 1.25rem !important; }
  .profile-explain { margin: 0 0 12px; }
  .profile-section-head { display: flex; gap: 14px; align-items: flex-start; margin-bottom: 8px; }
  .profile-section-head h2 { margin: 0; font-size: 1.35rem; }
  .profile-section-head p { margin: 2px 0 0; }
  .profile-section-head .ui-action-icon { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 14px; background: var(--sand-2); color: var(--ocean); flex: 0 0 auto; }
  .profile-section-head .ui-action-icon .ic { width: 22px; height: 22px; }
  .profile-now { display: flex; gap: 8px; align-items: flex-start; background: var(--sand-2); border-radius: 12px; padding: 9px 12px; font-size: .88rem; color: var(--ink-2); margin: 6px 0 14px; overflow-wrap: anywhere; }
  .profile-grid { display: grid; gap: 14px 16px; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); align-items: end; }
  .profile-grid .ui-field { align-self: start; }
  .profile-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .camping-prefs ul { margin: 6px 0 10px; padding-left: 18px; }
  .req-why, .req-limits { margin: 0; padding-left: 18px; font-size: .9rem; }
  .req-limits li { color: var(--bad); }
`;

module.exports = {
  discoverPage, campingPage, getawaysPage, destinationPage, cruisePage, profilePage, PAGE_CSS, lbl, priceLbl, bookingLbl,
};
