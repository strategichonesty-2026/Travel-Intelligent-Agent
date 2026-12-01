const { CAMPGROUND_SEASONS } = require('../data/campgroundSeasons');

/**
 * Phase 1A: is a campground open for the whole trip? Fixes the deal board recommending
 * Minnesota/Wisconsin campgrounds that are closed for the winter.
 */

const SEASON_STATUS = Object.freeze({
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
  UNKNOWN: 'UNKNOWN',
});

// Upper-Midwest cold months: an UNKNOWN season in these months can't be assumed open.
const COLD_MONTHS = [11, 12, 1, 2, 3];

function monthsBetween(startIso, endIso) {
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = (endIso || startIso).split('-').map(Number);
  const months = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(m);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    if (months.length > 12) break;
  }
  return months;
}

/**
 * Returns { status, reason, inColdMonths }.
 * CLOSED if any trip month is a known closed month; OPEN only if every trip month is a known open
 * month; otherwise UNKNOWN.
 */
function campgroundSeasonForTrip(campgroundId, startIso, endIso) {
  const months = monthsBetween(startIso, endIso);
  const inColdMonths = months.some((m) => COLD_MONTHS.includes(m));
  const season = CAMPGROUND_SEASONS[campgroundId];

  if (season && months.some((m) => season.closedMonths.includes(m))) {
    return { status: SEASON_STATUS.CLOSED, reason: 'Campground closed for the season on these dates (per its recorded season of operation).', inColdMonths };
  }
  if (season && months.every((m) => season.openMonths.includes(m))) {
    return { status: SEASON_STATUS.OPEN, reason: null, inColdMonths };
  }
  return {
    status: SEASON_STATUS.UNKNOWN,
    reason: inColdMonths ? 'Campground not confirmed open on these winter dates — check with the campground before booking.' : 'Season of operation not confirmed for these dates.',
    inColdMonths,
  };
}

module.exports = { SEASON_STATUS, COLD_MONTHS, campgroundSeasonForTrip, monthsBetween };
