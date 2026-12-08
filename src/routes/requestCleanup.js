/**
 * Small, careful clean-up of what a person types, before the advisor reads it (2026-12-06).
 * Real people type "colarado" and "feb 2026" (a year that has passed). This fixes those two things only.
 * It never touches the travel engine; it only changes the words handed to it, and says what it changed.
 */

// Places the advisor already understands (single words only). A typo of one of these is corrected.
const KNOWN_PLACES = [
  'colorado', 'florida', 'hawaii', 'mexico', 'cancun', 'bahamas', 'caribbean', 'jamaica', 'aruba', 'cozumel',
  'arizona', 'nevada', 'minnesota', 'wisconsin', 'niagara', 'california', 'sedona', 'phoenix', 'tucson', 'scottsdale',
  'nassau', 'miami', 'tulum', 'vallarta',
];
// Real words close to a place name that must be left alone.
const LEAVE_ALONE = new Set(['mexican', 'jamaican', 'floridian', 'hawaiian', 'arizonan', 'nevadan', 'colorful', 'miami']);

function distance(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

function closestPlace(word) {
  const w = word.toLowerCase().replace(/ú/g, 'u');
  if (w.length < 6 || LEAVE_ALONE.has(w) || KNOWN_PLACES.includes(w)) return null;
  const allowed = w.length >= 8 ? 2 : 1;
  let best = null;
  for (const place of KNOWN_PLACES) {
    const d = distance(w, place);
    if (d <= allowed && (!best || d < best.d)) best = { place, d };
  }
  return best ? best.place : null;
}

const { redactPersonal, PRIVACY_NOTE } = require('../advisor/privacyRedact');

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// "March 2025", "March 10, 2025", "March 10 to 15, 2025" (beta test 2026-12-07, T42: a day range
// between the month and the year hid the past year, and the trip quietly moved to 2027).
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
const MONTH_RE = new RegExp(String.raw`\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:\s*${DAY}(?:\s*(?:-|–|to|through|until)\s*${DAY})?)?,?\s+(20\d\d)\b`, 'gi');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Returns { text, notes, pastDate }: typos fixed (with notes); a past month/year is reported in pastDate, never applied. */
function cleanRequest(input, now = new Date()) {
  const notes = [];
  // 0. Personal numbers (phone, passport, ID, card) are removed before anything is read or saved
  // (beta test 2026-12-07, T50).
  const redacted = redactPersonal(String(input || ''));
  let text = redacted.text;
  if (redacted.removed.length) notes.push(PRIVACY_NOTE);
  // 1. Typos of places the advisor knows ("colarado" -> "colorado").
  text = text.replace(/[A-Za-zú]{6,}/g, (word) => {
    const fix = closestPlace(word);
    if (!fix) return word;
    notes.push(`I read "${word}" as ${cap(fix)}.`);
    return word[0] === word[0].toUpperCase() ? cap(fix) : fix;
  });
  // 2. A month and year that have already passed ("feb 2026" in December 2026). Never changed silently:
  // the caller must ask the person "Did you mean ... 2027?" and plan only after they confirm.
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth();
  let pastDate = null;
  const fixedText = text.replace(MONTH_RE, (all, mon, yr) => {
    const idx = MONTHS.findIndex((m) => m.startsWith(mon.toLowerCase().slice(0, 3)));
    const year = Number(yr);
    if (idx < 0 || year > thisYear || (year === thisYear && idx >= thisMonth)) return all;
    const fixedYear = idx >= thisMonth ? thisYear : thisYear + 1;
    if (!pastDate) pastDate = { month: cap(MONTHS[idx]), year, fixedYear };
    return all.replace(new RegExp(`${yr}$`), String(fixedYear));
  });
  if (pastDate) pastDate.suggestion = fixedText;
  return { text, notes, pastDate };
}

module.exports = { cleanRequest, closestPlace };
