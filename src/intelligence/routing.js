/**
 * Intent routing for the unified Advisor homepage (prompt section 4).
 *
 *   SINGLE     the request points to exactly one category  -> that category's existing tab
 *   MULTI      it names two or more categories              -> one compared Advisor report
 *   DISCOVERY  no category, but enough to search with       -> Advisor discovery across categories
 *   CLARIFY    nothing to act on                            -> one clarification question
 *
 * Pure function of the request text and the parsed trip profile, so it is cheap, deterministic and
 * fully testable. Words that describe where the traveler leaves from are removed before matching.
 */

const { CATEGORIES, getCategory, categoryUrl } = require('./categories');
const { withoutDeparturePhrases } = require('../advisor/intentParser');

const MODE = Object.freeze({ SINGLE: 'SINGLE', MULTI: 'MULTI', DISCOVERY: 'DISCOVERY', CLARIFY: 'CLARIFY' });

const CLARIFY_QUESTION = 'What kind of trip are you picturing, and roughly when? For example: a warm beach week in January, a camping weekend in Minnesota, or a Colorado road trip.';

function matchCategories(text, profile) {
  const placeText = withoutDeparturePhrases(text);
  const hits = [];
  for (const c of CATEGORIES) {
    const words = c.signals.map((re) => re.exec(placeText)).filter(Boolean).map((m) => m[0]);
    if (words.length) hits.push({ id: c.id, label: c.label, reason: `The request mentions "${words[0]}".` });
  }
  // A drive-time limit ("within 90 minutes of Minneapolis") means a short getaway from home,
  // unless the request already asked for camping (which is its own near-home category).
  if (profile?.constraints?.maxDriveMinutes && !hits.some((h) => h.id === 'getaways' || h.id === 'camping')) {
    hits.push({ id: 'getaways', label: getCategory('getaways').label, reason: `The request sets a drive limit of ${profile.constraints.maxDriveMinutes} minutes from home.` });
  }
  // Customer Test 1 (2026-12-03): "getaway" is an everyday word for any trip. When the request
  // asks for warm weather, a near-home or cool category matched only by such a generic word
  // (for example "a warm getaway") is not what the traveler meant.
  if (profile?.preferences?.weather === 'warm') {
    const generic = /^The request mentions "(getaways?)"\.$/i;
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const climate = getCategory(hits[i].id)?.climate;
      if ((climate === 'near_home' || climate === 'cool') && generic.test(hits[i].reason)) hits.splice(i, 1);
    }
  }
  // "Desert" alone points to Arizona & Nevada, but not when another place is named
  // (for example a Mexico resort with a desert excursion).
  const others = hits.filter((h) => h.id !== 'southwest');
  const sw = hits.find((h) => h.id === 'southwest');
  if (sw && others.length && /^The request mentions "desert"/i.test(sw.reason)) return others;
  return hits;
}

/** True when the request gives the engine something it can search with, without a category. */
function hasDiscoverySignal(profile) {
  const p = profile.preferences || {};
  return Boolean(
    profile.budget?.amount != null
    || profile.nightlyBudget?.amount != null
    || p.weather
    || (p.vacationTypes || []).length
    || (p.destinations || []).length
    || (p.activities || []).length
    || (p.stayTypes || []).length
    || profile.dates?.month,
  );
}

/**
 * Returns { mode, categories: [{id,label,reason}], target, question, explanation }.
 * `target` is where the homepage sends the traveler: a category tab for SINGLE, 'advisor' for
 * MULTI and DISCOVERY, null for CLARIFY.
 */
function routeRequest(text, profile) {
  const categories = matchCategories(text, profile);
  if (categories.length === 1) {
    const c = categories[0];
    return {
      mode: MODE.SINGLE,
      categories,
      target: categoryUrl(c.id),
      question: null,
      explanation: `${c.reason} That is one category, so the request goes to the ${c.label} page with everything you said carried over.`,
    };
  }
  if (categories.length > 1) {
    return {
      mode: MODE.MULTI,
      categories,
      target: 'advisor',
      question: null,
      explanation: `The request covers ${categories.length} categories (${categories.map((c) => c.label).join(', ')}), so the Advisor researches and compares them together with the same travelers, dates and budget.`,
    };
  }
  if (hasDiscoverySignal(profile)) {
    return {
      mode: MODE.DISCOVERY,
      categories: [],
      target: 'advisor',
      question: null,
      explanation: 'No destination or trip type was named, so the Advisor compares options across categories without assuming one.',
    };
  }
  return {
    mode: MODE.CLARIFY,
    categories: [],
    target: null,
    question: CLARIFY_QUESTION,
    explanation: 'The request does not say where, when, what kind of trip or a budget, so one question is asked instead of guessing.',
  };
}

module.exports = { routeRequest, matchCategories, hasDiscoverySignal, MODE, CLARIFY_QUESTION };
