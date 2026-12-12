/**
 * Plain words for travelers (copy project, phase 2). Display layer only.
 * The engine keeps its codes and labels. Views use this file to show plain ones, so the same
 * word means the same thing on every page. Change a word here and it changes everywhere.
 */

// The five price labels. Same words on pages, chat, email and help.
const PRICE_LABEL = {
  VERIFIED_LIVE: 'Live price',
  VERIFIED: 'Live price',
  ADVERTISED: 'Listed price',
  ESTIMATED: 'Our estimate',
  UNVERIFIED: 'No price yet',
  UNAVAILABLE: 'Not available',
};

// One short line under each label.
const PRICE_HELP = {
  VERIFIED_LIVE: 'Checked with the travel company just now. Still confirmed only when you book.',
  ADVERTISED: 'The price the company shows. It may have changed. Taxes and fees may be extra.',
  ESTIMATED: 'Our best guess. The real price comes at booking.',
  UNVERIFIED: "We couldn't check this one.",
  UNAVAILABLE: 'Not available for these dates.',
};
PRICE_HELP.VERIFIED = PRICE_HELP.VERIFIED_LIVE;

const SO_FAR_HELP = 'Some parts still need a price.';

function priceLabel(status) {
  return PRICE_LABEL[String(status || 'UNVERIFIED').toUpperCase()] || 'No price yet';
}

// Camping facts and verdicts that used to show as codes.
const WATERFRONT_LABEL = {
  DIRECT_WATERFRONT: 'On the water',
  LAKE_VIEW: 'Lake view',
  LAKE_ACCESS: 'Near the lake',
  NONE: 'Not on the water',
  UNKNOWN: 'Not checked yet',
};
function waterfrontLabel(code) {
  return WATERFRONT_LABEL[code] || 'Not checked yet';
}

const CONFIDENCE_LABEL = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', UNKNOWN: 'Not checked yet' };
function confidenceLabel(code) {
  return CONFIDENCE_LABEL[String(code || 'UNKNOWN').toUpperCase()] || 'Not checked yet';
}

// Other plain codes people may meet.
const STATUS_WORDS = {
  BOOKING_READY: 'Ready to book',
  CHECK_AVAILABILITY: 'Check availability',
  RESEARCH_ONLY: 'For planning only',
  QUALIFIED: 'Great match',
  CONDITIONAL_FAILED: 'Not a match',
  INSUFFICIENT_EVIDENCE: 'Needs a check',
};

// Whole-word swaps for text we write or pass through. Order matters: longer phrases first.
// "Price verified at 2026-08-23T00:00:00.000Z. Final price is confirmed by the booking provider at checkout."
function priceNote(text) {
  return String(text || '').replace(/Price verified at (\d{4}-\d{2}-\d{2})[^ ]*\. Final price is confirmed by the booking provider at checkout\./, 'Price checked $1. The final price comes when you book.');
}

// Long trip names ("Trip: cruise or Cancun or Mexico or Minnesota") keep two places and say how many more.
function shortPlaces(list) {
  const parts = String(list).split(' or ').map((x) => x.trim()).filter(Boolean);
  if (parts.length <= 2) return parts.join(' or ');
  const first = parts.slice(0, 2).map((x, i) => (i === 0 ? x.charAt(0).toUpperCase() + x.slice(1) : x));
  return `${first.join(' or ')} +${parts.length - 2} more`;
}
const SWAPS = [
  [/\b(Warm getaway|Trip): ([^\u00b7<\n]*? or [^\u00b7<\n]*? or [^\u00b7<\n]*?)(?= \u00b7 | from [A-Z]{3}\b|<|$)/gm, (m, base, list) => `${base}: ${shortPlaces(list)}`],
  [/(\d+) properties found near destination \u00b7 top: /g, '$1 places nearby. Top pick: '],
  [/Planning allowance for meals per person per day \(not a quote\)\./g, 'Our planning figure for meals. Not a quote.'],
  [/(?:Not checked yet|Unverified)[:\s\u2014-]*flight provider is in test mode, so no real flight or price is available/g, 'No flight price yet. Flight prices are not live here yet'],
  [/flight lookup skipped for this page \(see top candidates only\)/g, 'flights are checked for the top picks only'],
  [/\(cached this week\)/g, '(saved this week)'],
  [/Best season fit first\./g, 'Best time to go comes first.'],
  [/best season fit/gi, 'best time to go'],
  [/amount not verified by the app/gi, "we haven't checked the amount"],
  [/not verified by the app/gi, 'not checked'],
  [/ ?See TECH_DECISION\.md's "Flexible Getaway Finder" entry for the full provider research behind this\./g, ''],
  [/Every candidate is an honest search link unless Recreation\.gov is sourcing it directly \(shown as CHECK AVAILABILITY, never confirmed booked\)\./g, 'Most results are search links. Recreation.gov results say "Check availability". Nothing here is booked.'],
  [/None of these sites gives the app live availability, so they are research only: the app builds a search link and you check dates and prices on the site\./g, "These sites don't share live availability with us. We build a search link. You check dates and prices on their site."],
  [/Who we search and what they offer \(research only, no live availability\)/g, 'Who we search and what they offer (for planning only)'],
  [/No live availability: search link only \(affiliate feed exists, not connected\)/g, 'Search link only. No live availability.'],
  [/No live availability: search link only/g, 'Search link only. No live availability.'],
  [/\(no provider quote\)/g, '(no quote from a travel company)'],
  [/Provider website/g, 'Travel company website'],
  [/Provider checks/g, 'Travel company checks'],
  [/Provider directory/g, 'Travel company directory'],
  [/Services and providers used/g, 'Where this came from'],
  [/Daily gratuities \(MSC calls this a hotel service charge\)/g, 'Tips (daily crew tips)'],
  [/Hotel service charge \(gratuities\)/g, 'Tips (daily crew tips)'],
  [/Daily gratuities/g, 'Daily tips'],
  [/hotel service charges?/gi, 'tips (daily crew tips)'],
  [/Gratuities \/ service charges/g, 'Tips (daily crew tips)'],
  [/Gratuities/g, 'Tips'],
  [/gratuities/g, 'tips'],
  [/Curated candidate/g, 'Suggested place'],
  [/Seasonal fit/g, 'Best time to go'],
  [/Evidence confidence/gi, 'How sure we are'],
  [/Unverified/g, 'Not checked yet'],
  [/Accommodation/g, 'Place to stay'],
  [/Itinerary/g, 'Trip plan'],
  [/\bSailings\b/g, 'Departure dates'],
  [/Advertised price/g, 'Listed price'],
  [/Price not confirmed|Price unavailable|Price needed/gi, 'No price yet'],
  [/Mandatory requirements/g, 'Must-haves'],
  [/Exceeds the specified budget/g, 'Costs more than your budget'],
];
function plain(text) {
  if (text == null) return text;
  return SWAPS.reduce((t, [re, to]) => t.replace(re, to), String(text));
}

/** Any status text a view is about to show: price label, booking status, camping verdict. */
function labelFor(text) {
  if (text == null || text === '') return text;
  const t = String(text);
  const code = t.trim().toUpperCase().replace(/\s+/g, '_');
  if (PRICE_LABEL[code] && /^[A-Z_ ]+$/.test(t)) return PRICE_LABEL[code];
  if (STATUS_WORDS[code]) return STATUS_WORDS[code];
  if (WATERFRONT_LABEL[code] && /^[A-Z_]+$/.test(t)) return WATERFRONT_LABEL[code];
  if (t === 'Unverified') return 'Not checked yet';
  return plain(t.replace(/^Unverified\s*[—-]\s*/, 'Not checked yet: '));
}

/**
 * A camping requirement note from the engine ("waterfrontStatus is "LAKE_ACCESS" ...") in plain words.
 * The engine text stays as it is. Only what the traveler reads changes.
 */
function requirementText(raw) {
  const t = String(raw || '');
  const m = t.match(/^waterfrontStatus is "([A-Z_]+)"/);
  if (m) return m[1] === 'LAKE_ACCESS' ? 'Near the lake, not on the water.' : 'Not on the water.';
  if (t === 'waterfrontStatus') return 'Waterfront not checked yet.';
  if (t === 'drivingHoursFrom55449') return 'Drive time not checked yet.';
  const clean = plain(t.replace(/^individual site /, 'site '));
  const out = clean.charAt(0).toUpperCase() + clean.slice(1);
  return /[.!?]$/.test(out) ? out : `${out}.`;
}
function requirementsSentence(list) {
  const items = (list || []).map(requirementText);
  // Full sentences stay as they are. Short parts become one "Missing:" line.
  const sentences = items.filter((t) => /(water|checked yet)\.$/.test(t) && /^(Near|Not on|Waterfront|Drive)/.test(t));
  const parts = items.filter((t) => !sentences.includes(t)).map((t) => t.charAt(0).toLowerCase() + t.slice(1).replace(/\.$/, ''));
  return [...sentences, ...(parts.length ? [`Missing: ${parts.join(', ')}.`] : [])].join(' ');
}

/** Free text from the engine: swap any code that slipped in, then the word swaps. */
function prose(text) {
  if (text == null) return text;
  let t = String(text).replace(/waterfrontStatus is "([A-Z_]+)"[^.]*/g, (m, c) => (c === 'LAKE_ACCESS' ? 'Near the lake, not on the water' : 'Not on the water'));
  t = t.replace(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g, (c) => WATERFRONT_LABEL[c] || PRICE_LABEL[c] || STATUS_WORDS[c] || c.toLowerCase().replace(/_/g, ' '));
  return plain(t);
}

// Short blurbs for the trip-type cards. The engine's own blurbs stay as they are (frozen file).
const CATEGORY_BLURB = {
  camping: 'Lakeside campgrounds near home.',
  getaways: 'Cabins, lake homes and farm stays you can drive to.',
  colorado: 'Mountain drives and hikes.',
  niagara: 'Falls, lakes and waterfronts.',
  mexico: 'Beaches and all-inclusive resorts.',
  socal: 'San Diego and beach towns.',
  florida: 'Beaches and family trips.',
  southwest: 'Desert, canyons and Las Vegas.',
  cruise: 'Ships, fares and fees.',
};

/**
 * Final pass over a whole page: the same swaps, applied to the words people read only.
 * Tags, attributes, scripts and styles are left alone.
 */
function plainHtml(html, { dashes = true } = {}) {
  const fix = (part) => {
    const t = plain(part);
    return dashes ? t.replace(/\s+(?:\u2014|&mdash;)\s+/g, ': ') : t;
  };
  return String(html).replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*>|[^<]+/g, (part) => (part[0] === '<' ? part : fix(part)));
}

// The rule given to the AI helper. The prompt itself lives in a frozen file, so we hand this in with the facts.
const WRITING_RULE = 'Write at grade 7. Short sentences. No jargon. Never show codes or internal notes.';

const CONTRACTIONS = [
  [/\bI could not\b/g, "I couldn't"], [/\bI cannot\b/g, "I can't"], [/\bI do not\b/g, "I don't"], [/\bI have not\b/g, "I haven't"],
  [/\bdo not\b/g, "don't"], [/\bdoes not\b/g, "doesn't"], [/\bcannot\b/g, "can't"], [/\bwill not\b/g, "won't"],
  [/\bis not\b/g, "isn't"], [/\bare not\b/g, "aren't"], [/\bdid not\b/g, "didn't"], [/\bhave not\b/g, "haven't"],
  [/\bYou are\b/g, "You're"], [/\byou are\b/g, "you're"], [/\bwe are\b/g, "we're"], [/\bWe are\b/g, "We're"],
];
const CHAT_PHRASES = [
  [/I couldn't answer that one from verified data\./, "I couldn't check that one."],
  [/I could not answer that one from verified data\./, "I couldn't check that one."],
  [/Those dates are in the past, so I kept your trip dates as they were\. Which dates would you like instead\?/, 'Those dates have passed, so I kept your dates. Which dates do you want instead?'],
  [/Same recommendation as before; costs were recalculated\./, 'Same pick as before. I updated the costs.'],
  [/exceeds the (?:specified|stated) budget/gi, 'costs more than your budget'],
];

/** A chat reply (canned or AI): plain words, contractions, no codes. */
function plainChat(text) {
  if (text == null) return text;
  const t = CHAT_PHRASES.reduce((x, [re, to]) => x.replace(re, to), prose(text));
  return CONTRACTIONS.reduce((x, [re, to]) => x.replace(re, to), t);
}

module.exports = { WRITING_RULE, plainChat, priceNote, plainHtml, CATEGORY_BLURB, prose, requirementText, requirementsSentence, labelFor, PRICE_LABEL, PRICE_HELP, SO_FAR_HELP, priceLabel, WATERFRONT_LABEL, waterfrontLabel, CONFIDENCE_LABEL, confidenceLabel, STATUS_WORDS, plain };
