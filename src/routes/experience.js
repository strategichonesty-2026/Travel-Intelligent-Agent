/**
 * Routes for the Let's Go Somewhere customer sections and the owner's Planning Desk (2026-12-03).
 *
 *   GET /my-tasks                 My Tasks (customer)
 *   GET /companion                Travel Companion (customer)
 *   GET /beta                     Public beta page: what the site does, screenshots, "keep me posted" email
 *   GET /planning-desk[/section]  Planning Desk (site owner only: admin password or admin account)
 *
 * Discover is the homepage (/) and My Trips is /advisor/trips; both already exist.
 */

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const views = require('../views/experienceViews');
const { identify, startSession } = require('./advisor');
const beta = require('../experience/beta');
const tasks = require('../experience/tripTasks');
const help = require('../experience/helpKnowledge');
const desk = require('../experience/planningDesk');
const { requireSameOrigin } = require('../middleware/adminAuth');
const { isSiteAdmin, REALM } = require('../testCenter/access');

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
  return { ...beta.overview(), links: beta.pendingLinks(originOf(req)) };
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
  const r = beta.updateSettings({ tripLimit: req.body?.tripLimit, maxTesters: req.body?.maxTesters, inviteOnly: req.body?.inviteOnly === 'on' });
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
  if (action === 'reset') {
    const r = beta.resetTripData(userId, { resetCounter: true });
    return testersBack(res, `Trip data reset: ${r.trips} trip${r.trips === 1 ? '' : 's'} deleted, free trips given back.`);
  }
  return next();
});

router.post('/planning-desk/testers/waitlist/:id/remove', requireOwner, requireSameOrigin, (req, res) => {
  testersBack(res, beta.removeFromWaitlist(String(req.params.id)).ok ? 'Email removed from the sign-up list.' : 'That email was not found.');
});

/* ---------------- Public beta page: "keep me posted" sign-up (2026-12-05) ---------------- */

// A handful of sign-ups per minute per visitor is plenty; stops anyone filling the list by script.
const notifyLimit = rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.BETA_SIGNUP_PER_MINUTE) || 5, standardHeaders: 'draft-8', legacyHeaders: false, message: 'Too many tries. Please wait a minute.' });

router.get('/beta', (req, res) => {
  const state = ['1', 'again', 'bad'].includes(req.query.joined) ? req.query.joined : null;
  res.send(views.betaPublicPage({ state }));
});

router.post('/beta/notify', notifyLimit, requireSameOrigin, (req, res) => {
  // A hidden "website" box: people never fill it, simple bots do. Pretend it worked.
  if (req.body?.website) return res.redirect(303, '/beta?joined=1#signup');
  const r = beta.joinWaitlist(req.body?.email);
  if (!r.ok) return res.status(400).send(views.betaPublicPage({ state: 'bad', email: String(req.body?.email || '').slice(0, 254) }));
  return res.redirect(303, `/beta?joined=${r.already ? 'again' : '1'}#signup`);
});

/* ---------------- Private beta: the invited tester's join page ---------------- */

router.get('/beta/join/:token', identify, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  const c = beta.checkInvite(req.params.token);
  if (!c.ok) return res.status(c.reason === 'invalid' ? 404 : 410).send(views.betaJoinPage({ state: c.reason }));
  return res.send(views.betaJoinPage({ state: 'ok', invite: c.invite, signedInEmail: req.user?.email || null }));
});

router.post('/beta/join/:token', identify, requireSameOrigin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const r = beta.acceptInvite(req.params.token, { password: req.body?.password, signedInUser: req.user });
  if (!r.ok) {
    if (r.invite) return res.status(400).send(views.betaJoinPage({ state: 'ok', invite: r.invite, error: r.reason === 'signin' ? 'signin' : r.error, signedInEmail: req.user?.email || null }));
    return res.status(r.reason === 'invalid' ? 404 : 410).send(views.betaJoinPage({ state: r.reason }));
  }
  if (!req.user || req.user.id !== r.user.id) startSession(req, res, r.user);
  return res.redirect(303, `/advisor/account?data=${encodeURIComponent('Welcome to the private beta! Start on Discover: tell me about the trip you have in mind.')}#beta`);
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
