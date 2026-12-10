/**
 * Honest "drive from" wording (2026-12-10, found in a live walkthrough).
 *
 * The researched campgrounds carry drive times worked out once, from Minneapolis (ZIP 55449).
 * The engine then wrote "from your home (55449)", which is wrong for a customer whose home is
 * somewhere else: it says "home" about a place that is not their home. Routing from any ZIP needs a
 * paid service, so instead of guessing we say where the number really comes from.
 *
 * Display only: it changes words in the finished page, never a number, price or ranking.
 */

const SITE_ZIP = '55449';
const BASE = 'Minneapolis (55449)';

/** True when the customer's home ZIP is not the one the drive times were worked out from. */
function needsNote(run) {
  const zip = String(run?.understanding?.profile?.driveFrom?.zip || '');
  return /^\d{5}$/.test(zip) && zip !== SITE_ZIP;
}

/** Replaces "from home" style phrases in finished HTML or text. Safe to call on any string. */
function localizeText(html) {
  return String(html)
    .replace(/drive from your home \(55449\)/g, `drive from ${BASE}, not from your home`)
    .replace(/Gas from home and back/g, 'Gas from Minneapolis and back')
    .replace(/round trip from home \(55449\)/g, `round trip from ${BASE}`)
    .replace(/(hours(?:'|&#39;|&#x27;) drive) from home\b/g, `$1 from ${BASE}`);
}

module.exports = { needsNote, localizeText, SITE_ZIP };
