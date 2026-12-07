#!/usr/bin/env node
/**
 * Cruise data check (npm run data:cruise-check). Lists what in src/data/cruiseSailings.js needs a
 * refresh: sailings already past, fares older than FARE_MAX_AGE_DAYS (the site shows them as
 * "Fare may have changed"), and whether the whole file is due (REFRESH_EVERY_DAYS).
 * It only reads the file; it changes nothing. Exit code 0 always, so it never blocks a deploy.
 *
 *   node scripts/check-cruise-data.js            today
 *   node scripts/check-cruise-data.js 2027-02-01 as if it were that date
 */
const data = require('../src/data/cruiseSailings');
const { ageDays } = require('../src/views/cruiseTrip');

function report(today = new Date()) {
  const t = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const past = data.SAILINGS.filter((s) => new Date(`${s.depart}T00:00:00Z`) <= t);
  const upcoming = data.SAILINGS.filter((s) => !past.includes(s));
  const stale = upcoming.filter((s) => ageDays(s.checked, t) > data.FARE_MAX_AGE_DAYS);
  const fileAge = ageDays(data.DATA_CHECKED, t);
  const months = [...new Set(upcoming.map((s) => s.depart.slice(0, 7)))].sort();
  return { today: t.toISOString().slice(0, 10), fileAge, due: fileAge > data.REFRESH_EVERY_DAYS, past, upcoming, stale, months };
}

if (require.main === module) {
  const arg = process.argv[2];
  const r = report(arg ? new Date(`${arg}T12:00:00Z`) : new Date());
  console.log(`Cruise data check for ${r.today}`);
  console.log(`  File last checked ${data.DATA_CHECKED} (${r.fileAge} days ago). ${r.due ? `DUE: refresh it (every ${data.REFRESH_EVERY_DAYS} days).` : 'OK.'}`);
  console.log(`  Upcoming sailings: ${r.upcoming.length}${r.months.length ? ` (months: ${r.months.join(', ')})` : ''}. ${r.upcoming.length ? '' : 'NONE LEFT: the Cruise page will only show search links.'}`);
  if (r.past.length) console.log(`  Past sailings (hidden on the site, remove them): ${r.past.map((s) => s.id).join(', ')}`);
  if (r.stale.length) {
    console.log(`  Fares older than ${data.FARE_MAX_AGE_DAYS} days (shown as "Fare may have changed"); re-check these pages:`);
    for (const s of r.stale) console.log(`    ${s.id} (checked ${s.checked}): ${s.sourceUrl}`);
  }
  if (!r.due && !r.stale.length && !r.past.length && r.upcoming.length) console.log('  Nothing to do.');
}

module.exports = { report };
