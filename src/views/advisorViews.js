/**
 * Server-rendered HTML for the advisor (same approach as the existing dashboard: template strings,
 * no new frontend framework). Styling lives in src/public/advisor/advisor.css and behavior in
 * advisor.js, both served from this site so the strict Content Security Policy stays on.
 * Every dynamic value goes through esc().
 */

const { STATUS_LABEL } = require('../advisor/evidence');

const DASHBOARD_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'mytrip', label: 'My Trip' },
  { id: 'compare', label: 'Compare Trips' },
  { id: 'flights', label: 'Flights' },
  { id: 'stays', label: 'Hotels & Cruises' },
  { id: 'itinerary', label: 'Itinerary' },
  { id: 'budget', label: 'Budget' },
  { id: 'quotes', label: 'Advisor Quotes' },
  { id: 'food', label: 'Food & Experiences' },
  { id: 'sources', label: 'Research & Sources' },
  { id: 'history', label: 'History' },
];

// The PDF keeps only the summary sections; evidence and source lists stay on the website.
// The PDF is the short customer report (overview: top 3, costs, next step).
// Compare and Budget detail print only as an appendix when asked for (2026-12-07).
const PRINTED_TABS = ['overview'];
const APPENDIX_TABS = ['compare', 'budget'];

const EXAMPLES = [
  'Find a quiet waterfront cabin within 90 minutes of Minneapolis for two adults, under $200 per night, in July.',
  'Compare Cancun, Florida and a Caribbean cruise for two adults in January, with a total budget of $2,000.',
  'Plan a five-day Colorado road trip for two adults with scenic drives, mountain views and hiking.',
  'We are two adults from Minneapolis. Find a warm beach vacation in January. Our total budget is $2,000. We enjoy spicy food, beautiful beaches and relaxation. We prefer ocean-view or balcony accommodation. We are open to cruises and all-inclusive resorts.',
  'Family of four from Chicago, 5 nights in March, about $1,000 per person, beach hotel with a pool.',
  'Couple from Minneapolis, first cruise, January 2027 weeks 2 or 3, around $1,500 total, Bahamas or Mexico.',
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeHref(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? esc(url.href) : null;
  } catch {
    return null;
  }
}

function money(n, currency = 'USD') {
  if (n == null || !Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : '';
  return `${sign}${currency === 'USD' ? '$' : `${esc(currency)} `}${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
}

/** A unit price with its cents when it has any ($18.50, never a rounded $19). */
function unitMoney(n, currency = 'USD') {
  if (n == null || !Number.isFinite(n)) return '—';
  const { exactMoney } = require('../advisor/costCalculator');
  return esc(exactMoney(n, currency));
}

/** How a line is counted: exactly the calculation used for its total (Test 5.1 fix). */
function calcHtml(l, currency = 'USD') {
  if (l.calc) return esc(l.calc);
  if (l.unitAmount == null) return esc(l.quantityNote || '');
  // Reports saved before the fix have no calc text: rebuild it from the same numbers.
  return `${unitMoney(l.unitAmount, currency)} ${esc((l.basis || '').replace(/_/g, ' '))} × ${esc(l.multiplier)}${l.total != null ? ` = ${unitMoney(l.total, currency)}` : ''}`;
}

function statusBadge(status, { stale = false, customer = false } = {}) {
  // A price the customer entered or pasted is CUSTOMER_PROVIDED: unverified until they confirm it.
  const label = customer ? `Customer-provided · ${status === 'UNVERIFIED' ? 'unverified' : 'confirmed by you'}` : (STATUS_LABEL[status] || 'Unverified');
  return `<span class="badge st-${esc(String(status || 'UNVERIFIED').toLowerCase())}" title="Price status: ${esc(label)}">${esc(label)}${stale ? ' · needs refresh' : ''}</span>`;
}

/**
 * The total for an option, honestly (Customer Test 1, 2026-12-03). When the main price (hotel,
 * cabin or flights) is missing, the total is shown as unknown and the partial sum only as
 * "known so far", never as the vacation's cost. Works on a cost, a proposal summary or a snapshot.
 */
function totalHtml(c, { badge = true } = {}) {
  if (!c) return '—';
  if (c.headline?.state === 'unknown') {
    return `<span class="total-unknown"><strong>${esc(c.headline.text)}</strong></span><br><span class="small muted">Known so far: ${money(c.total, c.currency)} (not the full cost)</span>`;
  }
  return `${c.totalLabel === 'at least' ? 'at least ' : ''}${money(c.total, c.currency)}${badge && c.status ? ` ${statusBadge(c.status)}` : ''}`;
}

function layout({ title, body, user, active = '', bodyClass = '' }) {
  const shell = require('./shell');
  const headerActive = { home: 'advisor', trips: 'trips', account: 'trips' }[active] ?? undefined;
  const main = /<main\b[^>]*\bid=/.test(body) ? body : body.replace('<main ', '<main id="main" ');
  return `<!doctype html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Let's Go Somewhere</title>
<meta name="description" content="Your personal AI travel advisor. Tell us what vacation you want, and we research destinations, flights, cruises, resorts and hotels, calculate the complete cost, and recommend the best option.">
${shell.headAssets()}
<link rel="stylesheet" href="/advisor/assets/advisor.css">
<link rel="stylesheet" href="/advisor/vendor/leaflet/leaflet.css">
<script src="/advisor/vendor/leaflet/leaflet.js" defer></script>
<script src="/advisor/assets/advisor.js" defer></script>
</head>
<body class="ui ${esc(bodyClass)}">
${shell.siteHeader({ user: user || null, active: headerActive })}
${main}
${shell.siteFooter()}
</body>
</html>`;
}

/* ---------------- images ---------------- */

function imageFigure(img, { size = 'card', eager = false } = {}) {
  if (!img) return '';
  const sizes = size === 'hero' ? '100vw' : '(max-width: 720px) 92vw, 420px';
  const matchClass = { EXACT_SUBJECT: 'm-exact', DESTINATION: 'm-dest', ILLUSTRATIVE: 'm-illus' }[img.match] || 'm-illus';
  const source = safeHref(img.sourcePage);
  return `<figure class="photo ${matchClass}">
  <img src="${esc(img.url)}" ${img.srcset ? `srcset="${esc(img.srcset)}" sizes="${sizes}"` : ''} alt="${esc(img.altText)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async" ${img.width && img.height ? `width="${esc(img.width)}" height="${esc(img.height)}"` : ''} data-subject="${esc(`${img.subjectType}:${img.subjectId}`)}" data-image-id="${esc(img.id)}">
  <span class="photo-label">${esc(img.label)}</span>
  <figcaption>${source ? `<a href="${source}" target="_blank" rel="noopener">${esc(img.attribution)}</a>` : esc(img.attribution)} · ${img.licenseUrl && safeHref(img.licenseUrl) ? `<a href="${safeHref(img.licenseUrl)}" target="_blank" rel="noopener">${esc(img.license)}</a>` : esc(img.license || 'license unknown')} · ${esc(img.provider)}</figcaption>
</figure>`;
}

function placeholder(name, reason) {
  return `<figure class="photo placeholder" role="img" aria-label="No verified photo of ${esc(name)}">
  <div class="ph-inner"><span class="ph-icon" aria-hidden="true">◌</span><strong>No verified photo of ${esc(name)}</strong><span>${esc(reason || 'We only show photos we can attribute to this exact place.')}</span></div>
</figure>`;
}

function gallery(option, { max = 6 } = {}) {
  const imgs = option.images?.images || [];
  if (!imgs.length) {
    const reason = option.images?.status === 'ERROR' ? 'The photo service could not be reached; try again later.' : 'No licensed photo found yet for this exact property.';
    return `<div class="gallery">${placeholder(option.shortName, reason)}</div>`;
  }
  const hasExact = imgs.some((i) => i.match === 'EXACT_SUBJECT');
  return `<div class="gallery" tabindex="0" aria-label="Photos of ${esc(option.shortName)}">${imgs.slice(0, max).map((img, i) => imageFigure(img, { eager: i === 0 })).join('')}</div>
  ${hasExact ? '' : `<p class="note">No licensed photo of ${esc(option.shortName)} itself was found — photos show the destination and are labeled so.</p>`}`;
}

/* ---------------- landing ---------------- */

/* "Not sure where to begin?" starters (owner's prototype). Each one starts a real plan with the
   shared engine; the photo is an already-cached, attributed page photo or a designed color panel. */
const STARTERS = [
  { page: 'mexico', theme: 'theme-beach', icon: 'sun', title: 'Find somewhere warm', blurb: 'Beaches, islands and sunshine.', cta: 'Explore warm places', request: 'Help me find a warm beach destination. I am flexible on where.' },
  { page: 'cruise', theme: 'theme-ocean', icon: 'ship', title: 'Compare cruise options', blurb: 'Ships, routes, cabins and full costs.', cta: 'Explore cruises', request: 'Help me compare cruise options and their total costs.' },
  { page: 'getaways', theme: 'theme-lake', icon: 'cabin', title: 'Take a quiet getaway', blurb: 'Cabins, lakes and peaceful stays.', cta: 'Explore getaways', request: 'Help me find a quiet cabin getaway by the water.' },
];
const CHIPS = [
  ['sun', 'Warm beach getaway', 'Find a relaxing beach getaway for two in February.'],
  ['ship', 'Cruise or resort?', 'Help us compare a Caribbean cruise with an all-inclusive resort.'],
  ['cabin', 'Quiet cabin nearby', 'We want a quiet cabin by the water within 90 minutes of Minneapolis.'],
];

/**
 * gate (private beta, 2026-12-05): { registerHref, nickname?, joinAction?, email? } for visitors who
 * cannot plan yet. The trip box becomes an email box with "Sign me up" (owner request 2026-12-05), and a
 * thank-you message replaces the old private-beta notice. joinAction + email: an invitation link (the
 * email is fixed and one tap joins). Other plan buttons on the page show "Please sign up" (site.js);
 * without JavaScript the server answers the same message.
 */
/**
 * The friendly question form, shown when the request names a place the advisor does not know.
 * It says what was understood, fills those answers in, and asks only for the rest.
 */
function guidedForm(guide) {
  if (guide.reason === 'pastdate' && guide.past) {
    const d = guide.past;
    return `<section class="lgs-guided" id="guided" aria-labelledby="guided-h">
    <h2 id="guided-h">${esc(d.month)} ${esc(d.year)} has already passed</h2>
    <p>Did you mean <b>${esc(d.month)} ${esc(d.fixedYear)}</b>? I won't change your date unless you say so.</p>
    <form method="post" action="/plan" class="lgs-guided-form">
      <input type="hidden" name="request" value="${esc(d.suggestion)}">
      <button type="submit" class="ui-btn ui-btn-primary">Yes, use ${esc(d.month)} ${esc(d.fixedYear)}</button>
    </form>
    <p class="ui-small">No? Change the date in the box above and press the button again.</p>
  </section>`;
  }
  const pr = guide.profile || {};
  const when = pr.dates?.label ? String(pr.dates.label).replace(/, weeks? \d+$/, '') : '';
  const from = pr.origin?.city || pr.origin?.airport || '';
  const adults = pr.travelers?.adults || 2;
  const budget = pr.budget?.amount || '';
  const understood = [pr.travelers?.adults ? `${pr.travelers.adults} ${pr.travelers.adults === 1 ? 'person' : 'people'}` : null, from ? `from ${from}` : null, when ? `in ${when}` : null].filter(Boolean).join(', ');
  const HEAD = {
    place: [`${guide.place} sounds lovely, but I can't plan it yet`, `I'm still learning places like ${guide.place}. I don't want to guess, so tell me a little more and I'll find the closest matches I can plan for you. It takes about a minute, and you can skip anything.`],
    dates: ['Just a few quick details', 'To find the best match I need to know when you would like to go. Add that, and anything else you like. You can skip any question.'],
    unclear: ['Let me make sure I get this right', "I want to give you a good answer, so let's start with a few simple questions. You can skip any of them."],
  }[guide.reason || 'place'] || ['Just a few quick details', 'You can skip any question.'];
  const head = HEAD[0];
  const lede = HEAD[1];
  const opts = (list) => list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  return `<section class="lgs-guided" id="guided" aria-labelledby="guided-h">
    <h2 id="guided-h">${esc(head)}</h2>
    <p>${esc(lede)}</p>
    ${understood ? `<p class="ui-small"><b>What I understood so far:</b> ${esc(understood)}.</p>` : ''}
    <form method="post" action="/plan/guided" class="lgs-guided-form">
      <input type="hidden" name="place" value="${esc(guide.place || '')}"><input type="hidden" name="original" value="${esc(guide.original || '')}">
      <label>1. When do you want to go?<input name="when" maxlength="40" value="${esc(when)}" placeholder="for example February 2027"></label>
      <label>2. How many people?<input name="adults" type="number" min="1" max="12" value="${esc(adults)}"></label>
      <label>3. Where are you travelling from?<input name="from" maxlength="40" value="${esc(from)}" placeholder="city or airport"></label>
      <label>4. What is the trip for?<select name="mood"><option value="">Not sure</option>${opts([['relax', 'Relax and unwind'], ['adventure', 'Adventure and outdoors'], ['romance', 'Romance'], ['family', 'Family time'], ['nature', 'Nature and scenery'], ['city', 'City, sights and food']])}</select></label>
      <label>5. About how much can you spend in total?<input name="budget" inputmode="numeric" maxlength="10" value="${esc(budget)}" placeholder="for example 2000, or leave empty"></label>
      <label>6. How would you like to travel?<select name="mode"><option value="">No preference</option>${opts([['fly', 'Fly'], ['drive', 'Drive'], ['cruise', 'Cruise']])}</select></label>
      <label>7. How long?<select name="length"><option value="">Not sure</option>${opts([['a weekend getaway of 2 nights', 'A weekend'], ['3 to 4 nights', '3 to 4 nights'], ['a week', 'About a week'], ['more than a week', 'More than a week']])}</select></label>
      <label>8. What kind of place do you picture?<select name="placeType"><option value="">Surprise me</option>${opts([['beach', 'Beach'], ['mountains', 'Mountains'], ['city', 'City'], ['islands', 'Islands'], ['desert', 'Desert'], ['countryside', 'Quiet countryside']])}</select></label>
      <label>9. Where would you like to stay?<select name="stay"><option value="">No preference</option>${opts([['resort', 'Hotel or resort'], ['cabin', 'Cabin or campsite']])}</select></label>
      <label>10. Anything else I should know?<input name="notes" maxlength="200" placeholder="optional: pets, mobility, must-haves"></label>
      <button type="submit" class="ui-btn ui-btn-primary">Find my closest matches</button>
    </form>
  </section>`;
}

/** The friendly conversation step: what was understood (tap to change), one question, quick answers, free typing. */
function intakeStep(intake) {
  const { stateJson, step, summary, state } = intake;
  const hidden = `<input type="hidden" name="state" value="${esc(stateJson)}">`;
  const sum = summary.map((c) => (['where', 'when', 'who'].includes(c.key)
    ? `<button type="submit" name="edit" value="${esc(c.key)}" class="lgs-chip lgs-chip-edit${c.assumed ? ' is-assumed' : ''}" title="Tap to change">${esc(c.label)} <span aria-hidden="true">✎</span></button>`
    : `<span class="lgs-chip lgs-chip-static">${esc(c.label)}</span>`)).join('');
  const quick = (step.chips || []).map((c) => `<button type="submit" name="answer" value="${esc(c.value)}" class="lgs-chip">${esc(c.label)}</button>`).join('');
  return `<section class="lgs-intake" id="intake" aria-live="polite" aria-label="Trip conversation">
    <form method="post" action="/plan/step" class="lgs-intake-sum">${hidden}<span class="ui-small"><b>What I understood so far</b> (tap to change):</span> ${sum}</form>
    <div class="lgs-agent">${state.note ? `<p class="ui-small ui-muted">${esc(state.note)}</p>` : ''}<p class="lgs-agent-say">${esc(step.text)}</p></div>
    ${step.kind === 'links' ? `<ul class="lgs-links">${(step.links || []).map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join('')}</ul>` : ''}
    ${step.kind === 'noted' || step.kind === 'links' ? '' : `<form method="post" action="/plan/step" class="lgs-quick">${hidden}${quick}<button type="submit" name="answer" value="skip" class="lgs-chip lgs-chip-skip">Not sure / skip</button></form>
    <form method="post" action="/plan/step" class="lgs-intake-type">${hidden}<label class="sr-only" for="intake-text">Or type your answer</label><input id="intake-text" name="answer_text" maxlength="300" autocomplete="off" placeholder="Or type your answer in your own words"><button type="submit" class="ui-btn ui-btn-primary">Send</button></form>`}
  </section>`;
}

function landingPage({ user, heroImage, recent = [], saved = [], questions = [], guide = null, intake = null, draft = '', error = null, usage = null, categories = null, action = '/plan', notice = null, gate = null, dreams = [] }) {
  const shell = require('./shell');
  const pagePhotos = require('./pagePhotos');
  // Sample questions use the signed-in customer's own home town, not Minneapolis (owner test 2026-12-10).
  const homeName = (() => {
    try {
      if (!user) return '';
      const ap = require('../experience/travelProfile').get(user.id)?.homeAirport;
      return ap ? (require('../routes/airports').cityForAirport(ap) || ap) : '';
    } catch { return ''; }
  })();
  const mine = (t) => (homeName ? String(t).replace(/Minneapolis/g, homeName) : t);
  const heroPhoto = heroImage && heroImage.url
    ? `<img class="lgs-hero-photo" src="${esc(heroImage.url)}" alt="" loading="eager" decoding="async">`
    : '';
  const starters = STARTERS.map((st) => `<article class="lgs-card">
      ${shell.mediaFigure(pagePhotos.pagePhoto(st.page), { theme: st.theme, iconName: st.icon })}
      <div class="lgs-card-pad"><h3>${esc(st.title)}</h3><p class="ui-muted ui-small">${esc(st.blurb)}</p>
      <form method="post" action="${esc(action)}"><input type="hidden" name="request" value="${esc(mine(st.request))}"><button type="submit" class="lgs-textbtn">${esc(st.cta)} ${shell.icon('arrowRight')}</button></form></div>
    </article>`).join('');
  const body = `
<main class="landing lgs-discover"${gate ? ' data-beta-gate' : ''}>
  <div class="ui-page lgs-page">
  <p class="lgs-eyebrow">A more thoughtful way to travel</p>
  <section class="lgs-hero">
    ${heroPhoto}
    <div class="lgs-hero-copy">
      <p class="lgs-hero-kicker">Your personal travel assistant</p>
      ${saved.length && user ? `<p class="lgs-resume"><a href="/advisor/trips/${esc(saved[0].id)}">${shell.icon('arrowRight')} Continue where you left off: <b>${esc(saved[0].title || 'your trip')}</b></a></p>` : ''}
      <h1>Let's find a trip<br>that feels right.</h1>
      <p class="lgs-hero-lede">You don't need to know where you want to go. Tell me what you have in mind, and I'll help you explore the possibilities.</p>
      ${gate ? `<p class="lgs-beta-thanks" id="beta-thanks">${gate.nickname ? `<b>Hi ${esc(gate.nickname)}, thank you for joining us!</b>` : '<b>Thank you for stopping by, and for choosing to be one of our very first beta testers!</b>'} Sign up with your name, email, home airport and ZIP, explore how Let's Go Somewhere looks and feels, and tell us what you think. It is free, and your ideas will shape what we build next.</p>
      <form class="ask lgs-composer lgs-signup-composer" method="post" action="${esc(gate.joinAction || '/beta/register')}" id="beta-signup">
        <label for="beta-signup-email" class="sr-only">Your email</label>
        ${gate.joinAction
    ? `<input id="beta-signup-email" type="email" value="${esc(gate.email || '')}" readonly aria-readonly="true">`
    : `<span class="lgs-signup-names"><label for="beta-signup-first" class="sr-only">First name</label><input id="beta-signup-first" name="firstName" required maxlength="40" autocomplete="given-name" placeholder="First name">
        <label for="beta-signup-last" class="sr-only">Last name</label><input id="beta-signup-last" name="lastName" maxlength="40" autocomplete="family-name" placeholder="Last name"></span>
        <input id="beta-signup-email" name="email" type="email" required maxlength="254" autocomplete="email" placeholder="Your email address">
        <input id="beta-signup-pass" name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password" placeholder="Choose a password (10+ characters)" aria-label="Choose a password">
        <span class="lgs-signup-names"><label for="beta-signup-airport" class="sr-only">Home airport</label><input id="beta-signup-airport" name="homeAirport" required minlength="3" maxlength="3" pattern="[A-Za-z]{3}" title="3 letters, for example MSP" autocomplete="off" placeholder="Home airport (like MSP)">
        <label for="beta-signup-zip" class="sr-only">Home ZIP code</label><input id="beta-signup-zip" name="homeZip" required minlength="5" maxlength="5" pattern="[0-9]{5}" title="5 digits, for example 55449" inputmode="numeric" autocomplete="postal-code" placeholder="Home ZIP (5 digits)"></span>
        <span class="lgs-hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></span>`}
        <button type="submit" class="lgs-start">Sign me up ${shell.icon('arrowRight')}</button>
      </form>
      <p class="lgs-hero-note">Choose a password so you can sign in again. No email to check: you start right away. <a href="/beta/register">See what it does first</a> · <a href="/privacy#beta-signup">How we use your email</a>. Already a tester? <a href="/advisor/signin">Sign in</a> or open your personal link.</p>
      <div class="lgs-gate-msg" data-gate-msg${error ? '' : ' hidden'} role="status"><p><b>Please sign up as a beta tester first</b> to plan a trip. Fill in the short form above, then you are in.</p><a class="ui-btn ui-btn-primary" href="#beta-signup" data-register>Sign me up ${shell.icon('arrowRight')}</a></div>` : `<form class="ask lgs-composer" method="post" action="${esc(action)}">
        <label for="request" class="sr-only">Describe your trip</label>
        <textarea id="request" name="request" rows="3" maxlength="2000" required placeholder="Tell me about the vacation you're imagining. For example: two of us from ${esc(homeName || "Minnesota")}, somewhere warm in January, maybe a cruise or Mexico, around $1,500.">${esc(draft)}</textarea>
        <div class="lgs-start-col"><button type="submit" class="lgs-start">Plan My Trip ${shell.icon('arrowRight')}</button>
        <a class="lgs-sample-link" href="#more-examples">${shell.icon('sparkle')}Sample of questions</a></div>
      </form>`}
      ${notice && !gate ? `<p class="clarify" role="status">${esc(notice)} <a href="/beta/register">See what it does and join the beta</a>.</p>` : ''}
      ${error && !gate ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
      ${gate ? '' : `<div class="lgs-chips">${CHIPS.map(([ic, label, text]) => `<button type="button" class="lgs-chip" data-example="${esc(mine(text))}">${shell.icon(ic)}${esc(label)}</button>`).join('')}</div>
      ${user && dreams.length ? `<div class="lgs-chips lgs-dreams" aria-label="Your dream vacations"><span class="ui-small ui-muted">Your dream vacations:</span>${dreams.map((d) => `<button type="button" class="lgs-chip" data-example="${esc(`I dream of this: ${d}.`)}">${shell.icon('heart')}${esc(d)}</button>`).join('')} <a class="ui-small" href="/advisor/account#travel-profile">Edit</a></div>` : ''}
      ${user && !dreams.length ? '<p class="lgs-hero-note"><a href="/advisor/account#travel-profile">Add your dream vacations</a> (optional): up to 3, so we ask fewer questions.</p>' : ''}
      <p class="lgs-hero-note">Please leave out names, phone numbers, booking numbers and health details. <a href="/privacy">How we use your request</a>.${usage ? ` <span>${esc(usage)}</span>` : ''}</p>`}
      ${questions.length && !intake && (!guide || guide.reason === 'unclear') ? `<div class="clarify" role="status"><strong>One more detail and I can start:</strong><ul>${questions.map((q) => `<li>${esc(q.question)}</li>`).join('')}</ul>${guide ? '' : '<p>Add it to your request above and press the button again.</p>'}</div>` : ''}
      ${intake ? intakeStep(intake) : ''}
      ${guide && intake ? `<details class="lgs-guided-more"><summary>Prefer to fill in everything at once?</summary>${guidedForm(guide)}</details>` : guide ? guidedForm(guide) : ''}
    </div>
    ${heroImage && heroImage.url ? `<p class="lgs-hero-credit">Photo: ${shell.creditLine(heroImage)}</p>` : ''}
  </section>

  ${saved.length ? `<section class="lgs-section trips-row"><div class="lgs-section-head"><h2>Pick up where you left off</h2><a class="lgs-textbtn" href="/advisor/trips">All my trips ${shell.icon('arrowRight')}</a></div><div class="trip-tiles">${saved.map(tripTile).join('')}</div></section>` : ''}

  <section class="lgs-section">
    <div class="lgs-section-head"><div><h2>Not sure where to begin?</h2><p class="ui-muted">Start with what matters to you. We'll work out the details together.</p></div></div>
    <div class="lgs-grid">${starters}</div>
  </section>

  ${categories ? `<section class="lgs-section categories" aria-labelledby="cat-h">
    <div class="lgs-section-head"><div><h2 id="cat-h">Or browse a kind of trip</h2><p class="ui-muted">Every trip page from before is still here.</p></div></div>
    <div class="cat-grid">${categories.map((c) => `<a class="cat-card" href="/?tab=${esc(c.id)}"><strong>${esc(c.label)}</strong><span>${esc(c.blurb)}</span></a>`).join('')}</div>
    <p class="ui-muted ui-small">Looking for the deal table? It is on the <a href="/?tab=discover">Deal board</a>.</p>
  </section>` : ''}

  <section class="lgs-section how lgs-how">
    <div><h3>1 · Tell me in your own words</h3><p>No long forms. I pick out where you leave from, dates, travelers, budget and what you love, and ask one question at a time.</p></div>
    <div><h3>2 · I do the research</h3><p>Cruises, all-inclusive resorts and beach hotels, with weather, travel documents and sources.</p></div>
    <div><h3>3 · See the full cost</h3><p>Flights, fares, gratuities, transfers and extras for your whole group. Every price says if it is confirmed, advertised or estimated.</p></div>
  </section>

  <section class="lgs-section examples" id="more-examples">
    <h2>More examples</h2>
    <p class="ui-muted lgs-examples-hint">Click any box.</p>
    <div class="example-list">${EXAMPLES.map((e) => `<button type="button" class="example" data-example="${esc(mine(e))}">${esc(mine(e))}</button>`).join('')}</div>
  </section>
  ${recent.length ? `<section class="lgs-section recent"><h2>Recent searches</h2><ul>${recent.map((r) => `<li><a href="/advisor/trips/${esc(r.tripId)}">${esc(r.text)}</a> <span class="muted small">${esc(r.at.slice(0, 10))}</span></li>`).join('')}</ul></section>` : ''}
  ${!user ? '<p class="center muted">Create a free account to save trips, share them and see your search history. <a href="/advisor/signup">Create an account</a></p>' : ''}
  <p class="lgs-tagline">A little inspiration, a lot of clarity · No pressure to book · Your choices come first</p>
  </div>
</main>`;
  return layout({ title: 'Plan your vacation', body, user, bodyClass: 'page-landing', active: 'home' });
}

function tripTile(t) {
  return `<a class="trip-tile" href="/advisor/trips/${esc(t.id)}">${t.heroImage ? `<img src="${esc(t.heroImage)}" alt="" loading="lazy">` : '<div class="tile-ph" aria-hidden="true"></div>'}<span><strong>${esc(t.title)}</strong><small>${esc(t.summary || '')}</small><em class="tile-open">Open trip →</em></span></a>`;
}

/* ---------------- dashboard ---------------- */

function optionCard(o, report, { featured = false } = {}) {
  const c = o.cost;
  const acc = o.accommodation.find((a) => a.id === o.recommendedAccommodationId);
  const budgetPct = c.budget ? Math.min(100, Math.round((c.total / c.budget) * 100)) : null;
  const people = (c.party.adults || 0) + (c.party.children || 0);
  return `<article class="trip-card ${featured ? 'featured' : ''}" id="card-${esc(o.id)}">
  ${gallery(o)}
  <div class="trip-body">
    <div class="trip-head">
      <div>
        ${o.badges.map((b) => `<span class="pill">${esc(b)}</span>`).join(' ')}
        <h3>${esc(o.name)}</h3>
        <p class="muted">${o.dates.start ? `${esc(o.dates.start)} → ${esc(o.dates.end)} · ${esc(o.dates.nights)} nights` : 'Dates to be chosen'}${o.type === 'cruise' ? ' · Miami/Galveston departure'.replace('Miami/Galveston', o.portsOfCall.length || o.id.includes('msc') ? 'Miami' : 'Galveston') : ''}</p>
        ${o.dates.dateFit === false ? `<p class="warn">${esc(o.dates.note)}</p>` : o.dates.note ? `<p class="muted small">${esc(o.dates.note)}</p>` : ''}
      </div>
      <div class="score" title="How well this matches your preferences, out of 100. Not a customer rating."><strong>${esc(o.score)}</strong><span>fits you</span></div>
    </div>
    <div class="price-block">
      <div><span class="muted small">${esc(acc?.label || '')}</span>
      ${c.headline?.state === 'unknown' ? `<div class="price price-unknown">${totalHtml(c)}</div>` : `<div class="price">${c.totalLabel === 'at least' ? '<small>at least</small> ' : ''}${money(c.total, c.currency)} <small>for ${people}</small></div>
      <div class="muted small">${money(c.perPerson, c.currency)} per traveler ${statusBadge(c.status)}</div>`}</div>
      ${c.budget != null && c.coreMissing ? `<div class="small warn">Budget fit unknown: the ${esc(c.missing.filter((m) => m.key === 'accommodation' || m.key === 'flights').map((m) => m.label.toLowerCase()).join(' and '))} is not priced yet.</div>` : ''}
      ${c.budget != null && !c.coreMissing ? `<div class="budget-meter" aria-label="Budget used"><div class="bar"><span style="width:${budgetPct}%" class="${c.remaining < 0 ? 'over' : ''}"></span></div><span class="small">${c.remaining >= 0 ? `${c.remainingLabel === 'at most' ? 'at most ' : ''}${money(c.remaining, c.currency)} left of ${money(c.budget, c.currency)}` : `${money(-c.remaining, c.currency)} over budget`}</span></div>` : ''}
    </div>
    ${!c.complete ? `<p class="warn small">Still needs a price: ${esc(c.missing.map((m) => m.label).join(', '))}.</p>` : ''}
    ${require('./reportClarity').budgetTableHtml(o, esc, report)}
    <div class="two-col">
      <div><h4>Highlights</h4><ul>${o.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>
      <div><h4>Included</h4><ul>${o.included.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>
    </div>
    <details><summary>Limitations</summary><ul>${o.limitations.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></details>
    <div class="card-actions">${o.bookingLinks.map((b) => safeHref(b.url) ? `<a class="btn-outline" href="${safeHref(b.url)}" target="_blank" rel="noopener">${esc(b.label)} ↗</a>` : '').join('')}<a class="btn-ghost" href="?tab=budget#budget-${esc(o.id)}" data-tab-link="budget">Price breakdown</a></div>
  </div>
</article>`;
}

function compareTable(report, { trip = null, picks = [] } = {}) {
  const ws = require('./tripWorkspaceViews');
  const chosen = report.options.filter((o) => picks.includes(o.id));
  // The three best options by default (owner review 2026-12-07); others can be picked to compare.
  const opts = chosen.length >= 2 ? chosen : report.options.slice(0, 3);
  const row = (label, fn) => `<tr><th scope="row">${esc(label)}</th>${opts.map((o) => `<td>${fn(o)}</td>`).join('')}</tr>`;
  return `${report.options.length > 2 ? ws.pickForm(report, chosen.length >= 2 ? picks : []) : ''}<div class="table-wrap"><table class="compare">
<thead><tr><th></th>${opts.map((o) => `<th scope="col">${o.images?.images?.[0] ? `<img class="thumb" src="${esc(o.images.images[0].url)}" alt="" loading="lazy">` : ''}${esc(o.shortName)}${o.badges.length ? `<br><span class="pill">${esc(o.badges[0])}</span>` : ''}</th>`).join('')}</tr></thead>
<tbody>
${row('Match score', (o) => `<strong>${esc(o.score)}</strong>/100`)}
${row('Type', (o) => esc({ cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Flight + hotel' }[o.type]))}
${row('Dates', (o) => (o.dates.start ? `${esc(o.dates.start)} · ${esc(o.dates.nights)} nights` : '—') + (o.dates.dateFit === false ? ' <span class="warn">outside window</span>' : ''))}
${row('Total for group', (o) => totalHtml(o.cost))}
${row('Per traveler', (o) => (o.cost.headline?.state === 'unknown' ? '<span class="muted">unknown</span>' : money(o.cost.perPerson, o.cost.currency)))}
${row('Budget left', (o) => (o.cost.remaining == null ? (o.cost.coreMissing ? '<span class="muted">unknown — main price not verified</span>' : '—') : `<span class="${o.cost.remaining < 0 ? 'neg' : 'pos'}">${money(o.cost.remaining, o.cost.currency)}</span>`))}
${row('Room / cabin', (o) => esc(o.accommodation.find((a) => a.id === o.recommendedAccommodationId)?.label))}
${row('Weather (typical)', (o) => (o.climate?.available ? `${esc(o.climate.avgHighF)}°F high${o.climate.seaTempF ? ` · sea ${esc(o.climate.seaTempF)}°F` : ''}` : '<span class="muted">not loaded</span>'))}
${row('Food match', (o) => (o.foodMatch?.hits?.length ? esc(o.foodMatch.hits.join(', ')) : '<span class="muted">no evidence</span>'))}
${row('Documents', (o) => esc(o.documents?.text?.split('.')[0] || '—'))}
${ws.compareRows(report, opts, trip)}
</tbody></table></div>
${!chosen.length && report.options.length > 3 ? `<p class="small muted">Showing the top 3 of ${report.options.length} options. Pick others above to compare them.</p>` : ''}
<details class="appendix"><summary>Appendix: how each match score was worked out</summary><div class="table-wrap"><table class="score-appendix"><tbody>
${['budget', 'weather', 'accommodation', 'tripType', 'food', 'experience', 'convenience', 'priceConfidence'].map((k) => row(report.factorLabels[k], (o) => `<span class="meter"><span style="width:${Math.round(o.factors[k] * 100)}%"></span></span>`)).join('')}
</tbody></table></div></details>`;
}

function flightsPanel(report) {
  return report.options.map((o) => {
    const obs = o.flight.observation;
    const line = o.cost.lines.find((l) => l.key === 'flights');
    const offer = o.flight.status === 'LIVE' ? o.flight : null;
    return `<section class="panel-block"><h3>${esc(o.shortName)} — fly ${esc(report.profile.origin?.airport || '?')} ⇄ ${esc(line?.label.split('⇄ ')[1] || '')}</h3>
    <p>${statusBadge(line?.status, { stale: line?.evidence?.stale })} ${money(line?.total)} for your group${line?.evidence?.provider ? ` · ${esc(line.evidence.provider)}` : ''}</p>
    ${line?.note ? `<p class="muted small">${esc(line.note)}</p>` : ''}
    ${o.flight.note ? `<p class="muted small">${esc(o.flight.note)}</p>` : ''}
    ${offer && obs ? `<p>${esc(obs.note)}</p>` : '<p class="small">Flight times, connections and baggage rules will show here once a live airline offer is available for your dates. Until then, plan on a basic fare with paid checked bags.</p>'}
    ${line?.evidence?.sourceUrl && safeHref(line.evidence.sourceUrl) ? `<p class="small"><a href="${safeHref(line.evidence.sourceUrl)}" target="_blank" rel="noopener">Source</a> · seen ${esc((line.evidence.observedAt || '').slice(0, 10))}</p>` : ''}
    </section>`;
  }).join('');
}

/** Cruise evidence, each kind listed separately (Customer Test 1, finding 2). */
function cruiseEvidencePanel(report) {
  const ev = report.cruiseEvidence;
  if (!ev && !report.cruiseNote) return '';
  return `<section class="panel-block" id="cruise-evidence"><h3>Cruises: what we know and how</h3>
  ${report.cruiseNote ? `<p>${esc(report.cruiseNote)}</p>` : ''}
  ${ev ? `<ul class="small">
    <li><b>Live cruise prices:</b> ${esc(ev.live.replace(/^Live cruise inventory: /, ''))}</li>
    <li><b>Advertised fares we researched:</b> ${ev.advertised.length ? ev.advertised.map((a) => `${esc(a.name)} (${esc(a.cabin)}): ${a.amount == null ? 'no fare found' : money(a.amount)} ${statusBadge(a.status)}${a.customerQuote ? ' from your quote' : a.provider ? ` from ${esc(a.provider)}` : ''}${a.observedAt ? `, seen ${esc(String(a.observedAt).slice(0, 10))}` : ''}${a.sourceUrl && safeHref(a.sourceUrl) ? ` <a href="${safeHref(a.sourceUrl)}" target="_blank" rel="noopener">source</a>` : ''}`).join('; ') : 'none fit this trip'}</li>
    <li><b>Quotes you entered for cruises:</b> ${ev.quotes ? ev.quotes : 'none yet'}. <a href="?tab=quotes#proposals">Add or paste a travel advisor's cruise quote</a> to compare it with a resort.</li>
  </ul>` : ''}</section>`;
}

function staysPanel(report) {
  return cruiseEvidencePanel(report) + report.options.map((o) => `<section class="panel-block"><h3>${esc(o.name)}</h3>
  ${gallery(o)}
  <div class="table-wrap"><table class="simple"><thead><tr><th>Room / cabin</th><th>Price seen</th><th>Status</th><th>Trip total for group</th><th>vs. recommended</th></tr></thead><tbody>
  ${o.accommodation.map((a) => {
    const line = a.cost.lines.find((l) => l.key === 'accommodation');
    const rec = o.accommodation.find((x) => x.id === o.recommendedAccommodationId);
    const diff = line?.total != null && rec.cost.lines.find((l) => l.key === 'accommodation')?.total != null ? a.cost.total - rec.cost.total : null;
    return `<tr class="${a.id === o.recommendedAccommodationId ? 'rec' : ''}"><td>${esc(a.label)}${a.tags.includes('balcony') ? ' <span class="pill soft">balcony</span>' : ''}${a.tags.includes('ocean_view') ? ' <span class="pill soft">ocean view</span>' : ''}</td><td>${line?.unitAmount != null ? `${unitMoney(line.unitAmount)} ${esc((line.basis || '').replace(/_/g, ' '))}` : '—'}</td><td>${statusBadge(line?.status, { stale: line?.evidence?.stale })}</td><td>${totalHtml(a.cost, { badge: false })}</td><td>${a.id === o.recommendedAccommodationId ? 'recommended' : diff == null ? '—' : `${diff >= 0 ? '+' : ''}${money(diff)}`}</td></tr>`;
  }).join('')}
  </tbody></table></div>
  ${o.accommodation.map((a) => a.cost.lines.find((l) => l.key === 'accommodation')?.note).filter(Boolean).slice(0, 1).map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}
  </section>`).join('');
}

function activitiesList(o) {
  if (!(o.activities || []).length) return '';
  const credit = o.activities.find((a) => a.ratingCredit)?.ratingCredit;
  return `<h4>Tours and activities found</h4><p class="small muted">Ordered by traveler rating, never by commission. ${credit ? `${esc(credit)}. ` : ''}Links are partner links (<a href="#affiliate-disclosure">affiliate disclosure</a>).</p><ul class="small">${o.activities.slice(0, 5).map((a) => `<li>${a.url && safeHref(a.url) ? `<a href="${safeHref(a.url)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : esc(a.title)}${Number.isFinite(a.fromPrice) ? ` · from ${money(a.fromPrice, a.currency)} per person ${statusBadge('ADVERTISED')}` : ''}${a.rating ? ` · ${esc(a.rating)}★${a.reviews ? ` (${esc(a.reviews)} reviews)` : ''}` : ''} <span class="muted">(${esc(a.provider)}, checked ${esc(String(a.observedAt || '').slice(0, 10))}; book on their site)</span></li>`).join('')}</ul>`;
}

const QUOTE_BASIS = { total: 'Total for everyone', per_person: 'Per person', per_room_per_night: 'Per room, per night', per_person_per_night: 'Per person, per night' };

function quotesSection(report, tripId) {
  const list = report.quotes || [];
  const today = new Date().toISOString().slice(0, 10);
  return `<section class="panel-block" id="quotes"><h3>Prices you were quoted</h3>
  <p class="small muted">Got a price from a travel agent, a cruise line or a booking site? Add it here. It is counted as an advertised quote (not a live price) and replaces a planning estimate. Only you can see this list.</p>
  ${list.length ? `<ul class="small">${list.map((q) => `<li><b>${esc(q.optionName)}</b> · ${esc(q.targetLabel)}: ${unitMoney(q.amount, q.currency)} ${esc(QUOTE_BASIS[q.basis] || q.basis).toLowerCase()} from ${esc(q.provider)}, quoted ${esc(q.quotedOn)}${q.sourceUrl && safeHref(q.sourceUrl) ? ` <a href="${safeHref(q.sourceUrl)}" target="_blank" rel="noopener">link</a>` : ''}${q.note ? ` <span class="muted">— ${esc(q.note)}</span>` : ''}
    <form method="post" action="/advisor/trips/${esc(tripId)}/quotes/${esc(q.index)}/delete" class="inline"><button type="submit" class="btn-outline">Remove</button></form></li>`).join('')}</ul>` : '<p class="small">No quotes yet.</p>'}
  <details><summary>Add a quote</summary>
  <form method="post" action="/advisor/trips/${esc(tripId)}/quotes" class="stack quote-form">
    <label>What it covers <select name="target_pick" required>
      ${report.options.map((o) => `<optgroup label="${esc(o.shortName)}">${(o.quoteTargets || []).map((t) => `<option value="${esc(o.id)}|${esc(t.id)}">${esc(t.label)}</option>`).join('')}</optgroup>`).join('')}
    </select></label>
    <label>Amount <input name="amount" inputmode="decimal" required maxlength="12" placeholder="1450"></label>
    <label>Currency <select name="currency">${['USD', 'CAD', 'EUR', 'MXN'].map((c) => `<option>${c}</option>`).join('')}</select></label>
    <label>Counted as <select name="basis">${Object.entries(QUOTE_BASIS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
    <label>Who quoted it <input name="provider" required maxlength="80" placeholder="Travel agent, cruise line, website"></label>
    <label>Date of the quote <input type="date" name="quotedOn" value="${today}" max="${today}"></label>
    <label>Link (optional) <input name="sourceUrl" type="url" maxlength="500" placeholder="https://"></label>
    <label>Note for yourself (optional) <input name="note" maxlength="300"></label>
    <button type="submit" class="btn-primary">Save quote</button>
  </form></details></section>`;
}

function budgetPanel(report) {
  return report.options.map((o) => {
    const c = o.cost;
    return `<section class="panel-block" id="budget-${esc(o.id)}"><h3>${esc(o.shortName)} · ${esc(c.accommodationLabel)}</h3>
    <div class="budget-summary"><div><span class="muted small">Total for ${esc(c.party.adults + c.party.children)}</span><strong>${totalHtml(c, { badge: false })}</strong></div><div><span class="muted small">Per traveler</span><strong>${c.headline?.state === 'unknown' ? 'unknown' : money(c.perPerson)}</strong></div><div><span class="muted small">Budget</span><strong>${money(c.budget)}</strong></div><div><span class="muted small">Remaining</span><strong class="${c.remaining < 0 ? 'neg' : 'pos'}">${c.remaining == null ? '—' : `${c.remainingLabel === 'at most' && c.remaining >= 0 ? 'at most ' : ''}${money(c.remaining)}`}</strong></div></div>
    <div class="cost-split"><span><b>Known</b> (verified or advertised): ${money(c.knownTotal)}</span> <span><b>Estimated</b>: ${money(c.estimatedTotal)}</span> <span><b>Missing</b>: ${c.missing.length ? `<span class="warn">${esc(c.missing.map((m) => m.label).join(', '))}</span>` : 'nothing'}</span></div>
    <div class="status-split">${Object.entries(c.byStatus).map(([s, v]) => `<span>${statusBadge(s)} ${money(v)}</span>`).join(' ')}</div>
    <div class="table-wrap"><table class="simple lines"><thead><tr><th>Item</th><th>How it's counted</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>
    ${c.lines.map((l) => `<tr><td>${esc(l.label)}${l.discrepancy ? `<br><span class="warn small">${esc(l.discrepancy.note)}</span>` : ''}${l.note ? `<br><span class="muted small">${esc(l.note)}</span>` : ''}${l.evidence?.sourceUrl && safeHref(l.evidence.sourceUrl) ? ` <a class="small" href="${safeHref(l.evidence.sourceUrl)}" target="_blank" rel="noopener">source</a>${l.evidence.partnerLink ? ' <a class="small muted" href="#affiliate-disclosure">(partner link)</a>' : ''}` : ''}</td><td class="small">${calcHtml(l, c.currency)}</td><td>${statusBadge(l.status, { stale: l.evidence?.stale, customer: Boolean(l.evidence?.customerProvided) })}</td><td class="num">${l.total == null ? '<span class="warn">not priced</span>' : money(l.total)}</td></tr>`).join('')}
    </tbody></table></div>
    ${c.range ? `<p class="small"><b>Potential total:</b> ${c.range.high == null ? `at least ${money(c.range.low)}; the top of the range is unknown until every item has a price` : `${money(c.range.low)} to ${money(c.range.high)} (the higher figure adds every optional extra below)`}.</p>` : ''}
    <h4>Optional</h4><ul class="small">${c.optionalLines.map((l) => `<li>${esc(l.label)}: ${l.total == null ? 'not priced' : money(l.total)} ${statusBadge(l.status, { stale: l.evidence?.stale })} — <span class="muted">${esc(l.note || '')}</span>${l.evidence?.sourceUrl && safeHref(l.evidence.sourceUrl) ? ` <a href="${safeHref(l.evidence.sourceUrl)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('')}</ul>
    ${(c.notIncluded || []).length ? `<p class="small"><b>Not in the total:</b> ${esc(c.notIncluded.map((n) => `${n.label} (${n.reason.toLowerCase()})`).join('; '))}.</p>` : ''}
    <p class="muted small">Included in the price: ${esc(c.includedItems.join(', '))}. These are not charged again.</p>
    ${activitiesList(o)}
    </section>`;
  }).join('');
}

const INCLUDE_LABELS = {
  flights: 'Flights', bags: 'Checked bags', transfers: 'Airport and port transfers', port_taxes: 'Taxes and port fees',
  service_charge: 'Gratuities / service charges', pre_cruise_hotel: 'Hotel the night before sailing', drinks: 'Drinks package',
  wifi: 'Wi-Fi', excursions: 'Excursions', insurance: 'Travel insurance',
};

function totalText(sm) {
  return totalHtml(sm, { badge: false });
}

function rangeText(sm) {
  if (!sm.range) return '—';
  return sm.range.high == null ? `${money(sm.range.low)} to unknown` : `${money(sm.range.low)} to ${money(sm.range.high)}`;
}

function remainingText(sm) {
  if (sm.remaining == null) return '<span class="muted">unknown</span>';
  return `<span class="${sm.remaining < 0 ? 'neg' : 'pos'}">${sm.remainingLabel === 'at most' && sm.remaining >= 0 ? 'at most ' : ''}${money(sm.remaining)}</span>`;
}

function addedList(sm) {
  return sm.addedByTia.length ? `<ul class="small">${sm.addedByTia.map((a) => `<li>${esc(a.label)}: ${money(a.total)} ${statusBadge(a.status)}</li>`).join('')}</ul>` : '<span class="muted">none</span>';
}

function pastedFound(f) {
  const bits = [f.cruiseLine && `${f.cruiseLine}${f.ship ? ` ${f.ship}` : ''}`, f.cabin && `cabin or room: ${f.cabin}`, f.nights && `${f.nights} nights`, f.startDate && `starts ${f.startDate}`]
    .filter(Boolean).map(esc);
  const parts = Object.values(f.parts || {}).map((p) => `${esc(p.label)} ${money(p.amount)}${p.perPerson ? ' per person' : ''}`);
  return `<span class="small">${[...bits, ...parts].join('; ') || 'nothing recognised'}</span>`;
}

/** Travel advisor proposals next to TIA's own research (Phase 1). */
function proposalComparison(view) {
  if (!view || !view.rows.length) return '<p class="small">No travel advisor proposals yet. Add one below to compare it with our research.</p>';
  const cols = [];
  for (const r of view.rows) {
    cols.push({ head: `${esc(r.proposal.title)}<br><span class="small muted">Proposal from ${esc(r.proposal.provider)}, quoted ${esc(r.proposal.quotedOn)}</span>`, r, sm: r.summary, kind: 'proposal' });
    if (r.sameTrip) cols.push({ head: `Our research: ${esc(r.sameTrip.name)}`, sm: r.sameTrip.summary, kind: 'tia' });
  }
  if (view.recommended && !cols.some((c) => c.kind === 'tia' && c.head.includes(esc(view.recommended.name)))) cols.push({ head: `We recommended: ${esc(view.recommended.name)}`, sm: view.recommended.summary, kind: 'tia' });
  const row = (label, fn) => `<tr><th scope="row">${label}</th>${cols.map((c) => `<td>${fn(c)}</td>`).join('')}</tr>`;
  return `<div class="table-wrap"><table class="simple compare-quotes"><thead><tr><th></th>${cols.map((c) => `<th scope="col">${c.head}</th>`).join('')}</tr></thead><tbody>
  ${row('Main price', (c) => (c.kind === 'proposal' ? `${unitMoney(c.r.proposal.amount, c.r.proposal.currency)} ${c.r.proposal.basis === 'per_person' ? 'per person' : 'total'} ${statusBadge(c.r.proposal.confirmed ? 'ADVERTISED' : 'UNVERIFIED', { customer: true })}` : '<span class="muted">see Budget tab</span>'))}
  ${row('Read from the pasted quote', (c) => (c.kind === 'proposal' && c.r.proposal.pasted?.found ? pastedFound(c.r.proposal.pasted.found) : '—'))}
  ${row('Missing from the quote', (c) => (c.kind === 'proposal' && c.r.proposal.pasted ? (c.r.proposal.pasted.missing.length ? `<ul class="small warn">${c.r.proposal.pasted.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : 'nothing') : '—'))}
  ${row('Included in the package', (c) => (c.kind === 'proposal' ? (c.r.proposal.includes.length ? esc(c.r.proposal.includes.map((k) => INCLUDE_LABELS[k] || k).join(', ')) : '<span class="muted">nothing extra stated</span>') : esc(c.sm.includedByPackage.join(', ') || '—')))}
  ${row('Costs we add', (c) => addedList(c.sm))}
  ${row('Still needs a price', (c) => (c.sm.missing.length ? `<span class="warn">${esc(c.sm.missing.map((m) => m.label).join(', '))}</span>` : 'nothing'))}
  ${row('Price status of the total', (c) => statusBadge(c.sm.status))}
  ${row('Cancellation', (c) => (c.kind === 'proposal' ? (c.r.proposal.cancellation ? esc(c.r.proposal.cancellation) : '<span class="warn">Not stated</span>') : '<span class="muted">check the provider\'s terms</span>'))}
  ${row('Deposit and final payment', (c) => (c.kind === 'proposal' ? `${esc(c.r.proposal.deposit || 'Deposit not stated')}${c.r.proposal.finalPaymentDue ? `; final payment due ${esc(c.r.proposal.finalPaymentDue)}` : ''}` : '—'))}
  ${row('Total for the group', (c) => `<strong>${totalText(c.sm)}</strong>`)}
  ${row('Potential range', (c) => rangeText(c.sm))}
  ${row('Budget left', (c) => remainingText(c.sm))}
  ${row('Things to ask', (c) => (c.kind === 'proposal' && c.r.warnings.length ? `<ul class="small warn">${c.r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '—'))}
  </tbody></table></div>
  <p class="small muted">Every column uses the same cost rules. The advisor's price is customer-provided: unverified until you tick "I confirmed this price", and never a live price. Items the proposal includes cost nothing extra; everything else is added with its own label.</p>`;
}

function proposalForm(report, tripId) {
  const today = new Date().toISOString().slice(0, 10);
  return `<details><summary>Add a travel advisor proposal</summary>
  <form method="post" action="/advisor/trips/${esc(tripId)}/proposals" class="stack quote-form">
    <label>Paste the quote (optional) <textarea name="pasted" rows="6" maxlength="6000" placeholder="Paste the email or text from your travel advisor. We read the price, cabin or room, dates, taxes, gratuities, flights, transfers, what is included and the cancellation terms. Fill in only what it cannot read."></textarea></label>
    <label>Short name <input name="title" maxlength="120" placeholder="Carnival Breeze balcony, Jan 11"></label>
    <label>Who made it <input name="provider" required maxlength="80" placeholder="Linda (travel agent)"></label>
    <label>Matches this option <select name="basedOn"><option value="auto">Work it out from the pasted quote</option>${report.options.map((o) => `<option value="${esc(o.id)}">${esc(o.shortName)}</option>`).join('')}<option value="other">Something else</option></select></label>
    <label>If something else: kind of trip <select name="type"><option value="cruise">Cruise</option><option value="all_inclusive_resort">All-inclusive resort</option><option value="beach_hotel">Hotel stay</option></select></label>
    <label>If something else: airport you fly to <input name="arrivalAirport" maxlength="3" placeholder="MIA"></label>
    <label>Nights <input name="nights" inputmode="numeric" maxlength="2" placeholder="5"></label>
    <label>Start date (optional) <input type="date" name="startDate"></label>
    <label>Price <input name="amount" inputmode="decimal" maxlength="12" placeholder="2300 (or leave empty when pasted)"></label>
    <label>Currency <select name="currency">${['USD', 'CAD', 'EUR', 'MXN'].map((c) => `<option>${c}</option>`).join('')}</select></label>
    <label>The price is <select name="basis"><option value="total">Total for everyone</option><option value="per_person">Per person</option></select></label>
    <fieldset><legend>The price includes</legend>${Object.entries(INCLUDE_LABELS).map(([k, v]) => `<label class="check"><input type="checkbox" name="includes" value="${k}"> ${esc(v)}</label>`).join('')}</fieldset>
    <label>Cancellation terms <textarea name="cancellation" maxlength="400" rows="2" placeholder="Refundable until Oct 12, then deposit lost"></textarea></label>
    <label>Deposit <input name="deposit" maxlength="200" placeholder="$250 per person, non-refundable"></label>
    <label>Final payment due (optional) <input type="date" name="finalPaymentDue"></label>
    <label>Date of the proposal <input type="date" name="quotedOn" value="${today}" max="${today}"></label>
    <label>Link (optional) <input name="sourceUrl" type="url" maxlength="500" placeholder="https://"></label>
    <label>Note for yourself (optional) <input name="note" maxlength="300"></label>
    <label class="check"><input type="checkbox" name="confirmed" value="yes"> I confirmed this price with the seller (otherwise it stays customer-provided and unverified)</label>
    <button type="submit" class="btn-primary">Compare this proposal</button>
  </form></details>`;
}

function advisorQuotesPanel(report, trip, view) {
  const list = trip.proposals || [];
  return `<section class="panel-block" id="proposals"><h3>Travel advisor proposals vs our research</h3>
  <p class="small muted">Enter a whole package a travel advisor offered you. We add what it leaves out (flights, transfers, gratuities, taxes and more), shows what still has no price, and compares the total with its own research. Only you can see this.</p>
  ${proposalComparison(view)}
  ${list.length ? `<ul class="small">${list.map((p, i) => `<li>${esc(p.title)} from ${esc(p.provider)}${p.note ? ` <span class="muted">— ${esc(p.note)}</span>` : ''}${p.sourceUrl && safeHref(p.sourceUrl) ? ` <a href="${safeHref(p.sourceUrl)}" target="_blank" rel="noopener">link</a>` : ''} <form method="post" action="/advisor/trips/${esc(trip.id)}/proposals/${i}/delete" class="inline"><button type="submit" class="btn-outline">Remove</button></form></li>`).join('')}</ul>` : ''}
  ${proposalForm(report, trip.id)}
  </section>
  ${quotesSection(report, trip.id)}`;
}

function itineraryPanel(report) {
  return report.options.slice(0, 3).map((o) => `<section class="panel-block"><h3>${esc(o.shortName)}</h3>
  <div class="map" id="map-${esc(o.id)}" data-map="${esc(JSON.stringify(o.map))}" role="img" aria-label="Map of ${esc(o.shortName)}: ${esc(o.map.points.map((p) => p.name).join(', '))}"></div>
  <p class="muted small">Pins are real locations (resort areas approximate). Lines are straight connectors, not actual flight paths or ship routes.</p>
  <ol class="timeline">${o.itinerary.days.map((d) => `<li><div class="t-date">${esc(d.dateLabel)}</div><div class="t-body"><strong>${esc(d.title)}</strong> <span class="muted small">${esc(d.location || '')}</span>
  ${d.travel.length ? `<p>${d.travel.map(esc).join('<br>')}</p>` : ''}
  <p class="small"><b>Stay:</b> ${esc(d.stay)} · <b>Meals:</b> ${esc(d.meals.join(', '))}</p>
  ${d.activities.length ? `<p class="small"><b>Do:</b> ${esc(d.activities.join(' · '))}</p>` : ''}
  ${d.reminders.length ? `<p class="small reminder">${esc(d.reminders.join(' · '))}</p>` : ''}</div></li>`).join('')}</ol>
  <p class="muted small">${esc(o.itinerary.note || '')}</p></section>`).join('');
}

function foodPanel(report) {
  return report.options.map((o) => `<section class="panel-block"><h3>${esc(o.shortName)}</h3>
  <div class="two-col"><div><h4>Food</h4><ul>${o.food.map((f) => `<li><span class="evidence ev-${esc(f.status.toLowerCase())}">${esc({ REPORTED: 'Reported', GENERAL_KNOWLEDGE: 'General destination info', NO_EVIDENCE: 'No evidence', UNKNOWN: 'Unknown' }[f.status] || f.status)}</span> ${esc(f.claim)}${f.sourceUrl && safeHref(f.sourceUrl) ? ` <a class="small" href="${safeHref(f.sourceUrl)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('')}</ul></div>
  <div><h4>Weather & beaches</h4>${o.climate?.available ? `<p><strong>${esc(o.climate.avgHighF)}°F</strong> typical high, ${esc(o.climate.avgLowF)}°F low${o.climate.seaTempF ? `, sea ${esc(o.climate.seaTempF)}°F` : ''}, about ${esc(o.climate.avgRainMmPerDay)} mm rain/day.</p><p class="muted small">${esc(o.climate.label)} · ${esc(o.climate.place)} · Open-Meteo</p>` : `<p class="muted">${esc(o.climate?.reason || 'Weather not loaded yet.')}</p>`}
  <p>${esc(o.beach?.summary || '')}</p>
  ${o.advisories.map((a) => safeHref(a.url) ? `<p class="small">Safety: <a href="${safeHref(a.url)}" target="_blank" rel="noopener">US State Department advisory for ${esc(a.country)} ↗</a></p>` : '').join('')}
  ${o.documents ? `<p class="small">Documents: ${esc(o.documents.text)} ${safeHref(o.documents.url) ? `<a href="${safeHref(o.documents.url)}" target="_blank" rel="noopener">official info ↗</a>` : ''}</p>` : ''}</div></div>
  </section>`).join('');
}

function sourcesPanel(report) {
  const p = report.profile;
  return `<section class="panel-block"><h3>What I understood</h3>
  <ul class="facts"><li>From: ${esc(p.origin ? `${p.origin.city || ''} (${p.origin.airport})` : 'not given')}</li><li>Travelers: ${esc(p.travelers.adults ?? '?')} adult(s), ${esc(p.travelers.children)} child(ren)</li><li>When: ${esc(p.dates.label || 'not given')}${p.dates.nights ? `, ${esc(p.dates.nights)} nights` : ''}</li><li>Budget: ${p.budget.amount != null ? `${money(p.budget.amount, p.budget.currency)} ${p.budget.scope === 'per_person' ? 'per person' : 'total'}` : 'not given'}</li><li>Trip types: ${esc(report.categories.map((c) => c.label).join(', '))}</li><li>Rooms: ${esc(p.preferences.accommodation.join(', ').replace(/_/g, ' ') || 'no preference')}</li><li>Food: ${esc(p.preferences.food.join(', ') || 'no preference')}</li><li>Read by: ${esc(p.extractedBy === 'rules' ? 'built-in rules (AI off)' : 'AI + rules')}</li></ul>
  ${p.assumptions.length ? `<h4>Assumptions</h4><ul>${p.assumptions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
  <h4>Why these categories</h4><ul>${report.categoryReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
  ${report.excluded.length ? `<h4>Left out</h4><ul>${report.excluded.map((e) => `<li>${esc(e.name)} — ${esc(e.reason)}</li>`).join('')}</ul>` : ''}
  </section>
  <section class="panel-block"><h3>How prices are labeled</h3><ul class="legend">
  <li>${statusBadge('VERIFIED_LIVE')} a live provider result for your dates, party and product.</li>
  <li>${statusBadge('ADVERTISED')} a published price we read on the linked page; your exact dates and cabin/room not confirmed.</li>
  <li>${statusBadge('ESTIMATED')} a published policy rate (like gratuities) or a planning allowance — not a quote.</li>
  <li>${statusBadge('UNVERIFIED')} we could not establish a price; check the linked site.</li>
  <li>${statusBadge('UNAVAILABLE')} the provider says it is not available.</li></ul></section>
  <section class="panel-block"><h3>How the ranking works</h3><p>${esc(report.rankingPolicy)}</p><ul class="weights">${Object.entries(report.weights).map(([k, w]) => `<li>${esc(report.factorLabels[k])}: ${esc(w)}%</li>`).join('')}</ul></section>
  <section class="panel-block"><h3>Data sources used</h3><ul class="small">${Object.entries(report.providers).map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join('')}</ul>
  ${report.options.some((o) => (o.providerChecks || []).length) ? `<h4>Provider checks for this trip</h4><ul class="small">${report.options.flatMap((o) => (o.providerChecks || []).map((c) => `<li>${esc(o.shortName)} · ${esc(c.product)}: ${esc(c.provider)} — ${esc(c.status.replace(/_/g, ' ').toLowerCase())}${c.note ? ` <span class="muted">(${esc(c.note)})</span>` : ''}</li>`)).join('')}</ul>` : ''}
  <ul class="sources">${report.sources.map((s) => safeHref(s.url) ? `<li><span class="pill soft">${esc(s.kind)}</span> <a href="${safeHref(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>` : '').join('')}</ul></section>`;
}


/* ---------------- unified engine: category results inside the shared trip report ---------------- */

const LABEL_CLASS = { VERIFIED: 'st-verified_live', ADVERTISED: 'st-advertised', ESTIMATED: 'st-estimated', UNVERIFIED: 'st-unverified' };

function priceLabel(label) {
  return `<span class="badge ${LABEL_CLASS[label] || 'st-unverified'}" title="Price status">${esc(require('../advisor/evidence').plainLabel(label || 'UNVERIFIED'))}</span>`;
}

function categoryResultsOf(report) {
  return report.categoryResults || report.unified?.categoryResults || [];
}

function categoryItemCard(it) {
  const amount = it.price?.amount != null ? `${it.price.totalLabel === 'at least' ? '<small>at least</small> ' : ''}${unitMoney(it.price.amount)} <small>${esc(it.price.basis || '')}</small>` : '<small>No price</small>';
  return `<article class="panel-block cat-item">
    <h3>${esc(it.name)}</h3>
    ${it.location ? `<p class="muted small">${esc(it.location)}</p>` : ''}
    <p class="price">${amount} ${priceLabel(it.price?.label)}</p>
    ${it.price?.note ? `<p class="muted small">${esc(it.price.note)}</p>` : ''}
    ${it.tripCost?.amount != null ? `<p class="small">Trip estimate: ${it.tripCost.totalLabel === 'at least' ? 'at least ' : ''}${money(it.tripCost.amount)} ${priceLabel(it.tripCost.label)} <span class="muted">${esc(it.tripCost.note || '')}</span></p>` : ''}
    ${(it.why || []).length ? `<ul class="small">${it.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${(it.limitations || []).length ? `<ul class="small warn-list">${it.limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    <div class="card-actions">${(it.links || []).map((l) => (safeHref(l.url) ? `<a class="btn-outline" href="${safeHref(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>` : '')).join('')}</div>
    ${it.checkedAt ? `<p class="muted small">Checked ${esc(String(it.checkedAt).slice(0, 10))}</p>` : ''}
  </article>`;
}

function categoryOverview(report, { max = 6 } = {}) {
  return categoryResultsOf(report).map((r) => `<section class="cat-result"><h2 class="section-title">${esc(r.label)}</h2><p>${esc(r.summary)}</p>
    ${(r.followUps || []).length ? `<p class="warn small">To make this exact: ${esc(r.followUps.join(' '))}</p>` : ''}
    <div class="card-grid">${r.items.slice(0, max).map(categoryItemCard).join('')}</div>
    ${r.items.length > max ? `<p class="muted small">${r.items.length - max} more on the <a href="/?tab=${esc(r.categoryId)}">${esc(r.label)} page</a>.</p>` : ''}</section>`).join('');
}

function categoryItinerary(report) {
  return categoryResultsOf(report).filter((r) => (r.itinerary || []).length).map((r) => `<section class="panel-block"><h3>${esc(r.label)}: ${esc(r.items[0]?.name || '')}</h3>
    <ol class="timeline">${r.itinerary.map((d) => `<li><div class="t-date">Day ${esc(d.day)}</div><div class="t-body"><strong>${esc(d.title)}</strong><p class="small">${esc(d.detail)}</p></div></li>`).join('')}</ol>
    <p class="muted small">${esc(r.itinerary[0].label)}</p></section>`).join('');
}

function categoryBudget(report) {
  return categoryResultsOf(report).filter((r) => (r.costs || []).length).map((r) => `<section class="panel-block"><h3>${esc(r.label)}: ${esc(r.items[0]?.name || '')}</h3>
    <div class="table-wrap"><table class="simple lines"><thead><tr><th>Item</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>
    ${r.costs.map((l) => `<tr><td>${esc(l.item)}${l.note ? `<br><span class="muted small">${esc(l.note)}</span>` : ''}</td><td>${priceLabel(l.label)}</td><td class="num">${l.amount == null ? '<span class="warn">not priced</span>' : money(l.amount)}</td></tr>`).join('')}
    </tbody></table></div></section>`).join('');
}

function categoryHighlights(report) {
  return categoryResultsOf(report).filter((r) => (r.highlights || []).length).map((r) => `<section class="panel-block"><h3>Things to see: ${esc(r.items[0]?.name || r.label)}</h3>
    <ul>${r.highlights.map((h) => `<li><b>${esc(h.name)}</b> ${esc(h.note || '')}${safeHref(h.url) ? ` <a class="small" href="${safeHref(h.url)}" target="_blank" rel="noopener">official site ↗</a>` : ''} <span class="muted small">checked ${esc(h.researchedAt || '')}</span></li>`).join('')}</ul></section>`).join('');
}

function categorySources(report) {
  const rows = categoryResultsOf(report).flatMap((r) => (r.sources || []).map((s) => ({ ...s, category: r.label })));
  const unified = report.unified;
  return `${unified ? `<section class="panel-block"><h3>How your request was routed</h3><p>${esc(unified.explanation || '')}</p>${unified.request ? `<p class="muted small">Request: “${esc(unified.request)}”</p>` : ''}</section>` : ''}
  ${rows.length ? `<section class="panel-block"><h3>Category research sources</h3><ul class="sources">${rows.map((s) => (safeHref(s.url) ? `<li><span class="pill soft">${esc(s.category)}</span> <a href="${safeHref(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>${s.checkedAt ? ` <span class="muted small">checked ${esc(String(s.checkedAt).slice(0, 10))}</span>` : ''}</li>` : '')).join('')}</ul></section>` : ''}`;
}

function unifiedComparison(report) {
  if (!report.unified || !report.options.length) return '';
  const left = report.unified.leftOut || [];
  return `<section class="recommend"><h2>Compared with the same assumptions</h2><p>${esc(report.summary)}. Every option below uses these same travelers, dates and budget.</p>${left.length ? `<p class="small muted">Left out because they do not fit your request: ${esc(left.map((l) => `${l.label} (${l.reason.replace(/\.$/, '').toLowerCase()})`).join('; '))}.</p>` : ''}</section>`;
}

const TYPE_NAME = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Flight + hotel' };

/**
 * Your choices at a glance (Customer Test 1, finding 5): one short table of every option, most
 * relevant first, so the main choices are clear without reading the detailed sections.
 */
function choicesAtGlance(report) {
  const fitCell = (c) => {
    const f = c.budgetFit;
    if (!f || f.state === 'no_budget') return '<span class="muted">No budget given</span>';
    if (f.state === 'unknown') return `<span class="muted">${esc(f.text)}</span>`;
    if (f.state === 'over') return `<span class="neg">${money(f.overBy, c.currency)} over</span>`;
    return `<span class="pos">${money(f.remaining, c.currency)} left${f.state === 'within_so_far' ? ' (so far)' : ''}</span>`;
  };
  return `<section class="glance"><h2 class="section-title">Your choices at a glance</h2>
  <div class="table-wrap"><table class="simple glance-table"><thead><tr><th>Option</th><th>Nights</th><th>Total for everyone</th><th>Per person</th><th>Against your budget</th><th>How well this matches your preferences<br><span class="small muted">(out of 100; not a customer rating)</span></th></tr></thead><tbody>
  ${report.options.map((o) => `<tr><th scope="row"><a href="#card-${esc(o.id)}">${esc(o.shortName)}</a><br><span class="small muted">${esc(TYPE_NAME[o.type] || o.type)}</span>${o.badges.length ? `<br>${o.badges.map((b) => `<span class="pill">${esc(b)}</span>`).join(' ')}` : ''}</th><td>${esc(o.dates?.nights ?? '—')}${o.dates?.nights ? ` <span class="small muted">(${esc(o.dates.nights + 1)} days)</span>` : ''}</td><td>${totalHtml(o.cost)}</td><td>${o.cost.headline?.state === 'unknown' ? '<span class="muted">unknown</span>' : `${o.cost.totalLabel === 'at least' ? 'at least ' : ''}${money(o.cost.perPerson, o.cost.currency)}`}</td><td>${fitCell(o.cost)}</td><td>${esc(o.score)}</td></tr>`).join('')}
  </tbody></table></div>
  ${!report.options.some((o) => o.type === 'cruise') && (report.cruiseNote) ? `<p class="small">${esc(report.cruiseNote)}</p>` : ''}
  <p class="small muted">Options that fit your budget with every main cost priced come first, then the ones closest above it, then those still missing a main price. Trips of different lengths are not equal: compare the nights. Nothing is ranked by commission.</p></section>`;
}

const FLEX_TEXT = { firm: 'a firm maximum', target: 'a target', flexible: 'a target you can stretch a little', unknown: 'not yet said if it is a maximum' };

/** What TIA understood (Personal assistant release): the one trip profile, in plain words. */
function understoodBox(report) {
  const p = report.profile || {};
  const c = report.choices || {};
  const cur = p.budget?.currency || 'USD';
  const people = (p.travelers?.adults || 0) + (p.travelers?.children || 0);
  const budgetTotal = p.budget?.amount == null ? null : p.budget.scope === 'per_person' ? p.budget.amount * Math.max(1, people) : p.budget.amount;
  const TYPES = { cruise: 'cruise', all_inclusive_resort: 'all-inclusive resort', beach_hotel: 'beach hotel', flight_hotel: 'flight + hotel' };
  const rows = [
    ['Who', p.travelers?.adults ? `${p.travelers.adults} adult${p.travelers.adults > 1 ? 's' : ''}${p.travelers.children ? ` and ${p.travelers.children} child${p.travelers.children > 1 ? 'ren' : ''}` : ''}` : 'Not said yet'],
    ['From', p.origin ? `${p.origin.city || p.origin.airport} (${p.origin.airport})` : 'Not said yet'],
    ['When', p.dates?.label ? `${p.dates.label}${p.dates.nights ? `, ${p.dates.nights} nights` : ''}` : 'Not said yet'],
    ['Budget', budgetTotal == null ? 'Not said yet' : `${money(budgetTotal, cur)} for everyone${people ? ` (${money(budgetTotal / Math.max(1, people), cur)} per person)` : ''}, ${FLEX_TEXT[p.budget?.flex || 'unknown']}`],
    ['Looking at', (p.preferences?.vacationTypes || []).map((t) => TYPES[t] || t).join(', ') || 'Any warm-weather trip'],
  ];
  const title = (d) => d.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  if ((p.preferences?.destinations || []).length) rows.push(['Places', p.preferences.destinations.map(title).join(', ')]);
  if ((p.preferences?.exclusions || []).length) rows.push(['Ruled out', p.preferences.exclusions.map((d) => TYPES[d] || title(d)).join(', ')]);
  if ((p.preferences?.cruiseLines || []).length && c.brands?.length) rows.push(['Cruise lines asked about', c.brands.map((b) => b.name.replace(/ (Cruise Line|Cruises|International)$/, '')).join(', ')]);
  if ((p.preferences?.accommodation || []).length) rows.push(['Room or cabin', p.preferences.accommodation.map((a) => a.replace(/_/g, ' ')).join(', ')]);
  return `<section class="understood" id="understood"><h2 class="section-title">What I understood</h2><dl class="understood-list">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  ${c.summary ? `<p class="budget-summary${c.nothingFits ? ' neg' : ''}"><strong>${esc(require('./reportClarity').plainBudgetLine(report, c.summary) || c.summary)}</strong></p>` : ''}
  <p class="small muted">Not right? Answer below, use "Ask your advisor", or change anything in My Trip. Your earlier answers are kept.</p></section>`;
}

/** Choices, not sales pitches: stay within budget, optional upgrades, keep the plan, brands, ratings. */
function choicesDetails(report) {
  const c = report.choices;
  if (!c) return '';
  const cur = c.currency;
  const parts = [];
  const stay = c.stay || {};
  if (c.budget != null) {
    parts.push(`<details class="more-options"><summary>Ways to stay within your ${money(c.budget, cur)} budget</summary>
    ${stay.options?.length ? `<ul>${stay.options.map((x) => `<li>${esc(x.text)}${x.kind === 'fits' ? ` <span class="pos">${money(x.remaining, cur)} left</span>` : ''}</li>`).join('')}</ul>` : '<p>None of the options we priced fits this budget yet.</p>'}
    <ul class="small">${(stay.tips || []).map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul></details>`);
  }
  if (c.upgrades?.length) {
    parts.push(`<details class="more-options"><summary>Optional upgrades and extras: what each adds and costs</summary><p class="small muted">All optional. None is needed, and none is included in the totals unless you add it.</p><ul>${c.upgrades.map((u) => `<li>${esc(u.text)}${u.status ? ` ${statusBadge(u.status)}` : ''}</li>`).join('')}</ul></details>`);
  }
  if (c.keep) {
    parts.push(`<details class="more-options"><summary>Keep the leading plan: what you would pay</summary><p>${esc(c.keep.name)}: ${esc(c.keep.headline || '')}</p>
    <ul class="small">${c.keep.mustPay.map((l) => `<li>${esc(l.label)}: ${money(l.total, cur)} ${statusBadge(l.status)}</li>`).join('')}</ul>
    ${c.keep.unverified.length ? `<p class="small">Still to confirm: ${esc(c.keep.unverified.map((l) => `${l.label} (${l.status.toLowerCase().replace('_', ' ')})`).join('; '))}.</p>` : ''}</details>`);
  }
  // Cruise lines asked about are shown on the first screen (Test 5.1).
  if (c.ratings?.asked) parts.push(`<p class="small ratings-note">${esc(c.ratings.text)}</p>`);
  return parts.join('\n');
}

/* ---------- Simple first screen (Test 5.1 refinement, 2026-12-03) ---------- */

const FRIENDLY_STATUS = { VERIFIED_LIVE: 'Live price', ADVERTISED: 'Advertised price', ESTIMATED: 'Our estimate', UNVERIFIED: 'Price not confirmed', UNAVAILABLE: 'Not available' };

/** "View price details": every line, exactly how it was counted, and the missing ones. */
function priceDetails(o) {
  const c = o.cost;
  const cur = c.currency;
  return `<div class="table-wrap"><table class="simple lines"><thead><tr><th>Item</th><th>How it is counted</th><th>Price</th><th class="num">Amount</th></tr></thead><tbody>
  ${c.lines.map((l) => `<tr><td>${esc(l.label)}</td><td class="small">${l.included ? 'Included' : calcHtml(l, cur)}</td><td>${statusBadge(l.status, { stale: l.evidence?.stale, customer: Boolean(l.evidence?.customerProvided) })}</td><td class="num">${l.total == null ? '<span class="warn">Price needed</span>' : unitMoney(l.total, cur)}</td></tr>`).join('')}
  <tr class="total-row"><th scope="row" colspan="3">${c.missing.length ? 'Total so far (not the full cost yet)' : 'Total'}</th><td class="num"><strong>${unitMoney(c.total, cur)}</strong></td></tr>
  </tbody></table></div>
  ${c.missing.length ? `<p class="warn small">${esc(c.headline.state === 'unknown' ? c.headline.text : `Still needs a price: ${c.missing.map((m) => m.label).join(', ')}.`)}</p>` : ''}
  <p class="small"><a href="?tab=budget#budget-${esc(o.id)}" data-tab-link="budget">Full budget, with optional extras</a></p>`;
}

/** "Where did these prices come from?": who said it, how sure we are, and when we checked. */
function priceSources(o) {
  const rows = o.cost.lines.filter((l) => l.evidence && (l.evidence.provider || l.evidence.sourceUrl));
  const seen = new Set();
  const items = rows.filter((l) => { const k = `${l.evidence.provider}|${l.evidence.sourceUrl}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return `<ul class="small">${items.map((l) => `<li><b>${esc(l.label)}</b>: ${esc(FRIENDLY_STATUS[l.status] || l.status)} from ${esc(l.evidence.planningAllowance ? 'our planning figures (not a quote)' : l.evidence.provider || 'an unknown source')}${l.evidence.observedAt ? `, checked ${esc(String(l.evidence.observedAt).slice(0, 10))}` : ''}${l.evidence.stale ? ' (needs a fresh check)' : ''}${safeHref(l.evidence.sourceUrl) ? ` <a href="${safeHref(l.evidence.sourceUrl)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('')}</ul>
  <p class="small muted">"Our estimate" is a planning figure, not a quote. No price here is a live booking price unless it says "Live price". All sources are on the <a href="?tab=sources" data-tab-link="sources">Research &amp; Sources</a> tab.</p>`;
}

function whyThisOption(o, x, report) {
  const isRec = report.recommendation?.optionId === o.id;
  return `${x.reasons.length ? `<ul class="small">${x.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
  ${isRec && report.recommendation?.text ? `<p class="small">${esc(require('./reportClarity').plainRecommendation(report) || report.recommendation.text)}</p>` : ''}
  <p class="small">How well this matches your preferences: <b>${esc(o.score)} out of 100</b>. <span class="muted">This is our own measure of how well it fits what you asked for. It is not a customer rating.</span></p>
  ${(o.limitations || []).length ? `<p class="small"><b>Things to know:</b> ${esc(o.limitations.join('; '))}.</p>` : ''}
  <p class="small muted">Nothing is ranked by commission.</p>`;
}

function notIncludedList(o) {
  const c = o.cost;
  const missing = c.missing.map((m) => `${m.label} (price not found yet)`);
  const optional = (c.optionalLines || []).filter((l) => !l.included).map((l) => `${l.label} (optional${l.total != null ? `, about ${money(l.total, c.currency)}` : ''})`);
  const excluded = (o.excluded || []).filter((e) => !c.lines.some((l) => l.label.toLowerCase().includes(e.toLowerCase().split(' (')[0])));
  return `${missing.length ? `<p class="small"><b>Still needs a price:</b> ${esc(missing.join('; '))}.</p>` : ''}
  ${excluded.length ? `<p class="small"><b>Not included in the ${o.type === 'cruise' ? 'cruise fare' : 'room price'}</b> (we added our own figure where we could): ${esc(excluded.join(', '))}.</p>` : ''}
  <p class="small"><b>Not in the total unless you add them:</b> ${esc(optional.join('; ') || 'nothing')}.</p>`;
}

function simpleOptionCard(x, report, { dreams = [] } = {}) {
  const clarity = require('./reportClarity');
  const o = report.options.find((y) => y.id === x.id);
  const t = x.total;
  const dream = clarity.dreamMatch(o, dreams);
  const ifHotel = clarity.hotelLimitText(o, report);
  // Owner review 2026-12-07: each of the three best options shows its photo (labeled, attributed)
  // and its booking links on the card itself, so the short report needs no other tab.
  // 2026-12-07: a beach option shows a beach photo, or none rather than a wrong one.
  const photo = clarity.cardPhoto(o);
  const links = (o.bookingLinks || []).filter((b) => safeHref(b.url)).slice(0, 2);
  return `<article class="simple-option fit-${esc(x.fit.state)}" id="simple-${esc(o.id)}">
    ${photo ? `<div class="simple-photo">${imageFigure(photo)}</div>` : ''}
    ${x.label ? `<p class="simple-label">${esc(x.label)}</p>` : ''}
    <h3>${esc(x.name)}</h3>
    ${dream ? `<p class="pill dream-pill">On your dream list: ${esc(dream)}</p>` : ''}
    <p class="muted small">${esc(x.type)}${x.nights ? ` · ${esc(x.nights)} nights` : ''}</p>
    ${clarity.budgetTableHtml(o, esc, report)}
    <p class="simple-total">${t.amount == null ? `<strong class="warn">${esc(t.text)}</strong>` : `<strong>${esc(t.text)}</strong>`}</p>
    ${t.note ? `<p class="small warn">${esc(t.note)}</p>` : ''}
    ${ifHotel ? `<p class="simple-fit hotel-limit">${esc(ifHotel)}</p>` : `<p class="simple-fit ${x.fit.state === 'within' ? 'pos' : x.fit.state === 'over' ? 'neg' : 'muted'}">${esc(x.fit.text)}</p>`}
    ${x.reasons.length ? `<ul class="simple-reasons">${x.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${links.length ? `<p class="simple-links">${links.map((b) => `<a class="btn-outline" href="${safeHref(b.url)}" target="_blank" rel="noopener">${esc(b.label)} ↗</a>`).join(' ')}</p>` : ''}
    <details class="simple-more"><summary>View price details</summary>${priceDetails(o)}</details>
    <details class="simple-more"><summary>What's included?</summary><ul class="small">${(o.included || []).map((i) => `<li>${esc(i)}</li>`).join('') || '<li>Not stated</li>'}</ul></details>
    <details class="simple-more"><summary>What is not included?</summary>${notIncludedList(o)}</details>
    <details class="simple-more"><summary>Where did these prices come from?</summary>${priceSources(o)}</details>
    <details class="simple-more"><summary>Why did you recommend this option?</summary>${whyThisOption(o, x, report)}</details>
  </article>`;
}

function nextStepHtml(trip, fs, readOnly) {
  const n = fs.next;
  if (readOnly) return '';
  const action = `/advisor/trips/${esc(trip.id)}/messages`;
  if (n.kind === 'question') {
    const q = n.question;
    return `<section class="next-step lgs-ask" aria-labelledby="ns-title"><h2 id="ns-title" class="section-title">Your next step</h2><p class="lgs-bubble"><span class="lgs-bubble-who">Your travel assistant</span><strong>${esc(q.question)}</strong></p><p class="small muted">${esc(q.why)}</p>
    <div class="nq-answers">${q.answers.map((a) => `<form method="post" action="${action}?tab=overview&from=question"><input type="hidden" name="message" value="${esc(a)}"><button class="btn-outline" type="submit">${esc(a)}</button></form>`).join('')}
    <form method="post" action="${action}?tab=overview&from=question"><input type="hidden" name="message" value="${esc(q.skip)}"><button class="btn-link" type="submit">Skip</button></form></div>
    <form class="nq-free" method="post" action="${action}?tab=overview&from=question"><label for="nq-input" class="sr-only">Your answer</label><input id="nq-input" name="message" maxlength="500" placeholder="Or type your answer in your own words"><button type="submit" class="btn-primary">Answer</button></form></section>`;
  }
  if (n.kind === 'closer' && n.message) {
    return `<section class="next-step" aria-labelledby="ns-title"><h2 id="ns-title" class="section-title">Your next step</h2><p>${esc(n.text)}</p>
    <form method="post" action="${action}?tab=overview&from=question"><input type="hidden" name="message" value="${esc(n.message)}"><button class="btn-primary" type="submit">Find something closer to my budget</button></form></section>`;
  }
  if (n.kind === 'review') {
    return `<section class="next-step" aria-labelledby="ns-title"><h2 id="ns-title" class="section-title">Your next step</h2><p>${esc(n.text)}</p><p><a class="btn-primary" href="#simple-${esc(n.optionId)}">See it</a></p></section>`;
  }
  return `<section class="next-step" aria-labelledby="ns-title"><h2 id="ns-title" class="section-title">Your next step</h2><p>${esc(n.text)}</p><p><a class="btn-primary" href="#chat">Ask your advisor</a></p></section>`;
}

/** The first screen: understood in under a minute, every detail one click away. */
function simpleFirstScreen(trip, report, { readOnly = false, dreams = [] } = {}) {
  const { buildFirstScreen } = require('../advisor/firstScreen');
  const { nextQuestion } = require('../advisor/nextQuestion');
  const clarity = require('./reportClarity');
  const question = readOnly ? null : nextQuestion(trip.profile || report.profile || {}, report);
  // 2026-12-07: an open warm-beach request shows one option per destination (ranking unchanged), and
  // "Good news: within budget" is only said when the main prices are confirmed.
  const fs = buildFirstScreen(clarity.diverseReport(report), { question });
  fs.headline = clarity.plainBudgetLine(report, fs.headline) || fs.headline;
  // "My pick" (owner review 2026-12-08): one clear pick in three short lines, above everything else.
  const pick = require('./myPick').reportPick(fs);
  return `<section class="first-screen" id="first-screen" aria-labelledby="fs-title">
  ${require('./myPick').myPickHtml(pick, esc)}
  <h2 id="fs-title" class="section-title">Your trip</h2>
  <p class="fs-request">${esc(fs.request)}</p>
  <p class="fs-budget"><strong>${esc(fs.budgetText)}</strong></p>
  ${pick && pick.title === 'My pick so far' ? '' : `<p class="fs-headline${fs.nothingFits ? ' fs-nofit' : ''}">${esc(fs.headline)}</p>`}
  <div class="simple-options">${fs.options.map((x, i) => simpleOptionCard(i === 0 ? { ...x, reasons: x.reasons.slice(1) } : x, report, { dreams })).join('')}</div>
  ${clarity.otherBeachPlacesHtml(report, esc)}
  ${nextStepHtml(trip, fs, readOnly)}
  </section>`;
}

function chatPanel(trip, { readOnly }) {
  if (readOnly) return '';
  const history = (trip.history || []).slice(-12);
  return `<aside class="chat" id="chat" aria-label="Ask your advisor">
  <button class="chat-toggle" type="button" aria-expanded="false" aria-controls="chat-body">Ask your advisor</button>
  <div class="chat-body" id="chat-body">
    <div class="chat-log" aria-live="polite">${history.length ? history.map((h) => `<p class="me">${esc(h.message)}</p><p class="bot">${esc(h.reply)}</p>`).join('') : '<p class="bot">Ask me to change the budget or dates, show balcony cabins, find a cheaper option, compare two trips, or ask about food and beaches.</p>'}</div>
    <form class="chat-form" method="post" action="/advisor/trips/${esc(trip.id)}/messages">
      <label for="chat-input" class="sr-only">Your question</label>
      <input id="chat-input" name="message" maxlength="500" autocomplete="off" placeholder="What if our budget increases to $2,300?">
      <button type="submit" class="btn-primary">Send</button>
    </form>
    <div class="chat-suggest">${['Which one do you recommend?', 'Show me balcony cabins', 'What if we travel one week later?', 'Find a cheaper option'].map((q) => `<button type="button" data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div>
  </div>
</aside>`;
}

function dashboardPage({ trip, user, tab = 'overview', readOnly = false, shareUrl = null, flash = null, askFeedback = false, proposalView = null, picks = [], history = null, lastDiff = null, canManage = false, dreams = [] }) {
  const ws = require('./tripWorkspaceViews');
  const report = trip.report;
  const rec = report.options.find((o) => o.id === report.recommendation?.optionId) || report.options[0];
  const others = report.options.filter((o) => o !== rec);
  const heroImg = rec ? require('./reportClarity').cardPhoto(rec) : null;
  const hasOptions = report.options.length > 0;
  const cats = categoryResultsOf(report);
  // Owner review 2026-12-07: detail tabs show the three best options; the rest stay one click away in
  // the overview's full report, so a printed report stays short.
  const top = report.options.length > 3 ? { ...report, options: report.options.slice(0, 3) } : report;
  const moreNote = report.options.length > 3 ? `<p class="small muted">Showing the top 3 of ${report.options.length} options. The others are in the full report on the Overview tab.</p>` : '';
  const panels = {
    // Test 5.1 (2026-12-03): a short first screen; the full report is one click away, never removed.
    overview: `${hasOptions ? simpleFirstScreen(trip, report, { readOnly, dreams: readOnly ? [] : dreams }) : ''}
      ${hasOptions ? `<details class="more-options full-report"><summary>See all ${report.options.length} options and the full report</summary>
      ${understoodBox(report)}
      ${choicesAtGlance(report)}
      ${report.recommendation ? `<section class="recommend"><h2>My recommendation</h2><p>${esc(require('./reportClarity').plainRecommendation(report) || report.recommendation.text)}</p></section>` : ''}
      ${choicesDetails(report)}
      ${unifiedComparison(report) ? `<details class="more-options"><summary>How the options were compared</summary>${unifiedComparison(report)}</details>` : ''}
      ${rec ? optionCard(rec, report, { featured: true }) : ''}
      ${others.length ? `<details class="more-options"><summary>See the ${others.length} other option${others.length === 1 ? '' : 's'} in detail</summary><div class="card-grid">${others.map((o) => optionCard(o, report)).join('')}</div></details>` : ''}
      </details>` : (cats.length ? '' : '<p>No options found for this request.</p>')}
      ${hasOptions && (report.choices?.brands || []).length ? `<details class="more-options brands-box" open><summary>Cruise lines you asked about</summary><ul>${report.choices.brands.map((b) => `<li class="brand-${esc(b.state)}">${esc(b.text)}</li>`).join('')}</ul>${!readOnly && trip.research ? '<p class="small"><a href="?tab=quotes" data-tab-link="quotes">Add a quote to compare</a></p>' : ''}</details>` : ''}
      ${cats.length ? (hasOptions ? `<details class="more-options"><summary>Other kinds of trips: ${esc(cats.map((r) => r.label).join(', '))}</summary>${categoryOverview(report, { max: 3 })}</details>` : categoryOverview(report)) : ''}`,
    // My Trip and History are the owner's workspace (Phase 2): never on a share link.
    mytrip: hasOptions && !readOnly && trip.research ? ws.myTripPanel(trip, { lastDiff }) : '',
    compare: hasOptions ? compareTable(report, { trip: readOnly ? null : trip, picks }) : '',
    flights: hasOptions ? flightsPanel(top) + moreNote : '',
    stays: hasOptions ? staysPanel(top) + moreNote : '',
    itinerary: `${hasOptions ? itineraryPanel(report) : ''}${categoryItinerary(report)}`,
    budget: `${hasOptions ? budgetPanel(top) + moreNote : ''}${categoryBudget(report)}`,
    // Owner only, and only for researched Advisor trips (never on share links).
    quotes: hasOptions && !readOnly && trip.research ? advisorQuotesPanel(report, trip, proposalView) : '',
    food: `${hasOptions ? foodPanel(report) : ''}${categoryHighlights(report)}`,
    sources: `${hasOptions ? sourcesPanel(report) : ''}${categorySources(report)}`,
    history: hasOptions && !readOnly && trip.research ? ws.historyPanel(trip, history || {}) : '',
  };
  // Only show the sections that have real content for this trip (prompt section 6).
  const tabs = DASHBOARD_TABS.filter((t) => t.id === 'overview' || String(panels[t.id]).trim());
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'overview';
  const body = `
<main class="dash"${readOnly ? '' : ` data-trip="${esc(trip.id)}"`}>
  <section class="dash-hero">
    ${heroImg ? imageFigure(heroImg, { size: 'hero', eager: true }) : '<div class="hero-gradient" aria-hidden="true"></div>'}
    <div class="dash-hero-copy">
      <p class="eyebrow">${readOnly ? 'Shared trip report' : 'Your trip report'}</p>
      <h1>${esc(trip.title)}</h1>
      ${readOnly ? '' : `${require('./experienceViews').profileChips(trip.profile, { stage: require('./experienceViews').stageLabel(trip) })}<p class="lgs-profile-note">I remember what you tell me. Your trip profile updates as we talk, so there is no need to repeat yourself.</p>`}
      ${hasOptions ? '' : `<p>${esc(report.summary)}</p>`}
      ${readOnly && (report.questions || []).length ? `<p class="warn">Missing: ${esc(report.questions.map((q) => q.question).join(' '))}</p>` : ''}
      ${readOnly ? '' : `<div class="dash-actions">
        <form method="post" action="/advisor/trips/${esc(trip.id)}/save" class="inline"><button class="${trip.saved ? 'btn-light save-trip-btn is-saved' : 'btn-primary save-trip-btn'}" type="submit"${trip.saved ? ' aria-label="Saved to My Trips"' : ''}>${trip.saved ? '✓ Saved to My Trips' : 'Save my trip'}</button></form>
        <form method="post" action="/advisor/trips/${esc(trip.id)}/share" class="inline"><button class="btn-light" type="submit">Share</button></form>
        <button class="btn-light" type="button" data-print>Download PDF</button>
        <button class="btn-light" type="button" data-print="full" title="Adds the comparison table and full cost breakdown as an appendix">PDF with details</button>
        ${canManage ? `<a class="btn-light" href="/advisor/trips/${esc(trip.id)}/export" download>Export trip (JSON)</a>` : ''}
      </div>`}
      ${shareUrl ? `<p class="share-url">Share link (read-only): <input readonly value="${esc(shareUrl)}" aria-label="Share link"></p>` : ''}
      ${flash ? `<p class="flash" role="status">${esc(flash)}</p>` : ''}
      ${askFeedback && !readOnly ? `<p class="flash lgs-ask-feedback" role="status">Got 2 minutes? Tell us what you like and what you would add. <a class="ui-btn ui-btn-primary ui-btn-sm" href="/advisor/feedback?trip=${esc(trip.id)}">Give feedback</a></p>` : ''}
    </div>
  </section>
  <nav class="tabs" role="tablist" aria-label="Trip report sections">
    ${tabs.map((t) => `<a role="tab" id="tab-${t.id}" href="?tab=${t.id}" data-tab="${t.id}" aria-controls="panel-${t.id}" aria-selected="${t.id === activeTab}" class="${t.id === activeTab ? 'on' : ''}">${esc(t.label)}</a>`).join('')}
  </nav>
  <div class="panels">
    ${tabs.map((t) => `<section role="tabpanel" id="panel-${t.id}" aria-labelledby="tab-${t.id}" class="panel ${t.id === activeTab ? 'on' : ''}${PRINTED_TABS.includes(t.id) ? '' : APPENDIX_TABS.includes(t.id) ? ' print-appendix' : ' no-print'}" data-panel="${t.id}"><h2 class="print-only">${APPENDIX_TABS.includes(t.id) ? 'Appendix: ' : ''}${esc(t.label)}</h2>${panels[t.id]}</section>`).join('')}
  </div>
  ${hasOptions ? chatPanel(trip, { readOnly }) : ''}
  ${readOnly || !canManage ? '' : `<section class="feedback trip-delete"><details><summary>Delete this trip</summary><form method="post" action="/advisor/trips/${esc(trip.id)}/delete"><p class="small">This removes the trip, its share links and the searches that point to it. It cannot be undone.</p><label><input type="checkbox" name="confirm" value="yes" required> Yes, delete this trip</label><button class="btn-outline" type="submit">Delete trip</button></form></details></section>`}
  ${readOnly ? '' : `<section class="feedback"><p><a class="ui-btn ui-btn-ghost ui-btn-sm" href="/advisor/feedback?trip=${esc(trip.id)}">Give feedback on the beta (2 minutes)</a></p><details><summary>Was this helpful? Send a quick rating</summary><form method="post" action="/advisor/trips/${esc(trip.id)}/feedback"><label>Rating <select name="rating"><option value="">—</option>${[5, 4, 3, 2, 1].map((n) => `<option>${n}</option>`).join('')}</select></label><label for="fb">Comments</label><textarea id="fb" name="message" maxlength="2000" rows="3"></textarea><button class="btn-outline" type="submit">Send feedback</button></form></details></section>`}
</main>`;
  return layout({ title: trip.title, body, user, bodyClass: 'page-dash' });
}

/* ---------------- auth, account, admin ---------------- */

function authPage({ mode, error = null, user = null, email = '', notice = null }) {
  const signup = mode === 'signup';
  const body = `<main class="narrow"><h1>${signup ? 'Create your free account' : 'Sign in'}</h1>
  ${notice ? `<p class="flash beta-notice" role="status">${esc(notice)}</p>` : ''}
  <form method="post" action="/advisor/${signup ? 'signup' : 'signin'}" class="stack">
    ${signup ? '<label>Name (optional)<input name="name" maxlength="80" autocomplete="name"></label>' : ''}
    <label>Email<input name="email" type="email" required maxlength="254" autocomplete="email" value="${esc(email)}"></label>
    <label>Password${signup ? ' (at least 10 characters)' : ''}<input name="password" type="password" required minlength="${signup ? 10 : 1}" maxlength="200" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <button class="btn-primary" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
  </form>
  <p>${signup ? 'Already have an account? <a href="/advisor/signin">Sign in</a>' : '<b>Forgot your password?</b> Open your personal link (it is on your welcome page and was shown when you joined). It signs you in, and then you can choose a new password on your account page. New here? <a href="/beta/register">Join the private beta</a>.'}</p></main>`;
  return layout({ title: signup ? 'Create account' : 'Sign in', body, user });
}

function travelProfileSection(shell, tp) {
  const p = tp || { homeAirport: null, homeZip: null, dreams: [] };
  const filled = [p.homeAirport, p.homeZip].filter(Boolean).length + (p.dreams || []).length;
  const dream = (i) => `<label>Dream vacation ${i + 1}<input name="dream${i + 1}" maxlength="80" value="${esc(p.dreams?.[i] || '')}" placeholder="${esc(['For example: a beach week in Cancún', 'For example: see the Northern Lights', 'For example: Italy with family'][i])}"></label>`;
  return shell.section({
    id: 'travel-profile', iconName: 'sparkle', title: 'Your travel profile', open: true,
    summary: filled ? `${[p.homeAirport ? `From ${p.homeAirport}` : '', p.homeZip ? `ZIP ${p.homeZip}` : '', p.dreams.length ? `${p.dreams.length} dream vacation${p.dreams.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}` : 'Optional · not filled in',
    body: `<p class="small"><strong>How we use this:</strong> your home airport is used when a request does not say where you leave from, so we do not have to ask. Your ZIP is used for drive times on camping and getaway trips. Your dream vacations show up as one-tap ideas on Discover, and a matching option is marked "On your dream list". It never changes prices or which option comes first. Only you can see it. It is included in "Download my data" and removed when you delete it or your account.</p>
  <form method="post" action="/advisor/account/profile" class="stack travel-profile-form">
    <label>Home airport (3-letter code)<input name="homeAirport" maxlength="3" value="${esc(p.homeAirport || '')}" placeholder="For example: MSP" autocomplete="off" style="text-transform:uppercase"></label>
    <label>Home ZIP code<input name="homeZip" inputmode="numeric" maxlength="5" value="${esc(p.homeZip || '')}" placeholder="For example: 55449" autocomplete="postal-code"></label>
    ${[0, 1, 2].map(dream).join('')}
    <button class="ui-btn ui-btn-primary" type="submit">Save my travel profile</button>
  </form>
  ${filled ? `<form method="post" action="/advisor/account/profile/delete" class="stack"><button class="btn-outline" type="submit">Delete my travel profile</button></form>` : ''}`,
  });
}

function accountPage({ user, plan, usage, trips, history, plans, beta = null, dataFlash = null, retentionDays = 90, travelProfile = null }) {
  const shell = require('./shell');
  const betaLeft = beta ? Math.max(0, beta.tripLimit - beta.tripsCreated) : 0;
  const sections = [
    ...(beta ? [shell.section({
      id: 'beta', iconName: 'sparkle', title: 'Private beta', open: true,
      summary: `${esc(betaLeft)} of ${esc(beta.tripLimit)} free trip${beta.tripLimit === 1 ? '' : 's'} left · tell us what you think`,
      body: `<p>Welcome, ${esc(beta.nickname)}. Thank you for testing Let's Go Somewhere. It is free: there are no bookings, payments or subscriptions.</p>
  <p><strong>${esc(betaLeft)} of ${esc(beta.tripLimit)}</strong> new trip${beta.tripLimit === 1 ? '' : 's'} left. You can always open, change and ask about the trips you already have.</p>
  <p><a class="ui-btn ui-btn-primary" href="/advisor/feedback">Give feedback (about 2 minutes)</a></p>
  ${beta.personalLink ? `<h3>Your personal link</h3>
  <p class="small">Open this link on any phone or computer to get back to your trips. Keep it private: anyone with it can open your account.</p>
  <div class="lgs-copy"><input readonly value="${esc(beta.personalLink)}" aria-label="Your personal link" data-copy-src><button type="button" class="ui-btn ui-btn-primary ui-btn-sm" data-copy>Copy link</button> ${require('./experienceViews').emailMyLinkButton(user?.email, beta.personalLink)}</div>` : ''}
  ${beta.hasPassword ? '' : `<details class="beta-password"><summary>Add a password (optional)</summary>
  <form method="post" action="/advisor/account/password" class="stack">
    <p class="small">With a password you can also sign in with your email on any device, without your link.</p>
    <label>Choose a password (at least 10 characters)<input name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password"></label>
    <button class="ui-btn ui-btn-ghost" type="submit">Save password</button>
  </form></details>`}`,
    })] : []),
    travelProfileSection(shell, travelProfile),
    // Testers see the beta section instead of plans (no sales features in the beta).
    ...(beta ? [] : [shell.section({
      id: 'plan', iconName: 'shield', title: `Plan: ${plan.name}`, summary: `${esc(usage.used)} of ${esc(plan.tripPlansPerMonth)} trip plans used this month · up to ${esc(plan.savedTrips)} saved trips`,
      body: `<p>${esc(usage.used)} of ${esc(plan.tripPlansPerMonth)} trip plans used this month · up to ${esc(plan.savedTrips)} saved trips.</p>
  <p class="muted small">Plans: ${Object.values(plans).filter((p) => p.active).map((p) => `${esc(p.name)} ${p.priceMonthlyUsd ? `$${esc(p.priceMonthlyUsd.toFixed(2))}/month` : 'free'}`).join(' · ')}. Online payment is not available yet — contact us to upgrade.</p>`,
    })]),
    shell.section({
      id: 'trips', iconName: 'heart', title: 'Saved and recent trips', summary: trips.length ? `${trips.length} trip${trips.length === 1 ? '' : 's'}` : 'No trips yet', pill: String(trips.length), pillCls: trips.length ? 'ok' : '',
      body: trips.length ? `<div class="trip-tiles">${trips.map(tripTile).join('')}</div>` : '<div class="ui-empty"><p>No trips yet. <a href="/advisor">Plan one</a>.</p></div>',
    }),
    shell.section({
      id: 'history', iconName: 'clock', title: 'Search history', summary: history.length ? `${history.length} search${history.length === 1 ? '' : 'es'}` : 'Nothing yet', pill: String(history.length),
      body: history.length ? `<ul class="history-list">${history.map((h) => `<li><a href="/advisor/trips/${esc(h.tripId)}">${esc(h.text)}</a> <span class="muted small">${esc(h.at.slice(0, 10))}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>',
    }),
    shell.section({
      id: 'your-data', iconName: 'shield', title: 'Your data', summary: 'Download everything we store about you, or delete your account',
      body: `<p><a class="ui-btn" href="/advisor/account/data" download>Download my data (JSON)</a></p>
  <p class="muted small">Includes your account details, travel profile, trips, search history, share links and feedback. Your password is never included. Search history is kept ${esc(retentionDays)} days. <a href="/privacy">Privacy and your data</a>.</p>
  <details><summary>Reset my test data</summary>
  <form method="post" action="/advisor/account/reset" class="stack">
    <p class="small">This deletes your trips, their tasks and your search history, so you can start fresh. Your account, your invitation and your feedback stay.${beta ? ' Your free trip count does not change.' : ''}</p>
    <label><input type="checkbox" name="confirm" value="yes" required> Yes, delete my trips and tasks</label>
    <button class="btn-outline" type="submit">Reset my test data</button>
  </form></details>
  <details><summary>Delete my account and data</summary>
  <form method="post" action="/advisor/account/delete" class="stack">
    <p class="small">This permanently deletes your account, every trip you own, their share links, your search history and your feedback, and signs you out everywhere. Daily backup copies roll off within 7 days.</p>
    ${beta && beta.hasPassword === false ? '' : '<label>Your password<input type="password" name="password" autocomplete="current-password" required maxlength="200"></label>'}
    <label><input type="checkbox" name="confirm" value="yes" required> Yes, delete my account and all my data</label>
    <button class="btn-outline" type="submit">Delete my account and data</button>
  </form></details>`,
    }),
  ];
  const body = `<main>
  ${shell.pageHero({ eyebrow: 'My Trips', title: 'My trips', lede: 'Your plan, saved trips and search history.', theme: 'theme-ocean', size: 'compact', iconName: 'heart', actions: '<a class="ui-btn ui-btn-primary" href="/advisor">Plan a new trip</a>' })}
  <div class="ui-page" id="account-sections">
  ${dataFlash ? `<p class="flash" role="status">${esc(dataFlash)}</p>` : ''}
  ${shell.sectionsBar('#account-sections', sections.length)}
  ${sections.join('\n')}
  <p class="muted small">Signed in as ${esc(user.email)}.</p></div></main>`;
  return layout({ title: 'My trips', body, user, active: 'account' });
}

function adminPage({ month, ai, errors, counts, feedback, observations, options, flash, users, backups = [], adminAccess = [], recovery = null }) {
  const body = `<main class="narrow wide"><h1>Advisor admin</h1>${flash ? `<p class="flash">${esc(flash)}</p>` : ''}
  <section class="stat-row"><div><span>Trip plans this month</span><strong>${esc(month.plansBuilt)}</strong></div><div><span>AI spend this month</span><strong>$${esc(ai.spentUsd.toFixed(4))}</strong><small>cap $${esc(ai.capUsd.toFixed(2))} · ${ai.configured ? esc(ai.model) : 'AI off'}</small></div><div><span>AI calls / refused by cap</span><strong>${esc(month.aiCalls)} / ${esc(month.aiRefused)}</strong></div><div><span>Accounts</span><strong>${esc(counts.users)}</strong></div><div><span>Trips stored</span><strong>${esc(counts.trips)}</strong></div></section>
  <section class="panel-block"><h3>Provider calls this month</h3><ul>${Object.entries(month.providerCalls).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('') || '<li class="muted">none</li>'}</ul></section>
  <section class="panel-block"><h3>Recent provider errors</h3>${errors.length ? `<ul class="small">${errors.map((e) => `<li>${esc(e.at)} · <b>${esc(e.provider)}</b> · ${esc(e.message)}</li>`).join('')}</ul>` : '<p class="muted">None.</p>'}</section>
  <section class="panel-block"><h3>Record a price you checked (manual verification)</h3>
  <p class="small muted">Use this after checking a provider's site yourself. It is stored with your source link and date and shown as ADVERTISED (or ESTIMATED) — never as verified live.</p>
  <form method="post" action="/advisor/admin/prices" class="stack">
    <label>Option<select name="optionId">${options.map((o) => `<option value="${esc(o.id)}">${esc(o.shortName)}</option>`).join('')}</select></label>
    <label>What it prices (e.g. accommodation:balcony or fee:service_charge)<input name="target" required pattern="(accommodation|fee):[a-z_]+" maxlength="60"></label>
    <label>Amount<input name="amount" type="number" step="0.01" min="0" required></label>
    <label>Currency<select name="currency"><option>USD</option><option>CAD</option><option>EUR</option></select></label>
    <label>Basis<select name="basis"><option>per_person</option><option>per_room_per_night</option><option>per_person_per_night</option><option>per_room</option><option>total</option></select></label>
    <label>Status<select name="status"><option>ADVERTISED</option><option>ESTIMATED</option><option>UNAVAILABLE</option></select></label>
    <label>Source URL (https)<input name="sourceUrl" type="url" required maxlength="500"></label>
    <label>Provider name<input name="provider" required maxlength="80"></label>
    <label>Note (dates, cabin, what's included)<input name="note" maxlength="300"></label>
    <label>Reviewer<input name="reviewer" required maxlength="80"></label>
    <button class="btn-primary" type="submit">Save observation</button>
  </form>
  ${observations.length ? `<ul class="small">${observations.map((o) => `<li>${esc(o.recordedAt.slice(0, 10))} · ${esc(o.optionId)} ${esc(o.target)} · ${esc(o.observation.currency)} ${esc(o.observation.amount)} ${esc(o.observation.basis)} · ${esc(o.observation.status)} · by ${esc(o.reviewer)}</li>`).join('')}</ul>` : ''}</section>
  <section class="panel-block"><h3>Accounts and plans</h3>${users.length ? `<ul class="small">${users.map((u) => `<li>${esc(u.email)} · ${esc(u.plan)} · ${esc(u.role)} <form method="post" action="/advisor/admin/plan" class="inline"><input type="hidden" name="userId" value="${esc(u.id)}"><select name="plan"><option value="free">free</option><option value="plus">plus</option></select><button class="linkish" type="submit">set plan</button></form></li>`).join('')}</ul>` : '<p class="muted">No accounts yet.</p>'}</section>
  <section class="panel-block" id="backups"><h3>Backups</h3>
  ${recovery ? `<p class="warn">The data file could not be read on ${esc(recovery.at)}. ${recovery.from ? `It was recovered from backup ${esc(recovery.from)}.` : 'No backup was found, so the app started empty.'} The unreadable file was kept on the volume.</p>` : ''}
  <p class="small muted">A checked copy of the data file is made daily on the volume and the newest 7 are kept. They protect against a damaged file, not against losing the volume, so download a copy now and then and keep it somewhere safe. The download holds customer data: treat it as private. Every download is logged.</p>
  <p><a class="btn-primary" href="/advisor/admin/backup" download>Download a backup now</a></p>
  ${backups.length ? `<ul class="small">${backups.map((b) => `<li>${esc(b.name)} · ${esc(Math.round(b.bytes / 1024))} KB</li>`).join('')}</ul>` : '<p class="muted small">No daily copies yet (the first is made a few minutes after start).</p>'}
  <h4>Admin access log</h4>${adminAccess.length ? `<ul class="small">${adminAccess.map((a) => `<li>${esc(a.at)} · ${esc(a.who)} · ${esc(a.action)}</li>`).join('')}</ul>` : '<p class="muted small">No entries.</p>'}
  </section>
  <section class="panel-block"><h3>Customer feedback</h3>${feedback.length ? `<ul class="small">${feedback.map((f) => `<li>${esc(f.at.slice(0, 10))} · ${f.rating ? `${esc(f.rating)}/5 · ` : ''}${esc(f.message)}</li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}</section>
  </main>`;
  return layout({ title: 'Admin', body, user: null });
}

/** One My Trips card (owner's prototype): stage, who/when/budget, cost so far, progress, resume. */
function tripCard(t, d) {
  const shell = require('./shell');
  const xv = require('./experienceViews');
  const stage = d?.stage ? (require('../advisor/tripWorkspace').STAGES[d.stage] || d.stage) : 'Exploring ideas';
  const total = d?.total ? `${xv.money(d.total.amount, d.total.currency)}${d.total.incomplete ? ' so far' : ''}` : null;
  return `<article class="lgs-card lgs-tripcard" data-trip-card="${esc(t.id)}">
    ${shell.mediaFigure(d?.image || null, { theme: 'theme-beach', iconName: 'heart' })}
    <div class="lgs-card-pad">
      <div class="lgs-row"><span class="lgs-tag${t.saved ? '' : ' warn'}">${t.saved ? esc(stage) : 'Not saved yet'}</span>${d?.optionCount ? `<span class="ui-tiny ui-muted">${esc(d.optionCount)} option${d.optionCount === 1 ? '' : 's'}</span>` : ''}</div>
      <h3>${esc(t.title)}</h3>
      ${d?.profile ? xv.profileChips(d.profile) : ''}
      ${d?.focusName ? `<p class="ui-small">${d.chosen ? 'Your choice' : 'Top idea so far'}: <b>${esc(d.focusName)}</b>${total ? ` · ${esc(total)} for everyone (estimate)` : ''}</p>` : ''}
      ${d?.tasksTotal ? `<p class="ui-tiny ui-muted">${esc(d.tasksDone)} of ${esc(d.tasksTotal)} tasks done${d.conversation ? ` · ${esc(d.conversation)} message${d.conversation === 1 ? '' : 's'} with your assistant` : ''}</p><div class="lgs-bar" aria-hidden="true"><span style="width:${Math.round((d.tasksDone / Math.max(1, d.tasksTotal)) * 100)}%"></span></div>` : ''}
      <div class="lgs-btnrow"><a class="ui-btn ui-btn-primary ui-btn-sm" href="/advisor/trips/${esc(t.id)}">Resume planning ${shell.icon('arrowRight')}</a>${d?.optionCount ? `<a class="ui-btn ui-btn-ghost ui-btn-sm" href="/advisor/trips/${esc(t.id)}?tab=mytrip">Change dates or budget</a>` : ''}</div>
    </div>
  </article>`;
}

function tripsPage({ user, trips, history, details = {} }) {
  const shell = require('./shell');
  const xv = require('./experienceViews');
  const newCard = `<article class="lgs-card lgs-newtrip"><div class="lgs-card-pad"><div class="lgs-plus" aria-hidden="true">+</div><h3>Start another trip</h3><p class="ui-small ui-muted">Explore a new idea whenever you're ready.</p><a class="ui-btn ui-btn-ghost ui-btn-sm" href="/">Discover trips</a></div></article>`;
  const cards = `<div class="lgs-grid lgs-tripgrid">${trips.map((t) => tripCard(t, details[t.id])).join('')}${newCard}</div>`;
  const sections = [];
  const comparable = trips.filter((t) => t.comparable);
  if (comparable.length >= 2) {
    sections.push(shell.section({
      id: 'compare-trips', iconName: 'heart', title: 'Compare saved trips', summary: 'Tick two or more trips to see them side by side', pill: String(comparable.length),
      body: `<form method="get" action="/advisor/trips/compare" class="compare-pick stack">${comparable.map((t) => `<label class="check"><input type="checkbox" name="ids" value="${esc(t.id)}"> ${esc(t.title)}${t.stage ? ` <span class="muted small">(${esc(require('../advisor/tripWorkspace').STAGES[t.stage] || t.stage)})</span>` : ''}</label>`).join('')}<button type="submit" class="ui-btn ui-btn-primary">Compare</button></form>`,
    }));
  }
  if (history.length) {
    sections.push(shell.section({
      id: 'history', iconName: 'clock', title: 'Recent searches', summary: `${history.length} search${history.length === 1 ? '' : 'es'} · last on ${esc(history[0].at.slice(0, 10))}`, pill: String(history.length),
      body: `<ul class="history-list">${history.map((h) => `<li><a href="/advisor/trips/${esc(h.tripId)}">${esc(h.text)}</a> <span class="muted small">${esc(h.at.slice(0, 10))}</span></li>`).join('')}</ul>`,
    }));
  }
  const body = `<main>
  <div class="ui-page lgs-page" id="trip-sections">
  ${xv.pageHead({ eyebrow: 'Your plans', title: 'My Trips', sub: user ? 'Your ideas, saved comparisons and plans, all in one place.' : 'Trips planned in this browser.' })}
  ${!user ? '<div class="lgs-notice">These are the trips planned in this browser. <a href="/advisor/signup">Create a free account</a> to keep them on any device and to save and share them.</div>' : ''}
  ${trips.length ? cards : `<div class="ui-empty">${shell.icon('heart')}<strong>No trips yet</strong><p>Tell me about the vacation you're imagining and I'll start your first trip.</p><a class="ui-btn ui-btn-primary" href="/">Plan a trip</a></div>`}
  ${sections.length ? `<div class="lgs-section">${shell.sectionsBar('#trip-sections', sections.length)}${sections.join('\n')}</div>` : ''}
  </div></main>`;
  return layout({ title: 'My trips', body, user, active: 'trips' });
}

/** The Terms of Service and Beta Agreement (draft text lives in src/legal/documents.js). */
function termsPage({ user }) {
  const legal = require('../legal/documents');
  const body = `<main class="narrow privacy-page"><h1>Terms of Service and Beta Agreement</h1>
  <p class="muted small">Version ${esc(legal.TERMS_VERSION)}. Draft for the beta, written in plain English. It has not yet been reviewed by a lawyer.</p>
  <aside class="lgs-short" aria-label="Terms in short"><h2>In short</h2><ul>
    <li>This is a free early-access beta. It may have bugs and may change.</li>
    <li>We help you plan and link you to other sites. We take no bookings, payments or card details.</li>
    <li>Prices and drive times are estimates. Always check before you book.</li>
    <li>For adults 18 and older. You can delete your account any time.</li>
    <li>Minnesota law applies. The full terms are below.</li>
  </ul></aside>
  ${legal.TERMS_SECTIONS.map(([h, t]) => `<section><h2>${esc(h)}</h2><p>${esc(t)}</p></section>`).join('\n  ')}
  <p><a href="/advisor/privacy">Read the Privacy Policy</a></p>
  </main>`;
  return layout({ title: 'Terms of Service and Beta Agreement', body, user });
}

function privacyPage({ user, analyticsOn, gpc, flash = null, searchDays, guestDays }) {
  const body = `<main class="narrow privacy-page"><h1>Privacy and your data</h1>
  ${flash ? `<p class="flash" role="status">${esc(flash)}</p>` : ''}
  <p class="muted small">Draft for the public beta, written in plain English. It has not yet been reviewed by a lawyer. Version ${esc(require('../legal/documents').PRIVACY_VERSION)}, effective December 11, 2026. Operated by Gopu Shrestha, an individual in Minnesota, United States. For adults 18 and older. Privacy questions or requests: <a href="mailto:${esc(require('../legal/documents').PRIVACY_CONTACT)}">${esc(require('../legal/documents').PRIVACY_CONTACT)}</a>.</p>
  <aside class="lgs-short" aria-label="Privacy in short"><h2>In short</h2><ul>
    <li>We keep your name, email, a hashed password, your home airport and ZIP, and the trips you type.</li>
    <li>We never sell your data. No ad trackers. We do not use your phone's GPS.</li>
    <li>A few service providers (hosting, AI, weather, photos and maps) handle some of it to run the site. They are listed below.</li>
    <li>You can download or delete your data any time on My account.</li>
    <li>Questions: ${esc(require('../legal/documents').PRIVACY_CONTACT)}. The full policy is below.</li>
  </ul></aside>
  <section class="beta-privacy" id="private-beta" aria-labelledby="pb-title">
  <h2 id="pb-title">Private beta: the short version</h2>
  <ul>
    <li><strong>What we collect from testers</strong>: your nickname or first name, your email, a password if you choose one (stored only as a secure one-way hash), the trip requests you type, the trips and tasks you make, and feedback you send.</li>
    <li><strong>Your travel profile (optional)</strong>: your home airport, home ZIP and up to 3 dream vacations, only if you fill them in on <a href="/advisor/account#travel-profile">My account</a>. We use them to fill in where you leave from and to show your dream trips as ideas. They never change prices or the order of options. You can change or delete them any time, and they are in "Download my data".</li>
    <li><strong>Why we need your email</strong>: it is your sign-in name and how the site owner knows who was invited. We do not send marketing email, and we never share it.</li>
    <li><strong>What activity we record</strong>: when you joined, when you last used the site, when you create or save a trip, which kinds of trips you explored (for example camping or cruises), when you send feedback, and when your data is reset or your access changes. The site owner sees these dates and counts, not what you typed. We do not record keystrokes, screens or each page you visit, and we use no outside analytics.</li>
    <li><strong>How long test data is kept</strong>: until you reset it or delete your account, or until the private beta ends.</li>
    <li><strong>How to reset or delete</strong>: on <a href="/advisor/account#your-data">My account</a>, choose "Reset my test data" to delete your trips and tasks but keep your account, or "Delete my account and data" to remove everything and end your access.</li>
    <li><strong>No bookings or payments</strong>: Let's Go Somewhere is a free planning helper. We take no bookings, no payments and no card details. When you are ready to book, you book directly with the travel company.</li>
  </ul>
  </section>
  <section class="beta-privacy" id="beta-signup" aria-labelledby="bs-title">
  <h2 id="bs-title">Joining the beta with your email</h2>
  <ul>
    <li><strong>What we keep</strong>: the first name, email, password (stored only as a secure one-way hash), home airport and home ZIP you type, and the date. If there is a place, it becomes your tester account (see "Private beta" above). If the beta is full, it goes on a waiting list. We also keep the date you agreed to the Terms and Privacy Policy and which version you agreed to.</li>
    <li><strong>What we use it for</strong>: your tester account, or to let you in when a place opens. We do not send emails today. No newsletters, no selling, and we never share it.</li>
    <li><strong>Your personal link</strong>: you get a private link that signs you in. Anyone with it can open your trips, so keep it to yourself. The site owner can make a new one, which stops the old one working. Your device remembers you for 90 days with a cookie that only does this.</li>
    <li><strong>How long</strong>: until the beta ends, or sooner if you delete your account or ask us to remove your email.</li>
  </ul>
  </section>

  <h2 id="outside-services">Outside services that handle some of your information</h2>
  <p>We do not sell your personal information and we do not share it for advertising. We use these service providers to run the site:</p>
  <ul>
    <li><strong>Hosting (Railway)</strong>: stores the site and its data.</li>
    <li><strong>AI provider (Anthropic)</strong>: to understand a trip request and write suggestions, the text of your request, with phone, passport, ID and card numbers removed first, may be sent to the provider. We do not send your name, email or password. Please do not type sensitive details into your request.</li>
    <li><strong>Weather (Open-Meteo)</strong>: receives trip destinations, not who you are.</li>
    <li><strong>Photos and maps (Wikimedia, other photo hosts, OpenStreetMap)</strong>: your browser loads images and map tiles from them, so they can see your IP address and browser type, as with any website.</li>
    <li><strong>Travel and partner links (for example Google, airlines, hotels, Aviasales through Travelpayouts, Viator)</strong>: when you click a link you leave this site and that company's own privacy policy applies. Partner links may set their own cookies and we may earn a commission.</li>
  </ul>
  <p>We do not use your device's precise location (GPS). We use only the home airport and ZIP code you type. We use no outside advertising or analytics trackers. Where your browser sends "Do Not Track" or "Global Privacy Control" signals, we respect the Global Privacy Control signal for analytics choices on this page.</p>
  <p>Deleting your account also deletes the record of when you agreed to the Terms and Privacy Policy.</p>
  <h2>What we store</h2>
  <ul>
    <li><strong>Your trip request</strong>: the words you type, so we can plan the trip and show it back to you.</li>
    <li><strong>Your trip reports</strong>: the options, prices and sources we found.</li>
    <li><strong>Your account</strong> (if you create one): email, name if you give it, and your password stored only as a secure one-way hash.</li>
    <li><strong>Search history</strong>: the first 300 characters of each request, so you can reopen past trips.</li>
    <li><strong>Feedback</strong> you choose to send.</li>
  </ul>
  <p>We do not take bookings or payments, so we never ask for card details. Please leave names, phone numbers, booking numbers and health details out of your requests.</p>
  <h2>How long we keep it</h2>
  <ul>
    <li>Search history: ${esc(searchDays)} days, then deleted automatically.</li>
    <li>Trips planned without an account and not saved: ${esc(guestDays)} days.</li>
    <li>Your account and saved trips: until you delete them.</li>
    <li>Daily backup copies: 7 days, so deleted data is gone from backups within a week.</li>
  </ul>
  <h2>Share links</h2>
  <p>A share link shows the trip report only. It never includes your own words, your account details or your conversation with the advisor. You can turn share links off at any time from the trip.</p>
  <h2>Your choices</h2>
  <ul>
    <li><strong>Download</strong>: export any trip from its page, or everything about your account from <a href="/advisor/account">My account</a>.</li>
    <li><strong>Delete</strong>: delete a trip from its page, or your whole account from <a href="/advisor/account">My account</a>.</li>
    <li><strong>Reset</strong>: delete all your trips and tasks but keep your account, from <a href="/advisor/account#your-data">My account</a>.</li>
  </ul>
  <h2>Usage statistics</h2>
  <p>We plan to count anonymous page and feature use to improve the advisor. We will never record keystrokes or screen recordings, and never capture passwords, payment details or sign-in tokens. Usage statistics are not switched on yet.</p>
  ${gpc ? '<p>Your browser sends Global Privacy Control, so usage statistics are off for you.</p>' : ''}
  <form method="post" action="/advisor/privacy/choices" class="stack">
    <fieldset><legend>Anonymous usage statistics</legend>
    <label><input type="radio" name="analytics" value="on"${analyticsOn ? ' checked' : ''}${gpc ? ' disabled' : ''}> Allow</label>
    <label><input type="radio" name="analytics" value="off"${analyticsOn ? '' : ' checked'}${gpc ? ' disabled' : ''}> Do not allow</label></fieldset>
    <button class="btn-outline" type="submit"${gpc ? ' disabled' : ''}>Save my choice</button>
  </form>
  <h2>Who can see your data</h2>
  <p>Only you, the site owner for running and fixing the service, and the service providers listed under "Outside services" above, for the purposes described there. Every backup download by the owner is logged. We do not sell your data.</p>
</main>`;
  return layout({ title: 'Privacy and your data', body, user });
}

function errorPage({ status, message, user }) {
  return layout({ title: `Error ${status}`, body: `<main class="narrow"><h1>${esc(message)}</h1><p><a href="/">Back to the Advisor</a></p></main>`, user });
}

module.exports = {
  termsPage, landingPage, dashboardPage, authPage, accountPage, adminPage, errorPage, privacyPage, tripsPage, layout, tripTile, esc, money, statusBadge, safeHref, totalHtml, DASHBOARD_TABS, EXAMPLES, __test: { gallery, imageFigure } };
