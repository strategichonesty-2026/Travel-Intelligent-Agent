/**
 * Shared page shell for every page (2026-12 redesign): the one main header and navigation, the
 * footer, the icon set, page heroes and photo frames. Styling: src/public/ui/site.css. Behavior:
 * src/public/ui/site.js. Every dynamic value goes through esc().
 *
 * The header links keep the existing addresses (/?tab=..., /advisor/trips, /test-center). On the
 * deal-desk pages the caller passes its own link builder so the chosen start date and preferences
 * travel with the links, exactly as the old tab row did.
 */

const { currentRequest } = require('./requestContext');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeHttps(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? esc(url.href) : null;
  } catch {
    return null;
  }
}

/* ---------------- icons (drawn for this app; simple line icons) ---------------- */

const ICONS = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>',
  tent: '<path d="M2 20h20M5 20L12 5l7 15M12 5v15"/>',
  cabin: '<path d="M3 11l9-7 9 7"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/>',
  mountain: '<path d="M2 20l7-12 4 6 3-4 6 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  ship: '<path d="M3 16l1.5 4h15L21 16H3z"/><path d="M6 16v-6h12v6"/><path d="M9 10V6h6v4"/><path d="M12 3v3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .6 3.3 2.4 3.5 5.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  car: '<path d="M3 13l2-6h14l2 6v5H3z"/><path d="M3 13h18"/><circle cx="7.5" cy="15.5" r="1"/><circle cx="16.5" cy="15.5" r="1"/>',
  plane: '<path d="M2 13l20-8-8 16-2.5-6.5z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  wave: '<path d="M2 9c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0"/><path d="M2 15c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0"/>',
  drop: '<path d="M12 3s-6 7-6 11a6 6 0 0012 0c0-4-6-11-6-11z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  pipe: '<path d="M3 7h9a5 5 0 015 5v9"/><path d="M3 12h7a2 2 0 012 2v7"/><path d="M14 21h6"/>',
  shower: '<path d="M5 21V8a4 4 0 018 0"/><path d="M10 9h7"/><path d="M11 13v1M14 13v1M17 13v1M12.5 17v1M15.5 17v1"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.5"/><path d="M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  alert: '<path d="M12 3L2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  trees: '<path d="M8 3l-5 9h3l-3 6h10l-3-6h3z"/><path d="M8 18v3"/><path d="M16 7l-3 5h2l-2 4h8l-2-4h2z"/><path d="M17 16v5"/>',
  fish: '<path d="M3 12c3-5 9-6 13-3l5-3v12l-5-3c-4 3-10 2-13-3z"/><path d="M8 11h.01"/>',
  swim: '<path d="M2 18c2.5-2 4.5-2 7 0s4.5 2 7 0 4.5-2 6 0"/><circle cx="16" cy="6" r="2"/><path d="M4 14l5-5 3 2 3-2"/>',
  hike: '<circle cx="13" cy="4" r="2"/><path d="M9 21l2-6 3 3v3M11 15l1-5 3 2 3 1M12 10l-3 2-1 3"/><path d="M18 13v8"/>',
  umbrella: '<path d="M3 12a9 9 0 0118 0z"/><path d="M12 12v7a2 2 0 01-4 0"/>',
  road: '<path d="M8 3L4 21M16 3l4 18M12 4v3M12 11v3M12 18v2"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 9c0 6-8 11-8 11z"/>',
  dollar: '<path d="M12 2v20M17 6H9.5a3 3 0 000 6h5a3 3 0 010 6H6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.7-4 4-6 8-6s7.3 2 8 6"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  leaf: '<path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15z"/><path d="M5 19l8-8"/>',
  rv: '<rect x="2" y="6" width="15" height="11" rx="2"/><path d="M17 10h3l2 3v4h-5"/><circle cx="6.5" cy="17.5" r="1.5"/><circle cx="17.5" cy="17.5" r="1.5"/><path d="M5 9h4v3H5z"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  falls: '<path d="M4 4h16"/><path d="M7 4v12M12 4v14M17 4v12"/><path d="M3 20c3-2 6-2 9 0s6 2 9 0"/>',
  city: '<path d="M4 21V8l5-3v16M9 21V3h8v18M17 21V10h3v11M2 21h20"/>',
  cactus: '<path d="M10 21V5a2 2 0 014 0v16"/><path d="M10 13H8a2 2 0 01-2-2V8M14 11h2a2 2 0 002-2V6"/><path d="M6 21h12"/>',
  palm: '<path d="M12 21c0-6 0-9-1-12"/><path d="M11 9c-2-3-5-3-7-2 2 0 4 1 5 3M11 9c1-3 4-4 7-3-2 0-4 1-5 3M11 9c-1-2-1-4 1-6M11 9c2-1 5 0 6 2"/><path d="M6 21h12"/>',
  sort: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
  bed: '<path d="M3 18V7M3 13h18v5M21 13a3 3 0 00-3-3h-7v3"/><circle cx="7" cy="10.5" r="1.5"/>',
  fuel: '<path d="M5 21V5a2 2 0 012-2h6a2 2 0 012 2v16M3 21h14M5 10h10"/><path d="M15 8l3 2v7a1.5 1.5 0 003 0v-6l-3-3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};

function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

/* ---------------- navigation ---------------- */

const DESTINATIONS = [
  { id: 'colorado', label: 'Colorado', blurb: 'Rocky Mountains, scenic drives, hiking' },
  { id: 'niagara', label: 'Niagara Falls & Great Lakes', blurb: 'Waterfalls, lakes and waterfronts' },
  { id: 'mexico', label: 'Mexico', blurb: 'Cancún, Riviera Maya, Puerto Vallarta' },
  { id: 'socal', label: 'Southern California', blurb: 'San Diego coast and Palm Springs' },
  { id: 'florida', label: 'Florida', blurb: 'Beaches, Miami, Orlando, Gulf Coast' },
  { id: 'southwest', label: 'Arizona & Nevada', blurb: 'Desert, Phoenix, Scottsdale, Las Vegas' },
];
const DESTINATION_IDS = DESTINATIONS.map((d) => d.id);

const TAB_IDS = ['discover', 'camping', 'getaways', ...DESTINATION_IDS, 'cruise', 'profile'];

/* Two experiences, one app (Let's Go Somewhere UI, 2026-12-03, from the owner's prototype):
   the customer menu (4 main items + "More ways to explore") and the owner's Planning Desk menu. */
const CUSTOMER_NAV = [
  { id: 'advisor', label: 'Discover', href: '/', icon: 'compass' },
  { id: 'trips', label: 'My Trips', href: '/advisor/trips', icon: 'heart' },
  { id: 'tasks', label: 'My Tasks', href: '/my-tasks', icon: 'clipboard' },
  { id: 'companion', label: 'Travel Companion', href: '/companion', icon: 'pin' },
];
const DESK_NAV = [
  { id: 'desk-overview', label: 'Overview', href: '/planning-desk', icon: 'list' },
  { id: 'desk-insights', label: 'Customer Insights', href: '/planning-desk/insights', icon: 'users' },
  { id: 'desk-evidence', label: 'Research & Evidence', href: '/planning-desk/evidence', icon: 'search' },
  { id: 'desk-providers', label: 'Provider Monitoring', href: '/planning-desk/providers', icon: 'bolt' },
  { id: 'test-center', label: 'Test Center', href: '/test-center', icon: 'check' },
  { id: 'desk-backlog', label: 'Improvement Backlog', href: '/planning-desk/backlog', icon: 'sparkle' },
  { id: 'desk-testers', label: 'Beta testers', href: '/planning-desk/testers', icon: 'users' },
];
const DESK_IDS = [...DESK_NAV.map((n) => n.id), 'desk-admin'];

/** Which menu item is the current page, worked out from the address. */
function activeFromRequest(req) {
  if (!req) return '';
  const p = req.path || '';
  if (p.startsWith('/test-center')) return 'test-center';
  if (p.startsWith('/planning-desk')) {
    const sub = p.split('/')[2] || '';
    return ({ '': 'desk-overview', insights: 'desk-insights', evidence: 'desk-evidence', providers: 'desk-providers', backlog: 'desk-backlog', testers: 'desk-testers' })[sub] || 'desk-overview';
  }
  if (p.startsWith('/advisor/admin')) return 'desk-admin';
  if (p.startsWith('/my-tasks')) return 'tasks';
  if (p.startsWith('/companion')) return 'companion';
  if (p.startsWith('/advisor/trips') || p === '/advisor/account') return 'trips';
  if (p === '/advisor/privacy') return 'privacy';
  if (p === '/' || p === '') {
    const tab = typeof req.query?.tab === 'string' ? req.query.tab : '';
    if (TAB_IDS.includes(tab)) return tab;
    const dealKeys = ['filter', 'sort', 'dir', 'page', 'startDate', 'preferences', 'showExcluded', 'saved'];
    if (dealKeys.some((k) => req.query?.[k] !== undefined)) return 'discover';
    return 'advisor';
  }
  if (p === '/advisor' || p === '/advisor/') return 'advisor';
  return '';
}

function defaultHref(tabId) {
  return `/?tab=${encodeURIComponent(tabId)}`;
}

function profileSummary() {
  try {
    // Lazy require keeps this view module free of service dependencies at load time.
    const p = require('../services/profileService').getProfile();
    return { homeZip: p.homeZip, travelers: p.travelers, airport: p.airport };
  } catch {
    return null;
  }
}

/** The name shown top right: the Advisor account's name, else its email name, else a role word. */
function displayName(user, passwordAdmin) {
  const name = String(user?.name || '').trim();
  if (name) return name.slice(0, 40);
  const email = String(user?.email || '');
  if (email.includes('@')) return email.split('@')[0].slice(0, 40);
  return passwordAdmin ? 'Site owner' : 'Guest';
}

function travelersText(n) {
  const num = Number(n);
  return `${esc(n)} traveler${num === 1 ? '' : 's'}`;
}

/**
 * The "who" box top right: name plus the research base (travelers and airport). Opens a small
 * panel to change the base. The quick form posts to the existing POST /profile (same fields as
 * the Profile page), so it is offered only when the admin password is signed in, the same rule
 * the Profile form already has. Everyone else gets a link to the full Profile page.
 */
function whoBox({ profile, user, passwordAdmin, profileHref }) {
  const name = displayName(user, passwordAdmin);
  const initial = name.charAt(0).toUpperCase() || '?';
  const base = profile ? `Base: ${travelersText(profile.travelers)} · from ${esc(profile.airport)}` : 'Base not set';
  const short = profile ? `${esc(profile.travelers)} · ${esc(profile.airport)}` : '';
  const editor = profile && passwordAdmin
    ? `<form class="sh-who-form" method="post" action="/profile">
        <div class="sh-who-fields">
          <label>Travelers<input type="number" name="travelers" min="1" value="${esc(profile.travelers)}" inputmode="numeric"></label>
          <label>Airport<input type="text" name="airport" value="${esc(profile.airport)}" maxlength="4" autocapitalize="characters"></label>
          <label>Home ZIP<input type="text" name="homeZip" value="${esc(profile.homeZip)}" maxlength="10" inputmode="numeric"></label>
        </div>
        <div class="sh-who-actions"><button type="submit" class="ui-btn ui-btn-primary ui-btn-sm">Save</button><a class="ui-btn ui-btn-ghost ui-btn-sm" href="${esc(profileHref)}">Full profile</a></div>
      </form>`
    : `<div class="sh-who-actions"><a class="ui-btn ui-btn-primary ui-btn-sm" href="${esc(profileHref)}">Edit in Profile</a></div>${passwordAdmin ? '' : (user ? '' : '<p class="sh-who-note">Changing the base needs the site owner sign-in.</p>')}`;
  return `<details class="sh-who">
      <summary class="sh-who-btn" title="Your research base. Select to change it."><span class="sh-avatar" aria-hidden="true">${esc(initial)}</span><span class="sh-who-text"><strong class="sh-who-name">${esc(name)}</strong><span class="sh-who-base">${base}</span><span class="sh-who-short" aria-hidden="true">${short}</span></span><span class="chev" aria-hidden="true"></span></summary>
      <div class="sh-who-pop">
        <p class="sh-who-h">Your research base</p>
        <p class="sh-who-note">Every search starts from here.${profile ? ` Now: <span class="sh-profile-text">Home ${esc(profile.homeZip)}${(() => { try { const l = require('../geo/usGeo').placeLabel(profile.homeZip); return l ? ` (${esc(l)})` : ''; } catch { return ''; } })()} · ${travelersText(profile.travelers)} · ${esc(profile.airport)}</span>` : ''}</p>
        ${editor}
        ${user && !passwordAdmin ? (() => { try { const me = require('../experience/beta').myBeta(user.id); if (!me || me.tripLimit == null) return ''; const left = Math.max(0, me.tripLimit - me.tripsCreated); return `<p class="sh-who-trips"><strong>${left} of ${me.tripLimit}</strong> free trips left</p>`; } catch { return ''; } })() : ''}
        ${user ? `<p class="sh-who-note sh-who-acct"><a href="/advisor/account">Account</a> · signed in as ${esc(user.email || '')}</p>` : ''}
      </div>
    </details>`;
}

/**
 * opts.active      header item id ('advisor', 'discover', ..., 'trips', 'test-center', 'profile')
 * opts.hrefFor     (tabId) => href for deal-desk tabs (keeps startDate/preferences)
 * opts.user        signed-in Advisor user (or null)
 * opts.admin       true to show the admin-only Quality & Test Center link
 * Anything not given is read from the current request.
 *
 * Layout (2026-12 update): top row = brand, name and research base, account; second row = the
 * main menu, always horizontal on tablets and computers (it wraps if it must). Only phones
 * (720px and narrower) fold the menu behind the Menu button.
 */
function siteHeader(opts = {}) {
  const req = currentRequest();
  let admin = opts.admin;
  let user = opts.user;
  if (admin === undefined || user === undefined) {
    const { isSiteAdmin, sessionUser } = require('../middleware/siteAdmin');
    if (user === undefined) user = req ? sessionUser(req) : null;
    if (admin === undefined) admin = req ? isSiteAdmin(req) : false;
  }
  let passwordAdmin = false;
  try {
    passwordAdmin = req ? Boolean(require('../middleware/adminAuth').isAdmin(req)) : false;
  } catch {
    passwordAdmin = false;
  }
  const active = opts.active !== undefined ? opts.active : activeFromRequest(req);
  const hrefFor = (id) => {
    const h = opts.hrefFor ? opts.hrefFor(id) : defaultHref(id);
    return h.startsWith('?') ? `/${h}` : h;
  };
  let profile = opts.profile !== undefined ? opts.profile : profileSummary();
  // A signed-in customer sees THEIR home airport and ZIP here, not the site's default base.
  let accountHref = null;
  if (user && !passwordAdmin && profile) {
    try {
      const mine = require('../experience/travelProfile').get(user.id);
      profile = { ...profile, ...(mine.homeAirport ? { airport: mine.homeAirport } : {}), ...(mine.homeZip ? { homeZip: mine.homeZip } : {}) };
      accountHref = '/advisor/account';
    } catch {
      // keep the site base
    }
  }
  // The Planning Desk menu is shown only to the site owner, and only on owner pages.
  const desk = Boolean(admin) && DESK_IDS.includes(active);
  const cur = (id) => (active === id ? ' aria-current="page"' : '');
  const link = (id, label, href, iconName, extra = '', labelHtml = null) => `<a class="sh-link${extra}" href="${esc(href)}"${cur(id)}>${icon(iconName)}<span>${labelHtml || esc(label)}</span></a>`;
  const destCurrent = DESTINATION_IDS.includes(active);
  const navItem = (n) => link(n.id, n.label, n.href, n.icon, n.id === 'test-center' ? ' sh-admin' : '');

  const customerMenu = `<p class="sh-side-label">Your travel</p>
      ${CUSTOMER_NAV.map(navItem).join('\n      ')}
      <p class="sh-side-label">More ways to explore</p>
      ${link('discover', 'Deal board', hrefFor('discover'), 'search')}
      ${link('camping', 'Camping', hrefFor('camping'), 'tent')}
      ${link('getaways', 'Getaways', hrefFor('getaways'), 'cabin')}
      <details class="sh-dd${destCurrent ? ' is-current' : ''}">
        <summary>${icon('globe')}<span>${destCurrent ? esc(DESTINATIONS.find((d) => d.id === active).label) : 'Destinations'}</span><span class="chev" aria-hidden="true"></span></summary>
        <div class="sh-dd-menu">
          ${DESTINATIONS.map((d) => `<a href="${esc(hrefFor(d.id))}"${cur(d.id)}>${esc(d.label)}<span>${esc(d.blurb)}</span></a>`).join('')}
        </div>
      </details>
      ${link('cruise', 'Cruise', hrefFor('cruise'), 'ship')}
      <p class="sh-side-label">You</p>
      ${admin ? link('profile', 'Profile', hrefFor('profile'), 'user') : ''}
      ${link('privacy', 'Privacy and your data', '/privacy', 'shield')}
      ${admin ? link('test-center', 'Quality & Test Center', '/test-center', 'clipboard', ' sh-admin', '<span class="sh-long">Quality &amp; </span>Test Center') : ''}
      <div class="sh-side-note"><strong>Your plans stay yours.</strong> Explore at your pace. No pressure to book.</div>`;
  const deskMenu = `<p class="sh-side-label">Planning Desk</p>
      ${DESK_NAV.map(navItem).join('\n      ')}
      <p class="sh-side-label">Owner tools</p>
      ${link('desk-admin', 'Usage, prices and backups', '/advisor/admin', 'lock')}
      ${link('advisor', 'Back to the customer site', '/', 'arrowLeft')}
      <div class="sh-side-note"><strong>Site owner only.</strong> Customers never see this menu.</div>`;
  const modeSwitch = admin
    ? `<nav class="sh-mode" aria-label="Choose experience"><a href="/"${desk ? '' : ' aria-current="true"'}>Customer</a><a href="/planning-desk"${desk ? ' aria-current="true"' : ''}>Planning Desk</a></nav>`
    : '';
  const bottomItems = desk ? DESK_NAV.filter((n) => ['desk-overview', 'desk-insights', 'test-center', 'desk-backlog'].includes(n.id)) : CUSTOMER_NAV;

  return `<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header" data-active="${esc(active)}" data-mode="${desk ? 'desk' : 'customer'}">
  <div class="sh-inner">
    <a class="sh-brand" href="/" aria-label="Let's Go Somewhere, home"><span class="sh-mark" aria-hidden="true">${icon('compass')}</span><span class="sh-brand-text">Let's Go Somewhere<small>${desk ? 'Planning Desk' : 'Your travel sidekick'}</small></span></a>
    <div class="sh-tools">
      ${modeSwitch}
      ${user || passwordAdmin ? whoBox({ profile, user, passwordAdmin, profileHref: accountHref || hrefFor('profile') }) : ''}
      <span class="sh-desktop-only">${user
    ? `<form class="sh-account-form" method="get" action="/advisor/before-you-go"><button type="submit">Sign out</button></form>`
    : '<a class="sh-join" href="/beta/register">New here? <strong>Join the beta</strong></a><a class="sh-account" href="/advisor/signin">Sign in</a>'}</span>
      <button class="sh-toggle" type="button" aria-expanded="false" aria-controls="site-nav"><span class="sh-burger" aria-hidden="true"></span><span class="sh-toggle-text">Menu</span></button>
    </div>
  </div>
  <nav class="sh-nav" id="site-nav" aria-label="Main">
      ${desk ? deskMenu : customerMenu}
      <div class="sh-mobile-only">
        ${admin ? (desk ? `<a class="sh-link" href="/">${icon('compass')}<span>Customer view</span></a>` : `<a class="sh-link sh-admin" href="/planning-desk">${icon('lock')}<span>Planning Desk</span></a>`) : ''}
        ${user ? `<a class="sh-link" href="/advisor/account">${icon('user')}<span>Account (${esc(user.email || '')})</span></a><form class="sh-account-form sh-link-form" method="get" action="/advisor/before-you-go"><button type="submit" class="sh-link">${icon('arrowLeft')}<span>Sign out</span></button></form>` : `<a class="sh-link" href="/beta/register">${icon('compass')}<span>New here? Join the beta</span></a><a class="sh-link" href="/advisor/signin">${icon('lock')}<span>Sign in</span></a>`}
      </div>
  </nav>
</header>
${desk ? '' : helpWidget({ signedIn: Boolean(user) })}
<nav class="sh-bottom" aria-label="Quick menu">
  ${bottomItems.map((n) => `<a href="${esc(n.href)}"${cur(n.id)}>${icon(n.icon)}<span>${esc(n.label.replace('Travel Companion', 'Companion').replace('Customer Insights', 'Insights').replace('Improvement Backlog', 'Backlog'))}</span></a>`).join('')}
</nav>`;
}

/**
 * "Need help?" (customer pages only): one button with two choices, website help and the trip
 * advisor chat, so there is never a second floating chat button. Answers come from POST /api/help/ask (the site's own
 * help text). Without JavaScript the button is a plain link to the /help page.
 */
function helpWidget({ signedIn = false } = {}) {
  const { SUGGESTIONS } = require('../experience/helpKnowledge');
  // "Share feedback" (owner request 2026-12-05): testers can leave feedback from any page, any time.
  const feedback = signedIn ? `<a class="feedback-launch" href="/advisor/feedback">${icon('heart')}<span>Share feedback</span></a>\n` : '';
  return `${feedback}<a class="help-launch" href="/help" data-help-toggle aria-controls="help-panel" aria-expanded="false">${icon('sparkle')}<span>Need help?</span></a>
<section class="help-panel" id="help-panel" aria-label="Need help?" hidden>
  <div class="help-head"><div><b>Need help?</b><small>Choose what you need</small></div><button type="button" class="help-close" data-help-close aria-label="Close">${icon('x')}</button></div>
  <div class="help-choices">
    <a class="help-choice" href="#help-site" data-help-site>${icon('search')}<span>Help using Let's Go Somewhere<small>How the website works, where things are</small></span></a>
    <a class="help-choice" href="/advisor/trips/latest" data-open-advisor>${icon('compass')}<span>Talk to my Travel Advisor<small>Ask about your trip, change budget or dates</small></span></a>
  </div>
  <div class="help-body" data-help-log aria-live="polite" id="help-site">
    <p class="help-intro">I can help you find your way around, explain a price label, or take you to the right place.</p>
    <div class="help-suggestions">${SUGGESTIONS.map((q) => `<button type="button" data-help-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <p class="help-msg bot">Hi! What are you trying to do today?</p>
  </div>
  <form class="help-compose" data-help-form action="/help" method="get"><label for="help-input" class="sr-only">Your question</label><input id="help-input" name="q" maxlength="300" autocomplete="off" placeholder="Ask how the website works"><button type="submit">Send</button></form>
</section>`;
}

/* ---------------- collapsible page sections ---------------- */

/**
 * One main page section that starts CLOSED with a one-line summary, so a page shows every
 * feature at a glance. Native <details>: works without JavaScript.
 *   id, iconName, title, summary (HTML, already escaped), pill (text), pillCls, open, body (HTML), cls
 */
function section({ id = '', iconName = 'list', title, summary = '', pill = '', pillCls = '', open = false, body = '', cls = '', attrs = '' }) {
  return `<details class="ui-sec${cls ? ` ${esc(cls)}` : ''}"${id ? ` id="${esc(id)}"` : ''}${open ? ' open' : ''}${attrs ? ` ${attrs}` : ''}>
    <summary><span class="ui-sec-ic" aria-hidden="true">${icon(iconName)}</span><span class="ui-sec-title"><h2>${esc(title)}</h2>${summary ? `<span class="ui-sec-sum">${summary}</span>` : ''}</span><span class="ui-sec-side">${pill !== '' && pill != null ? `<span class="ui-pill ${esc(pillCls)}">${esc(pill)}</span>` : ''}<span class="ui-sec-lbl"><span class="when-closed">Open</span><span class="when-open">Close</span></span></span></summary>
    <div class="ui-sec-body">${body}</div>
  </details>`;
}

/** "N sections, all closed · Open all · Close all" line above a page's sections. */
function sectionsBar(scopeSel, count) {
  return `<div class="ui-sec-bar"><span>${esc(count)} section${count === 1 ? '' : 's'} · select a title to open it</span><span class="ui-sec-bar-btns"><button type="button" class="ui-linkbtn" data-sections="${esc(scopeSel)}" data-sections-open="1">Open all</button><button type="button" class="ui-linkbtn" data-sections="${esc(scopeSel)}" data-sections-open="0">Close all</button></span></div>`;
}

function siteFooter() {
  return `<footer class="site-footer">
  <div class="site-footer-inner">
    <p>Let's Go Somewhere is an independent travel advisor. We do not take bookings or payments: booking links go to the provider. Rankings come only from your preferences and the evidence shown; no commissions or paid placement affect them.</p>
    <p id="affiliate-disclosure">Affiliate disclosure: some links to Aviasales (through Travelpayouts) and Viator are partner links. If you book through them, we may earn a small commission at no extra cost to you. Commissions never change which trips we recommend, how they are ranked, or which prices we show.</p>
    <p><a href="/privacy">Privacy and your data</a> · what we store, how long we keep it, and how to download or delete it.</p>
    <p>Photos: Wikimedia Commons contributors and other credited photographers, under the licenses shown on each photo. Destination photos show the area, not a specific hotel, resort or campsite. Map data © OpenStreetMap contributors. ZIP code places: GeoNames (CC BY 4.0). Airports: OurAirports (public domain). Weather data by <a href="https://open-meteo.com/" rel="noopener">Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">CC BY 4.0</a>).</p>
  </div>
</footer>`;
}

/** The <link>/<script> tags every page needs for the shared design. */
function headAssets() {
  return '<link rel="stylesheet" href="/ui/site.css">\n<script src="/ui/site.js" defer></script>';
}

/* ---------------- photos ---------------- */

function creditLine(photo) {
  const source = safeHttps(photo.sourcePage);
  const license = photo.licenseUrl && safeHttps(photo.licenseUrl);
  return `${source ? `<a href="${source}" target="_blank" rel="noopener">${esc(photo.attribution)}</a>` : esc(photo.attribution)} · ${license ? `<a href="${license}" target="_blank" rel="noopener">${esc(photo.license)}</a>` : esc(photo.license || 'license unknown')} · ${esc(photo.provider)}`;
}

/**
 * A photo frame for cards. With no photo it shows a designed color panel with an icon instead,
 * so nothing looks broken and nothing pretends to be a photo of the place.
 */
function mediaFigure(photo, { theme = 'theme-ocean', iconName = 'compass', fallbackText = '', eager = false, sizes = '(max-width: 720px) 92vw, 420px' } = {}) {
  if (!photo || !photo.url) {
    return `<div class="ui-media is-fallback ${esc(theme)}" role="img" aria-label="${esc(fallbackText || 'No photo available')}"><div class="ui-fallback-inner">${icon(iconName)}${fallbackText ? `<span>${esc(fallbackText)}</span>` : ''}</div></div>`;
  }
  return `<figure class="ui-media" data-fallback-theme="${esc(theme)}">
    <img src="${esc(photo.url)}" ${photo.srcset ? `srcset="${esc(photo.srcset)}" sizes="${esc(sizes)}"` : ''} alt="${esc(photo.altText || photo.label || '')}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"${photo.width && photo.height ? ` width="${esc(photo.width)}" height="${esc(photo.height)}"` : ''}>
    ${photo.label ? `<span class="ui-media-label">${esc(photo.label)}</span>` : ''}
    <figcaption>${creditLine(photo)}</figcaption>
  </figure>`;
}

/**
 * Large photo header for a page. opts: eyebrow, title, lede, photo, theme, size ('compact'|'tall'),
 * actions (HTML), iconName.
 */
function pageHero({ eyebrow = '', title, lede = '', photo = null, theme = 'theme-ocean', size = '', actions = '', iconName = 'compass' }) {
  const hasPhoto = Boolean(photo && photo.url);
  return `<section class="page-hero ${esc(size)} ${esc(theme)}${hasPhoto ? '' : ' no-photo'}">
    ${hasPhoto ? `<figure class="page-hero-media"><img src="${esc(photo.url)}" ${photo.srcset ? `srcset="${esc(photo.srcset)}" sizes="100vw"` : ''} alt="${esc(photo.altText || photo.label || '')}" loading="eager" decoding="async" fetchpriority="high"></figure>
    ${photo.label ? `<span class="page-hero-label">${esc(photo.label)}</span>` : ''}
    <p class="page-hero-credit">${creditLine(photo)}</p>` : ''}
    <div class="page-hero-copy">
      ${eyebrow ? `<p class="eyebrow">${icon(iconName)}${esc(eyebrow)}</p>` : ''}
      <h1>${esc(title)}</h1>
      ${lede ? `<p class="lede">${lede}</p>` : ''}
      ${actions ? `<div class="page-hero-actions">${actions}</div>` : ''}
    </div>
  </section>`;
}

/**
 * Full HTML document for pages that are not built by the Advisor layout (deal desk, Test Center).
 */
function pageDocument({ title, body, headExtra = '', bodyClass = '', header = {} }) {
  return `<!doctype html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Let's Go Somewhere</title>
<meta name="description" content="Your personal travel advisor: researched trips, honest prices and evidence, and links to book with the provider.">
${headAssets()}
${headExtra}
</head>
<body class="ui ${esc(bodyClass)}">
${siteHeader(header)}
<main id="main">
${body}
</main>
${siteFooter()}
</body>
</html>`;
}

module.exports = {
  esc, safeHttps, icon, ICONS, DESTINATIONS, CUSTOMER_NAV, DESK_NAV, siteHeader, section, sectionsBar, displayName, siteFooter, headAssets, pageHero, mediaFigure, creditLine, pageDocument, activeFromRequest,
};
