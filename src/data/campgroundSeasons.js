/**
 * Phase 1A: structured open/closed months for each researched campground, transcribed from the
 * free-text `seasonOfOperation` already recorded (with sources) in favoriteCampgrounds.js. Nothing
 * new is researched here — this only turns existing evidence into months the deal board can check.
 *
 * openMonths:   months the record says the campground is open (1 = January).
 * closedMonths: months the record says (or clearly implies) it is closed.
 * A month in neither list is UNKNOWN. Where sources conflict, only the months every source agrees
 * on are listed, so a conflict never produces a false "open". Campgrounds whose record has no
 * season information are simply absent (every month UNKNOWN).
 */

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function range(from, to) {
  return ALL_MONTHS.filter((m) => (from <= to ? m >= from && m <= to : m >= from || m <= to));
}

function openBetween(from, to) {
  const openMonths = range(from, to);
  return { openMonths, closedMonths: ALL_MONTHS.filter((m) => !openMonths.includes(m)) };
}

const CAMPGROUND_SEASONS = Object.freeze({
  // "April–October"
  'champions-riverside-resort': openBetween(4, 10),
  // "April–November (third-party, not independently confirmed)"
  'highland-ridge-campground-eau-galle-recreation-area-usace': openBetween(4, 11),
  // "Year-round (12 of 83 sites open in winter)"
  'jay-cooke-state-park': { openMonths: ALL_MONTHS, closedMonths: [] },
  // "Riverway: mid-April–mid-October; Savanna: year-round"
  'william-o-brien-state-park': { openMonths: ALL_MONTHS, closedMonths: [] },
  // "April–October"
  'baker-campground-three-rivers-park-district-baker-park-reserve': openBetween(4, 10),
  // "water service suspended in colder weather" (exact dates unconfirmed) — closed in the
  // obviously-cold months only; other months stay UNKNOWN. Both Shell Lake tiers share the season.
  'shell-lake-municipal-campground-lakefront-sites-1-12': { openMonths: [], closedMonths: range(11, 3) },
  'shell-lake-municipal-campground-center-row-sites-13-47': { openMonths: [], closedMonths: range(11, 3) },
  // "May 1 - September 30"
  'country-campground-detroit-lakes-mn': openBetween(5, 9),
  // "Early spring - October" — "early spring" could mean March or April.
  'pettibone-resort-west-channel-bay-waterfront-sites': { openMonths: range(5, 10), closedMonths: range(11, 2) },
  // "April 24 - October 17, 2026"
  'lake-elmo-park-reserve-campground-washington-county-parks': openBetween(4, 10),
  // "Roughly spring-mid-October"
  'cross-lake-recreation-area-u-s-army-corps-of-engineers': { openMonths: range(5, 10), closedMonths: range(11, 3) },
  // "Reservations accepted April 1 - October 31"
  'elk-rock-state-park-lake-red-rock-ia-equestrian-sites': openBetween(4, 10),
  // "2026 season: May 8 - September 27"
  'rice-creek-chain-of-lakes-regional-park-campground-anoka-county-parks': openBetween(5, 9),
  // "May 8 - October 10, 2026"
  'baylor-regional-park-campground-carver-county-parks': openBetween(5, 10),
  // Conflicting: "April 24 - October 17" vs "early May to mid-October" — keep the overlap.
  'st-croix-bluffs-regional-park-campground-washington-county-parks': { openMonths: range(5, 10), closedMonths: range(11, 3) },
  // "Early May - late September"
  'floodwood-municipal-campground-city-of-floodwood-mn': openBetween(5, 9),
  // "Reservations accepted March - November"
  'lake-ahquabi-state-park-campground-iowa-dnr': openBetween(3, 11),
  // Conflicting: mid-April–early September vs April 1–October 31 — keep what both agree on.
  'lakeshore-rv-park-ortonville-mn-on-big-stone-lake': { openMonths: range(5, 8), closedMonths: range(11, 3) },
  // 'lake-darling-state-park-campground-iowa-dnr': sources conflict (Apr–Oct vs year-round) — left
  // UNKNOWN on purpose.
});

module.exports = { CAMPGROUND_SEASONS, ALL_MONTHS };
