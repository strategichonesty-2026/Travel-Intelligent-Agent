/**
 * Phase 1A: structured open/closed months for each researched campground, transcribed from the
 * free-text `seasonOfOperation` already recorded (with sources) in favoriteCampgrounds.js. Nothing
 * new is researched here — this only turns existing evidence into months the deal board can check.
 *
 * openMonths:   whole months the record says the CAMPGROUND (not just the park) takes campers.
 * closedMonths: whole months the record says, or clearly implies, it does not.
 * Every other month is UNKNOWN, and UNKNOWN is never treated as open. Rules applied:
 *  - Park access is not campground availability. "Year-round" with only some sites (or only
 *    another loop) open in winter makes winter UNKNOWN for the sites this record describes.
 *  - A partial first/last month (e.g. "April 24 - October 17") is UNKNOWN, not open.
 *  - "Reservations accepted <months>" confirms those months, but does not prove closure outside
 *    them (walk-ins may exist), so other months stay UNKNOWN.
 *  - A third-party-only / unconfirmed season confirms no open months; its stated off-season
 *    is still used to keep the campground from being recommended in deep winter.
 *  - Conflicting sources: only months every source agrees on are open or closed.
 *  - Dated seasons (e.g. "2026 season") are assumed to repeat in later years; that is an
 *    assumption, which is why winter results also say "check before booking".
 * Campgrounds whose record has no season information are absent (every month UNKNOWN).
 */

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function range(from, to) {
  return ALL_MONTHS.filter((m) => (from <= to ? m >= from && m <= to : m >= from || m <= to));
}

function season(openMonths, closedMonths) {
  return Object.freeze({ openMonths: Object.freeze(openMonths), closedMonths: Object.freeze(closedMonths) });
}

const CAMPGROUND_SEASONS = Object.freeze({
  // North Shore records (northShoreCampgrounds.js). State parks re-checked on the Minnesota DNR
  // park pages 2026-12-07.
  // Split Rock: DNR "most of Shipwreck Creek Campground is open seasonally May-October".
  'split-rock-lighthouse-state-park-shipwreck-creek-campground': season(range(5, 10), []),
  // Gooseberry Falls, Tettegouche: camping all year, but only some sites in winter, so winter
  // stays UNKNOWN for the campground as a whole (same rule as Jay Cooke). Showers close in late
  // October at Gooseberry, so only April-October are counted open.
  'gooseberry-falls-state-park': season(range(4, 10), []),
  'tettegouche-state-park': season(range(4, 10), []),
  // Cascade River: camping all year; all but 7 plowed sites close mid-October. May-September open.
  'cascade-river-state-park': season(range(5, 9), []),
  // Judge C. R. Magney: "no winter camping"; 2026 water on by May 22, campground closed Oct 18.
  // June-September open; December-March closed.
  'judge-c-r-magney-state-park': season(range(6, 9), range(12, 3)),
  // Temperance River: seasonal campground, "CLOSED for the season" on the DNR page in December,
  // with summer naturalist programs. Exact dates are not published, so only the core summer
  // months (June-August) are counted open; December is closed.
  'temperance-river-state-park': season(range(6, 8), [12]),
  // "Mid-May to mid-October" (city page): May and October are partial, so only June-September.
  'burlington-bay-campground-city-of-two-harbors': season(range(6, 9), []),
  // "Open year round" (Explore Minnesota).
  'grand-marais-recreation-area-city-campground': season(range(1, 12), []),
  // "April–October" (whole months)
  'champions-riverside-resort': season(range(4, 10), range(11, 3)),
  // "April–November (third-party, not independently confirmed)" — no confirmed open month
  'highland-ridge-campground-eau-galle-recreation-area-usace': season([], range(12, 3)),
  // "Year-round (12 of 83 sites open in winter)" — the park is open all year, but only 12 sites
  // in winter, and which ones isn't recorded: winter (Nov-Mar) stays UNKNOWN for this record.
  'jay-cooke-state-park': season(range(4, 10), []),
  // "Riverway: mid-April–mid-October; Savanna: year-round" — the record's notes describe the
  // Riverway campground; only its whole months are open. Winter (Savanna only) stays UNKNOWN.
  'william-o-brien-state-park': season(range(5, 9), []),
  // "April–October"
  'baker-campground-three-rivers-park-district-baker-park-reserve': season(range(4, 10), range(11, 3)),
  // "water service suspended in colder weather (exact dates unconfirmed)" — no confirmed open
  // month; closed in the obviously cold months. Both Shell Lake tiers share the season.
  'shell-lake-municipal-campground-lakefront-sites-1-12': season([], range(11, 3)),
  'shell-lake-municipal-campground-center-row-sites-13-47': season([], range(11, 3)),
  // "May 1 - September 30"
  'country-campground-detroit-lakes-mn': season(range(5, 9), range(10, 4)),
  // "Early spring - October" — March/April UNKNOWN
  'pettibone-resort-west-channel-bay-waterfront-sites': season(range(5, 10), range(11, 2)),
  // "April 24 - October 17, 2026" — April and October partial
  'lake-elmo-park-reserve-campground-washington-county-parks': season(range(5, 9), range(11, 3)),
  // "Roughly spring-mid-October (water/dump station close after Oct 15)" — approximate
  'cross-lake-recreation-area-u-s-army-corps-of-engineers': season(range(6, 9), range(12, 3)),
  // "Reservations accepted April 1 - October 31"
  'elk-rock-state-park-lake-red-rock-ia-equestrian-sites': season(range(4, 10), []),
  // "2026 season: May 8 - September 27" — May and September partial
  'rice-creek-chain-of-lakes-regional-park-campground-anoka-county-parks': season(range(6, 8), range(10, 4)),
  // "May 8 - October 10, 2026" — May and October partial
  'baylor-regional-park-campground-carver-county-parks': season(range(6, 9), range(11, 4)),
  // Conflicting: "April 24 - October 17" vs "early May to mid-October" — agreed whole months only
  'st-croix-bluffs-regional-park-campground-washington-county-parks': season(range(6, 9), range(11, 3)),
  // "Early May - late September" — May and September partial
  'floodwood-municipal-campground-city-of-floodwood-mn': season(range(6, 8), range(10, 4)),
  // "Reservations accepted March - November"
  'lake-ahquabi-state-park-campground-iowa-dnr': season(range(3, 11), []),
  // Conflicting: mid-April–early September vs April 1–October 31 — agreed months only
  'lakeshore-rv-park-ortonville-mn-on-big-stone-lake': season(range(5, 8), range(11, 3)),
  // 'lake-darling-state-park-campground-iowa-dnr': sources conflict (Apr–Oct vs year-round) — left
  // UNKNOWN on purpose.
});

module.exports = { CAMPGROUND_SEASONS, ALL_MONTHS };
