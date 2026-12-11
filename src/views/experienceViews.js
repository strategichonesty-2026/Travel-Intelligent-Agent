/**
 * Let's Go Somewhere customer pages and the owner's Planning Desk (UI build from the owner's
 * prototype, 2026-12-03). Presentation only: these pages read the existing stores and services and
 * never change the trip engine. Every dynamic value goes through esc().
 */

const shell = require('./shell');

const { esc, icon } = shell;

/** Page title block from the prototype: small colored eyebrow, big title, one-line subtitle. */
function pageHead({ eyebrow, title, sub = '' }) {
  return `<div class="lgs-head"><p class="lgs-eyebrow">${esc(eyebrow)}</p><h1 class="lgs-h1">${esc(title)}</h1>${sub ? `<p class="lgs-sub">${esc(sub)}</p>` : ''}</div>`;
}

function page({ title, body, bodyClass = '', header = {} }) {
  return shell.pageDocument({ title, body: `<div class="ui-page lgs-page">${body}</div>`, bodyClass: `lgs ${bodyClass}`, header });
}

function comingSoon({ iconName, heading, text, links = [] }) {
  return `<div class="ui-empty lgs-soon">${icon(iconName)}<strong>${esc(heading)}</strong><p>${esc(text)}</p>${links.length ? `<p class="lgs-soon-links">${links.map((l) => `<a class="ui-btn ui-btn-ghost ui-btn-sm" href="${esc(l.href)}">${esc(l.label)}</a>`).join(' ')}</p>` : ''}</div>`;
}

function money(n, currency = 'USD') {
  if (n == null || !Number.isFinite(Number(n))) return null;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(n));
}

/** Plain summary chips of a trip profile (who, from, when, budget, kind of trip). Read only. */
function profileChips(profile, { stage = '' } = {}) {
  if (!profile) return '';
  const chips = [];
  const a = profile.travelers?.adults;
  if (a) chips.push(['Travelers', `${a} adult${a > 1 ? 's' : ''}${profile.travelers.children ? ` + ${profile.travelers.children} child${profile.travelers.children > 1 ? 'ren' : ''}` : ''}`]);
  if (profile.origin?.airport) chips.push(['From', profile.origin.airport]);
  if (profile.dates?.label) chips.push(['When', profile.dates.label]);
  const { totalBudget } = require('../advisor/tripProfile');
  const tb = totalBudget(profile);
  if (tb != null) chips.push(['Budget', `${profile.budget.flex === 'firm' ? 'Up to' : 'Around'} ${money(tb, profile.budget.currency)}${profile.budget.flex === 'flexible' || profile.budget.flex === 'target' ? ' (flexible)' : ''}`]);
  const TYPES = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive', beach_hotel: 'Beach hotel' };
  const types = (profile.preferences?.vacationTypes || []).map((t) => TYPES[t]).filter(Boolean);
  if (types.length) chips.push(['Trip', types.join(' or ')]);
  if (stage) chips.push(['Stage', stage]);
  if (!chips.length) return '';
  return `<div class="lgs-chips-row" aria-label="Your trip profile">${chips.map(([k, v]) => `<span class="lgs-pchip"><b>${esc(k)}</b> ${esc(v)}</span>`).join('')}</div>`;
}

function stageLabel(trip) {
  const { STAGES } = require('../advisor/tripWorkspace');
  return STAGES[trip.stage] || 'Exploring ideas';
}

function optionTotal(o) {
  const c = o?.cost;
  if (!c) return null;
  const amount = money(c.total, c.currency);
  if (!amount) return null;
  return c.missing?.length ? `${amount} so far (some costs still missing)` : `${amount} estimated total`;
}

function taskRow(trip, t) {
  const action = `/my-tasks/${encodeURIComponent(trip.id)}/${encodeURIComponent(t.id)}`;
  const box = t.auto
    ? `<span class="lgs-check${t.done ? ' on' : ''}" role="img" aria-label="${t.done ? 'Done' : 'Not done yet'}">${t.done ? icon('check') : ''}</span>`
    : `<form method="post" action="${esc(action)}" class="lgs-check-form"><input type="hidden" name="done" value="${t.done ? '0' : '1'}"><button type="submit" class="lgs-check${t.done ? ' on' : ''}" aria-pressed="${t.done ? 'true' : 'false'}" aria-label="${esc(t.done ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`)}">${t.done ? icon('check') : ''}</button></form>`;
  const link = t.link ? ` <a href="${esc(t.link.href)}"${t.link.external ? ' target="_blank" rel="noopener"' : ''}>${esc(t.link.label)}${t.link.external ? ' ↗' : ''}</a>` : '';
  const remove = t.custom ? `<form method="post" action="${esc(`/my-tasks/${encodeURIComponent(trip.id)}/${encodeURIComponent(t.id)}/remove`)}" class="lgs-remove"><button type="submit" class="ui-linkbtn" aria-label="${esc(`Remove "${t.title}"`)}">Remove</button></form>` : '';
  return `<li class="lgs-task${t.done ? ' done' : ''}${t.custom ? ' custom' : ''}" data-task="${esc(t.id)}">${box}<div class="lgs-task-body"><div class="lgs-task-title">${esc(t.title)}</div><div class="lgs-task-meta">${esc(t.when)}${t.auto ? ' · ticks itself when you choose an option' : ''}</div>${t.why || link ? `<p class="lgs-task-why">${esc(t.why)}${link}</p>` : ''}</div>${remove}</li>`;
}

function tasksPage({ groups = [], flash = null }) {
  const body = groups.length
    ? groups.map(({ trip, option, tasks, done }) => `<section class="lgs-panel" id="trip-${esc(trip.id)}">
        <div class="lgs-row"><div><h2 class="lgs-panel-h">${esc(trip.title)}</h2><p class="ui-muted ui-small">${option ? `${trip.chosenOptionId === option.id ? 'Your choice' : 'Our suggestion so far'}: ${esc(option.name)}` : ''}</p></div><span class="lgs-tag">${esc(stageLabel(trip))}</span></div>
        <p class="ui-small ui-muted" data-progress>${done} of ${tasks.length} tasks done</p>
        <div class="lgs-bar" aria-hidden="true"><span style="width:${Math.round((done / Math.max(1, tasks.length)) * 100)}%"></span></div>
        <ul class="lgs-tasks">${tasks.map((t) => taskRow(trip, t)).join('')}</ul>
        <form method="post" action="/my-tasks/${esc(encodeURIComponent(trip.id))}/add" class="lgs-addtask"><label for="add-${esc(trip.id)}" class="sr-only">Add your own task to ${esc(trip.title)}</label><input id="add-${esc(trip.id)}" name="title" maxlength="120" minlength="2" required placeholder="Add your own task, for example: renew passport"><button type="submit" class="ui-btn ui-btn-primary ui-btn-sm">Add task</button></form>
        <p class="ui-small"><a href="/advisor/trips/${esc(trip.id)}">Open this trip</a> · <a href="/companion?trip=${esc(trip.id)}">Travel Companion</a></p>
      </section>`).join('')
    : comingSoon({ iconName: 'clipboard', heading: 'No tasks yet', text: 'Plan a trip first. Your checklist appears here, one list for each trip.', links: [{ href: '/', label: 'Plan a trip' }, { href: '/advisor/trips', label: 'My Trips' }] });
  return page({
    title: 'My Tasks',
    body: `${pageHead({ eyebrow: 'Your preparation', title: 'My Tasks', sub: 'A simple checklist that grows with your trip. Tick things off as you go.' })}
${flash ? `<p class="lgs-flash" role="status">${esc(flash)}</p>` : ''}
${body}
<p class="lgs-notice">Tasks are planning reminders, not bookings. We never book or take payments; you book with the provider.</p>`,
  });
}

function companionPage({ groups = [], current = null, packing = [] }) {
  if (!current) {
    return page({
      title: 'Travel Companion',
      body: `${pageHead({ eyebrow: 'Your trip, in one place', title: 'Travel Companion', sub: 'When your plans take shape, keep the important details close at hand.' })}
${comingSoon({ iconName: 'pin', heading: 'Nothing to show yet', text: 'Plan a trip first. Your itinerary, documents, notes and useful links will be collected here.', links: [{ href: '/', label: 'Plan a trip' }] })}`,
    });
  }
  const { trip, option } = current;
  const { safeHttps } = require('../experience/tripTasks');
  const days = option?.itinerary?.days || [];
  const booking = (option?.bookingLinks || []).filter((l) => safeHttps(l.url));
  const advisories = (option?.advisories || []).filter((a) => safeHttps(a.url));
  const reminders = [...new Set(days.flatMap((d) => d.reminders || []))].slice(0, 8);
  const card = (ic, title, inner, tag = '') => `<section class="lgs-ccard"><div class="lgs-ccard-h">${icon(ic)}<h2>${esc(title)}</h2>${tag ? `<span class="lgs-tag gray">${esc(tag)}</span>` : ''}</div>${inner}</section>`;
  const switcher = groups.length > 1 ? `<nav class="lgs-switch" aria-label="Choose a trip">${groups.map((g) => `<a href="/companion?trip=${esc(g.trip.id)}"${g.trip.id === trip.id ? ' aria-current="page"' : ''}>${esc(g.trip.title)}</a>`).join('')}</nav>` : '';
  const total = optionTotal(option);
  const body = `${pageHead({ eyebrow: 'Your trip, in one place', title: 'Travel Companion', sub: 'Itinerary, documents, notes and useful links for your trip. Works on your phone.' })}
${switcher}
<section class="lgs-panel lgs-trip-sum">
  <div class="lgs-row"><div><p class="lgs-eyebrow">${trip.chosenOptionId === option?.id ? 'Your choice' : 'Our suggestion so far (you have not chosen yet)'}</p><h2 class="lgs-panel-h">${esc(option?.name || trip.title)}</h2></div><span class="lgs-tag">${esc(stageLabel(trip))}</span></div>
  ${profileChips(trip.profile)}
  ${total ? `<p class="ui-small"><b>${esc(total)}</b> for everyone. Not a confirmed booking price.</p>` : ''}
  <p class="ui-small"><a href="/advisor/trips/${esc(trip.id)}">Open the full trip</a> · <a href="/my-tasks#trip-${esc(trip.id)}">My Tasks</a></p>
</section>
<div class="lgs-cgrid">
${card('calendar', 'Itinerary', days.length ? `<ol class="lgs-days">${days.map((d) => `<li><details><summary><b>${esc(d.dateLabel || d.date)}</b> · ${esc(d.title)}</summary><div class="ui-small">${(d.travel || []).map((x) => `<p>${esc(x)}</p>`).join('')}${(d.activities || []).map((x) => `<p>${esc(x)}</p>`).join('')}${d.stay ? `<p class="ui-muted">Stay: ${esc(d.stay)}</p>` : ''}</div></details></li>`).join('')}</ol>` : '<p class="ui-muted ui-small">No day-by-day plan for this trip yet.</p>', days.length ? `${days.length} days` : '')}
${card('clipboard', 'Booking information', `<p class="ui-small ui-muted">No confirmed bookings yet. When you book with the provider, keep your confirmation numbers in the provider's email or app. We never take bookings or payments.</p>${booking.length ? `<ul class="lgs-links">${booking.map((l) => `<li><a href="${esc(safeHttps(l.url))}" target="_blank" rel="noopener">${esc(l.label || 'Provider website')} ↗</a>${l.official ? ' <span class="ui-muted ui-small">official site</span>' : ''}</li>`).join('')}</ul>` : ''}`, 'Not booked')}
${card('shield', 'Travel documents', option?.documents?.text ? `<p class="ui-small">${esc(option.documents.text)}</p>${safeHttps(option.documents.url) ? `<p class="ui-small"><a href="${esc(safeHttps(option.documents.url))}" target="_blank" rel="noopener">Official rules ↗</a></p>` : ''}` : '<p class="ui-small ui-muted">Check what ID you need with the provider before you book.</p>')}
${card('alert', 'Important notes', `${reminders.length ? `<ul class="ui-small">${reminders.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}${(option?.limitations || []).length ? `<p class="ui-small"><b>Things to know:</b> ${esc(option.limitations.slice(0, 4).join('; '))}.</p>` : ''}${!reminders.length && !(option?.limitations || []).length ? '<p class="ui-small ui-muted">No notes yet.</p>' : ''}`)}
${card('globe', 'Destination information', `${option?.climate?.available && option.climate.summary ? `<p class="ui-small">${esc(option.climate.summary)}</p>` : '<p class="ui-small ui-muted">Weather for your dates is not available right now.</p>'}${(option?.portsOfCall || []).length ? `<p class="ui-small"><b>Stops:</b> ${esc(option.portsOfCall.map((p) => (typeof p === 'string' ? p : String(p.label || p.name || '').split(' (')[0])).filter(Boolean).join(', '))}</p>` : ''}${advisories.length ? `<ul class="lgs-links">${advisories.map((a) => `<li><a href="${esc(safeHttps(a.url))}" target="_blank" rel="noopener">Travel advisory: ${esc(a.country || 'destination')} ↗</a>${a.level ? ` <span class="ui-muted ui-small">Level ${esc(a.level)}</span>` : ''}</li>`).join('')}</ul>` : ''}`)}
${card('external', 'Useful links', `<ul class="lgs-links"><li><a href="/advisor/trips/${esc(trip.id)}?tab=sources">Where our prices and facts come from</a></li><li><a href="/advisor/trips/${esc(trip.id)}?tab=budget">Full budget for your trip</a></li><li><a href="https://travel.state.gov/" target="_blank" rel="noopener">US travel information (State Department) ↗</a></li><li><a href="https://step.state.gov/" target="_blank" rel="noopener">Register your trip with STEP (free) ↗</a></li></ul>`)}
<section class="lgs-ccard" id="packing"><div class="lgs-ccard-h">${icon('check')}<h2>Packing ideas</h2></div>${packing.length ? `<ul class="ui-small lgs-pack">${packing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="ui-small ui-muted">No ideas yet.</p>'}<p class="ui-tiny ui-muted">Simple ideas from your trip type. Not a complete list.</p></section>
</div>`;
  return page({ title: 'Travel Companion', body });
}

function helpPage({ q, result, topics, routes }) {
  const linkList = (keys) => keys.map((k) => routes[k]).filter(Boolean).map((l) => `<a class="lgs-hlink" href="${esc(l.href)}">${esc(l.label)} →</a>`).join(' ');
  return page({
    title: 'Help',
    body: `${pageHead({ eyebrow: 'Need a hand?', title: 'How this website works', sub: 'Short answers to common questions. You can also ask the helper at the bottom of any page.' })}
<form method="get" action="/help" class="lgs-addtask lgs-helpsearch"><label for="help-q" class="sr-only">Your question</label><input id="help-q" name="q" value="${esc(q)}" maxlength="300" placeholder="Ask a question, for example: where is my saved trip?"><button type="submit" class="ui-btn ui-btn-primary ui-btn-sm">Ask</button></form>
${result ? `<section class="lgs-panel" aria-live="polite"><p class="lgs-bubble"><span class="lgs-bubble-who">Helper</span>${esc(result.answer)}</p>${result.links.length ? `<p>${result.links.map((l) => `<a class="lgs-hlink" href="${esc(l.href)}">${esc(l.label)} →</a>`).join(' ')}</p>` : ''}</section>` : ''}
<div class="lgs-faq">${topics.map((t) => `<details class="lgs-panel" id="help-${esc(t.id)}"><summary><b>${esc(t.title)}</b></summary><p>${esc(t.answer)}</p>${t.links.length ? `<p>${linkList(t.links)}</p>` : ''}</details>`).join('')}</div>`,
  });
}

const DESK_PAGES = {
  overview: { eyebrow: 'Travel planning desk', title: 'Planning Desk overview', sub: 'Site health, customer activity, research and alerts in one place.', iconName: 'list' },
  insights: { eyebrow: 'Customer insights', title: 'Understand the customer journey', sub: 'Where people start, get stuck and leave. Anonymous, privacy-first.', iconName: 'users' },
  evidence: { eyebrow: 'Research & evidence', title: 'Know what our research shows', sub: 'Sources, freshness and the evidence behind each price.', iconName: 'search' },
  providers: { eyebrow: 'Provider monitoring', title: 'Know when a source needs attention', sub: 'Which sources are on, how often they are used and their recent errors.', iconName: 'bolt' },
  testers: { eyebrow: 'Private beta', title: 'Beta testers', sub: 'Invite testers, see how they are getting on, and manage their access.', iconName: 'users' },
  backlog: { eyebrow: 'Continuous improvement', title: 'Improvement Backlog', sub: 'A prioritized list built from real test results and customer feedback.', iconName: 'sparkle' },
};

const STAGE_NAMES = { exploring: 'Exploring ideas', researching: 'Researching', shortlisted: 'Shortlisted', chosen: 'Vacation chosen', booking: 'Booking', travelling: 'Travelling', completed: 'Back home', 'not set': 'Not set' };
const TYPE_NAMES = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Beach hotel' };

function when(iso) {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return String(iso);
  return new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function tile(label, value, note = '', href = null) {
  const inner = `<span class="ui-lbl">${esc(label)}</span><b>${esc(value)}</b>${note ? `<span class="ui-tiny ui-muted">${esc(note)}</span>` : ''}`;
  // A clickable tile jumps to (and opens) its section on the same page (owner request 2026-12-05).
  return href ? `<a class="ui-tile lgs-stat lgs-stat-link" href="${esc(href)}">${inner}<span class="lgs-stat-go" aria-hidden="true">Open &rsaquo;</span></a>` : `<div class="ui-tile lgs-stat">${inner}</div>`;
}

function gateTag(status) {
  const cls = { PASS: 'green', FAIL: 'red', OPEN: 'amber', 'NOT BUILT': 'gray' }[status] || 'gray';
  return `<span class="lgs-tag ${cls}">${esc(status)}</span>`;
}

function dataNote(text) {
  return `<p class="ui-tiny ui-muted lgs-datanote">${icon('shield')} ${esc(text)}</p>`;
}

function deskOverview(d) {
  const t = d.tests;
  return `<div class="ui-tiles lgs-stats">
${tile('Trips in the system', d.counts.trips, `${d.customer.trips} from customers`)}
${tile('Accounts', d.counts.accounts)}
${tile('AI spend this month', d.ai ? `$${d.ai.spentUsd.toFixed(2)} of $${d.ai.capUsd.toFixed(2)}` : 'unknown', d.ai && !d.ai.configured ? 'AI is not configured' : 'Hard monthly cap')}
${tile('Provider errors (7 days)', d.providers.errors7d, `${d.providers.total} sources listed`)}
${tile('Photo load failures (7 days)', d.photos.failures7d, d.photos.lastFailure ? `last ${when(d.photos.lastFailure)}` : 'none reported')}
${tile('Improvement backlog', d.backlogCount, 'real findings only')}
</div>
<section class="lgs-panel"><div class="lgs-row"><h2 class="lgs-panel-h">Beta release gate</h2>${d.gate ? `<span class="lgs-tag ${d.gate.ready ? 'green' : 'amber'}">${esc(d.gate.ready ? 'Ready' : 'Not ready')}</span>` : ''}</div>
${d.gate ? `<p class="ui-small">${esc(d.gate.verdict)}</p><ul class="lgs-deskl">${d.gate.open.map((i) => `<li><span>${gateTag(i.status)} ${esc(i.title)}</span></li>`).join('')}</ul>` : '<p class="ui-small ui-muted">The Test Center is not available, so the gate cannot be shown.</p>'}
<p class="ui-small"><a href="/test-center">Open the Test Center</a></p></section>
<section class="lgs-panel"><h2 class="lgs-panel-h">Latest test results</h2>
${t && t.lastRun ? `<p class="ui-small">Last run ${esc(when(t.lastRun.finishedAt))} (${esc(t.lastRun.environment || 'unknown')}${t.lastRun.commit ? `, commit ${esc(String(t.lastRun.commit).slice(0, 7))}` : ''}). ${esc(t.executed)} of ${esc(t.total)} test cases have a result. ${esc(t.failed)} failing, ${esc(t.blocked)} blocked.</p><p class="ui-tiny ui-muted">${esc(t.appliesTo || '')}</p>` : '<p class="ui-small ui-muted">No test runs recorded on this server yet.</p>'}
</section>
${dataNote('Every number on this page is read from this site\'s own data. Nothing is sample data.')}`;
}

function deskInsights(d) {
  const tot = d.totals;
  const max = Math.max(1, ...d.journey.map((j) => j.n));
  const list = (obj, names) => {
    const rows = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    return rows.length ? `<ul class="lgs-deskl">${rows.map(([k, n]) => `<li><span>${esc(names[k] || k)}</span><b>${esc(n)}</b></li>`).join('')}</ul>` : '<p class="ui-small ui-muted">No data yet.</p>';
  };
  return `${tot.trips === 0 && tot.requests === 0 ? '<div class="ui-empty">' + icon('users') + '<strong>No customer activity yet</strong><p>When invited testers start planning trips, their anonymous totals appear here.</p></div>' : ''}
<div class="ui-tiles lgs-stats">
${tile('Customer accounts', tot.accounts)}
${tile('Trip requests', tot.requests)}
${tile('Trips with options', tot.withPlan)}
${tile('Active in last 30 days', tot.updatedLast30Days)}
</div>
<section class="lgs-panel"><h2 class="lgs-panel-h">The customer journey</h2><p class="ui-small ui-muted">How many customer trips reached each step.</p>
<ol class="lgs-funnel">${d.journey.map((j) => `<li><span>${esc(j.step)}</span><span class="lgs-bar" aria-hidden="true"><span style="width:${Math.round((j.n / max) * 100)}%"></span></span><b>${esc(j.n)}</b></li>`).join('')}</ol></section>
<div class="lgs-cgrid">
<section class="lgs-ccard"><div class="lgs-ccard-h">${icon('list')}<h2>Trip stages</h2></div>${list(d.stages, STAGE_NAMES)}</section>
<section class="lgs-ccard"><div class="lgs-ccard-h">${icon('sparkle')}<h2>Kinds of trip asked for</h2></div>${list(d.tripTypes, TYPE_NAMES)}</section>
<section class="lgs-ccard"><div class="lgs-ccard-h">${icon('check')}<h2>What customers told us</h2></div><ul class="lgs-deskl"><li><span>Budget</span><b>${esc(d.answered.budget)}</b></li><li><span>Dates</span><b>${esc(d.answered.dates)}</b></li><li><span>Travelers</span><b>${esc(d.answered.travelers)}</b></li><li><span>Home airport</span><b>${esc(d.answered.origin)}</b></li></ul><p class="ui-tiny ui-muted">Number of customer trips with each detail.</p></section>
<section class="lgs-ccard"><div class="lgs-ccard-h">${icon('star')}<h2>Feedback</h2></div><ul class="lgs-deskl"><li><span>Messages</span><b>${esc(d.feedback.messages)}</b></li><li><span>With a rating</span><b>${esc(d.feedback.rated)}</b></li><li><span>Average rating</span><b>${esc(d.feedback.average == null ? 'none yet' : `${d.feedback.average} of 5`)}</b></li><li><span>Low ratings (1–2)</span><b>${esc(d.feedback.low)}</b></li></ul><p class="ui-small"><a href="/advisor/admin">Read feedback messages</a></p></section>
</div>
<section class="lgs-panel"><h2 class="lgs-panel-h">Places people asked for that we cannot price yet</h2><p class="ui-small ui-muted">A tally of place names only, most asked first. Use it to decide what to add next.</p>${(d.unmetPlaces || []).length ? `<ul class="lgs-deskl">${d.unmetPlaces.map((u) => `<li><span>${esc(u.name)}</span><b>${esc(u.count)}</b></li>`).join('')}</ul>` : '<p class="ui-small ui-muted">None yet.</p>'}</section>
<section class="lgs-panel"><h2 class="lgs-panel-h">Not built yet</h2><p class="ui-small">Page-by-page analytics (where people leave, how long they stay) is not built. It is release item "Customer analytics" and needs consent first. This page only counts trips the site already saves.</p></section>
${dataNote(`Counts only. No names, emails, trip text or ids are shown. The site owner's own test trips are left out (${d.leftOut}).`)}`;
}

function deskEvidence(d) {
  const statusTags = (st) => Object.entries(st).map(([k, n]) => `<span class="lgs-tag gray">${esc(k)} × ${esc(n)}</span>`).join(' ');
  return `<div class="ui-tiles lgs-stats">
${tile('Catalog researched', d.researchedAt || 'unknown', d.catalogAgeDays == null ? '' : `${d.catalogAgeDays} days ago`)}
${tile('Trip options in catalog', d.options.length)}
${tile('Dated facts with a source', d.options.reduce((n, o) => n + o.facts, 0))}
${tile('Facts past their check-by date', d.options.reduce((n, o) => n + o.stale, 0))}
</div>
<section class="lgs-panel"><h2 class="lgs-panel-h">Evidence behind each trip option</h2>
${d.options.map((o) => `<details class="lgs-evi"><summary><b>${esc(o.name)}</b> <span class="ui-muted ui-small">${esc(TYPE_NAMES[o.type] || o.type)} · ${esc(o.facts)} facts · checked ${esc(o.oldest || '?')} to ${esc(o.newest || '?')}</span>${o.stale ? ` <span class="lgs-tag amber">${esc(o.stale)} out of date</span>` : ''}</summary>
<p>${statusTags(o.statuses)}</p>
<div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Fact</th><th>Label</th><th>Checked</th><th>Source</th></tr></thead><tbody>${o.items.map((i) => `<tr><td>${esc(String(i.what).slice(0, 120))}</td><td>${esc(i.status || '—')}</td><td>${esc(i.observedAt)}${i.stale ? ' <span class="lgs-tag amber">old</span>' : ''}</td><td>${/^https:\/\//.test(i.url) ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.provider || 'source')} ↗</a>` : esc(i.provider || '—')}</td></tr>`).join('')}</tbody></table></div></details>`).join('')}
</section>
<section class="lgs-panel"><h2 class="lgs-panel-h">Prices you checked by hand</h2>
${d.observations.length ? `<div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Option</th><th>What</th><th>Amount</th><th>Label</th><th>Checked</th></tr></thead><tbody>${d.observations.map((o) => `<tr><td>${esc(o.optionId)}</td><td>${esc(o.target)}</td><td>${esc(money(o.amount, o.currency || 'USD') || '—')}</td><td>${esc(o.status)}</td><td>${esc(when(o.observedAt))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="ui-small ui-muted">None recorded yet. You can add one on the usage page.</p>'}
<p class="ui-small"><a href="/advisor/admin">Add a checked price</a></p></section>
${dataNote('From the curated catalog and your own price checks. Every price keeps its label: VERIFIED LIVE, ADVERTISED, ESTIMATED, UNVERIFIED or UNAVAILABLE.')}`;
}

function deskProviders(d) {
  const stateTag = (s) => {
    const cls = /^(ON|CONNECTED)/.test(s) ? 'green' : /SANDBOX/.test(s) ? 'amber' : 'gray';
    return `<span class="lgs-tag ${cls}">${esc(s)}</span>`;
  };
  const other = Object.entries(d.otherSources);
  return `<div class="ui-tiles lgs-stats">
${tile('Sources listed', d.list.length)}
${tile('Turned on', d.list.filter((p) => /^(ON|CONNECTED)/.test(p.state)).length)}
${tile('Trip plans this month', d.month.plansBuilt, d.month.key)}
${tile('Errors logged (kept)', d.errorLogSize, 'last 200 kept')}
</div>
<section class="lgs-panel"><h2 class="lgs-panel-h">Sources</h2>
<div class="ui-table-wrap"><table class="ui-table"><thead><tr><th>Source</th><th>Status</th><th>Prices</th><th>Calls this month</th><th>Errors (7 days)</th><th>Terms checked</th></tr></thead><tbody>
${d.list.map((p) => `<tr><td><b>${esc(p.name)}</b><br><span class="ui-tiny ui-muted">${esc(p.products.join(', '))}</span></td><td>${stateTag(p.state)}</td><td class="ui-small">${esc(p.priceStatus || '')}</td><td>${esc(p.callsThisMonth)}</td><td>${p.errors7d ? `<span class="lgs-tag red">${esc(p.errors7d)}</span>` : '0'}${p.lastError ? `<br><span class="ui-tiny ui-muted">last ${esc(when(p.lastError.at))}</span>` : ''}</td><td class="ui-small">${esc(p.termsCheckedAt || '—')}${p.termsAgeDays != null && p.termsAgeDays > 90 ? ' <span class="lgs-tag amber">re-check</span>' : ''}</td></tr>`).join('')}
</tbody></table></div></section>
${other.length ? `<section class="lgs-panel"><h2 class="lgs-panel-h">Other errors (7 days)</h2><ul class="lgs-deskl">${other.map(([k, n]) => `<li><span>${esc(k)}</span><b>${esc(n)}</b></li>`).join('')}</ul></section>` : ''}
<section class="lgs-panel"><h2 class="lgs-panel-h">Latest errors</h2>
${d.recentErrors.length ? `<ul class="lgs-deskl lgs-errs">${d.recentErrors.map((e) => `<li><span><b>${esc(e.provider)}</b> ${esc(String(e.message).slice(0, 160))}</span><span class="ui-tiny ui-muted">${esc(when(e.at))}</span></li>`).join('')}</ul>` : '<p class="ui-small ui-muted">No errors logged.</p>'}</section>
<section class="lgs-panel"><h2 class="lgs-panel-h">Not measured yet</h2><p class="ui-small">Response times are not recorded by the site, so they are not shown.</p></section>
${dataNote('Status comes from the server settings. Calls and errors come from the site\'s usage log. No keys are shown.')}`;
}

function deskBacklog(items) {
  const pr = { 1: ['High', 'red'], 2: ['Medium', 'amber'], 3: ['Low', 'gray'] };
  return `${items.length ? `<ol class="lgs-backlog">${items.map((i) => `<li class="lgs-panel"><div class="lgs-row"><span class="lgs-tag ${pr[i.priority][1]}">${pr[i.priority][0]}</span><span class="lgs-tag gray">${esc(i.source)}</span></div><p><b>${esc(i.title)}</b></p><p class="ui-small">${esc(i.detail)}</p>${i.link ? `<p class="ui-small"><a href="${esc(i.link)}">Open</a></p>` : ''}</li>`).join('')}</ol>` : `<div class="ui-empty">${icon('check')}<strong>Nothing open</strong><p>No failing tests, open release items or known limitations.</p></div>`}
${dataNote('Every item is a real finding: a test result, a release-gate item, a known limitation or customer feedback. This list contains no AI suggestions.')}`;
}

const CATEGORY_NAMES = { camping: 'Camping', getaways: 'Getaways', cruises: 'Cruises', cruise: 'Cruises', resorts: 'Resorts', all_inclusive_resort: 'Resorts', beach_hotel: 'Hotels', hotels: 'Hotels' };
const TESTER_STATUS = { active: ['Active', 'green'], revoked: ['Access revoked', 'red'], deleted: ['Account deleted', 'gray'] };
const INVITE_STATUS = { pending: ['Pending', 'amber'], registered: ['Registered', 'green'], expired: ['Expired', 'gray'], revoked: ['Revoked', 'red'] };
const EVENT_NAMES = { registered: 'Registered', trip_created: 'Created a trip', trip_saved: 'Saved a trip', feedback: 'Sent feedback', reset_self: 'Reset their test data', reset_owner: 'Trip data reset by you', revoked: 'Access revoked', restored: 'Access given back' };

/** Private beta: summary, journey, invite form, testers, invitations and settings. Owner only. No secrets. */
function deskTesters(d) {
  const st = d.settings;
  const sm = d.summary;
  const post = (action, label, cls = 'ui-btn ui-btn-ghost ui-btn-sm', confirmText = '') => `<form method="post" action="${esc(action)}" class="lgs-inline"${confirmText ? ` data-confirm="${esc(confirmText)}"` : ''}><button class="${cls}" type="submit">${esc(label)}</button></form>`;
  const nice = (c) => CATEGORY_NAMES[c] || String(c).replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const cats = (list) => (list.length ? [...new Set(list.map(nice))].join(', ') : 'none yet');
  const date = (iso) => (iso ? when(iso).slice(0, 10) : 'never');
  const created = d.created ? `<div class="lgs-panel lgs-invite-ok" role="status">
  <p><b>${d.created.replaced ? 'New link ready' : 'Invitation ready'} for ${esc(d.created.nickname)}</b> (${esc(d.created.email)})</p>
  <p class="ui-small">Copy this link and send it yourself, by email or text. It works once, only for this email, and expires on ${esc(when(d.created.expiresAt))}. You can copy it again later from Invitations below.${d.created.replaced ? ' The old link no longer works.' : ''}</p>
  <div class="lgs-copy"><input readonly value="${esc(d.created.link)}" aria-label="Invitation link" data-copy-src><button type="button" class="ui-btn ui-btn-primary ui-btn-sm" data-copy>Copy link</button></div>
</div>` : '';
  const max = Math.max(1, ...d.journey.map((j) => j.n));
  const journey = `<section class="lgs-panel" aria-labelledby="jr-title"><h2 id="jr-title" class="lgs-panel-h">Tester journey</h2>
<ol class="lgs-funnel">${d.journey.map((j) => `<li><span>${JOURNEY_LINKS[j.step] ? `<a href="${JOURNEY_LINKS[j.step]}">${esc(j.step)}</a>` : esc(j.step)}</span><span class="lgs-bar" aria-hidden="true"><span style="width:${Math.round((j.n / max) * 100)}%"></span></span><b>${esc(j.n)}</b></li>`).join('')}</ol>
<p class="ui-tiny ui-muted">People who reached each step, counted from stored invitations, accounts, trips and feedback.</p></section>`;
  const plinks = d.personalLinks || {};
  const copyBox = (link, who, what = 'Invitation link') => `<div class="lgs-copy"><input readonly value="${esc(link)}" aria-label="${esc(`${what} for ${who}`)}" data-copy-src><button type="button" class="ui-btn ui-btn-primary ui-btn-sm" data-copy>Copy link</button></div>`;
  const rows = d.testers.map((t) => {
    const [label, cls] = TESTER_STATUS[t.status] || [t.status, 'gray'];
    const base = `/planning-desk/testers/${encodeURIComponent(t.userId)}`;
    const actions = t.status === 'deleted' ? '' : `${t.status === 'active' ? post(`${base}/revoke`, 'Revoke access', 'ui-btn ui-btn-ghost ui-btn-sm lgs-danger', `End ${t.nickname}'s access now? They will be signed out.`) : post(`${base}/restore`, 'Give access back')}
      ${post(`${base}/reset`, 'Reset trip data', 'ui-btn ui-btn-ghost ui-btn-sm', `Delete all of ${t.nickname}'s trips and tasks and give back their free trips? Their account stays.`)}
      ${post(`${base}/delete`, 'Delete tester', 'ui-btn ui-btn-ghost ui-btn-sm lgs-danger', `Permanently delete ${t.nickname}'s account, trips and tasks? This cannot be undone. Their feedback is kept. They can then sign up again with the same email.`)}`;
    const activity = `<details class="lgs-activity"><summary>Activity</summary>${t.activity.length ? `<ul>${t.activity.map((a) => `<li>${esc(EVENT_NAMES[a.type] || a.type)} <span class="ui-muted">${esc(when(a.at))}</span></li>`).join('')}</ul>` : '<p class="ui-small ui-muted">No activity recorded yet.</p>'}
      <p class="ui-tiny ui-muted">Trips used toward the limit: ${esc(t.tripsCreated)} of ${esc(st.tripLimit)}. Trips kept now: ${esc(t.tripsNow)}. Joined through ${t.source === 'public' ? 'the public beta page' : 'an invitation'}.</p>
      ${t.status === 'active' && plinks[t.userId] ? `<p class="ui-tiny">Personal link (send it if they lost theirs):</p>${copyBox(plinks[t.userId], t.nickname, 'Personal link')}` : ''}
      ${t.status === 'active' ? post(`${base}/newlink`, 'Make a new personal link', 'ui-btn ui-btn-ghost ui-btn-sm', `Make a new personal link for ${t.nickname}? The old link stops working.`) : ''}</details>`;
    return `<tr>
  <td data-label="Tester"><b>${esc(t.nickname)}</b><br><span class="ui-small">${esc(t.email)}</span>${t.source === 'public' ? ' <span class="lgs-tag blue">Signed up</span>' : ''}</td>
  <td data-label="Registered">${esc(date(t.joinedAt))}</td>
  <td data-label="Last active">${esc(date(t.lastActiveAt))}</td>
  <td data-label="Status"><span class="lgs-tag ${cls}">${esc(label)}</span></td>
  <td data-label="Trips created">${esc(t.tripsTotal)}</td>
  <td data-label="Saved trips">${esc(t.savedTrips)}</td>
  <td data-label="Explored">${esc(cats(t.categories))}</td>
  <td data-label="Feedback">${esc(t.feedback)}</td>
  <td data-label="Actions" class="lgs-tactions">${actions}${activity}</td>
</tr>`;
  }).join('');
  const table = d.testers.length ? `<div class="lgs-table-wrap"><table class="lgs-table lgs-testers-table">
<thead><tr><th scope="col">Tester</th><th scope="col">Registered</th><th scope="col">Last active</th><th scope="col">Status</th><th scope="col">Trips created</th><th scope="col">Saved trips</th><th scope="col">Explored</th><th scope="col">Feedback</th><th scope="col">Actions</th></tr></thead>
<tbody>${rows}</tbody></table></div>` : '<div class="ui-empty"><p>No testers have registered yet.</p></div>';
  const links = d.links || {};
  const fold = (id, title, count, inner, note = '') => `<details class="lgs-panel lgs-fold" id="${esc(id)}"><summary><span class="lgs-panel-h">${esc(title)}</span> <span class="lgs-fold-count">${esc(count)}</span>${note ? ` <span class="ui-tiny ui-muted">${esc(note)}</span>` : ''}<span class="lgs-fold-hint" aria-hidden="true"></span></summary>${inner}</details>`;
  const invites = d.invites.length ? `<ul class="lgs-deskl lgs-invites">${d.invites.map((i) => {
    const [label, cls] = INVITE_STATUS[i.status] || [i.status, 'gray'];
    const base = `/planning-desk/testers/invites/${encodeURIComponent(i.id)}`;
    const acts = [
      i.status === 'pending' ? post(`${base}/cancel`, 'Revoke', 'ui-btn ui-btn-ghost ui-btn-sm lgs-danger', `Revoke ${i.nickname}'s invitation? The link will stop working.`) : '',
      i.status === 'pending' || i.status === 'expired' ? post(`${base}/replace`, 'Replace link') : '',
    ].join(' ');
    const linkPart = i.status !== 'pending' ? ''
      : links[i.id] ? copyBox(links[i.id], i.nickname)
        : '<p class="ui-tiny ui-muted">This older link was not saved, so it cannot be shown again. Click "Replace link" to get a new one you can copy any time (the old link then stops working).</p>';
    return `<li><span><b>${esc(i.nickname)}</b> · ${esc(i.email)}</span> <span class="lgs-tag ${cls}">${esc(label)}</span> <span class="ui-tiny ui-muted">created ${esc(date(i.createdAt))}${i.status === 'pending' ? `, expires ${esc(when(i.expiresAt))}` : ''}${i.usedAt ? `, registered ${esc(date(i.usedAt))}` : ''}</span> ${acts}${linkPart}</li>`;
  }).join('')}</ul>` : '<p class="ui-small ui-muted">No invitations yet.</p>';
  const fbList = d.feedbackList || [];
  const featureName = Object.fromEntries((sm.featureAverages || []).map((a) => [a.key, a.label]));
  const fbBody = (f) => {
    const parts = [];
    if (f.likes.length) parts.push(`<div><b class="ui-small">Likes</b><ul class="ui-small">${f.likes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
    if (f.wishes.length) parts.push(`<div><b class="ui-small">Nice to have</b><ul class="ui-small">${f.wishes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
    const fr = Object.entries(f.features || {});
    if (fr.length) parts.push(`<div><b class="ui-small">Feature ratings</b><ul class="ui-small lgs-fb-feat">${fr.map(([k, n]) => `<li>${esc(featureName[k] || k)}: <b>${n ? `${esc(n)} of 5` : 'did not try'}</b></li>`).join('')}</ul></div>`);
    if (f.message) parts.push(`<p class="ui-small lgs-fb-text">${esc(f.message)}</p>`);
    return parts.length ? `<div class="lgs-fb-body">${parts.join('')}</div>` : '<p class="ui-small lgs-fb-text"><i class="ui-muted">(rating only, no message)</i></p>';
  };
  const avg = (sm.featureAverages || []).filter((a) => a.count || a.notTried);
  const avgTable = avg.length ? `<div class="lgs-table-wrap"><table class="lgs-table lgs-fb-avg"><caption class="ui-small">Average rating per feature (1 to 5)</caption><thead><tr><th scope="col">Feature</th><th scope="col">Average</th><th scope="col">Ratings</th><th scope="col">Did not try</th></tr></thead><tbody>${avg.map((a) => `<tr><td data-label="Feature">${esc(a.label)}</td><td data-label="Average"><b>${a.average === null ? '-' : esc(a.average.toFixed(1))}</b></td><td data-label="Ratings">${esc(a.count)}</td><td data-label="Did not try">${esc(a.notTried)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const feedback = fbList.length ? `${avgTable}<ul class="lgs-deskl lgs-feedback">${fbList.map((f) => `<li><div><b>${esc(f.who)}</b> <span class="ui-tiny ui-muted">${esc(when(f.at))} · about: ${f.tripId ? `<a href="/advisor/trips/${esc(f.tripId)}">${esc(f.about)}</a>` : esc(f.about)}${f.rating ? ` · rating ${esc(f.rating)} of 5` : ''}</span></div>${fbBody(f)}</li>`).join('')}</ul>` : '<p class="ui-small ui-muted">No feedback yet.</p>';
  const wl = d.waitlist || [];
  const waitlist = wl.length ? `<ul class="lgs-deskl lgs-waitlist">${wl.map((w) => `<li><span><b>${esc(w.email)}</b> <span class="ui-tiny ui-muted">signed up ${esc(when(w.at))}${w.invitedAt ? ` · invited ${esc(date(w.invitedAt))}` : ''}${w.joinedAt ? ` · joined ${esc(date(w.joinedAt))}` : ''}</span></span>
  ${w.invitedAt || w.joinedAt ? '' : `<form method="post" action="/planning-desk/testers/invite" class="lgs-inline lgs-wl-invite"><input type="hidden" name="email" value="${esc(w.email)}"><label class="sr-only" for="wl-${esc(w.id)}">Nickname for ${esc(w.email)}</label><input id="wl-${esc(w.id)}" name="nickname" required maxlength="40" placeholder="Nickname" autocomplete="off"><button class="ui-btn ui-btn-ghost ui-btn-sm" type="submit">Invite</button></form>`}
  ${post(`/planning-desk/testers/waitlist/${encodeURIComponent(w.id)}/remove`, 'Remove', 'ui-btn ui-btn-ghost ui-btn-sm lgs-danger', `Remove ${w.email} from the sign-up list?`)}</li>`).join('')}</ul>` : '<p class="ui-small ui-muted">Nobody is waiting. Share your beta link: <a href="/beta">/beta</a></p>';
  const pendingCount = d.invites.filter((i) => i.status === 'pending').length;
  return `${d.flash ? `<p class="flash" role="status">${esc(d.flash)}</p>` : ''}${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
${created}
<section aria-label="Beta activity summary"><div class="ui-tiles lgs-stats lgs-beta-stats">
${tile('Maximum testers', st.maxTesters, `${sm.placesUsed} of ${st.maxTesters} places used`, '#settings')}
${tile('Invitations pending', sm.pending, '', '#invitations')}
${tile('Registered testers', sm.registered, sm.registered !== sm.active ? `${sm.active} active` : '', '#testers-list')}
${tile('Waiting list', sm.waitlistWaiting ?? 0, '', '#signups')}
${tile('Testers with a trip', sm.withTrip)}
${tile('Trips created', sm.totalTrips)}
${tile('Active in last 7 days', sm.active7d)}
${tile('Feedback received', sm.feedbackAll ?? sm.feedback, sm.feedbackAll !== undefined && sm.feedbackAll !== sm.feedback ? `${sm.feedback} from testers` : '', '#feedback')}
</div></section>
${journey}
<section class="lgs-panel" aria-labelledby="inv-title"><h2 id="inv-title" class="lgs-panel-h">Invite a tester</h2>
${sm.placesUsed >= st.maxTesters ? `<p class="error" role="alert">The beta is full: all ${esc(st.maxTesters)} places are taken by testers and pending invitations. Revoke someone or raise the maximum in Beta settings to invite more.</p>` : ''}
<form method="post" action="/planning-desk/testers/invite" class="stack lgs-invite-form">
  <label>Nickname or first name<input name="nickname" required maxlength="40" autocomplete="off"></label>
  <label>Email<input name="email" type="email" required maxlength="254" autocomplete="off"></label>
  <button class="ui-btn ui-btn-primary" type="submit">Create invitation link</button>
</form>
<p class="ui-tiny ui-muted">No email is sent. You get a one-time link to copy and send yourself. It works only for this email and expires after 7 days. One pending invitation per email. To let anyone join, share your beta link instead: <a href="/beta">/beta</a>.</p></section>
<p class="ui-tiny ui-muted lgs-fold-tip">Click a heading to open or close it.</p>
${fold('testers-list', 'Testers', d.testers.length, table)}
${fold('invitations', 'Invitations', d.invites.length, invites, pendingCount ? `${pendingCount} pending` : '')}
${fold('feedback', 'Feedback messages', fbList.length, `${feedback}<p class="ui-tiny ui-muted">Every message sent from a trip page or the account page, newest first, from anyone (testers, customers, visitors and you).</p>`)}
${fold('signups', 'Waiting list (public beta page)', wl.length, `${waitlist}<p class="ui-tiny ui-muted">People who signed up on <a href="/beta">your beta link</a> while the beta was full, closed or over the daily limit (and older "keep me posted" emails). Only the email and date are stored. Type a nickname and click Invite to make an invitation link for them.</p>`)}
<section class="lgs-panel" id="settings" aria-labelledby="set-title"><h2 id="set-title" class="lgs-panel-h">Beta settings</h2>
<form method="post" action="/planning-desk/testers/settings" class="stack">
  <label>Free trips per tester<input name="tripLimit" type="number" min="0" max="100" required value="${esc(st.tripLimit)}"></label>
  <label>Maximum testers<input name="maxTesters" type="number" min="1" max="200" required value="${esc(st.maxTesters)}"></label>
  <label><input type="checkbox" name="inviteOnly" value="on"${st.inviteOnly ? ' checked' : ''}> Private beta: only testers can plan (recommended)</label>
  <label><input type="checkbox" name="publicSignup" value="on"${st.publicSignup !== false ? ' checked' : ''}> Public sign-up on: anyone with your beta link (/beta) can join with their email while there are places</label>
  <label>New sign-ups per day (others go to the waiting list)<input name="signupsPerDay" type="number" min="0" max="200" required value="${esc(st.signupsPerDay ?? 10)}"></label>
  <button class="ui-btn ui-btn-ocean" type="submit">Save settings</button>
</form></section>
${dataNote('Counted from stored records only. Activity is limited to sign-up, trips, saves, feedback, resets and access changes: no page tracking, no keystrokes, no conversations, no passwords. Invitation links are stored encrypted and shown only to you. Your own owner account is never limited.')}`;
}

const JOURNEY_LINKS = { 'Feedback submitted': '#feedback', Registered: '#testers-list' };

const BETA_SHOTS = [
  { src: '/ui/beta/discover.jpg', title: 'Tell it about your trip in your own words', text: 'No long forms. Say who is going, from where, roughly when and your budget.' },
  { src: '/ui/beta/trip.jpg', title: 'See a few honest options', text: 'Cruises, resorts and beach hotels compared with the full cost for your group, including the extras.' },
  { src: '/ui/beta/tasks.jpg', title: 'A simple checklist', text: 'What to do before you book, before you pay and before you go.' },
  { src: '/ui/beta/companion.jpg', title: 'Your trip in one place', text: 'Itinerary, documents, notes and useful links. Works on your phone.' },
];

/**
 * Private beta page (/beta/register, 2026-12-05): what the site does, screenshots, and one email box.
 * Joining starts at once while there are places; otherwise the email goes on the waiting list.
 */
function betaPublicPage({ state = null, email = '', firstName = '', lastName = '', homeAirport = '', homeZip = '', homeError = '', signedInEmail = null } = {}) {
  const msg = {
    full: ['flash', 'Thank you! The beta is full right now, so you are on the waiting list. We will let you in as soon as a place opens.'],
    daily: ['flash', 'Thank you! Lots of people joined today, so you are on the waiting list. We will let you in very soon.'],
    closed: ['flash', 'Thank you! Sign-up is paused right now, so you are on the waiting list. We will let you in as soon as it opens.'],
    bad: ['error', 'Please enter a valid email address.'],
    noname: ['error', 'Please tell us your first name, so we know what to call you.'],
    nopass: ['error', 'Please choose a password of at least 10 characters. You will use it with your email to sign in again.'],
    nohome: ['error', 'Please add your home airport (3 letters, like MSP) and your home ZIP code (5 digits, like 55449). Every search starts from them.'],
    badhome: ['error', homeError || 'Please check your home airport and ZIP code.'],
    noagree: ['error', 'Please tick the box to agree to the Terms and confirm you have read the Privacy Policy, so we can set up your account.'],
    1: ['flash', 'Thank you! You are on the list.'],
    again: ['flash', 'You are already on the list.'],
  }[state];
  // An email that already has an account: a friendly "welcome back", never a sign-in (privacy).
  const back = state === 'exists' || state === 'owner' ? `<section class="lgs-panel lgs-welcome-back" role="status">
  <h2 class="lgs-panel-h">${state === 'owner' ? 'This is the site owner\'s email' : 'Welcome back! You are already a beta tester'}</h2>
  <p>${state === 'owner' ? 'Please sign in with your password to use the site as the owner. To try the site as a tester, sign up with a different email (for example yourname+beta1@gmail.com).' : 'Good news: your tester account is already set up with this email. To keep your trips private, we never open an account from an email alone. Please open your personal link. It is the link you saved when you joined, so look for an email to yourself called &quot;My Let&#39;s Go Somewhere link&quot;, or a note or message where you saved it. You can also sign in with your password if you added one. Can&#39;t find your link? Tell the person who shared the beta with you and they will send you a new one.'}</p>
  <p><a class="ui-btn ui-btn-primary" href="/advisor/signin">Sign in</a> <a class="ui-btn ui-btn-ghost" href="#signup">Use a different email</a></p>
</section>` : '';
  const body = `${pageHead({ eyebrow: 'Private beta', title: 'A friendly helper for planning your vacation', sub: 'Let\'s Go Somewhere is free while we test it. Join with your name and email and start planning right away.' })}
${back}
<section class="lgs-panel lgs-beta-signup" id="signup" aria-labelledby="signup-title">
  <h2 id="signup-title" class="lgs-panel-h">Join the beta</h2>
  <p>Your name, email, a password (at least 10 characters), and your home airport and ZIP code. No email to check: you start straight away. We show your name at the top of the page and use your email only for your tester account. No newsletters, no selling, and you can delete your account at any time.</p>
  ${msg ? `<p class="${msg[0]}" role="${msg[0] === 'error' ? 'alert' : 'status'}">${esc(msg[1])}</p>` : ''}
  <form method="post" action="/beta/register" class="lgs-addtask lgs-signup-fields">
    ${signedInEmail ? `<p class="ui-small">You are signed in as <b>${esc(signedInEmail)}</b>. Join with this account.</p><input type="hidden" name="email" value="${esc(signedInEmail)}">` : `<label for="beta-first" class="sr-only">First name</label>
    <input id="beta-first" name="firstName" required maxlength="40" autocomplete="given-name" placeholder="First name" value="${esc(firstName)}">
    <label for="beta-last" class="sr-only">Last name</label>
    <input id="beta-last" name="lastName" maxlength="40" autocomplete="family-name" placeholder="Last name" value="${esc(lastName)}">
    <label for="beta-email" class="sr-only">Your email</label>
    <input id="beta-email" name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" value="${esc(email)}">
    <label for="beta-pass" class="sr-only">Choose a password</label>
    <input id="beta-pass" name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password" placeholder="Choose a password (10+ characters)">`}
    <label for="beta-airport" class="sr-only">Home airport</label>
    <input id="beta-airport" name="homeAirport" required maxlength="3" minlength="3" pattern="[A-Za-z]{3}" title="3 letters, for example MSP" autocomplete="off" placeholder="Home airport (3 letters, like MSP)" value="${esc(homeAirport)}">
    <label for="beta-zip" class="sr-only">Home ZIP code</label>
    <input id="beta-zip" name="homeZip" required maxlength="5" minlength="5" pattern="[0-9]{5}" title="5 digits, for example 55449" inputmode="numeric" autocomplete="postal-code" placeholder="Home ZIP code (US, 5 digits)" value="${esc(homeZip)}">
    <p class="ui-tiny ui-muted">Every search starts from your home airport and ZIP. You can change them later on your account page.</p>
    <p class="lgs-agree"><label><input type="checkbox" name="agree" value="on" required><span>I agree to the <a href="/advisor/terms" target="_blank" rel="noopener">Terms of Service and Beta Agreement</a>, and confirm that I have read the <a href="/advisor/privacy" target="_blank" rel="noopener">Privacy Policy</a>. I am 18 or older.</span></label></p>
    <div class="lgs-hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <button type="submit" class="ui-btn ui-btn-primary">Join and start planning</button>
  </form>
  <p class="ui-tiny ui-muted">Already a tester? <a href="/advisor/signin">Sign in</a> with your email and password, or open your personal link. <a href="/privacy#beta-signup">How we use your email</a>.</p>
</section>
<section class="lgs-panel lgs-beta-promise">
  <ul class="lgs-beta-points">
    <li><b>A helper, not a shop.</b> We never sell trips, take bookings or take payments. When you are ready, you book with the provider yourself.</li>
    <li><b>Honest numbers.</b> Every price says if it is confirmed, advertised or an estimate, and where it came from.</li>
    <li><b>Free while in beta.</b> No subscription and no card needed.</li>
    <li><b>An AI-assisted helper, still being tested.</b> It can get things wrong, so check every price with the provider before you book. Some partner links may earn us a small commission at no cost to you. It never changes what we recommend.</li>
  </ul>
</section>
<section aria-label="What it looks like" class="lgs-beta-shots">
${BETA_SHOTS.map((s) => `<figure class="lgs-panel"><img src="${esc(s.src)}" alt="${esc(`Screenshot: ${s.title}`)}" loading="lazy" width="1100" height="${s.src.includes('discover') ? 859 : 773}"><figcaption><b>${esc(s.title)}</b><span>${esc(s.text)}</span></figcaption></figure>`).join('\n')}
</section>
<p class="lgs-center"><a class="ui-btn ui-btn-ghost" href="#signup">Join the beta</a> <a class="ui-btn ui-btn-ghost" href="/">Look around first</a></p>`;
  return page({ title: 'Private beta', body });
}

/** After joining: the personal link to keep, then on to Discover. */
/** A button that opens the tester's own mail app with their link ready to send to themselves. No email service, nothing is sent by us. */
function emailMyLinkButton(email, link) {
  if (!link) return '';
  const subject = encodeURIComponent("My Let's Go Somewhere link");
  const body = encodeURIComponent(`Here is my personal link for Let's Go Somewhere. Open it on any phone or computer to get back to my trips. Keep it private.\n\n${link}`);
  return `<a class="ui-btn ui-btn-ghost ui-btn-sm" href="mailto:${encodeURIComponent(email || '').replace(/%40/g, '@')}?subject=${subject}&amp;body=${body}">Email it to myself</a>`;
}

function betaWelcomePage({ me, link, email = '' }) {
  const body = `${pageHead({ eyebrow: 'Private beta', title: `Welcome, ${me.nickname}!`, sub: 'You are in. Here is the one thing to keep, then you can start planning.' })}
<section class="lgs-panel lgs-welcome">
  <h2 class="lgs-panel-h">Your personal link</h2>
  <p>This phone or computer will remember you for 90 days. To come back on another device, or to carry on later, open this link. Copy it somewhere safe, for example a note or a message to yourself.</p>
  ${link ? `<div class="lgs-copy"><input readonly value="${esc(link)}" aria-label="Your personal link" data-copy-src><button type="button" class="ui-btn ui-btn-primary ui-btn-sm" data-copy>Copy link</button> ${emailMyLinkButton(email, link)}</div>
  <p class="ui-small"><b>Please save it now.</b> If you open the site in a new browser or on a new phone, typing your email will not sign you in (this keeps your trips private). Your link will.</p>
  <p class="ui-tiny ui-muted">Keep it private: anyone with this link can open your trips. You can find it again on your <a href="/advisor/account#beta">account page</a>.</p>` : '<p class="ui-small ui-muted">Your link will be on your <a href="/advisor/account#beta">account page</a>.</p>'}
  <p><a class="ui-btn ui-btn-primary" href="/">Start planning ${icon('arrowRight')}</a></p>
  <p class="ui-small">Free trips: ${esc(Math.max(0, me.tripLimit - me.tripsCreated))} of ${esc(me.tripLimit)}. When you have tried it, please <a href="/advisor/feedback">tell us what you think</a> (about 2 minutes).</p>
</section>`;
  return page({ title: 'Welcome to the beta', body });
}

/** A personal link that does not work (wrong, replaced, or access ended). */
function betaLinkProblemPage() {
  return page({ title: 'Link not working', body: `${pageHead({ eyebrow: 'Private beta', title: 'This personal link does not work' })}
<div class="ui-empty">${icon('lock')}<strong>Please check you copied the whole link</strong><p>A link stops working when a newer one is made, or when beta access ends. Ask the person who shared the beta with you for your current link.</p><a class="ui-btn ui-btn-ghost" href="/beta/register">Back to the beta page</a></div>` });
}

/** The join step of an invitation link: one tap, no password needed (2026-12-05). */
function betaJoinPage({ state, invite = null, error = null, signedInEmail = null }) {
  const MSG = {
    invalid: ['This invitation link does not work', 'Please check you copied the whole link, or ask the person who invited you for a new one.'],
    used: ['This invitation has already been used', 'Each link works once. If it was you, open your personal link or sign in. Otherwise ask for a new link.'],
    expired: ['This invitation has expired', 'Links work for 7 days. Ask the person who invited you for a new one.'],
    revoked: ['This invitation is no longer valid', 'It was revoked or replaced by a newer link. Please use the newest link you were sent, or ask for a new one.'],
  };
  let body;
  if (state !== 'ok') {
    const [h, p] = MSG[state] || MSG.invalid;
    body = `<div class="ui-empty">${icon('lock')}<strong>${esc(h)}</strong><p>${esc(p)}</p><a class="ui-btn ui-btn-ghost" href="/advisor/signin">Sign in</a></div>`;
  } else {
    const needsSignin = error === 'signin';
    body = `<section class="lgs-panel lgs-join">
  <p>Hi ${esc(invite.nickname)}! You are invited to try <b>Let's Go Somewhere</b>, a free travel planning helper. There are no bookings, payments or subscriptions.</p>
  ${needsSignin ? `<p class="flash" role="status">There is already an account for ${esc(invite.email)}. Please <a href="/advisor/signin">sign in</a> to it, then open your invitation link again.</p>` : ''}
  ${error && !needsSignin ? `<p class="error" role="alert">${esc(error === 'noagree' ? 'Please tick the box to agree to the Terms and confirm you have read the Privacy Policy.' : error)}</p>` : ''}
  <form method="post" class="stack">
    <label>Email<input type="email" value="${esc(invite.email)}" readonly aria-readonly="true"></label>
    ${signedInEmail === invite.email ? '<p class="ui-small">You are signed in with this email.</p>' : '<p class="ui-small">No password needed. This device will remember you, and you get a personal link to come back any time.</p>'}
    <p class="lgs-agree"><label><input type="checkbox" name="agree" value="on" required><span>I agree to the <a href="/advisor/terms" target="_blank" rel="noopener">Terms of Service and Beta Agreement</a>, and confirm that I have read the <a href="/advisor/privacy" target="_blank" rel="noopener">Privacy Policy</a>. I am 18 or older.</span></label></p>
    <button class="ui-btn ui-btn-primary" type="submit">Join and start planning</button>
  </form>
  <p class="ui-tiny ui-muted">We keep your nickname, email and the trips you make. <a href="/privacy#private-beta">How we use your data</a>.</p>
</section>`;
  }
  return page({ title: 'Join the private beta', body: `${pageHead({ eyebrow: 'Private beta', title: 'Join Let\'s Go Somewhere' })}
${body}` });
}

/** The beta feedback form (2026-12-05). Every part is optional. */
/** "Before you go" (owner request 2026-12-10): a friendly, optional ask when someone signs out. */
function beforeYouGoPage({ name = '' } = {}) {
  const who = name ? `, ${esc(name)}` : '';
  const body = `<section class="lgs-bye">
    <p class="lgs-bye-sun" aria-hidden="true">☀️</p>
    <h1>Before you go${who}</h1>
    <p class="lgs-bye-lead">This helper is still growing. A few honest words from you help me plan better trips for you next time, and for other travelers too. Thank you for being part of it.</p>
    <form method="post" action="/advisor/signout/feedback" class="lgs-bye-form">
      <fieldset class="lgs-bye-rate"><legend>How was your experience? <span>(1 = not great, 10 = loved it)</span></legend>
        <div class="lgs-bye-scale">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<label><input type="radio" name="score" value="${n}"><span>${n}</span></label>`).join('')}</div>
      </fieldset>
      <label class="lgs-bye-say" for="bye-msg">Anything you would like to tell me? <span>(optional)</span></label>
      <textarea id="bye-msg" name="message" rows="3" maxlength="1000" placeholder="What did you enjoy? What would make it better?"></textarea>
      <div class="lgs-bye-actions">
        <button type="submit" class="ui-btn ui-btn-primary">Send my quick rating and sign out</button>
        <a class="ui-btn ui-btn-primary" href="/advisor/feedback?from=signout">Share a longer review</a>
      </div>
    </form>
    <form method="post" action="/advisor/signout" class="lgs-bye-skip"><button type="submit" class="lgs-linkbtn">No thanks, just sign me out</button></form>
  </section>`;
  return page({ title: 'Before you go', body, bodyClass: 'lgs-bye-page' });
}

/** Shown after signing out from the "Before you go" page. */
function goodbyePage({ thanked = false } = {}) {
  const body = `<section class="lgs-bye">
    <p class="lgs-bye-sun" aria-hidden="true">🌴</p>
    <h1>${thanked ? 'Thank you!' : 'You are signed out'}</h1>
    <p class="lgs-bye-lead">${thanked ? 'Your words are on their way to the site owner. They really help make this better.' : 'Come back any time. Your trips are saved.'}</p>
    <p><a class="ui-btn ui-btn-primary" href="/advisor/signin">Sign in again</a> <a class="ui-btn ui-btn-ghost" href="/">Back to the home page</a></p>
  </section>`;
  return page({ title: 'See you soon', body, bodyClass: 'lgs-bye-page', header: { user: null, admin: false } });
}

function feedbackPage({ trip = null, sent = false, empty = false, features = [], fromSignout = false }) {
  const boxes = (name, label, ph) => `<fieldset class="lgs-fb-boxes"><legend>${esc(label)}</legend>${[1, 2, 3].map((i) => `<label class="sr-only" for="${name}${i}">${esc(label)} ${i}</label><input id="${name}${i}" name="${name}${i}" maxlength="200" placeholder="${esc(`${i}. ${ph}`)}">`).join('')}</fieldset>`;
  const stars = (name, labelText) => `<fieldset class="lgs-fb-rate"><legend>${labelText}</legend>${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}"> ${n}</label>`).join('')}${name === 'rating' ? '' : `<label class="lgs-fb-na"><input type="radio" name="${name}" value="na"> Did not try</label>`}</fieldset>`;
  const body = sent
    ? `${pageHead({ eyebrow: 'Private beta', title: 'Thank you!', sub: 'Your feedback was sent to the site owner. It really helps.' })}
<div class="lgs-panel"><p><a class="ui-btn ui-btn-primary" href="${trip ? `/advisor/trips/${esc(trip.id)}` : '/'}">${trip ? 'Back to your trip' : 'Back to Discover'}</a> <a class="ui-btn ui-btn-ghost" href="/advisor/feedback${trip ? `?trip=${esc(trip.id)}` : ''}">Send more</a></p></div>`
    : `${pageHead({ eyebrow: 'Private beta', title: 'Tell us what you think', sub: `About 2 minutes. Every question is optional: answer only what you like.${trip ? ` About: ${trip.title || 'your trip'}.` : ''}` })}
${empty ? '<p class="error" role="alert">Please answer at least one question before sending.</p>' : ''}
<form method="post" action="/advisor/feedback" class="lgs-panel stack lgs-fb-form">
  ${trip ? `<input type="hidden" name="trip" value="${esc(trip.id)}">` : ''}
  ${fromSignout ? '<input type="hidden" name="from" value="signout">' : ''}
  ${stars('rating', '<b>1.</b> Overall, how is it? (1 = poor, 5 = great)')}
  ${boxes('likes', '2. Three things you like', 'Something you like')}
  ${boxes('wishes', '3. Three things that would be nice to have', 'Something you would add or change')}
  <fieldset class="lgs-fb-features"><legend><b>4.</b> Rate each part you tried (1 = poor, 5 = great)</legend>
    ${features.map((f) => stars(`f_${f.key}`, esc(f.label))).join('\n    ')}
  </fieldset>
  <label><b>5.</b> Anything else?<textarea name="message" maxlength="2000" rows="3" placeholder="What worked, what was confusing, what you wish it did"></textarea></label>
  <button class="ui-btn ui-btn-primary" type="submit">${fromSignout ? 'Send my review and sign out' : 'Send feedback'}</button>
  ${fromSignout ? '<p><button class="lgs-linkbtn" type="submit" formaction="/advisor/signout" formnovalidate>No thanks, just sign me out</button></p>' : ''}
  <p class="ui-tiny ui-muted">Please leave out names, phone numbers and booking numbers. The site owner reads every answer.</p>
</form>`;
  return page({ title: 'Beta feedback', body });
}

function deskPage(key, data = {}) {
  const d = DESK_PAGES[key] || DESK_PAGES.overview;
  const bodies = { overview: deskOverview, insights: deskInsights, evidence: deskEvidence, providers: deskProviders, backlog: deskBacklog, testers: deskTesters };
  const inner = (bodies[key] || deskOverview)(data);
  return page({ title: `Planning Desk · ${d.title}`, bodyClass: 'lgs-desk', body: `${pageHead(d)}\n${inner}` });
}

/** Shown to anyone who is not the site owner. Gives nothing away about what the desk contains. */
function deskDenied({ passwordSet }) {
  return shell.pageDocument({
    title: 'Site owner only',
    header: { active: '', admin: false },
    body: `<div class="ui-page lgs-page">${pageHead({ eyebrow: 'Site owner only', title: 'This page is for the site owner' })}
<div class="ui-empty">${icon('lock')}<strong>Sign in as the site owner to continue</strong><p>${passwordSet ? 'Use the admin password in the sign-in box your browser shows, or sign in with an account that has owner access.' : 'Owner access is turned off on this server.'}</p><a class="ui-btn ui-btn-ocean" href="/">${icon('arrowLeft')} Back to Discover</a></div></div>`,
  });
}

module.exports = { beforeYouGoPage, goodbyePage, pageHead, page, helpPage, betaPublicPage, emailMyLinkButton, betaWelcomePage, betaLinkProblemPage, feedbackPage, tasksPage, companionPage, deskPage, deskDenied, betaJoinPage, profileChips, stageLabel, optionTotal, money, DESK_PAGES };
