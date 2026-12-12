/**
 * Advisor pages (/advisor) and JSON API (/api/advisor). Reuses the app's existing security
 * middleware: helmet CSP, rate limits, requireSameOrigin (CSRF) on every state-changing request,
 * requireAdmin (ADMIN_PASSWORD) for the admin page.
 */

const express = require('express');
const { CATEGORIES } = require('../intelligence/categories');
const { withoutDeparturePhrases } = require('../advisor/intentParser');
const path = require('path');
const views = require('../views/advisorViews');
const accounts = require('../advisor/accounts');
const usageMeter = require('../advisor/usageMeter');
const aiClient = require('../advisor/aiClient');
const { plainChat } = require('../views/plainWords');
const store = require('../advisor/store');
const { parseTravelRequest } = require('../advisor/intentParser');
const { buildReport, assemble } = require('../advisor/planService');
const quotes = require('../advisor/quotes');
const proposals = require('../advisor/proposals');
const { parseQuoteText } = require('../advisor/quoteText');
const workspace = require('../advisor/tripWorkspace');
const workspaceViews = require('../views/tripWorkspaceViews');
const { handleMessage } = require('../advisor/coachChat');
const { redactPersonal } = require('../advisor/privacyRedact');
const { planFor, PLANS, limitsPaused } = require('../data/subscriptionPlans');
const catalog = require('../data/advisorCatalog');
const { requireSameOrigin, requireAdmin, isAdmin } = require('../middleware/adminAuth');
const { STATUS } = require('../advisor/evidence');
const engine = require('../intelligence/engine');
const { getCategory } = require('../intelligence/categories');
const profileService = require('../services/profileService');
const dataRights = require('../advisor/dataRights');
const backup = require('../advisor/backup');
const beta = require('../experience/beta');
const feedbackForm = require('../experience/feedbackForm');
const travelProfile = require('../experience/travelProfile');

const pages = express.Router();
const api = express.Router();

/* ---------- cookies, user, guest ---------- */

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieAttrs(req, maxAgeSec) {
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${req.secure ? '; Secure' : ''}`;
}

function identify(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.user = accounts.userForSession(cookies[accounts.SESSION_COOKIE]);
  // Private beta: a revoked tester is treated as signed out (their sessions are also deleted).
  if (req.user && beta.isRevoked(req.user.id)) req.user = null;
  if (req.user) beta.touch(req.user.id);
  req.sessionToken = cookies[accounts.SESSION_COOKIE] || null;
  let guest = cookies[accounts.GUEST_COOKIE];
  if (!guest || !/^[A-Za-z0-9_-]{16,40}$/.test(guest)) {
    guest = store.newId(16);
    res.append('Set-Cookie', `${accounts.GUEST_COOKIE}=${guest}; ${cookieAttrs(req, 180 * 86400)}`);
  }
  req.guestId = guest;
  req.ownerKey = req.user ? `user:${req.user.id}` : `guest:${guest}`;
  next();
}

pages.use(identify);
api.use(identify);

/* ---------- static assets ---------- */

pages.use('/assets', express.static(path.join(__dirname, '..', 'public', 'advisor'), { maxAge: '1h' }));
pages.use('/vendor/leaflet', express.static(path.join(__dirname, '..', '..', 'node_modules', 'leaflet', 'dist'), { maxAge: '7d' }));

/* ---------- helpers ---------- */

/**
 * The usage line under the home page box. Owner review 2026-12-08: the old "Limits are paused while
 * the site is being tested" note was not true for beta testers, who have a number of free trips
 * set on the Planning Desk (Beta testers > Beta settings > Free trips per tester). A tester now sees
 * the real number left from that setting; others see no line while monthly limits are paused.
 * Only the wording changed: the limits themselves are checked where they always were.
 */
function freeTripsText(me) {
  const left = Math.max(0, me.tripLimit - me.tripsCreated);
  return left
    ? `You have ${left} of ${me.tripLimit} free trip${me.tripLimit === 1 ? '' : 's'} left.`
    : `You have used all ${me.tripLimit} of your free trips. You can still open and change the trips you have.`;
}

function usageLine(req) {
  const plan = planFor(req.user);
  const used = usageMeter.searchesThisMonth(req.ownerKey);
  const me = req.user ? beta.myBeta(req.user.id) : null;
  if (limitsPaused()) return { plan, used, remaining: Infinity, paused: true, text: me ? freeTripsText(me) : null };
  const left = Math.max(0, plan.tripPlansPerMonth - used);
  return { plan, used, remaining: left, text: me ? freeTripsText(me) : `You have ${left} of ${plan.tripPlansPerMonth} trip plans left this month.` };
}

/** Tests can inject a fake fetch through app.locals.advisorFetch; production uses global fetch. */
function providerFetch(req) {
  return req.app?.locals?.advisorFetch || fetch;
}

function landingHero() {
  // Use an already-cached, attributed photo; never fetch on page load.
  return store.read((doc) => {
    for (const o of catalog.OPTIONS) {
      const entry = doc.images[`${o.type}:${o.id}`];
      const img = entry?.images?.find((i) => i.match !== 'ILLUSTRATIVE' && i.validity === 'VALID');
      if (img) return img;
    }
    return null;
  });
}

function titleFor(profile) {
  const NAMES = { cancun: 'Cancún', riviera_maya: 'Riviera Maya', punta_cana: 'Punta Cana', puerto_rico: 'Puerto Rico', puerto_vallarta: 'Puerto Vallarta' };
  const dests = profile.preferences.destinations.map((d) => NAMES[d] || d.charAt(0).toUpperCase() + d.slice(1));
  const all = profile.preferences.vacationTypes.includes('cruise') && dests.length ? ['Cruise', ...dests] : dests;
  const types = all.length > 2 ? [all[0], `${all[1]} +${all.length - 2} more`] : all;
  const base = profile.preferences.weather === 'warm' ? 'Warm getaway' : 'Trip';
  const when = profile.dates.month ? ` · ${profile.dates.month} ${profile.dates.year}` : '';
  return `${base}${types.length ? `: ${types.join(' or ')}` : ''}${when}${profile.origin ? ` from ${profile.origin.airport}` : ''}`;
}

/**
 * Core flow shared by the page and the API: parse → (ask) → limits → de-duplicate → research → save.
 * Returns { status, trip?, questions?, error?, profile? }.
 */
const { cleanRequest } = require('./requestCleanup');
const planningNow = new Map(); // ownerKey + request -> the plan already being built (double-tap guard)

/**
 * Same request from the same person while the first one is still being built (a double tap or a
 * double click): wait for the first plan and return it, so only one trip is made and counted.
 */
async function planTrip(req, text, opts = {}) {
  const request = String(text || '').trim();
  if (req.isAcceptanceRun || request.length < 10 || !req.ownerKey) return planTripOnce(req, text, opts);
  const key = `${req.ownerKey}|${request.toLowerCase().replace(/\s+/g, ' ')}`;
  const running = planningNow.get(key);
  if (running) {
    const first = await running;
    return first.trip ? { status: 200, trip: first.trip, duplicate: true } : first;
  }
  const work = planTripOnce(req, text, opts);
  planningNow.set(key, work);
  try {
    return await work;
  } finally {
    planningNow.delete(key);
  }
}

/** Words that follow "go to / trip to" but are not places. */
const NOT_A_PLACE = new Set(['a', 'an', 'the', 'my', 'our', 'some', 'somewhere', 'someplace', 'anywhere', 'anyplace', 'warm', 'warmer', 'hot', 'cold', 'cool', 'sunny', 'beach', 'beaches', 'island', 'islands', 'mountain', 'mountains', 'lake', 'lakes', 'city', 'cities', 'town', 'resort', 'resorts', 'cabin', 'cabins', 'camp', 'camping', 'cruise', 'cruises', 'ship', 'sea', 'ocean', 'coast', 'coastal', 'desert', 'forest', 'woods', 'nature', 'relax', 'rest', 'see', 'visit', 'explore', 'enjoy', 'celebrate', 'spend', 'get', 'be', 'have', 'do', 'take', 'try', 'find', 'stay', 'travel', 'go', 'fly', 'drive', 'it', 'there', 'here', 'home', 'something', 'anything', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'next', 'this', 'that', 'last', 'early', 'late', 'mid', 'spring', 'summer', 'fall', 'autumn', 'winter', 'weekend', 'week', 'month', 'year', 'day', 'days', 'night', 'nights', 'new', 'old', 'big', 'small', 'quiet', 'fun', 'good', 'great', 'nice', 'cheap', 'free', 'about', 'around', 'near', 'from', 'with', 'for', 'and', 'or', 'on', 'in', 'to', 'at', 'of']);

/**
 * A named place the advisor does not know (for example "Oregon" or "oregon"). Returns the place name only
 * when the request names one after a travel phrase ("go to", "trip to", "visit", "vacation in"...) and the
 * advisor found no place of its own. Camping and cabin requests have their own flow and are left alone.
 * Never used for acceptance test runs.
 */
function unknownPlace(profile, request) {
  // "a quiet cabin ... within 90 minutes of Fort Worth, Texas": a short drive from home. The state names
  // where home is; it is not a far-away destination the app cannot plan (owner phone test 2026-12-10).
  const stays = profile?.preferences?.stayTypes || [];
  if (/\bwithin\s+(?:about\s+)?\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b/i.test(String(request)) && (stays.length || /\b(cabin|camp|campground|rv|lake)/i.test(String(request)))) return null;
  const place = findUnknownPlace(profile, request);
  // A place one of the app's categories covers (Denver is Colorado) is not unknown.
  if (place && CATEGORIES.some((c) => c.signals.some((re) => re.test(place)))) return null;
  return place;
}

function findUnknownPlace(profile, request) {
  const p = profile.preferences || {};
  // A named place is never dropped because a stay type was also named (2026-12-07: "a hotel in Chicago",
  // "RV trip to the Black Hills" lost the place).
  if ((p.destinations || []).length || (p.regions || []).length) return null;
  const home = `${profile.origin?.city || ''} ${profile.origin?.airport || ''}`.toLowerCase();
  const re = /\b(?:go(?:ing)?|travel(?:l?ing)?|trip|trips|vacation|holiday|getaway|road\s*trip|visit(?:ing)?|fly(?:ing)?|drive|driving|head(?:ing)?|near|around)\s+(?:to|in|for|at)?\s*(?:the\s+)?([A-Za-z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})/gi;
  // "to san francisco, ca" / "to Asheville, North Carolina": a place followed by its state is a named
  // place, even in lower case and far from a travel word (beta report 2026-12-06: San Francisco was
  // silently dropped and Cancun was shown instead).
  const withState = new RegExp(`\\b(?:to|in|visit(?:ing)?|around|near)\\s+([A-Za-z][A-Za-z.'-]+(?:\\s+[A-Za-z][A-Za-z.'-]+){0,2}?)\\s*,\\s*(${US_STATES})\\b`, 'i').exec(String(request));
  if (withState) {
    const words = withState[1].split(/\s+/);
    if (!words.some((w) => NOT_A_PLACE.has(w.toLowerCase()) || MONTH_WORDS.has(w.toLowerCase()))) {
      const place = `${words.join(' ').replace(/\b[a-z]/g, (c) => c.toUpperCase())}, ${withState[2].length === 2 ? withState[2].toUpperCase() : withState[2].replace(/\b[a-z]/g, (c) => c.toUpperCase())}`;
      if (!home.includes(words.join(' ').toLowerCase())) return place;
    }
  }
  for (const m of String(request).matchAll(re)) {
    const words = m[1].replace(/[.'-]+$/, '').split(/\s+/);
    const first = words[0].toLowerCase();
    if (NOT_A_PLACE.has(first) || MONTH_WORDS.has(first.replace(/\.$/, ''))) continue;
    const keep = [words[0]];
    for (const w of words.slice(1)) {
      if (!/^[A-Z]/.test(w) || NOT_A_PLACE.has(w.toLowerCase()) || MONTH_WORDS.has(w.toLowerCase().replace(/\.$/, ''))) break;
      keep.push(w);
    }
    const place = keep.join(' ');
    if (home.includes(place.toLowerCase())) continue;
    return place.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  // A US state or a well-known place named anywhere, in any case ("utah, hiking, $1000"; beta report
  // 2026-12-06: "Utah" was lost and the report showed cruises and Cancun).
  const named = new RegExp(`\\b(${KNOWN_UNPLANNED.join('|')})\\b`, 'i').exec(withoutDeparturePhrases(String(request)));
  if (named && !home.includes(named[1].toLowerCase())) return named[1].toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bDc\b/, 'DC');
  // A capitalised place after "in", "to" or "near" anywhere in the request ("a hotel in Chicago").
  for (const m of String(request).matchAll(/\b(?:in|to|near|around|visit(?:ing)?)\s+(?:the\s+)?([A-Z][a-z][A-Za-z.'-]*(?:\s+[A-Z][a-z][A-Za-z.'-]*){0,2})/g)) {
    const words = m[1].split(/\s+/).filter((w) => !NOT_A_PLACE.has(w.toLowerCase()) && !MONTH_WORDS.has(w.toLowerCase().replace(/\.$/, '')));
    if (!words.length || words.length !== m[1].split(/\s+/).length) continue;
    if (home.includes(m[1].toLowerCase())) continue;
    return m[1];
  }
  return null;
}

// Two-letter codes that are also everyday words (in, or, me, ok, hi, oh) are left out.
const US_STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|ID|IL|IA|KS|KY|LA|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming';

// Places people name that the app has no researched options for yet. Covered places (Colorado,
// Arizona, Florida, Mexico...) are filtered out by the category check in unknownPlace.
const KNOWN_UNPLANNED = [
  'alabama', 'alaska', 'arkansas', 'connecticut', 'delaware', 'georgia', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky',
  'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'mississippi', 'missouri', 'montana', 'nebraska', 'new hampshire',
  'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania',
  'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington dc',
  'west virginia', 'wyoming', 'san francisco', 'seattle', 'portland', 'chicago', 'boston', 'nashville', 'new orleans', 'austin',
  'salt lake city', 'zion', 'moab', 'yellowstone', 'grand teton', 'glacier national park', 'black hills', 'mount rushmore',
  'smoky mountains', 'great smoky mountains', 'banff', 'paris', 'london', 'rome', 'tokyo', 'europe', 'italy', 'spain', 'japan',
  'costa rica', 'iceland', 'ireland', 'nepal', 'kathmandu', 'canada', 'toronto', 'vancouver',
];

const MONTH_WORDS = new Set(['jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may', 'jun', 'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october', 'nov', 'november', 'dec', 'december']);

/**
 * The two things the advisor needs before it plans: WHERE (or what kind of trip) and WHEN.
 * Anything else has a safe default. When one is missing, or the request is not understood at all,
 * the friendly question form is shown instead of a guess (owner decision 2026-12-06).
 * Returns { reason, place?, question } or null when the advisor can plan straight away.
 */
function intakeNeeded(profile, request) {
  const place = unknownPlace(profile, request);
  if (place) return { reason: 'place', place, question: `I don't know ${place} well enough yet, and I don't want to guess. Where would you like to go?` };
  const d = profile.dates || {};
  const p = profile.preferences || {};
  const hasDates = Boolean(d.month || d.earliestDeparture);
  const understood = hasDates || (p.destinations || []).length || (p.vacationTypes || []).length || (p.activities || []).length || (p.stayTypes || []).length || p.weather || profile.budget?.amount || profile.origin?.source === 'request' || (profile.travelers?.adults || 0) > 0;
  if (!understood) return { reason: 'unclear', question: 'I did not catch what kind of trip you want. Could you tell me a little more?' };
  if (!hasDates) return { reason: 'dates', question: 'When would you like to go?' };
  return null;
}

async function planTripOnce(req, text, { adjustProfile = null, allowMissingDates = false, unified = null, skipIntake = false } = {}) {
  const cleaned = cleanRequest(text, req.app?.locals?.advisorToday || new Date());
  const request = cleaned.text.trim();
  if (cleaned.pastDate && !req.isAcceptanceRun) {
    const d = cleaned.pastDate;
    return { status: 200, guide: { reason: 'pastdate', place: null, original: request, past: d }, questions: [{ field: 'dates', question: `${d.month} ${d.year} has already passed. Did you mean ${d.month} ${d.fixedYear}?` }] };
  }
  if (request.length < 10) return { status: 400, error: 'Please describe your trip in a sentence or two.' };
  if (request.length > 2000) return { status: 400, error: 'Please keep the request under 2,000 characters.' };
  // Acceptance test runs (Quality & Test Center) are not a customer: no usage limit, no
  // de-duplication, no search history, and the trip is marked as test data.
  const testRun = Boolean(req.isAcceptanceRun);
  // Private beta (2026-12-03): only invited testers (and the owner) may plan; testers have a trip limit.
  const access = betaAccess(req);
  if (!access.ok) return { status: access.status, error: access.message, beta: access.reason };

  const dup = testRun ? null : accounts.recentDuplicate(req.ownerKey, request);
  if (dup && accounts.getTrip(dup.tripId)) return { status: 200, trip: accounts.getTrip(dup.tripId), duplicate: true };

  const usage = usageLine(req);
  if (!testRun && usage.remaining <= 0) return { status: 429, error: `You have used all ${usage.plan.tripPlansPerMonth} trip plans for this month on the ${usage.plan.name} plan.` };

  const parsed = await parseTravelRequest(request, { today: req.app?.locals?.advisorToday, allowAi: !testRun && (Boolean(req.user) || process.env.ADVISOR_AI_FOR_GUESTS === 'true') });
  parsed.profile.assumptions.unshift(...cleaned.notes);
  // Check the place BEFORE the homepage adds trip types of its own, or it would hide an unknown place.
  const intake = testRun || skipIntake ? null : intakeNeeded(parsed.profile, request);
  if (adjustProfile) adjustProfile(parsed.profile);
  // Your travel profile (2026-12-07): the home airport fills in a missing departure city.
  const myProfile = req.user ? travelProfile.get(req.user.id) : null;
  if (!parsed.profile.origin && myProfile?.homeAirport) {
    parsed.profile.origin = { airport: myProfile.homeAirport, city: null, source: 'profile' };
    parsed.profile.assumptions.push(`No departure city given, so the home airport in your travel profile (${myProfile.homeAirport}) is used.`);
  }
  if (parsed.errors.length) return { status: 400, error: `I could not use that request: ${parsed.errors.join('; ')}.` };
  const essentialMissing = parsed.questions.filter((q) => (q.field === 'origin' && !parsed.profile.origin) || (q.field === 'dates' && !allowMissingDates));
  if (essentialMissing.length) return { status: 200, questions: parsed.questions, profile: parsed.profile };
  if (intake) {
    return { status: 200, profile: parsed.profile, guide: { reason: intake.reason, place: intake.place || null, original: request }, questions: [{ field: 'intake', question: intake.question }] };
  }
  if (!parsed.profile.travelers.adults) {
    parsed.profile.travelers.adults = 2;
    parsed.profile.assumptions.push('Number of travelers not given, so 2 adults were assumed — tell the advisor if that is wrong.');
  }

  if (!testRun) usageMeter.recordSearch(req.ownerKey);
  const { report, research } = await buildReport(parsed.profile, { fetchImpl: providerFetch(req) });
  if (unified) report.unified = unified;
  const trip = {
    id: store.newId(16),
    ownerKey: req.ownerKey,
    createdAt: new Date().toISOString(),
    title: titleFor(parsed.profile),
    profile: parsed.profile,
    report,
    research,
    history: [],
    saved: false,
    ai: parsed.ai,
    kind: unified ? 'unified' : 'advisor',
    test: testRun || undefined,
  };
  accounts.saveTrip(trip);
  if (access.tester) beta.recordTripCreated(req.user.id);
  if (!testRun) accounts.recordSearchHistory(req.ownerKey, request, trip.id);
  return { status: 201, trip };
}

/** Private beta check for anything that creates a trip or runs new research. */
function betaAccess(req) {
  return beta.planningAccess({ user: req.user, isAdmin: isAdmin(req), isAcceptanceRun: Boolean(req.isAcceptanceRun) });
}

function loadTripFor(req, res) {
  const trip = accounts.getTrip(req.params.id);
  if (!trip || !accounts.canView(trip, { user: req.user, guestId: req.guestId })) {
    res.status(404).send(views.errorPage({ status: 404, message: 'Trip not found', user: req.user }));
    return null;
  }
  return workspace.ensure(trip);
}

function publicTrip(trip) {
  const { research, ownerKey, ...rest } = trip; // eslint-disable-line no-unused-vars
  return rest;
}

/* ---------- pages ---------- */

pages.get('/', (req, res) => {
  res.send(views.landingPage({
    user: req.user,
    heroImage: landingHero(),
    recent: accounts.searchHistory(req.ownerKey, 5),
    saved: req.user ? accounts.listTrips(req.ownerKey, { savedOnly: true, limit: 6 }) : [],
    usage: usageLine(req).text,
  }));
});

pages.post('/plan', requireSameOrigin, async (req, res, next) => {
  try {
    const result = await planTrip(req, req.body?.request);
    if (result.trip) return res.redirect(303, `/advisor/trips/${result.trip.id}`);
    return res.status(result.status === 201 ? 200 : result.status).send(views.landingPage({
      user: req.user, heroImage: landingHero(), questions: result.questions || [], guide: result.guide ? { ...result.guide, profile: result.profile } : null, draft: req.body?.request || '', error: result.error || null, usage: usageLine(req).text,
    }));
  } catch (err) {
    return next(err);
  }
});

pages.post('/trips/from-category', requireSameOrigin, async (req, res, next) => {
  try {
    const request = String(req.body?.request || '').trim().slice(0, 2000);
    const category = String(req.body?.category || '');
    if (!getCategory(category) || request.length < 3) return res.status(400).send(views.errorPage({ status: 400, message: 'Nothing to save', user: req.user }));
    const access = betaAccess(req);
    if (!access.ok) return res.status(access.status).send(views.errorPage({ status: access.status, message: access.message, user: req.user }));
    const injected = req.app?.locals?.advisorFetch;
    const run = await engine.run(request, {
      categoryOverride: category, today: req.app?.locals?.advisorToday || new Date(), homeProfile: req.user ? travelProfile.homeProfileFor(req.user.id, profileService.getProfile()) : profileService.getProfile(),
      fetchImpl: providerFetch(req), dataMode: injected ? 'MOCKED' : 'LIVE',
    });
    const result = run.results[0];
    if (!result) return res.status(502).send(views.errorPage({ status: 502, message: 'Research for this category failed; please try again', user: req.user }));
    const trip = {
      id: store.newId(16),
      ownerKey: req.ownerKey,
      createdAt: new Date().toISOString(),
      title: `${result.label}: ${request.length > 70 ? `${request.slice(0, 67)}...` : request}`,
      profile: run.understanding.profile,
      report: engine.categoryTripReport(run, result),
      research: null,
      history: [],
      saved: false,
      kind: 'category',
      category,
      test: req.isAcceptanceRun || undefined,
    };
    accounts.saveTrip(trip);
    if (access.tester) beta.recordTripCreated(req.user.id);
    if (!req.isAcceptanceRun) accounts.recordSearchHistory(req.ownerKey, request, trip.id);
    return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent(req.user ? 'Added to My trips.' : 'Added to My trips. Create a free account to keep it on any device.')}`);
  } catch (err) {
    return next(err);
  }
});

pages.get('/trips', (req, res) => {
  const trips = accounts.listTrips(req.ownerKey).filter((t) => !t.test);
  // Card details for My Trips (Let's Go Somewhere): read from each trip as stored; nothing is re-priced.
  const details = Object.fromEntries(trips.slice(0, 30).map((t) => [t.id, require('../experience/tripCards').cardFor(accounts.getTrip(t.id))]));
  res.send(views.tripsPage({ user: req.user, trips, details, history: accounts.searchHistory(req.ownerKey, 10) }));
});

// "Talk to my Travel Advisor" from any page: opens the chat on the visitor's most recent trip.
pages.get('/trips/latest', (req, res) => {
  const latest = accounts.listTrips(req.ownerKey, { limit: 20 }).filter((t) => !t.test)[0];
  if (!latest) return res.redirect(303, `/?advisor=1#plan`);
  return res.redirect(303, `/advisor/trips/${encodeURIComponent(latest.id)}#chat`);
});

// Compare several saved trips side by side (Phase 2). Only the viewer's own trips are used.
pages.get('/trips/compare', (req, res) => {
  const ids = [].concat(req.query.ids || []).map(String).slice(0, 6);
  const trips = ids.map((id) => accounts.getTrip(id)).filter((t) => t && t.report?.options?.length && accounts.canView(t, { user: req.user, guestId: req.guestId }));
  res.send(workspaceViews.tripsComparePage({ user: req.user, rows: workspace.compareTrips(trips), layout: views.layout }));
});

function queryList(v) {
  return [].concat(v || []).map(String).slice(0, 12);
}

/** Snapshot comparison for the History tab (?a=&b=), or the latest change when none is picked. */
function historyView(trip, query) {
  const snaps = trip.snapshots || [];
  const a = snaps.find((s) => s.id === String(query.a || ''));
  const b = snaps.find((s) => s.id === String(query.b || ''));
  if (a && b && a !== b) return { a: a.id, b: b.id, diff: workspace.diffSnapshots(a, b) };
  return {};
}

function lastDiffOf(trip) {
  const snaps = trip.snapshots || [];
  if (snaps.length < 2) return null;
  return workspace.diffSnapshots(snaps[snaps.length - 2], snaps[snaps.length - 1]);
}

function showTrip(req, res) {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const tab = String(req.query.tab || 'overview');
  const slug = req.ownerKey && trip.ownerKey === req.ownerKey ? require('../advisor/tripSlugs').slugOf(req.ownerKey, trip.id) : null;
  const html = views.dashboardPage({ trip, user: req.user, canManage: dataRights.isOwner(trip, { user: req.user, guestId: req.guestId }), proposalView: proposals.compare(trip), tab, picks: queryList(req.query.pick), history: historyView(trip, req.query), lastDiff: req.query.changed ? lastDiffOf(trip) : null, dreams: req.user ? travelProfile.get(req.user.id).dreams : [], askFeedback: req.query.ask === 'feedback', flash: req.query.flash ? String(req.query.flash).slice(0, 120) : null, shareUrl: req.query.share ? `${req.protocol}://${req.get('host')}/advisor/s/${encodeURIComponent(String(req.query.share))}` : null });
  // The browser bar (and a printout's footer) then shows the trip name; reloading that address works too.
  res.send(slug ? html.replace('</body>', `<div hidden data-trip-slug="${slug}"></div></body>`) : html);
}
pages.get('/trips/:id', showTrip);

/** Friendly address: /trip/june-2027-from-dfw opens that customer's own trip (see advisor/tripSlugs.js). */
const alias = express.Router();
alias.use(identify);
alias.get('/:slug', (req, res) => {
  const id = req.ownerKey ? require('../advisor/tripSlugs').idOf(req.ownerKey, req.params.slug) : null;
  if (!id) return res.status(404).send(views.errorPage({ status: 404, message: 'Trip not found. Please sign in with the account that made this trip.', user: req.user }));
  req.params.id = id;
  return showTrip(req, res);
});

pages.post('/trips/:id/messages', requireSameOrigin, async (req, res, next) => {
  try {
    const trip = loadTripFor(req, res);
    if (!trip) return;
    const message = String(req.body?.message || '').trim();
    if (!message) return res.redirect(303, `/advisor/trips/${trip.id}`);
    // Keep the results before and after a chat change as snapshots (Phase 2 history).
    if (trip.research) workspace.addSnapshot(trip, trip.snapshots.length ? 'Before change' : 'Original research');
    const { trip: updated } = await handleMessage(trip, message, { fetchImpl: providerFetch(req) });
    if (updated.research) workspace.addSnapshot(workspace.ensure(updated), `Chat: ${redactPersonal(message).text.slice(0, 80)}`);
    accounts.saveTrip(updated);
    return res.redirect(303, `/advisor/trips/${trip.id}?tab=${encodeURIComponent(String(req.query.tab || 'overview'))}${req.query.from === 'question' ? '&answered=1#first-screen' : '#chat'}`);
  } catch (err) {
    return next(err);
  }
});

pages.post('/trips/:id/save', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  if (!req.user) return res.redirect(303, beta.settings().inviteOnly ? '/advisor/signin?next=save' : '/advisor/signup?next=save');
  const plan = planFor(req.user);
  const savedCount = accounts.listTrips(req.ownerKey, { savedOnly: true, limit: 10000 }).length;
  if (!trip.saved && !limitsPaused() && savedCount >= plan.savedTrips) return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent(`Your plan allows ${plan.savedTrips} saved trips.`)}`);
  const firstSave = !trip.saved;
  trip.saved = true;
  accounts.saveTrip(trip);
  if (firstSave) beta.recordEvent(req.user.id, 'trip_saved');
  // Testers: after their first saved trip, a one-time nudge to the feedback form (2026-12-05).
  const t = firstSave ? beta.testerRecord(req.user.id) : null;
  const nudge = t && !t.feedbackNudged ? beta.markFeedbackNudged(req.user.id) : false;
  return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent('Your trip is saved. Find it any time in My Trips.')}${nudge ? '&ask=feedback' : ''}`);
});

// Quotes the customer enters (Phase 1): re-price the trip from stored research, no provider calls.
pages.post('/trips/:id/quotes', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const back = (msg) => res.redirect(303, `/advisor/trips/${trip.id}?tab=quotes&flash=${encodeURIComponent(msg)}#quotes`);
  if (!trip.research) return back('Quotes can be added to Advisor trip reports only.');
  const existing = trip.quotes || [];
  if (existing.length >= quotes.MAX_QUOTES_PER_TRIP) return back(`A trip can hold up to ${quotes.MAX_QUOTES_PER_TRIP} quotes. Remove one first.`);
  const [optionId, target] = String(req.body?.target_pick || '').split('|');
  const checked = quotes.validate({ ...req.body, optionId: req.body?.optionId || optionId, target: req.body?.target || target }, trip.research.results.map((r) => r.option));
  if (!checked.ok) return back(`Quote not saved: ${checked.error}`);
  trip.quotes = [...existing, checked.quote];
  trip.report = assemble(trip.profile, trip.research, { priceSensitive: Boolean(trip.priceSensitive), quotes: trip.quotes });
  trip.history = [...(trip.history || []), { at: new Date().toISOString(), kind: 'quote_added', message: `Added a quote from ${checked.quote.provider} for ${checked.quote.optionName}: ${checked.quote.targetLabel}.`, changes: [] }];
  accounts.saveTrip(trip);
  return back('Quote saved. Costs were recalculated with it.');
});

pages.post('/trips/:id/quotes/:index/delete', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const i = Number(req.params.index);
  const list = trip.quotes || [];
  if (!Number.isInteger(i) || i < 0 || i >= list.length || !trip.research) return res.redirect(303, `/advisor/trips/${trip.id}?tab=quotes#quotes`);
  const [removed] = list.splice(i, 1);
  trip.quotes = list;
  trip.report = assemble(trip.profile, trip.research, { priceSensitive: Boolean(trip.priceSensitive), quotes: trip.quotes });
  trip.history = [...(trip.history || []), { at: new Date().toISOString(), kind: 'quote_removed', message: `Removed the quote from ${removed.provider}.`, changes: [] }];
  accounts.saveTrip(trip);
  return res.redirect(303, `/advisor/trips/${trip.id}?tab=quotes&flash=${encodeURIComponent('Quote removed. Costs were recalculated.')}#quotes`);
});

// Travel advisor proposals (Phase 1): compared with the same cost engine, no provider calls.
pages.post('/trips/:id/proposals', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const back = (msg) => res.redirect(303, `/advisor/trips/${trip.id}?tab=quotes&flash=${encodeURIComponent(msg)}#proposals`);
  if (!trip.research) return back('Proposals can be compared on Advisor trip reports only.');
  const existing = trip.proposals || [];
  if (existing.length >= proposals.MAX_PROPOSALS_PER_TRIP) return back(`A trip can hold up to ${proposals.MAX_PROPOSALS_PER_TRIP} proposals. Remove one first.`);
  const researchOptions = trip.research.results.map((r) => r.option);
  let input = { ...req.body };
  // A pasted quote (Customer Test 1): what it says fills the empty fields; the form wins.
  const pastedText = String(req.body?.pasted || '').trim();
  if (pastedText) {
    const read = parseQuoteText(pastedText);
    const blank = (v) => v == null || (Array.isArray(v) ? v.length === 0 : String(v).trim() === '');
    for (const [k, v] of Object.entries(read.fields)) if (v !== undefined && blank(input[k])) input[k] = v;
    // Match the quote to a researched option of the same kind (by cruise line or ship name).
    if (blank(input.basedOn) || input.basedOn === 'auto') {
      const words = [read.found.cruiseLine, read.found.ship].filter(Boolean).map((w) => w.toLowerCase());
      const sameType = researchOptions.filter((o) => o.type === read.type);
      const named = sameType.find((o) => words.length && words.every((w) => `${o.name} ${o.operator || ''}`.toLowerCase().includes(w)));
      input.basedOn = named ? named.id : 'other';
      if (!named && !input.arrivalAirport) input.arrivalAirport = read.found.port || sameType[0]?.arrivalAirport || '';
    }
    input = { ...input, pastedFound: read.found, pastedMissing: read.missing };
    if (read.fields.amount === undefined && blank(req.body?.amount)) return back(`Proposal not saved: the price could not be read from the pasted text. Type it in the Price box. Missing: ${read.missing.join(', ')}.`);
  }
  const checked = proposals.validate(input, researchOptions);
  if (!checked.ok) return back(`Proposal not saved: ${checked.error}`);
  trip.proposals = [...existing, checked.proposal];
  trip.history = [...(trip.history || []), { at: new Date().toISOString(), kind: 'proposal_added', message: `Added a proposal from ${checked.proposal.provider}: ${checked.proposal.title}.`, changes: [] }];
  accounts.saveTrip(trip);
  return back('Proposal saved and compared.');
});

pages.post('/trips/:id/proposals/:index/delete', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const i = Number(req.params.index);
  const list = trip.proposals || [];
  if (Number.isInteger(i) && i >= 0 && i < list.length) {
    const [removed] = list.splice(i, 1);
    trip.proposals = list;
    trip.history = [...(trip.history || []), { at: new Date().toISOString(), kind: 'proposal_removed', message: `Removed the proposal ${removed.title}.`, changes: [] }];
    accounts.saveTrip(trip);
  }
  return res.redirect(303, `/advisor/trips/${trip.id}?tab=quotes#proposals`);
});

/* ---------- My Trips workspace (Phase 2) ---------- */

function workspaceBack(res, trip, tab, msg, extra = '') {
  return res.redirect(303, `/advisor/trips/${trip.id}?tab=${tab}${extra}${msg ? `&flash=${encodeURIComponent(msg)}` : ''}#${tab === 'history' ? 'history' : 'mytrip'}`);
}

pages.post('/trips/:id/choice', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const result = workspace.setChoice(trip, String(req.body?.optionId || ''), String(req.body?.choice || ''), req.body?.reason);
  if (!result.ok) return workspaceBack(res, trip, 'mytrip', result.error);
  accounts.saveTrip(trip);
  return workspaceBack(res, trip, 'mytrip', 'Saved.');
});

pages.post('/trips/:id/stage', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const result = workspace.setStage(trip, String(req.body?.stage || ''));
  if (result.ok) accounts.saveTrip(trip);
  return workspaceBack(res, trip, 'mytrip', result.ok ? 'Stage updated.' : result.error);
});

/** Research again or re-price, keeping snapshots. Searches count toward the monthly plan limit. */
async function reworkAndSave(req, res, trip, { profile, changes, needsResearch, reason }) {
  if (needsResearch) {
    const usage = usageLine(req);
    if (usage.remaining <= 0) return workspaceBack(res, trip, 'mytrip', `You have used all ${usage.plan.tripPlansPerMonth} searches for this month. Nothing was changed.`);
    usageMeter.recordSearch(req.ownerKey);
  }
  const { trip: updated } = await workspace.rework(trip, { profile, changes, needsResearch, reason, fetchImpl: providerFetch(req) });
  updated.history = [...(updated.history || []), { at: new Date().toISOString(), kind: needsResearch ? 'refresh' : 'reprice', message: reason, reply: changes.length ? `Changed ${changes.map((c) => c.field).join(', ')}.` : 'Searched again with the same trip details.', changes }];
  accounts.saveTrip(updated);
  return workspaceBack(res, updated, 'mytrip', `${reason} done. Earlier results were kept in History.`, '&changed=1');
}

pages.post('/trips/:id/edit', requireSameOrigin, async (req, res, next) => {
  try {
    const trip = loadTripFor(req, res);
    if (!trip) return;
    if (!trip.research) return workspaceBack(res, trip, 'overview', 'Only Advisor trip reports can be edited here.');
    const edit = workspace.applyEdit(trip.profile, req.body);
    if (!edit.ok) return workspaceBack(res, trip, 'mytrip', `Not changed: ${edit.error}`);
    if (!edit.changes.length) return workspaceBack(res, trip, 'mytrip', 'Nothing was different, so nothing changed.');
    return await reworkAndSave(req, res, trip, { profile: edit.profile, changes: edit.changes, needsResearch: edit.needsResearch, reason: 'Trip details changed' });
  } catch (err) {
    return next(err);
  }
});

pages.post('/trips/:id/refresh', requireSameOrigin, async (req, res, next) => {
  try {
    const trip = loadTripFor(req, res);
    if (!trip) return;
    if (!trip.research) return workspaceBack(res, trip, 'overview', 'Only Advisor trip reports can be refreshed.');
    return await reworkAndSave(req, res, trip, { profile: trip.profile, changes: [], needsResearch: true, reason: 'Prices refreshed' });
  } catch (err) {
    return next(err);
  }
});

pages.post('/trips/:id/share', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  const token = accounts.createShare(trip.id);
  return res.redirect(303, `/advisor/trips/${trip.id}?share=${token}&flash=${encodeURIComponent('Share link created. Anyone with the link can view (not edit) this report.')}`);
});

pages.post('/trips/:id/unshare', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  accounts.revokeShares(trip.id);
  return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent('Share links turned off.')}`);
});

/* ---------- data rights: export and delete (2026-12, pre-launch Phase B) ---------- */

/** Only the trip's owner (account or this browser's guest id) may export or delete it; anyone else gets 404. */
function ownedTrip(req, res) {
  const trip = accounts.getTrip(req.params.id);
  if (!trip || !dataRights.isOwner(trip, { user: req.user, guestId: req.guestId })) {
    res.status(404).send(views.errorPage({ status: 404, message: 'Trip not found', user: req.user }));
    return null;
  }
  return trip;
}

function sendJsonDownload(res, filename, data) {
  res.set('Cache-Control', 'no-store');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.type('application/json').send(JSON.stringify(data, null, 2));
}

pages.get('/trips/:id/export', (req, res) => {
  const trip = ownedTrip(req, res);
  if (!trip) return;
  sendJsonDownload(res, `trip-${trip.id}.json`, dataRights.exportTrip(trip));
});

pages.post('/trips/:id/delete', requireSameOrigin, (req, res) => {
  const trip = ownedTrip(req, res);
  if (!trip) return;
  if (req.body?.confirm !== 'yes') return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent('Tick the box to confirm deleting this trip.')}`);
  dataRights.deleteTrip(trip.id);
  return res.redirect(303, '/advisor/trips');
});

// "Reset my test data": deletes the person's own trips, tasks and search history; keeps the account.
pages.post('/account/reset', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const back = (msg) => res.redirect(303, `/advisor/account?data=${encodeURIComponent(msg)}#your-data`);
  if (req.body?.confirm !== 'yes') return back('Tick the box to confirm resetting your test data.');
  const r = beta.resetTripData(req.user.id);
  return back(`Your test data was reset: ${r.trips} trip${r.trips === 1 ? '' : 's'} and their tasks deleted. Your account and invitation stay.`);
});

// General feedback about the beta (not tied to one trip).
pages.post('/account/feedback', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const message = String(req.body?.message || '').trim();
  const answers = feedbackForm.clean(req.body || {});
  if (feedbackForm.isEmpty(answers, { rating: req.body?.rating, message })) return res.redirect(303, `/advisor/account?data=${encodeURIComponent('Please write a few words or pick a rating.')}#beta`);
  beta.addFeedback({ userId: req.user.id, tripId: null, rating: req.body?.rating, message, ...answers });
  beta.recordEvent(req.user.id, 'feedback');
  return res.redirect(303, `/advisor/account?data=${encodeURIComponent('Thank you. Your feedback was sent to the site owner.')}#beta`);
});

/* ---------- the beta feedback form (2026-12-05): likes, nice-to-haves, feature ratings ---------- */

pages.get('/feedback', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const tripId = typeof req.query.trip === 'string' ? req.query.trip : null;
  const trip = tripId ? accounts.getTrip(tripId) : null;
  const okTrip = trip && accounts.canView(trip, { user: req.user, guestId: req.guestId }) ? trip : null;
  res.send(require('../views/experienceViews').feedbackPage({ trip: okTrip ? { id: okTrip.id, title: okTrip.title } : null, sent: req.query.sent === '1', empty: req.query.sent === '0', features: feedbackForm.FEATURES, fromSignout: req.query.from === 'signout' && Boolean(req.user) }));
});

pages.post('/feedback', requireSameOrigin, (req, res) => {
  const tripId = typeof req.body?.trip === 'string' && req.body.trip ? req.body.trip : null;
  const trip = tripId ? accounts.getTrip(tripId) : null;
  const okTrip = trip && accounts.canView(trip, { user: req.user, guestId: req.guestId }) ? trip : null;
  const message = String(req.body?.message || '').trim();
  const answers = feedbackForm.clean(req.body || {});
  const tripPart = okTrip ? `&trip=${encodeURIComponent(okTrip.id)}` : '';
  const leaving = req.body?.from === 'signout' && Boolean(req.user);
  const signOutNow = (thanked) => {
    if (req.sessionToken) accounts.destroySession(req.sessionToken);
    res.append('Set-Cookie', `${accounts.SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`);
    return res.send(require('../views/experienceViews').goodbyePage({ thanked }));
  };
  if (feedbackForm.isEmpty(answers, { rating: req.body?.rating, message })) return leaving ? signOutNow(false) : res.redirect(303, `/advisor/feedback?sent=0${tripPart}`);
  beta.addFeedback({ userId: req.user?.id || null, tripId: okTrip ? okTrip.id : null, rating: req.body?.rating, message, ...answers });
  if (req.user) beta.recordEvent(req.user.id, 'feedback');
  // Came from the sign-out ask: the long review also signs the customer out (owner test 2026-12-10).
  if (leaving) return signOutNow(true);
  return res.redirect(303, `/advisor/feedback?sent=1${tripPart}`);
});

// Someone who joined with only an email may choose a password, to sign in anywhere without their link.
pages.post('/account/password', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const r = beta.setPassword(req.user.id, req.body?.password);
  return res.redirect(303, `/advisor/account?data=${encodeURIComponent(r.ok ? 'Password saved. You can now also sign in with your email and password.' : r.error)}#beta`);
});

// Your travel profile (2026-12-07): optional home airport, home ZIP and up to 3 dream vacations.
pages.post('/account/profile', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const r = travelProfile.save(req.user.id, req.body || {});
  return res.redirect(303, `/advisor/account?data=${encodeURIComponent(r.ok ? 'Your travel profile was saved.' : r.error)}#travel-profile`);
});

pages.post('/account/profile/delete', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  travelProfile.clear(req.user.id);
  return res.redirect(303, `/advisor/account?data=${encodeURIComponent('Your travel profile was deleted.')}#travel-profile`);
});

pages.get('/account/data', (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  sendJsonDownload(res, 'my-travel-advisor-data.json', dataRights.exportAccount(req.user.id));
});

pages.post('/account/delete', requireSameOrigin, (req, res) => {
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const back = (msg) => res.redirect(303, `/advisor/account?data=${encodeURIComponent(msg)}#your-data`);
  if (req.body?.confirm !== 'yes') return back('Tick the box to confirm deleting your account.');
  // Accounts made from just an email have no password to type; the ticked box is the confirmation.
  if (beta.hasPassword(req.user.id)) {
    const check = accounts.authenticate({ email: req.user.email, password: req.body?.password });
    if (!check.ok) return back('Password is incorrect. Your account was not deleted.');
  }
  dataRights.deleteAccount(req.user.id);
  beta.forgetTester(req.user.id);
  res.append('Set-Cookie', `${accounts.SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`);
  return res.redirect(303, `/advisor/privacy?flash=${encodeURIComponent('Your account and all its data were deleted.')}`);
});

/* ---------- privacy page and choices ---------- */

pages.get('/terms', (req, res) => {
  res.send(views.termsPage({ user: req.user }));
});

pages.get('/privacy', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  res.send(views.privacyPage({
    user: req.user,
    analyticsOn: dataRights.analyticsAllowed(req, cookies),
    gpc: String(req.get('sec-gpc') || '').trim() === '1',
    flash: req.query.flash ? String(req.query.flash).slice(0, 120) : null,
    searchDays: dataRights.SEARCH_RETENTION_DAYS,
    guestDays: dataRights.GUEST_TRIP_RETENTION_DAYS,
  }));
});

pages.post('/privacy/choices', requireSameOrigin, (req, res) => {
  const value = req.body?.analytics === 'on' ? 'analytics-on' : 'analytics-off';
  res.append('Set-Cookie', `${dataRights.CHOICE_COOKIE}=${value}; ${cookieAttrs(req, 365 * 86400)}`);
  return res.redirect(303, `/advisor/privacy?flash=${encodeURIComponent('Your choice was saved.')}`);
});

pages.post('/trips/:id/feedback', requireSameOrigin, (req, res) => {
  const trip = loadTripFor(req, res);
  if (!trip) return;
  accounts.addFeedback({ userId: req.user?.id, tripId: trip.id, rating: req.body?.rating, message: req.body?.message });
  if (req.user) beta.recordEvent(req.user.id, 'feedback');
  return res.redirect(303, `/advisor/trips/${trip.id}?flash=${encodeURIComponent('Thank you for the feedback.')}`);
});

pages.get('/s/:token', (req, res) => {
  const trip = accounts.tripForShare(req.params.token);
  if (!trip) return res.status(404).send(views.errorPage({ status: 404, message: 'This shared trip is not available', user: req.user }));
  res.set('X-Robots-Tag', 'noindex');
  return res.send(views.dashboardPage({ trip, user: req.user, tab: String(req.query.tab || 'overview'), readOnly: true }));
});

/* ---------- accounts ---------- */

const BETA_SIGNUP = "Let's Go Somewhere is in a private beta. Please use the invitation link you were sent to create your account.";
pages.get('/signup', (req, res) => res.send(views.authPage({ mode: 'signup', user: req.user, notice: beta.settings().inviteOnly ? BETA_SIGNUP : null })));
pages.get('/signin', (req, res) => res.send(views.authPage({ mode: 'signin', user: req.user })));

/** long: beta testers stay signed in on this device for 90 days (2026-12-05). */
function startSession(req, res, user, { long = false } = {}) {
  const ttl = long ? beta.LONG_SESSION_TTL_MS : accounts.SESSION_TTL_MS;
  const token = accounts.createSession(user.id);
  if (long) beta.extendSession(token, ttl);
  accounts.claimGuestTrips(req.guestId, user.id);
  res.append('Set-Cookie', `${accounts.SESSION_COOKIE}=${token}; ${cookieAttrs(req, ttl / 1000)}`);
}

pages.post('/signup', requireSameOrigin, (req, res) => {
  // Invite-only: open sign-up is closed, except for the site owner's own admin email.
  if (beta.settings().inviteOnly && !beta.isAdminEmail(req.body?.email)) return res.status(403).send(views.authPage({ mode: 'signup', notice: BETA_SIGNUP, email: req.body?.email }));
  const result = accounts.register(req.body || {});
  if (!result.ok) return res.status(400).send(views.authPage({ mode: 'signup', error: result.error, email: req.body?.email }));
  startSession(req, res, result.user);
  return res.redirect(303, '/advisor/account');
});

pages.post('/signin', requireSameOrigin, (req, res) => {
  const result = accounts.authenticate(req.body || {});
  if (!result.ok) return res.status(401).send(views.authPage({ mode: 'signin', error: result.error, email: req.body?.email }));
  if (beta.isRevoked(result.user.id)) return res.status(403).send(views.authPage({ mode: 'signin', error: 'Your access to the private beta has ended. Thank you for testing.' }));
  startSession(req, res, result.user);
  return res.redirect(303, '/advisor/account');
});

// "Before you go": a friendly, optional feedback ask. Owners and signed-out visitors skip it.
pages.get('/before-you-go', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.user || isAdmin(req)) return res.redirect(303, '/advisor');
  const name = String(req.user.name || '').trim().split(' ')[0];
  return res.send(require('../views/experienceViews').beforeYouGoPage({ name }));
});

// Quick 1-10 rating plus an optional note, then sign out. The score is stored on the existing 1-5 scale
// and the exact 1-10 figure is kept in the message text, so the Planning Desk needs no change.
pages.post('/signout/feedback', requireSameOrigin, (req, res) => {
  let thanked = false;
  if (req.user) {
    const n = Number(req.body?.score);
    const score = Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
    const note = String(req.body?.message || '').trim().slice(0, 1000);
    if (score || note) {
      const text = `${score ? `Sign-out rating: ${score}/10. ` : ''}${note}`.trim();
      beta.addFeedback({ userId: req.user.id, tripId: null, rating: score ? Math.ceil(score / 2) : null, message: text });
      beta.recordEvent(req.user.id, 'feedback');
      thanked = true;
    }
  }
  if (req.sessionToken) accounts.destroySession(req.sessionToken);
  res.append('Set-Cookie', `${accounts.SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`);
  return res.send(require('../views/experienceViews').goodbyePage({ thanked }));
});

pages.post('/signout', requireSameOrigin, (req, res) => {
  accounts.destroySession(req.sessionToken);
  res.append('Set-Cookie', `${accounts.SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`);
  return res.redirect(303, '/advisor');
});

function betaForAccount(req) {
  const me = beta.myBeta(req.user.id);
  if (!me) return null;
  const origin = process.env.PUBLIC_SITE_URL || `${req.protocol}://${req.get('host')}`;
  return { ...me, personalLink: me.personalToken ? beta.personalLinkFor(me.personalToken, origin) : null, personalToken: undefined };
}

pages.get('/account', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.user) return res.redirect(303, '/advisor/signin');
  const u = usageLine(req);
  return res.send(views.accountPage({ user: req.user, plan: u.plan, usage: { used: u.used }, trips: accounts.listTrips(req.ownerKey), history: accounts.searchHistory(req.ownerKey, 20), plans: PLANS, beta: betaForAccount(req), travelProfile: travelProfile.get(req.user.id), dataFlash: req.query.data ? String(req.query.data).slice(0, 120) : null, retentionDays: dataRights.SEARCH_RETENTION_DAYS }));
});

/* ---------- admin ---------- */

function requireAdvisorAdmin(req, res, next) {
  if (req.user?.role === 'admin' || isAdmin(req)) return next();
  return requireAdmin(req, res, next);
}

pages.get('/admin', requireAdvisorAdmin, (req, res) => {
  const counts = store.read((doc) => ({ users: Object.keys(doc.users).length, trips: Object.keys(doc.trips).length }));
  res.send(views.adminPage({
    month: usageMeter.getMonth(),
    ai: aiClient.capStatus(),
    errors: usageMeter.recentProviderErrors(30),
    counts,
    feedback: store.read((doc) => doc.feedback.slice(-30).reverse()),
    observations: store.read((doc) => doc.priceObservations.slice(-30).reverse()),
    options: catalog.OPTIONS,
    users: store.read((doc) => Object.values(doc.users).map(accounts.publicUser)),
    flash: req.query.flash ? String(req.query.flash).slice(0, 120) : null,
    backups: backup.listBackups(),
    adminAccess: backup.readAdminAccess(20),
    recovery: store.recoveryStatus(),
  }));
});

/** Owner-only download of the whole advisor data file. Holds customer data, so every download is logged. */
pages.get('/admin/backup', requireAdvisorAdmin, (req, res) => {
  store.save();
  let raw;
  try {
    raw = require('fs').readFileSync(store.storePath(), 'utf8');
  } catch {
    return res.status(404).send(views.errorPage({ status: 404, message: 'No data file yet', user: req.user }));
  }
  backup.logAdminAccess({ who: req.user ? req.user.email : 'admin password', action: 'downloaded backup', ip: req.ip });
  res.set('Cache-Control', 'no-store');
  res.set('Content-Disposition', `attachment; filename="advisor-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  return res.type('application/json').send(raw);
});

pages.post('/admin/prices', requireSameOrigin, requireAdvisorAdmin, (req, res) => {
  const b = req.body || {};
  const amount = Number(b.amount);
  const option = catalog.OPTIONS.find((o) => o.id === b.optionId);
  const okTarget = /^(accommodation|fee):[a-z_]{2,40}$/.test(String(b.target || ''));
  let okUrl = false;
  try {
    okUrl = new URL(String(b.sourceUrl)).protocol === 'https:';
  } catch {
    okUrl = false;
  }
  const allowedStatus = [STATUS.ADVERTISED, STATUS.ESTIMATED, STATUS.UNAVAILABLE];
  if (!option || !okTarget || !okUrl || !Number.isFinite(amount) || amount < 0 || !allowedStatus.includes(b.status) || !String(b.reviewer || '').trim()) {
    return res.redirect(303, `/advisor/admin?flash=${encodeURIComponent('Not saved: check option, target, amount, https source URL, status and reviewer.')}`);
  }
  store.update((doc) => {
    doc.priceObservations.push({
      optionId: option.id,
      target: b.target,
      reviewer: String(b.reviewer).slice(0, 80),
      recordedAt: new Date().toISOString(),
      observation: {
        amount, currency: ['USD', 'CAD', 'EUR'].includes(b.currency) ? b.currency : 'USD', basis: String(b.basis || 'per_person'), status: b.status,
        provider: String(b.provider || '').slice(0, 80), sourceUrl: String(b.sourceUrl).slice(0, 500), observedAt: new Date().toISOString(), maxAgeDays: 7,
        note: `${String(b.note || '').slice(0, 300)} (manually verified by ${String(b.reviewer).slice(0, 80)})`, manual: true,
      },
    });
  });
  return res.redirect(303, `/advisor/admin?flash=${encodeURIComponent('Price observation saved. New trip plans will use it.')}`);
});

pages.post('/admin/plan', requireSameOrigin, requireAdvisorAdmin, (req, res) => {
  const ok = PLANS[req.body?.plan] && accounts.setPlan(String(req.body?.userId || ''), req.body.plan);
  return res.redirect(303, `/advisor/admin?flash=${encodeURIComponent(ok ? 'Plan updated.' : 'Plan not changed.')}`);
});

/* ---------- JSON API ---------- */

api.post('/parse', requireSameOrigin, async (req, res, next) => {
  try {
    if (typeof req.body?.request !== 'string') return res.status(400).json({ error: 'request must be 10–2000 characters of text' });
    const text = req.body.request;
    if (text.trim().length < 10 || text.length > 2000) return res.status(400).json({ error: 'request must be 10–2000 characters' });
    const parsed = await parseTravelRequest(text, { allowAi: Boolean(req.user) });
    return res.json({ profile: parsed.profile, questions: parsed.questions, errors: parsed.errors, ai: { used: parsed.ai.used, reason: parsed.ai.reason } });
  } catch (err) {
    return next(err);
  }
});

api.post('/plan', requireSameOrigin, async (req, res, next) => {
  try {
    if (typeof req.body?.request !== 'string') return res.status(400).json({ error: 'request must be text: describe your trip in a sentence or two.' });
    const result = await planTrip(req, req.body?.request);
    if (result.error) return res.status(result.status).json({ error: result.error });
    if (result.questions) return res.status(200).json({ questions: result.questions, profile: result.profile });
    return res.status(result.status).json({ trip: publicTrip(result.trip), duplicate: Boolean(result.duplicate) });
  } catch (err) {
    return next(err);
  }
});

api.get('/trips/:id', (req, res) => {
  const trip = accounts.getTrip(req.params.id);
  if (!trip || !accounts.canView(trip, { user: req.user, guestId: req.guestId })) return res.status(404).json({ error: 'Trip not found' });
  return res.json({ trip: publicTrip(trip) });
});

api.post('/trips/:id/messages', requireSameOrigin, async (req, res, next) => {
  try {
    const trip = accounts.getTrip(req.params.id);
    if (!trip || !accounts.canView(trip, { user: req.user, guestId: req.guestId })) return res.status(404).json({ error: 'Trip not found' });
    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 500) return res.status(400).json({ error: 'message must be 1–500 characters' });
    const { trip: updated, reply, change } = await handleMessage(trip, message, { fetchImpl: providerFetch(req) });
    accounts.saveTrip(updated);
    return res.json({ reply: plainChat(reply), change, recommendation: updated.report.recommendation });
  } catch (err) {
    return next(err);
  }
});

api.post('/images/broken', requireSameOrigin, (req, res) => {
  const subject = String(req.body?.subject || '');
  const imageId = String(req.body?.imageId || '');
  if (!/^[a-z_]+:[a-z0-9-]+$/.test(subject) || imageId.length > 200) return res.status(400).json({ error: 'bad input' });
  // Logged for the admin to review; a visitor report alone never hides a photo for everyone.
  usageMeter.recordProviderError('Image display', `Browser could not load ${imageId} (${subject})`);
  return res.json({ ok: true });
});

module.exports = { alias, unknownPlace, pages, api, planTrip, parseCookies, identify, landingHero, usageLine, providerFetch, loadTripFor, betaAccess, startSession, cookieAttrs };
