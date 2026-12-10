/**
 * Unified Advisor homepage (prompt section 2) and the shared intelligence entry points:
 *
 *   GET  /                      Advisor homepage. With ?tab=... (or old deal-desk query keys) the
 *                               request passes through to the existing dashboard unchanged.
 *   POST /plan                  One request box for everything. Routes with the shared engine:
 *                               SINGLE -> the category tab with the request carried in ?q=,
 *                               MULTI/DISCOVERY -> one Advisor report, CLARIFY -> one question.
 *   POST /api/intelligence/plan JSON: the full engine result with its evidence trace (used by the
 *                               acceptance tests and the Quality & Test Center).
 */

const express = require('express');
const views = require('../views/advisorViews');
const accounts = require('../advisor/accounts');
const profileService = require('../services/profileService');
const travelProfile = require('../experience/travelProfile');
const { identify, landingHero, usageLine, planTrip, providerFetch, betaAccess, unknownPlace } = require('./advisor');
const { requireSameOrigin, isAdmin } = require('../middleware/adminAuth');
const engine = require('../intelligence/engine');
const { cleanRequest } = require('./requestCleanup');
const intake = require('./intake');
const { parseTravelRequest } = require('../advisor/intentParser');
const { CATEGORIES } = require('../intelligence/categories');
const { MODE } = require('../intelligence/routing');
const { researchCategory } = require('../intelligence/categoryResearch');

const router = express.Router();

// Old deal-desk links without a tab (e.g. /?filter=camping) still open the deal desk.
const DASHBOARD_KEYS = ['tab', 'filter', 'sort', 'dir', 'page', 'startDate', 'preferences', 'showExcluded', 'saved'];

function homeData(req, extra = {}) {
  return {
    user: req.user,
    heroImage: landingHero(),
    recent: accounts.searchHistory(req.ownerKey, 5),
    // Most recent trips first, saved or not, so a tester who stopped half way can continue (2026-12-05).
    saved: req.user ? accounts.listTrips(req.ownerKey, { limit: 6 }) : [],
    usage: usageLine(req).text,
    categories: CATEGORIES,
    action: '/plan',
    dreams: req.user ? travelProfile.get(req.user.id).dreams : [],
    ...extra,
  };
}

/** The site's base profile with the signed-in person's home airport and ZIP (travel profile) on top. */
function homeProfileOf(req) {
  return req.user ? travelProfile.homeProfileFor(req.user.id, profileService.getProfile()) : profileService.getProfile();
}

function today(req) {
  return req.app?.locals?.advisorToday || new Date();
}

router.get('/', (req, res, next) => {
  if (DASHBOARD_KEYS.some((k) => req.query[k] !== undefined)) return next();
  return identify(req, res, () => {
    const draft = typeof req.query.q === 'string' ? req.query.q.slice(0, 2000) : '';
    // Private beta: tell visitors up front that planning needs an invitation.
    res.send(views.landingPage(homeData(req, { draft, ...gateFor(req) })));
  });
});

/**
 * Private beta: visitors (and signed-in people who are not testers) see Discover with a
 * "Please register as a beta tester" prompt. registerHref: where Register goes (default: public sign-up).
 */
function gateFor(req, { registerHref = '/beta/register', nickname = null, joinAction = null, email = null } = {}) {
  const access = betaAccess(req);
  if (access.ok || access.reason === 'limit') return {};
  if (access.reason === 'revoked') return { notice: access.message };
  return { gate: { registerHref, nickname, joinAction, email } };
}

/** Discover for a beta link (/beta, /beta/join/<token>): same page, Register goes where the link says. */
function renderDiscover(req, res, gateOptions = {}) {
  res.send(views.landingPage(homeData(req, gateFor(req, gateOptions))));
}

/** Adds what the unified engine knows to the Advisor's own profile (shared assumptions). */
function adjustFor(understanding) {
  return (p) => {
    if (!p.origin && understanding.profile.origin) {
      p.origin = understanding.profile.origin;
      p.assumptions.push(...understanding.profile.assumptions.filter((a) => /home airport/.test(a)));
    }
    if (understanding.routing.mode === MODE.MULTI) {
      const types = engine.advisorTypesFor(understanding.routing.categories);
      if (types.length) p.preferences.vacationTypes = types;
    }
  };
}

/**
 * Turns the friendly question form into one clear request the planner already understands.
 * Only what the person answered is included. The original unknown place is left out (the planner
 * cannot plan it) and is kept in the trip's notes instead.
 */
function composeGuided(b = {}) {
  const t = (k, n = 80) => String(b[k] || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const adults = Math.max(1, Math.min(12, parseInt(b.adults, 10) || 2));
  const MOOD = { relax: 'We want to relax', adventure: 'We want adventure and outdoor activities', romance: 'We want a romantic trip', family: 'This is a family trip', nature: 'We love nature and scenery', city: 'We want city sightseeing and food' };
  const PLACE = { beach: 'a beach vacation', mountains: 'a mountain getaway', city: 'a city break', islands: 'an island trip', desert: 'a desert trip', countryside: 'a quiet countryside stay' };
  const MODE_ = { fly: 'We prefer to fly.', drive: 'We prefer to drive and stay within a few hours of home.', cruise: 'We are interested in a cruise.' };
  const STAY = { resort: 'We prefer a resort or hotel.', cabin: 'We prefer a cabin or a campsite.' };
  const who = adults === 2 ? 'Two of us' : `${adults} of us`;
  const parts = [`${who}${t('from', 40) ? ` from ${t('from', 40)}` : ''}${t('when', 40) ? `, travelling in ${t('when', 40)}` : ''}.`];
  if (t('length', 30)) parts.push(`We want ${t('length', 30)}.`);
  if (MOOD[b.mood]) parts.push(`${MOOD[b.mood]}.`);
  if (PLACE[b.placeType]) parts.push(`We would like ${PLACE[b.placeType]}.`);
  if (MODE_[b.mode]) parts.push(MODE_[b.mode]);
  if (STAY[b.stay]) parts.push(STAY[b.stay]);
  const amount = parseInt(String(b.budget || '').replace(/[^0-9]/g, ''), 10);
  if (amount >= 100) parts.push(`Our maximum total budget is $${amount.toLocaleString('en-US')}.`);
  if (t('notes', 200)) parts.push(`${t('notes', 200).replace(/\.+$/, '')}.`);
  return parts.join(' ');
}

async function planFromHome(req, res, next, rawText, { assumption = null, skipIntake = false } = {}) {
  try {
    const cleaned = cleanRequest(rawText, today(req));
    const text = cleaned.text;
    // Private beta: only invited testers (and the owner) can start new trip research.
    const access = betaAccess(req);
    if (!access.ok) return res.status(access.status).send(views.landingPage(homeData(req, { draft: text, error: access.message, ...gateFor(req) })));
    if (text.length < 10) return res.status(400).send(views.landingPage(homeData(req, { draft: text, error: 'Please describe your trip in a sentence or two.' })));
    // Understand first, ask second: if the essentials (a place or kind of trip, and a month) are not clear,
    // start the friendly one-question-at-a-time conversation instead of guessing.
    if (!skipIntake && !req.isAcceptanceRun && text.length >= 10) {
      const parsedFirst = await parseTravelRequest(text, { today: today(req), allowAi: false });
      const mine = req.user ? travelProfile.get(req.user.id) : null;
      const state = intake.startState(parsedFirst.profile, text, { now: today(req), pastDate: cleaned.pastDate, unknownPlace: unknownPlace(parsedFirst.profile, text), note: cleaned.notes[0] || '', needOrigin: !isAdmin(req) && req.user?.role !== 'admin' });
      // Your travel profile: the saved home airport answers "Where are you leaving from?".
      if (!state.origin && mine?.homeAirport) state.origin = { airport: mine.homeAirport, city: '' };
      const first = intake.nextStep(state, today(req));
      if (state.unknown && !isAdmin(req)) require('../advisor/unmetPlaces').record(state.unknown);
      if (first.kind === 'ask') return res.status(200).send(views.landingPage(homeData(req, intakeView(state, first, text))));
    }
    const understanding = engine.understand(text, { today: today(req), homeProfile: homeProfileOf(req) });
    const { routing } = understanding;
    if (routing.mode === MODE.CLARIFY) {
      return res.status(200).send(views.landingPage(homeData(req, { draft: text, questions: [{ field: 'trip', question: routing.question }], guide: { reason: 'unclear', place: null, original: text, profile: understanding.profile } })));
    }
    if (routing.mode === MODE.SINGLE) {
      return res.redirect(303, `${routing.target}&q=${encodeURIComponent(understanding.request)}`);
    }
    // Categories the Advisor report does not cover (e.g. Colorado in a Colorado-vs-Mexico request,
    // or camping and road trips in a discovery) are researched by their own existing services.
    const categoryResults = [];
    for (const id of engine.nonAdvisorCategories(routing, understanding.profile)) {
      try {
        const r = await researchCategory(id, understanding.profile, { today: today(req), fetchImpl: providerFetch(req), homeProfile: homeProfileOf(req) });
        categoryResults.push(engine.plainResult(r));
      } catch (err) {
        console.error(`[plan] ${id} research failed:`, err.message);
      }
    }
    const result = await planTrip(req, text, {
      allowMissingDates: true,
      skipIntake,
      adjustProfile: (p) => { adjustFor(understanding)(p); p.assumptions.unshift(...cleaned.notes); if (assumption) p.assumptions.push(assumption); },
      unified: { mode: routing.mode, categories: routing.categories, explanation: routing.explanation, request: understanding.request, categoryResults, leftOut: routing.mode === 'DISCOVERY' ? engine.discoveryCategories(understanding.profile).excluded : [] },
    });
    if (result.trip) return res.redirect(303, `/advisor/trips/${result.trip.id}`);
    return res.status(result.status === 201 ? 200 : result.status).send(views.landingPage(homeData(req, {
      draft: text, questions: result.questions || [], guide: result.guide ? { ...result.guide, profile: result.profile } : null, error: result.error || null,
    })));
  } catch (err) {
    return next(err);
  }
}

const parseForIntake = (t, now) => parseTravelRequest(t, { today: now, allowAi: false });

/** What the homepage needs to show the conversation step. */
function intakeView(state, step, draft = '') {
  state.field = step.kind === 'ask' ? step.field : '';
  const profile = { dates: { label: state.month ? `${state.month} ${state.year}` : '' }, travelers: { adults: state.adults }, budget: { amount: state.budget }, origin: null };
  const reason = step.field === 'unknown' ? 'place' : step.field === 'where' ? 'unclear' : 'dates';
  return { draft, questions: [], intake: { stateJson: JSON.stringify(state), state, step, summary: intake.summary(state) }, guide: { reason, place: state.unknown || null, original: state.original, profile } };
}

// One customer turn in the conversation: a tapped answer, typed words, or "change this".
router.post('/plan/step', identify, requireSameOrigin, async (req, res, next) => {
  try {
    const access = betaAccess(req);
    if (!access.ok) return res.status(access.status).send(views.landingPage(homeData(req, { draft: '', error: access.message, ...gateFor(req) })));
    let raw = null;
    try { raw = JSON.parse(String(req.body?.state || '')); } catch { raw = null; }
    const now = today(req);
    const typed = String(req.body?.answer_text || '').trim();
    const { state, step } = await intake.turn(raw, { answer: typed || String(req.body?.answer || ''), edit: String(req.body?.edit || '') }, { now, parse: parseForIntake, unknownFrom: (t) => unknownPlace({ preferences: {} }, `go to ${t}`) });
    if (step.kind !== 'plan') return res.status(200).send(views.landingPage(homeData(req, intakeView(state, step, state.original))));
    const flexNote = !state.month ? 'You said your dates are flexible, so I used next month as an example. Tell me a month and I will update it.' : '';
    const closest = state.unknown && state.unknownDone ? `You first asked for ${state.unknown}. I cannot plan ${state.unknown} yet, so these are the closest matches to what you told me. Your original words: "${state.original}".` : '';
    const note = [closest, flexNote].filter(Boolean).join(' ') || null;
    return planFromHome(req, res, next, intake.composeRequest(state, now), { assumption: note, skipIntake: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/plan', identify, requireSameOrigin, (req, res, next) => planFromHome(req, res, next, String(req.body?.request || '').trim()));

// The friendly question form: the answers become one clear request; the unknown place is noted, not planned.
router.post('/plan/guided', identify, requireSameOrigin, (req, res, next) => {
  const place = String(req.body?.place || '').replace(/[<>"]/g, '').trim().slice(0, 60);
  const original = String(req.body?.original || '').replace(/[<>"]/g, '').trim().slice(0, 300);
  const note = place ? `You first asked for ${place}. I cannot plan ${place} yet, so these are the closest matches to the answers you gave. Your original words: "${original}".` : null;
  return planFromHome(req, res, next, composeGuided(req.body), { assumption: note, skipIntake: true });
});

/** JSON form of one engine run, without bulky photo data. */
function publicRun(r) {
  const results = r.results.map(({ advisorReport, ...rest }) => ({ ...rest, advisorRecommendation: advisorReport?.recommendation || null }));
  return {
    request: r.understanding.request,
    understood: { profile: r.understanding.profile, summary: r.understanding.summary, assumptions: r.understanding.assumptions, questions: r.understanding.questions },
    routing: r.understanding.routing,
    mode: r.mode,
    categoriesResearched: r.categoriesResearched,
    results,
    comparison: r.comparison,
    recommendation: r.recommendation,
    providers: r.providers,
    services: r.services,
    providerCalls: r.providerCalls,
    dataMode: r.dataMode,
    warnings: r.warnings,
    durationMs: r.durationMs,
    ranAt: r.ranAt,
  };
}

router.post('/api/intelligence/plan', identify, requireSameOrigin, async (req, res, next) => {
  try {
    const text = String(req.body?.request || '').trim();
    if (text.length < 3 || text.length > 2000) return res.status(400).json({ error: 'request must be 3 to 2,000 characters' });
    const access = betaAccess(req);
    if (!access.ok) return res.status(access.status).json({ error: access.message });
    const injected = req.app?.locals?.advisorFetch;
    const r = await engine.run(text, {
      today: today(req),
      homeProfile: homeProfileOf(req),
      fetchImpl: providerFetch(req),
      dataMode: injected ? 'MOCKED' : 'LIVE',
    });
    return res.json(publicRun(r));
  } catch (err) {
    return next(err);
  }
});

module.exports = { router, publicRun, renderDiscover, gateFor };
