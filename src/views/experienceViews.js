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

function page({ title, body, bodyClass = '' }) {
  return shell.pageDocument({ title, body: `<div class="ui-page lgs-page">${body}</div>`, bodyClass: `lgs ${bodyClass}` });
}

/** Stage 1 placeholder: an honest "being built" panel with links that already work. */
function comingSoon({ iconName, heading, text, links = [] }) {
  return `<div class="ui-empty lgs-soon">${icon(iconName)}<strong>${esc(heading)}</strong><p>${esc(text)}</p>${links.length ? `<p class="lgs-soon-links">${links.map((l) => `<a class="ui-btn ui-btn-ghost ui-btn-sm" href="${esc(l.href)}">${esc(l.label)}</a>`).join(' ')}</p>` : ''}</div>`;
}

function tasksPage() {
  return page({
    title: 'My Tasks',
    body: `${pageHead({ eyebrow: 'Your preparation', title: 'My Tasks', sub: 'A simple checklist that grows with your trip.' })}
${comingSoon({ iconName: 'clipboard', heading: 'Your trip checklist is coming next', text: 'Soon you will see tasks for each saved trip here, like checking your passport or comparing flights. Your saved trips are already in My Trips.', links: [{ href: '/advisor/trips', label: 'Open My Trips' }, { href: '/', label: 'Plan a trip' }] })}`,
  });
}

function companionPage() {
  return page({
    title: 'Travel Companion',
    body: `${pageHead({ eyebrow: 'Your trip, in one place', title: 'Travel Companion', sub: 'When your plans are confirmed, keep the important details close at hand.' })}
${comingSoon({ iconName: 'pin', heading: 'Your trip details will live here', text: 'Itinerary, booking details, addresses, packing list and useful links for the trip you choose.', links: [{ href: '/advisor/trips', label: 'Open My Trips' }] })}`,
  });
}

const DESK_PAGES = {
  overview: { eyebrow: 'Travel planning desk', title: 'Planning Desk overview', sub: 'Site health, customer activity, research and alerts in one place.', iconName: 'list' },
  insights: { eyebrow: 'Customer insights', title: 'Understand the customer journey', sub: 'Where people start, get stuck and leave. Anonymous, privacy-first.', iconName: 'users' },
  evidence: { eyebrow: 'Research & evidence', title: 'Know what our research shows', sub: 'Sources, freshness and the evidence behind each price.', iconName: 'search' },
  providers: { eyebrow: 'Provider monitoring', title: 'Know when a source needs attention', sub: 'Provider availability, errors, response times and data freshness.', iconName: 'bolt' },
  backlog: { eyebrow: 'Continuous improvement', title: 'Improvement Backlog', sub: 'A prioritized list built from real test results and customer feedback.', iconName: 'sparkle' },
};

function deskPage(key) {
  const d = DESK_PAGES[key] || DESK_PAGES.overview;
  return page({
    title: `Planning Desk · ${d.title}`,
    bodyClass: 'lgs-desk',
    body: `${pageHead(d)}
${comingSoon({ iconName: d.iconName, heading: 'This Planning Desk page is being built', text: 'It will show only real data from this site, never sample numbers. Until then, use the tools that already work.', links: [{ href: '/test-center', label: 'Test Center' }, { href: '/advisor/admin', label: 'Usage, prices and backups' }] })}`,
  });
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

module.exports = { pageHead, page, tasksPage, companionPage, deskPage, deskDenied, DESK_PAGES };
