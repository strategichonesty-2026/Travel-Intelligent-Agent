/**
 * Routes for the Let's Go Somewhere customer sections and the owner's Planning Desk (2026-12-03).
 *
 *   GET /my-tasks                 My Tasks (customer)
 *   GET /companion                Travel Companion (customer)
 *   GET /beta                     Link to share: Discover with "Please register as a beta tester"
 *   GET /beta/register            Private beta page: what the site does, screenshots, email-only sign-up
 *   GET /beta/welcome             After joining: the tester's personal link, then start planning
 *   GET /beta/me/:token           A tester's personal link: signs them back in on any device
 *   GET /planning-desk[/section]  Planning Desk (site owner only: admin password or admin account)
 *
 * Discover is the homepage (/) and My Trips is /advisor/trips; both already exist.
 */

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const views = require('../views/experienceViews');
const { identify, startSession } = require('./advisor');
const { renderDiscover } = require('./home');
const beta = require('../experience/beta');
const travelProfile = require('../experience/travelProfile');
const tasks = require('../experience/tripTasks');
const help = require('../experience/helpKnowledge');
const desk = require('../experience/planningDesk');
const { requireSameOrigin } = require('../middleware/adminAuth');
const { isSiteAdmin, REALM } = require('../testCenter/access');

const consents = require('../advisor/consents');
const router = express.Router();

router.get('/my-tasks', identify, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const flash = { 1: 'Saved.', added: 'Task added.', removed: 'Task removed.', 0: 'That task could not be changed.' }[req.query.saved] || null;
  res.send(views.tasksPage({ groups: tasks.tripsWithTasks(req.ownerKey), flash }));
});

// Add the customer's own task, or remove one they added. Owner of the trip only.
router.post('/my-tasks/:tripId/add', identify, requireSameOrigin, (req, res) => {
  const ok = tasks.addTask(String(req.params.tripId), req.body?.title, { user: req.user, guestId: req.guestId });
  res.redirect(303, `/my-tasks?saved=${ok ? 'added' : '0'}#trip-${encodeURIComponent(String(req.params.tripId))}`);
});
router.post('/my-tasks/:tripId/:taskId/remove', identify, requireSameOrigin, (req, res) => {
  const ok = tasks.removeTask(String(req.params.tripId), String(req.params.taskId), { user: req.user, guestId: req.guestId });
  res.redirect(303, `/my-tasks?saved=${ok ? 'removed' : '0'}#trip-${encodeURIComponent(String(req.params.tripId))}`);
});

// Tick or untick one task. Owner of the trip only; the answer is a redirect back to the list.
router.post('/my-tasks/:tripId/:taskId', identify, requireSameOrigin, (req, res) => {
  const ok = tasks.setTask(String(req.params.tripId), String(req.params.taskId), String(req.body?.done) === '1', { user: req.user, guestId: req.guestId });
  res.redirect(303, `/my-tasks?saved=${ok ? '1' : '0'}#trip-${encodeURIComponent(String(req.params.tripId))}`);
});

router.get('/companion', identify, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const groups = tasks.tripsWithTasks(req.ownerKey);
  const wanted = typeof req.query.trip === 'string' ? req.query.trip : '';
  const current = groups.find((g) => g.trip.id === wanted) || groups[0] || null;
  res.send(views.companionPage({ groups, current, packing: current ? tasks.packingList(current.option) : [] }));
});

// "Need a hand?" helper: answers from the site's own help text (no AI service, no customer data).
router.post('/api/help/ask', requireSameOrigin, (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question : '';
  const path = typeof req.body?.path === 'string' ? req.body.path.slice(0, 200) : '';
  res.set('Cache-Control', 'no-store');
  res.json({ ...help.answer(question, { path }), source: 'help-text' });
});
// The same help without JavaScript, and the "All help topics" page.
router.get('/help', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 300) : '';
  res.send(views.helpPage({ q, result: q ? help.answer(q) : null, topics: help.TOPICS, routes: help.ROUTES }));
});

/** Site owner only. Visitors and normal customer accounts get a plain refusal page (401 or 403). */
function requireOwner(req, res, next) {
  if (isSiteAdmin(req)) return next();
  res.set('Cache-Control', 'no-store');
  if (!process.env.ADMIN_PASSWORD) return res.status(403).send(views.deskDenied({ passwordSet: false }));
  res.set('WWW-Authenticate', `Basic realm="${REALM}", charset="UTF-8"`);
  return res.status(401).send(views.deskDenied({ passwordSet: true }));
}

const DESK_SECTIONS = ['insights', 'evidence', 'providers', 'backlog', 'testers'];

/** Test Center summary and release gate, when the Test Center store is available (read only). */
function testCenterState(req) {
  const tc = req.app.locals.testCenter;
  if (!tc || tc.storage?.error) return { summary: null, gate: null };
  try {
    const { buildSummary } = require('../testCenter/summary');
    const summary = buildSummary(tc.store, { env: process.env });
    return { summary, gate: summary.releaseGate || null };
  } catch (err) {
    console.error('[planning-desk] test center summary failed:', err.message);
    return { summary: null, gate: null };
  }
}

function deskData(section, req) {
  if (section === 'insights') return desk.insights();
  if (section === 'evidence') return desk.evidence();
  if (section === 'providers') return desk.providers();
  if (section === 'testers') return { ...testersData(req), flash: typeof req.query.flash === 'string' ? req.query.flash.slice(0, 160) : null };
  const state = testCenterState(req);
  if (section === 'backlog') return desk.backlog(state);
  const aiClient = require('../advisor/aiClient');
  return desk.overview({ ...state, ai: aiClient.capStatus() });
}

/* ---------------- Private beta: owner actions (Planning Desk > Beta testers) ---------------- */

const testersBack = (res, msg) => res.redirect(303, `/planning-desk/testers?flash=${encodeURIComponent(msg)}`);

function originOf(req) {
  return process.env.PUBLIC_SITE_URL || `${req.protocol}://${req.get('host')}`;
}

/** Beta testers page data, plus the copyable link of each pending invitation (owner only). */
function testersData(req) {
  return { ...beta.overview(), links: beta.pendingLinks(originOf(req)), personalLinks: beta.personalLinks(originOf(req)) };
}

router.post('/planning-desk/testers/invite', requireOwner, requireSameOrigin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const r = beta.createInvite({ nickname: req.body?.nickname, email: req.body?.email });
  const data = testersData(req);
  if (!r.ok) return res.status(400).send(views.deskPage('testers', { ...data, error: r.error }));
  // The link (with its secret) is shown once, on this response only. It is never stored or logged.
  return res.send(views.deskPage('testers', { ...data, created: { nickname: r.invite.nickname, email: r.invite.email, expiresAt: r.invite.expiresAt, link: beta.linkFor(r.token, originOf(req)) } }));
});

router.post('/planning-desk/testers/settings', requireOwner, requireSameOrigin, (req, res) => {
  const r = beta.updateSettings({ tripLimit: req.body?.tripLimit, maxTesters: req.body?.maxTesters, inviteOnly: req.body?.inviteOnly === 'on', publicSignup: req.body?.publicSignup === 'on', ...(req.body?.signupsPerDay !== undefined ? { signupsPerDay: req.body.signupsPerDay } : {}) });
  return testersBack(res, r.ok ? 'Settings saved.' : r.error);
});

router.post('/planning-desk/testers/invites/:id/cancel', requireOwner, requireSameOrigin, (req, res) => {
  testersBack(res, beta.cancelInvite(req.params.id).ok ? 'Invitation revoked. The link no longer works.' : 'That invitation could not be revoked.');
});

// Revoke an unused (pending or expired) invitation and show a replacement link once.
router.post('/planning-desk/testers/invites/:id/replace', requireOwner, requireSameOrigin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const r = beta.replaceInvite(req.params.id);
  const data = testersData(req);
  if (!r.ok) return res.status(400).send(views.deskPage('testers', { ...data, error: r.error }));
  return res.send(views.deskPage('testers', { ...data, created: { nickname: r.invite.nickname, email: r.invite.email, expiresAt: r.invite.expiresAt, link: beta.linkFor(r.token, originOf(req)), replaced: true } }));
});

router.post('/planning-desk/testers/:userId/:action', requireOwner, requireSameOrigin, (req, res, next) => {
  const { userId, action } = req.params;
  if (!beta.testerRecord(userId)) return testersBack(res, 'Tester not found.');
  if (action === 'revoke') return testersBack(res, beta.revokeTester(userId).ok ? 'Access revoked. They have been signed out.' : 'Could not revoke.');
  if (action === 'restore') return testersBack(res, beta.restoreTester(userId).ok ? 'Access given back.' : 'Could not give access back (the account may be deleted).');
  if (action === 'newlink') return testersBack(res, beta.replacePersonalLink(userId).ok ? 'New personal link made. The old one no longer works. Copy it from the tester\'s row.' : 'Could not make a new link.');
  if (action === 'delete') {
    const r = beta.ownerDeleteTester(userId);
    return testersBack(res, r.ok ? 'Tester deleted. They can sign up again with the same email. Their feedback was kept.' : r.error);
  }
  if (action === 'reset') {
    const r = beta.resetTripData(userId, { resetCounter: true });
    return testersBack(res, `Trip data reset: ${r.trips} trip${r.trips === 1 ? '' : 's'} deleted, free trips given back.`);
  }
  return next();
});

router.post('/planning-desk/testers/waitlist/:id/remove', requireOwner, requireSameOrigin, (req, res) => {
  testersBack(res, beta.removeFromWaitlist(String(req.params.id)).ok ? 'Email removed from the sign-up list.' : 'That email was not found.');
});

/* ---------------- Public beta: Discover first, then sign up with just an email (2026-12-05) ---------------- */

// A handful of sign-ups per minute per visitor is plenty; stops anyone filling the list by script.
const notifyLimit = rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.BETA_SIGNUP_PER_MINUTE) || 5, standardHeaders: 'draft-8', legacyHeaders: false, message: 'Too many tries. Please wait a minute.' });
// Personal and invite links: generous for real people, slow for anyone guessing.
const linkLimit = rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.BETA_LINK_PER_MINUTE) || 30, standardHeaders: 'draft-8', legacyHeaders: false, message: 'Too many tries. Please wait a minute.' });

function noStore(res) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
}

// The link to share (Facebook etc.): opens Discover. Planning asks the visitor to register first.
router.get('/beta', identify, (req, res) => {
  // Old links to the sign-up message still work.
  if (req.query.joined) return res.redirect(302, `/beta/register?joined=${encodeURIComponent(String(req.query.joined))}`);
  return renderDiscover(req, res, { registerHref: '/beta/register' });
});

const REGISTER_STATES = ['joined', 'exists', 'owner', 'full', 'daily', 'closed', 'bad', '1', 'again'];

// "Private beta" page: what the site does, screenshots, and the one-box email sign-up.
router.get('/beta/register', identify, (req, res) => {
  noStore(res);
  if (req.user && beta.testerRecord(req.user.id)?.status === 'active') return res.redirect(303, '/');
  const state = REGISTER_STATES.includes(req.query.joined) ? req.query.joined : null;
  return res.send(views.betaPublicPage({ state, signedInEmail: req.user?.email || null }));
});

function registerHandler(req, res) {
  noStore(res);
  // A hidden "website" box: people never fill it, simple bots do. Pretend it worked.
  if (req.body?.website) return res.redirect(303, '/beta/register?joined=full#signup');
  const keep = () => ({ email: String(req.body?.email || '').slice(0, 254), firstName: String(req.body?.firstName || '').slice(0, 40), lastName: String(req.body?.lastName || '').slice(0, 40), homeAirport: String(req.body?.homeAirport || '').slice(0, 10), homeZip: String(req.body?.homeZip || '').slice(0, 10) });
  // Agreeing to the Terms and Privacy Policy is required (2026-12-11). Nothing is stored without it.
  if (!consents.agreed(req.body)) return res.status(400).send(views.betaPublicPage({ state: 'noagree', signedInEmail: req.user?.email || null, ...keep() }));
  // Home airport and ZIP are required (owner request 2026-12-10): every search starts from them.
  const home = travelProfile.validate({ homeAirport: req.body?.homeAirport, homeZip: req.body?.homeZip });
  if (!home.ok) return res.status(400).send(views.betaPublicPage({ state: 'badhome', homeError: home.error, signedInEmail: req.user?.email || null, ...keep() }));
  if (!home.profile.homeAirport || !home.profile.homeZip) {
    return res.status(400).send(views.betaPublicPage({ state: 'nohome', signedInEmail: req.user?.email || null, ...keep() }));
  }
  const r = beta.selfRegister(req.body?.email, { signedInUser: req.user || null, firstName: req.body?.firstName, lastName: req.body?.lastName, password: req.body?.password, requirePassword: true });
  if (r.state === 'bad' || r.state === 'noname' || r.state === 'nopass') return res.status(400).send(views.betaPublicPage({ state: r.state, ...keep() }));
  if (r.state !== 'joined') return res.redirect(303, `/beta/register?joined=${r.state}#signup`);
  travelProfile.save(r.user.id, { homeAirport: home.profile.homeAirport, homeZip: home.profile.homeZip });
  consents.record(r.user.id, { source: 'signup' });
  if (!req.user || req.user.id !== r.user.id) startSession(req, res, r.user, { long: true });
  return res.redirect(303, '/beta/welcome');
}
router.post('/beta/register', notifyLimit, identify, requireSameOrigin, registerHandler);
// The older "keep me posted" form posts here; it now signs people up the same way.
router.post('/beta/notify', notifyLimit, identify, requireSameOrigin, registerHandler);

// After joining: their personal link to save, then straight on to planning.
router.get('/beta/welcome', identify, (req, res) => {
  noStore(res);
  if (!req.user) return res.redirect(303, '/beta/register');
  const me = beta.myBeta(req.user.id);
  if (!me) return res.redirect(303, '/beta/register');
  return res.send(views.betaWelcomePage({ me, email: req.user.email, link: me.personalToken ? beta.personalLinkFor(me.personalToken, originOf(req)) : null }));
});

// A tester's personal link: signs them in on this device and takes them back to where they were.
router.get('/beta/me/:token', linkLimit, identify, (req, res) => {
  noStore(res);
  const r = beta.checkPersonalLink(req.params.token);
  if (!r.ok) return res.status(404).send(views.betaLinkProblemPage());
  if (!req.user || req.user.id !== r.user.id) startSession(req, res, r.user, { long: true });
  return res.redirect(303, '/');
});

/* ---------------- Private beta: an invited tester's link ---------------- */

// The invite link opens Discover with a personal hello; Register goes to the one-tap join page.
router.get('/beta/join/:token', linkLimit, identify, (req, res) => {
  noStore(res);
  const c = beta.checkInvite(req.params.token);
  if (!c.ok) return res.status(c.reason === 'invalid' ? 404 : 410).send(views.betaJoinPage({ state: c.reason }));
  if (req.query.step === 'join') return res.send(views.betaJoinPage({ state: 'ok', invite: c.invite, signedInEmail: req.user?.email || null }));
  const joinPath = `/beta/join/${encodeURIComponent(req.params.token)}`;
  return renderDiscover(req, res, { registerHref: `${joinPath}?step=join`, joinAction: joinPath, nickname: c.invite.nickname, email: c.invite.email });
});

router.post('/beta/join/:token', linkLimit, identify, requireSameOrigin, (req, res) => {
  noStore(res);
  if (!consents.agreed(req.body)) {
    const c = beta.checkInvite(req.params.token);
    if (c.ok) return res.status(400).send(views.betaJoinPage({ state: 'ok', invite: c.invite, error: 'noagree', signedInEmail: req.user?.email || null }));
  }
  const r = beta.acceptInvite(req.params.token, { password: req.body?.password || null, signedInUser: req.user });
  if (!r.ok) {
    if (r.invite) return res.status(400).send(views.betaJoinPage({ state: 'ok', invite: r.invite, error: r.reason === 'signin' ? 'signin' : r.error, signedInEmail: req.user?.email || null }));
    return res.status(r.reason === 'invalid' ? 404 : 410).send(views.betaJoinPage({ state: r.reason }));
  }
  consents.record(r.user.id, { source: 'invite' });
  if (!req.user || req.user.id !== r.user.id) startSession(req, res, r.user, { long: true });
  return res.redirect(303, '/beta/welcome');
});

router.get('/planning-desk', requireOwner, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.send(views.deskPage('overview', deskData('overview', req)));
});
router.get('/planning-desk/:section', requireOwner, (req, res, next) => {
  if (!DESK_SECTIONS.includes(req.params.section)) return next();
  res.set('Cache-Control', 'no-store');
  return res.send(views.deskPage(req.params.section, deskData(req.params.section, req)));
});

module.exports = router;
