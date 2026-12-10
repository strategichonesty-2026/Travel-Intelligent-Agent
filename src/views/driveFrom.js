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

/** "Two Harbors, MN (Lake County)..." or "Near Lutsen / Grand Marais, MN" -> the first town and state. */
function townOf(location) {
  const m = String(location || '').match(/^(?:near\s+)?([^,(/]+?)\s*(?:\/[^,]*)?,\s*([A-Z]{2})\b/i);
  return m ? { city: m[1].trim(), state: m[2].toUpperCase() } : null;
}

/**
 * Drive time for one campground from the customer's own ZIP, when we can work it out from open data:
 * straight-line distance x 1.25 at 55 mph, rounded to a quarter hour. Always an estimate.
 * Returns { hours, fromLabel } or null (then the Minneapolis number and wording stay).
 */
function hoursFrom(run, location) {
  if (!needsNote(run)) return null;
  try {
    const geo = require('../geo/usGeo');
    const zip = String(run.understanding.profile.driveFrom.zip);
    const from = geo.zipInfo(zip);
    const t = townOf(location);
    const to = t && geo.cityInfo(t.city, t.state);
    if (!from || !to) return null;
    const hours = Math.max(0.25, Math.round(((geo.miles(from, to) * 1.25) / 55) * 4) / 4);
    return { hours, fromLabel: `${from.city} (${zip})` };
  } catch { return null; }
}

/** The run with each campground's first "why" line re-worked from the customer's own ZIP. */
function withOwnDriveTimes(run) {
  if (!needsNote(run) || !run.results?.[0]?.items) return run;
  const items = run.results[0].items.map((it) => {
    const h = hoursFrom(run, it.location);
    if (!h || !Array.isArray(it.why) || !/drive from your home/.test(it.why[0] || '')) return it;
    return { ...it, why: [`About ${h.hours} hours' drive from ${h.fromLabel}, estimated in a straight line.`, ...it.why.slice(1)] };
  });
  return { ...run, results: [{ ...run.results[0], items }, ...run.results.slice(1)] };
}

module.exports = { needsNote, localizeText, SITE_ZIP, hoursFrom, withOwnDriveTimes, townOf };
