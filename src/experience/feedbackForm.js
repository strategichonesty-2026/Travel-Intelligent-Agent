/**
 * The beta feedback form (owner request 2026-12-05): overall rating, three things the tester likes,
 * three nice-to-haves, a 1-5 rating for each of 8 features (or "did not try"), and free text.
 * Every part is optional. This module only cleans the answers; accounts.addFeedback stores them.
 */

const FEATURES = [
  { key: 'discover', label: 'Discover: asking for a trip in your own words' },
  { key: 'options', label: 'Trip options and prices' },
  { key: 'photos', label: 'Photos and destination pictures' },
  { key: 'trips', label: 'My Trips (saving and reopening)' },
  { key: 'tasks', label: 'My Tasks checklist' },
  { key: 'companion', label: 'Travel Companion' },
  { key: 'help', label: 'Help chat' },
  { key: 'booking', label: 'Booking links to travel companies' },
];
const FEATURE_KEYS = new Set(FEATURES.map((f) => f.key));
const BOXES = 3;
const BOX_MAX = 200;

function lines(input, name) {
  const raw = [];
  for (let i = 1; i <= BOXES; i += 1) raw.push(input?.[`${name}${i}`]);
  if (Array.isArray(input?.[name])) raw.push(...input[name]);
  return raw.map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, BOX_MAX)).filter(Boolean).slice(0, BOXES);
}

/**
 * Turns form fields (likes1..3, wishes1..3, f_<key> = 1-5 or "na") into stored answers.
 * Feature value 0 means "did not try"; features left blank are not stored.
 */
function clean(input = {}) {
  const features = {};
  for (const key of FEATURE_KEYS) {
    const v = input[`f_${key}`] ?? input.features?.[key];
    if (v === 'na' || v === 0 || v === '0') features[key] = 0;
    else {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= 5) features[key] = n;
    }
  }
  return { likes: lines(input, 'likes'), wishes: lines(input, 'wishes'), features };
}

function isEmpty(answers, { rating, message } = {}) {
  return !answers.likes.length && !answers.wishes.length && !Object.keys(answers.features).length && !String(message || '').trim() && !rating;
}

/** Average rating per feature over every feedback entry (0 = did not try, not counted). */
function featureAverages(feedback = []) {
  return FEATURES.map((f) => {
    const vals = feedback.map((x) => x.features?.[f.key]).filter((n) => Number.isInteger(n));
    const rated = vals.filter((n) => n >= 1);
    return { key: f.key, label: f.label, count: rated.length, notTried: vals.length - rated.length, average: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null };
  });
}

module.exports = { FEATURES, clean, isEmpty, featureAverages, BOXES };
