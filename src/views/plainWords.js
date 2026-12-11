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

const SWAPS = [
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
function plainHtml(html) {
  return String(html).replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*>|[^<]+/g, (part) => (part[0] === '<' ? part : plain(part)));
}

module.exports = { priceNote, plainHtml, CATEGORY_BLURB, prose, requirementText, requirementsSentence, labelFor, PRICE_LABEL, PRICE_HELP, SO_FAR_HELP, priceLabel, WATERFRONT_LABEL, waterfrontLabel, CONFIDENCE_LABEL, confidenceLabel, STATUS_WORDS, plain };
