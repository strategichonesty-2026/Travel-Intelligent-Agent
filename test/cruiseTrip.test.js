/**
 * Cruise results (owner request 2026-12-07, comparison with ChatGPT, Claude, Gemini and Perplexity).
 * The owner's query "Two adults from Minneapolis, Caribbean cruise in March 2027, 7 nights, total
 * budget $4,000" showed three sailings, none in March 2027, with wrong night counts and an old
 * fare, plus "Places named: caribbean" and a "Plan with the Advisor" button that went nowhere.
 *
 * These tests also pin the LASTING rules: month/nights matching, past sailings hidden, old fares
 * not shown as prices, Easter / spring break / holidays computed for any year.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-cruise-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const engine = require('../src/intelligence/engine');
const cruise = require('../src/views/cruiseTrip');
const data = require('../src/data/cruiseSailings');
const { report } = require('../scripts/check-cruise-data');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

const GOPU_QUERY = 'Two adults from Minneapolis, Caribbean cruise in March 2027, 7 nights, total budget $4,000';
const HOME = { airport: 'MSP', homeZip: '55449' };
const d = (s) => new Date(`${s}T12:00:00Z`);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let server;
let base;

before(() => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY; // 2026-12-01
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const get = async (url) => { const r = await fetch(`${base}${url}`); return { status: r.status, html: await r.text() }; };
const cruisePage = (q, extra = '') => get(`/?tab=cruise&q=${encodeURIComponent(q)}${extra}`);
const run = (q) => engine.run(q, { today: TODAY, homeProfile: HOME, fetchImpl: fakeFetch, dataMode: 'MOCKED', categoryOverride: 'cruise' });
const sailingIds = (html) => [...html.matchAll(/data-sailing="([^"]+)"/g)].map((m) => m[1]);

/* ---------------- 1. calendar rules work for any year ---------------- */

test('calendar: Easter is computed by rule for any year', () => {
  const easter = { 2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2030: '2030-04-21', 2035: '2035-03-25', 2038: '2038-04-25' };
  for (const [y, iso] of Object.entries(easter)) assert.equal(cruise.easterSunday(Number(y)).toISOString().slice(0, 10), iso, `Easter ${y}`);
});

test('calendar: Monday holidays, Thanksgiving and spring break season by rule', () => {
  const find = (y, name) => cruise.busyPeriods(y).find((p) => p.name === name);
  const day = (x) => x.toISOString().slice(0, 10);
  assert.equal(day(find(2027, "Presidents' Day weekend").end), '2027-02-15');
  assert.equal(day(find(2028, "Presidents' Day weekend").end), '2028-02-21');
  assert.equal(day(find(2027, 'Memorial Day weekend').end), '2027-05-31');
  assert.equal(day(find(2029, 'Labor Day weekend').end), '2029-09-03');
  assert.equal(day(cruise.nthWeekday(2027, 10, 4, 4)), '2027-11-25'); // Thanksgiving 2027
  const sb = find(2027, 'spring break season');
  assert.equal(day(sb.start), '2027-03-13'); // second Saturday of March
  assert.equal(day(sb.end), '2027-04-04'); // Sunday after Easter (Mar 28)
  const sb2026 = find(2026, 'spring break season');
  assert.equal(day(sb2026.end), '2026-04-12', 'late Easter stretches the season');
});

test('calendar: a sailing is flagged only for busy weeks it actually touches', () => {
  const day0 = (x) => new Date(`${x}T00:00:00Z`);
  const names = (a, b) => cruise.busyFor(day0(a), day0(b)).map((p) => p.kind);
  assert.deepEqual(names('2027-03-06', '2027-03-13'), [], 'home the morning spring break starts: not flagged');
  assert.deepEqual(names('2027-03-14', '2027-03-21'), ['spring-break']);
  assert.deepEqual(names('2027-03-28', '2027-04-04').sort(), ['easter', 'spring-break']);
  assert.ok(names('2031-04-12', '2031-04-19').includes('easter'), 'Easter 2031 is Apr 13');
});

/* ---------------- 2. the data file ---------------- */

test('data: every sailing is complete, sourced and dated', () => {
  assert.ok(data.SAILINGS.length >= 6);
  const ids = new Set();
  for (const s of data.SAILINGS) {
    assert.ok(!ids.has(s.id), `unique id ${s.id}`); ids.add(s.id);
    assert.match(s.depart, /^\d{4}-\d{2}-\d{2}$/, s.id);
    assert.ok(Number.isInteger(s.nights) && s.nights > 0, s.id);
    assert.ok(data.PORTS[s.port], `${s.id} port`);
    assert.ok(data.GRATUITY[s.line], `${s.id} line has a gratuity rate`);
    assert.match(s.sourceUrl, /^https:\/\//, s.id);
    assert.match(s.official, /^https:\/\/www\.(msccruisesusa|royalcaribbean|carnival)\.com\//, `${s.id} official link`);
    assert.match(s.checked, /^\d{4}-\d{2}-\d{2}$/, s.id);
    assert.ok(s.checked <= data.DATA_CHECKED, `${s.id} checked on or before the file date`);
    for (const c of Object.keys(cruise.CABINS)) assert.ok(Number.isFinite(s.fares[c]) && s.fares[c] > 0, `${s.id} ${c} fare`);
    assert.ok(s.stops.length >= 2, s.id);
  }
});

test('data freshness: warns (never fails the build) when the cruise file needs a refresh', (t) => {
  const r = report(new Date());
  if (r.due) t.diagnostic(`WARNING: src/data/cruiseSailings.js was last checked ${data.DATA_CHECKED} (${r.fileAge} days ago). Run npm run data:cruise-check and refresh it (docs/FUTURE_IMPROVEMENTS.md, "Cruise sailings").`);
  if (!r.upcoming.length) t.diagnostic('WARNING: no upcoming cruise sailings are left in src/data/cruiseSailings.js; the Cruise page only shows search links.');
  if (r.stale.length) t.diagnostic(`NOTE: ${r.stale.length} cruise fare(s) older than ${data.FARE_MAX_AGE_DAYS} days are shown as "Fare may have changed": ${r.stale.map((s) => s.id).join(', ')}`);
  // The check itself must work on any date.
  const later = report(d('2027-03-15'));
  assert.ok(later.past.some((s) => s.id === 'msc-seascape-2027-03-07'));
  assert.ok(later.due);
});

/* ---------------- 3. the owner's query ---------------- */

let gopu = null;
async function gopuPage() {
  if (!gopu) gopu = await cruisePage(GOPU_QUERY);
  return gopu;
}

test('owner query: only March 2027 7-night Caribbean sailings, none of the old wrong ones', async () => {
  const { status, html } = await gopuPage();
  assert.equal(status, 200);
  const t = text(html);
  assert.match(t, /7-night Caribbean cruises in March 2027/);
  const ids = sailingIds(html);
  assert.ok(ids.length >= 6, `at least 6 sailings shown, got ${ids.length}`);
  for (const id of ids) {
    const s = data.SAILINGS.find((x) => x.id === id);
    assert.ok(s.depart.startsWith('2027-03'), `${id} sails in March 2027`);
    assert.equal(s.nights, 7, `${id} is 7 nights`);
  }
  for (const old of ['MSC Seaside', 'Independence of the Seas', 'Carnival Breeze', 'at least $3,214', '3-night', '5-night', 'June 2026']) assert.ok(!t.includes(old), `"${old}" is gone`);
  assert.ok(!/Places named/.test(t), 'no "Places named: Caribbean" leftover');
});

test('owner query: budget table per sailing, labels, help and "fits your budget if"', async () => {
  const { html } = await gopuPage();
  const t = text(html);
  const first = html.slice(html.indexOf('data-sailing='), html.indexOf('data-sailing=', html.indexOf('data-sailing=') + 20));
  for (const row of ['fare', 'taxes', 'flights', 'transfer', 'hotel', 'gratuities', 'extras', 'total']) assert.match(first, new RegExp(`data-row="${row}"`), `row ${row}`);
  assert.match(first, /data-row="fare" data-state="advertised"/);
  assert.match(first, /data-row="taxes" data-state="missing"/);
  assert.match(first, /data-row="flights" data-state="estimate"/);
  assert.match(first, /Flights MSP to/);
  assert.match(first, /google\.com\/travel\/flights/);
  assert.match(first, /class="bt-help-row"/);
  assert.match(t, /Fits your \$4,000 budget if taxes and port fees stay under \$\d/);
  assert.match(t, /Listed price · checked/);
  assert.match(t, /Fare source/);
});

test('owner query: traps and timing tips, with Easter and spring break worked out', async () => {
  const t = text((await gopuPage()).html);
  assert.match(t, /Traps and timing tips/);
  assert.match(t, /Drink packages are the biggest budget trap/);
  assert.match(t, /Wi-Fi is extra/);
  assert.match(t, /Fly in the day before/);
  assert.match(t, /Easter Sunday is Mar 28, 2027/);
  assert.match(t, /Spring break season \(about Mar 13 to Apr 4, 2027\)/);
  assert.match(t, /Fly in Sat, Mar \d+, 2027/);
  assert.match(t, /Final payment is usually due 75 to 90 days before sailing/);
});

test('one question at a time: cabin first, then the port', async () => {
  const first = text((await gopuPage()).html);
  assert.match(first, /One question: Which kind of cabin would you like\?/);
  assert.ok(!/Which port would you like/.test(first), 'port is not asked at the same time');

  const balcony = await cruisePage(GOPU_QUERY, '&cabin=balcony');
  const bt = text(balcony.html);
  assert.ok(!/Which kind of cabin/.test(bt));
  assert.match(bt, /Cabin: Balcony/);
  assert.match(bt, /Next question: Which port would you like to leave from\?/);
  assert.match(bt, /Cruise fare, balcony cabin \(\$\d[\d,]* x 2\)/);

  const galveston = await cruisePage(GOPU_QUERY, '&cabin=balcony&port=galveston');
  const ids = sailingIds(galveston.html);
  assert.ok(ids.length >= 1);
  assert.ok(ids.every((id) => data.SAILINGS.find((s) => s.id === id).port === 'galveston'));
  assert.match(text(galveston.html), /Port: Galveston/);
});

test('the bottom of the Cruise page goes back to the sailings, not to a generic sentence', async () => {
  const { html } = await gopuPage();
  assert.ok(!html.includes('Plan%20a%20cruise%20trip%20for%20two%20adults'));
  assert.match(html, /href="#cr-trip"[^>]*>[\s\S]*?See my matching sailings/);
  assert.ok(!/Researched by the Advisor/.test(text(html)), 'the older list (other months) is not repeated below');
  assert.match(html, /\.req-actions \.submit-btn \{ background: #b05535/, 'Save to My trips is a real button, not grey');
  const plain = await get('/?tab=cruise');
  assert.match(plain.html, /Plan with the Advisor/, 'the Cruise page without a request keeps its button');
});

/* ---------------- 4. lasting rules ---------------- */

test('freshness: a fare older than the limit is not shown as a price and leaves the total', async () => {
  const r = await run(GOPU_QUERY);
  const s = data.SAILINGS.find((x) => x.id === 'msc-seascape-2027-03-21');
  const fresh = cruise.sailingBudget(s, r, { today: d(s.checked) });
  assert.equal(fresh.rows.find((x) => x.id === 'fare').state, 'advertised');
  const later = new Date(d(s.checked).getTime() + (data.FARE_MAX_AGE_DAYS + 1) * 86400000);
  const old = cruise.sailingBudget(s, r, { today: later });
  const fare = old.rows.find((x) => x.id === 'fare');
  assert.equal(fare.state, 'missing');
  assert.ok(fare.stale);
  assert.ok(old.total.missing.includes('fare'));
  assert.equal(old.total.low, fresh.total.low - s.fares.inside * 2);
  const html = cruise.cruiseTripHtml(r, { today: later }, esc);
  const card = html.slice(html.indexOf('data-sailing="msc-seascape-2027-03-21"'));
  assert.match(card, /data-fresh="no"/);
  assert.match(card.slice(0, 3000), /Fare may have changed: check (the )?live price/);
  assert.ok(!card.slice(0, 3000).includes('$446 x 2'), 'the old fare is not shown as a price');
});

test('past sailings are hidden automatically', async () => {
  const r = await run(GOPU_QUERY);
  const html = cruise.cruiseTripHtml(r, { today: d('2027-03-15') }, esc);
  const ids = sailingIds(html);
  assert.ok(ids.length > 0);
  assert.ok(ids.every((id) => data.SAILINGS.find((s) => s.id === id).depart > '2027-03-15'));
  const none = cruise.cruiseTripHtml(r, { today: d('2027-04-01') }, esc);
  assert.equal(sailingIds(none).length, 0);
  assert.match(text(none), /I found no 7-night Caribbean sailings in March 2027/);
});

test('no match: says so plainly and shows official search links, never other months or lengths', async () => {
  for (const q of ['Two adults from Minneapolis, Caribbean cruise in June 2027, 7 nights, total budget $4,000', 'Two adults from Minneapolis, Caribbean cruise in March 2027, 5 nights, total budget $3,000']) {
    const { html } = await cruisePage(q);
    const t = text(html);
    assert.equal(sailingIds(html).length, 0, q);
    assert.match(t, /I found no \d-night Caribbean sailings in (June|March) 2027/, q);
    assert.match(t, /I won't show other months or other lengths instead/, q);
    assert.match(html, /carnival\.com\/cruise-search/);
    assert.match(html, /royalcaribbean\.com\/cruises/);
  }
  const five = text((await cruisePage('Two adults from Minneapolis, Caribbean cruise in March 2027, 5 nights, total budget $3,000')).html);
  assert.match(five, /none are 5 nights/);
  const alaska = text((await cruisePage('Two adults from Minneapolis, Alaska cruise in June 2027, 7 nights')).html);
  assert.match(alaska, /We have not checked any Alaska departure dates yet/);
});

test('the logic needs no change for a later year: new data rows just work', async () => {
  const r = await run('Two adults from Minneapolis, Caribbean cruise in April 2031, 7 nights, total budget $5,000');
  const w = cruise.wantedFrom(r);
  const future = [
    { ...data.SAILINGS[0], id: 'test-2031-04-12', depart: '2031-04-12', checked: '2031-01-10' },
    { ...data.SAILINGS[0], id: 'test-2031-04-20-5n', depart: '2031-04-20', nights: 5, checked: '2031-01-10' },
    { ...data.SAILINGS[0], id: 'test-2031-05-03', depart: '2031-05-03', checked: '2031-01-10' },
  ];
  const m = cruise.matchSailings(w, d('2031-01-15'), future);
  assert.deepEqual(m.matches.map((s) => s.id), ['test-2031-04-12']);
  assert.equal(m.sameMonthOtherLength, 1);
  assert.ok(cruise.busyFor(new Date('2031-04-12T00:00:00Z'), new Date('2031-04-19T00:00:00Z')).some((p) => p.kind === 'easter'));
});

/* ---------------- 5. other pages are unchanged ---------------- */

test('regression: warm beach, Colorado, North Shore camping, Utah and San Francisco get no cruise section', async () => {
  const pages = [
    ['/?tab=mexico&q=', '2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500'],
    ['/?tab=colorado&q=', 'Two adults from Minneapolis, mountain trip in Colorado in February 2027, 4 nights, flying, hotel, total budget $2,500'],
    ['/?tab=camping&q=', 'I want to go camping in North Shore, Minnesota in July 2027, 3 nights, tent, 2 adults. Leaving from MSP.'],
  ];
  for (const [p, q] of pages) {
    const { status, html } = await get(`${p}${encodeURIComponent(q)}`);
    assert.equal(status, 200, q);
    assert.ok(!html.includes('id="cr-trip"'), `no cruise section for: ${q}`);
  }
  for (const q of ['2 adults from Minneapolis, Utah national parks in May 2027, 6 nights, $3,000', 'road trip for 2 person to san francisco, ca in mar 2027']) {
    const u = engine.understand(q, { today: TODAY, homeProfile: HOME });
    assert.ok(!(u.routing.categories || []).some((c) => c.id === 'cruise'), `${q} is not sent to the Cruise page`);
  }
});

test('plain-English fix 3 (2026-12-08): 3 cruises first, the rest under "Show N more cruises", short busy-week lines', async () => {
  const { html } = await gopuPage();
  const open = html.slice(html.indexOf('class="grid cr-grid"'), html.indexOf('class="simple-more cr-more"'));
  assert.equal((open.match(/data-sailing="/g) || []).length, 3, '3 sailings shown first');
  const all = sailingIds(html).length;
  assert.match(html, new RegExp(`<summary>Show ${all - 3} more cruises</summary>`));
  const t = text(html);
  assert.match(t, new RegExp(`I found ${all} cruises that match your month and 7 nights\\. Here are the 3 with the lowest cost\\.`));
  assert.match(t, /Busy week: spring break\. Ships are fuller and fares are often higher\./);
  assert.ok(!/Only sailings that match are shown/.test(t), 'old long intro gone');
  // The full spring-break and Easter explanation is said once, in the tips.
  assert.equal((t.match(/Spring break season \(about/g) || []).length, 1);
  assert.match(t, /Bring a passport\./);
});
