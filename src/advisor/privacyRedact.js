/**
 * Removes personal numbers from what a customer types, before anything is saved or shown back
 * (beta test 2026-12-07, T50: a phone number and a passport number typed in the trip chat were
 * saved and shown back). The home page already asks people not to type these; this makes sure.
 *
 * Covered: phone numbers, passport numbers, US Social Security numbers and payment card numbers.
 * Each is replaced by a short placeholder such as "[phone number removed]". Budgets ("$1,500"),
 * dates ("Jan 12-17 2027"), years and ZIP codes are left alone.
 */

const PLACEHOLDER = {
  phone: '[phone number removed]',
  passport: '[passport number removed]',
  ssn: '[ID number removed]',
  card: '[card number removed]',
};

const RULES = [
  // Passport, with the word: "passport is X1234567", "passport no. 123456789", "passport #AB123456".
  ['passport', /\bpassports?\s*(?:number|no\.?|num(?:ber)?|#)?\s*(?:is|=|:|-)?\s*#?\s*((?=[A-Z]{0,3}\d)[A-Z0-9]{6,9})\b/gi, (m, id) => m.replace(id, PLACEHOLDER.passport)],
  // Payment card: 13 to 16 digits, optionally in groups of four.
  ['card', /\b(?:\d[ -]?){12,15}\d\b/g, (m) => (m.replace(/\D/g, '').length >= 13 ? PLACEHOLDER.card : m)],
  // US Social Security number.
  ['ssn', /\b\d{3}-\d{2}-\d{4}\b/g, () => PLACEHOLDER.ssn],
  // Phone: 612-555-0100, (612) 555 0100, +1 612.555.0100, +44 20 7946 0958, 6125550100.
  ['phone', /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g, () => PLACEHOLDER.phone],
  ['phone', /(?:\+\d{1,3}[\s.-]?)\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g, () => PLACEHOLDER.phone],
  ['phone', /\b(?:phone|cell|mobile|tel|call me|text me)\b[^0-9]{0,15}(\+?\d[\d\s.-]{8,16}\d)\b/gi, (m, n) => m.replace(n, PLACEHOLDER.phone)],
  ['phone', /\b\d{10}\b/g, () => PLACEHOLDER.phone],
  // A passport-style code on its own (one or two letters and 6 to 8 digits), e.g. "X1234567".
  ['passport', /\b[A-Z]{1,2}\d{6,8}\b/g, () => PLACEHOLDER.passport],
];

/**
 * Returns { text, removed: ['phone', 'passport', ...] }. `removed` lists each kind found once.
 */
function redactPersonal(input) {
  let text = String(input ?? '');
  const removed = new Set();
  for (const [kind, re, replace] of RULES) {
    text = text.replace(re, (...args) => {
      const out = replace(...args);
      if (out !== args[0]) removed.add(kind);
      return out;
    });
  }
  return { text, removed: [...removed] };
}

/** True when the text holds a placeholder from redactPersonal (it was cleaned earlier). */
function hasRemovedPlaceholder(text) {
  return Object.values(PLACEHOLDER).some((p) => String(text || '').includes(p));
}

const PRIVACY_NOTE = 'For your safety I removed a personal number (phone, passport, ID or card) from your message and did not save it. Please never type these here: I do not need them to plan your trip, and you only give them to the airline, hotel or cruise line when you book with them.';

module.exports = { redactPersonal, hasRemovedPlaceholder, PRIVACY_NOTE, PLACEHOLDER };
