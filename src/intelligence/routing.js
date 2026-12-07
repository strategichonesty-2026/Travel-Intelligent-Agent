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
const { withoutDeparturePhrases, withoutNegatedPhrases, normalizeText } = require('../advisor/intentParser');

const MODE = Object.freeze({ SINGLE: 'SINGLE', MULTI: 'MULTI', DISCOVERY: 'DISCOVERY', CLARIFY: 'CLARIFY' });

const ROAD_TRIP_QUESTION = 'Where would you like to drive to? For example the North Shore of Lake Superior, the Black Hills or Colorado.';
const CLARIFY_QUESTION = 'What kind of trip are you picturing, and roughly when? For example: a warm beach week in January, a camping weekend in Minnesota, or a Colorado road trip.';

// Beta test (2026-12-07): "a mountain getaway ... We prefer to fly. We prefer a resort or hotel.
// ... $2,000" went to the drive-distance Getaways tab only because of the word "getaway".
// These words show the traveler means a fly-to trip, not a cabin or RV near home.
const FLY = /\b(?:fly|flying|flights?|airfare|airplane|plane tickets?|by air)\b(?![- ]?fish)/i;
const MOUNTAIN = /\b(?:mountains?|ski|skiing|snowboard(?:ing)?|alpine)\b/i;
const DRIVE = /\b(?:drive|drives|driving|drivable|driveable|road ?trip|rvs?|campers?|motorhomes?)\b/i;
const HOTEL_STAYS = ['hotel', 'resort'];

/**
 * When the only reason for Getaways is the everyday word "getaway" (no cabin, lake house, farm stay,
 * rental or drive limit), drop it if the traveler wants to fly, names another destination, or asks
 * for a hotel, resort or the mountains without saying they will drive. A mountain trip then goes to
 * Colorado, the app's mountain destination (flights and places to stay are researched there); other
 * requests go to the Advisor. Changes `hits` in place.
 */
function replaceGenericGetaway(text, placeText, profile, hits) {
  const i = hits.findIndex((h) => h.id === 'getaways');
  if (i < 0) return;
  if (profile?.constraints?.maxDriveMinutes) return;
  const withoutWord = placeText.replace(/\bgetaways?\b/gi, ' ');
  if (getCategory('getaways').signals.some((re) => re.test(withoutWord))) return; // cabin, lake house, ...
  const fly = FLY.test(text);
  const drive = DRIVE.test(text);
  const mountain = MOUNTAIN.test(placeText);
  const hotel = (profile?.preferences?.stayTypes || []).some((t) => HOTEL_STAYS.includes(t));
  const otherPlace = hits.length > 1;
  if (!(fly || otherPlace || (!drive && (mountain || hotel)))) return;
  hits.splice(i, 1);
  if (mountain && !hits.length) {
    hits.push({ id: 'colorado', label: getCategory('colorado').label, inferred: 'mountain', reason: `The request asks for a mountain trip${fly ? ' by plane' : ''}, so it goes to Colorado, the Rocky Mountain trip with flights and places to stay.` });
  }
}

function matchCategories(rawText, profile) {
  // Read the same corrected words the parser read ("Cancoon" is Cancun), so a typo never changes
  // the category (2026-12-07).
  const text = normalizeText(rawText).text;
  // "No cruise please" asks for the opposite of a cruise, so negated phrases never pick a category
  // (beta test 2026-12-07, T03/T04 went to the Cruise page).
  const placeText = withoutNegatedPhrases(withoutDeparturePhrases(text));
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
  replaceGenericGetaway(text, placeText, profile, hits);
  // Camping or a cabin "near Lake Superior" is a near-home stay by the lake, not a Great Lakes city
  // trip; comparing it with other categories ended in a Bahamas cruise (beta test 2026-12-07, T21).
  const lakeOnly = /^The request mentions "(lake superior|great lakes|lake michigan)"\.$/i;
  const stay = hits.find((h) => h.id === 'camping' || h.id === 'getaways');
  const lake = hits.findIndex((h) => h.id === 'niagara' && lakeOnly.test(h.reason));
  if (stay && lake >= 0) hits.splice(lake, 1);
  // A "balcony cabin" on a cruise is a cabin on the ship, not a drive-to cabin (T14).
  const cabinOnly = /^The request mentions "cabins?"\.$/i;
  const g = hits.findIndex((h) => h.id === 'getaways' && cabinOnly.test(h.reason));
  if (g >= 0 && hits.some((h) => h.id === 'cruise')) hits.splice(g, 1);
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
  // A drive or road trip with no place named: ask where to, never fill in flights, cruises or
  // resorts (2026-12-07: a road trip got a Cancun resort and a Caribbean cruise).
  if (DRIVE.test(text) && !FLY.test(text) && !(profile.preferences?.destinations || []).length && !(profile.preferences?.regions || []).length) {
    return {
      mode: MODE.CLARIFY,
      categories: [],
      target: null,
      question: ROAD_TRIP_QUESTION,
      explanation: 'You want to drive but did not say where, so one question is asked instead of suggesting flights, cruises or resorts.',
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

module.exports = { routeRequest, matchCategories, hasDiscoverySignal, MODE, CLARIFY_QUESTION, ROAD_TRIP_QUESTION };
