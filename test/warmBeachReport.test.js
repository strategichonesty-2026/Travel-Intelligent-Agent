/**
 * Warm-beach report and "Your travel profile" (owner request 2026-12-07).
 *
 * The owner ran "2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort,
 * $3,500" here and in other AI assistants. Our report said "Good news: within budget" although the
 * main prices were estimates, showed two resorts in the same place, no simple budget table, and
 * photos that were not beaches. These tests pin the fixes, and re-run the owner's earlier reports
 * (Utah, North Shore camping, Colorado mountain, San Francisco) through the same homepage.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-beach-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const dataRights = require('../src/advisor/dataRights');
const travelProfile = require('../src/experience/travelProfile');
const clarity = require('../src/views/reportClarity');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const REPORTS = require('./fixtures/customerReports/reports-2026-12-06.json');

const GOPU_QUERY = '2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500';

let server;
let base;

before(() => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

function client() {
  const jar = {};
  return {
    async req(method, url, { form } = {}) {
      const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) { body = new URLSearchParams(form).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
      if (method !== 'GET') headers.Origin = base;
      const res = await fetch(`${base}${url}`, { method, headers, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (pair.slice(i + 1)) jar[pair.slice(0, i)] = pair.slice(i + 1); else delete jar[pair.slice(0, i)];
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    },
  };
}

const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const firstScreen = (html) => html.slice(html.indexOf('id="first-screen"'), html.indexOf('full-report'));
const money = (s) => Number(String(s).replace(/[^0-9.]/g, ''));

/** Plans one request from the homepage; returns { status, location, page, trip }. */
async function planFromHome(c, request) {
  const r = await c.req('POST', '/plan', { form: { request } });
  if (r.status !== 303 || !r.location.startsWith('/advisor/trips/')) return { ...r, page: r.text, trip: null };
  const page = (await c.req('GET', r.location)).text;
  const id = r.location.split('/').pop().split('?')[0];
  return { ...r, page, trip: store.read((d) => d.trips[id]) };
}

let gopu = null;
async function gopuReport() {
  if (!gopu) gopu = await planFromHome(client(), GOPU_QUERY);
  return gopu;
}

/* ---------------- the exact warm-beach query ---------------- */

test('warm beach: the exact query makes a report with the facts kept (2 adults, MSP, Jan 2027, 5 nights, $3,500)', async () => {
  const { status, trip } = await gopuReport();
  assert.equal(status, 303);
  const p = trip.profile;
  assert.equal(p.travelers.adults, 2);
  assert.equal(p.origin.airport, 'MSP');
  assert.equal(p.dates.month, 'January');
  assert.equal(p.dates.year, 2027);
  assert.equal(p.dates.nights, 5);
  assert.equal(p.budget.amount, 3500);
});

test('warm beach: no "Good news ... within budget" while the main prices are only estimates', async () => {
  const { page, trip } = await gopuReport();
  const fs1 = text(firstScreen(page));
  assert.ok(!/Good news/i.test(fs1), fs1.slice(0, 400));
  assert.match(fs1, /Hotel Riu Cancún fits your \$3,500 budget if the hotel costs under \$[\d,]+ for 5 nights \(about \$[\d,]+ a night\)\./);
  assert.match(fs1, /These prices are our estimates, not confirmed prices/);
  // The full report's summary line says the same, not "Good news".
  assert.ok(!/<p class="budget-summary[^>]*><strong>Good news/.test(page));
  // The number is honest: hotel limit plus the other costs, with the 8% contingency, stays within $3,500.
  const riu = trip.report.options.find((o) => o.id === 'riu-cancun-ai');
  const lim = clarity.hotelLimit(riu, 3500);
  const others = riu.cost.lines.filter((l) => !l.optional && l.key !== 'accommodation' && l.key !== 'contingency').reduce((s, l) => s + (l.total || 0), 0);
  assert.ok((others + lim.amount) * 1.08 <= 3500 + 1, `limit ${lim.amount}`);
  assert.ok((others + lim.amount + 2) * 1.08 > 3500, 'limit is the highest that still fits');
});

test('warm beach: "Good news" stays when every main price is a live, verified price', () => {
  const line = (key, status, total) => ({ key, status, total, mandatory: true, group: 'x' });
  const option = { id: 'x', shortName: 'X', type: 'beach_hotel', cost: { lines: [line('flights', 'VERIFIED_LIVE', 800), line('accommodation', 'VERIFIED_LIVE', 1200)], missing: [], total: 2000, budgetFit: { state: 'within' } } };
  assert.equal(clarity.plainBudgetLine({ choices: { budget: 3500 }, options: [option] }, 'Good news: we found a vacation within your $3,500 budget.'), null);
  option.cost.lines[1].status = 'ADVERTISED';
  assert.match(clarity.plainBudgetLine({ choices: { budget: 3500 }, options: [option] }, 'Good news: we found a vacation within your $3,500 budget.'), /^X fits your \$3,500 budget if the hotel costs under/);
});

test('warm beach: the short report shows different places, not two resorts in the same town', async () => {
  const { page } = await gopuReport();
  const cards = [...firstScreen(page).matchAll(/<article class="simple-option[^"]*" id="simple-([^"]+)"/g)].map((m) => m[1]);
  assert.ok(cards.length >= 2 && cards.length <= 3, cards.join(', '));
  assert.ok(cards.includes('riu-cancun-ai'), 'Cancún');
  assert.ok(cards.includes('miami-beach-flight-hotel'), 'Miami Beach');
  assert.ok(!(cards.includes('riu-cancun-ai') && cards.includes('riu-palace-las-americas-ai')), 'not two Cancún resorts');
  // The second Cancún resort is still in the full report (ranking unchanged).
  assert.match(page, /id="card-riu-palace-las-americas-ai"/);
});

test('warm beach: more warm beaches to compare are link-only, with no invented prices', async () => {
  const { page } = await gopuReport();
  const start = page.indexOf('class="other-beaches"');
  assert.ok(start > 0, 'section shown');
  const section = page.slice(start, page.indexOf('</section>', start));
  for (const place of ['Punta Cana', 'Montego Bay, Jamaica', 'Puerto Vallarta']) assert.ok(section.includes(place), place);
  assert.ok(!/\$\d/.test(text(section)), 'no prices in the link-only section');
  assert.match(text(section), /We have not researched these yet, so we show no prices/);
  const links = [...section.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.length, 6);
  for (const l of links) assert.match(l, /^https:\/\/www\.google\.com\/travel\/(flights|hotels)/);
  assert.ok(links.some((l) => /from%20MSP%20to%20PUJ/.test(l)), 'flight search starts from the home airport');
  assert.ok(!/<img/.test(section), 'no photo rather than a wrong one');
});

test('warm beach: other trips do not get the warm-beach list or the one-per-place rule', async () => {
  const { page } = await planFromHome(client(), 'We are two adults from Minneapolis and want an all-inclusive resort in Cancun in January 2027 for 5 nights, budget $4,000.');
  assert.ok(!page.includes('class="other-beaches"'), 'a named place gets no extra places');
  assert.ok(clarity.otherBeachPlaces({ profile: { preferences: { activities: [], destinations: [] }, rawRequest: 'a cruise in February' } }).length === 0);
});

test('warm beach: every option has a budget table near the top with flights, hotel, food & extras and total, each labeled', async () => {
  const { page, trip } = await gopuReport();
  const fsHtml = firstScreen(page);
  const cards = fsHtml.split('<article class="simple-option').slice(1);
  for (const card of cards) {
    const table = card.match(/<div class="budget-table"[\s\S]*?<\/table>/);
    assert.ok(table, 'table present');
    assert.ok(card.indexOf('budget-table') < card.indexOf('View price details'), 'above the details');
    const rows = [...table[0].matchAll(/<tr data-row="([a-z]+)" data-state="([a-z]+)"/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(rows.map((r) => r[0]), ['flights', 'hotel', 'extras']);
    assert.match(table[0], /data-row="total" data-state="(verified|estimate|missing)"/);
    for (const [, state] of rows) assert.ok(['verified', 'estimate', 'missing'].includes(state));
    assert.ok(!/data-state="verified"/.test(table[0]), 'nothing is called verified without a live price');
  }
  // Miami Beach: the hotel price is missing, so the row and the total say so, and the card says what hotel price fits.
  const miami = clarity.budgetTable(trip.report.options.find((o) => o.id === 'miami-beach-flight-hotel'));
  assert.equal(miami.rows.find((r) => r.id === 'hotel').state, 'missing');
  assert.equal(miami.rows.find((r) => r.id === 'hotel').amount, null);
  assert.equal(miami.total.state, 'missing');
  assert.match(text(fsHtml), /Fits your \$3,500 budget if the hotel is under \$[\d,]+ for 5 nights/);
  // Riu Cancún: the advertised hotel rate is for other dates, so it is an estimate; the sums match the lines.
  const riuOpt = trip.report.options.find((o) => o.id === 'riu-cancun-ai');
  const riu = clarity.budgetTable(riuOpt);
  assert.equal(riu.rows.find((r) => r.id === 'hotel').state, 'estimate');
  const lineSum = riuOpt.cost.lines.filter((l) => !l.optional).reduce((s, l) => s + (l.total || 0), 0);
  assert.ok(Math.abs(riu.rows.reduce((s, r) => s + (r.amount || 0), 0) - lineSum) < 0.01);
  assert.ok(Math.abs(riu.total.amount - riuOpt.cost.total) < 0.01);
  // The example dates are said plainly.
  assert.match(text(fsHtml), /Example dates: Jan 1, 2027 to Jan 6, 2027\./);
  assert.ok(money(text(fsHtml).match(/Total for everyone (?:at least |about )?(\$[\d,]+)/)[1]) > 0);
});

test('warm beach: beach options show a beach photo, or none rather than a wrong one', async () => {
  const img = (category, altText, match = 'DESTINATION') => ({ id: altText, url: 'https://upload.wikimedia.org/x.jpg', category, altText, label: 'Destination photo', match });
  const resort = (images) => ({ id: 'r', type: 'all_inclusive_resort', images: { images } });
  assert.equal(clarity.cardPhoto(resort([img('destination', 'Cancún Hotel Zone'), img('beach', 'White sand beach')])).altText, 'White sand beach');
  assert.equal(clarity.cardPhoto(resort([img('beach', 'Rocky coast near Punta Nizuc'), img('beach', 'Vintage cars on Ocean Drive')])), null);
  assert.equal(clarity.cardPhoto(resort([img('resort_exterior', 'Riu Palace Las Americas', 'EXACT_SUBJECT')])).altText, 'Riu Palace Las Americas');
  assert.equal(clarity.cardPhoto({ type: 'cruise', images: { images: [img('ship_exterior', 'MSC Seaside', 'EXACT_SUBJECT')] } }).altText, 'MSC Seaside');
  // In the real report every photo on a beach option card comes from a beach photo set.
  const { page, trip } = await gopuReport();
  for (const card of firstScreen(page).split('<article class="simple-option').slice(1)) {
    const id = (card.match(/id="simple-([^"]+)"/) || [])[1];
    const o = trip.report.options.find((x) => x.id === id);
    const shown = (card.match(/data-image-id="([^"]+)"/) || [])[1];
    if (!shown) continue;
    const photo = o.images.images.find((i) => i.id === shown);
    assert.ok(photo.category === 'beach' || photo.match === 'EXACT_SUBJECT', `${id}: ${photo.category}`);
  }
});

/* ---------------- your travel profile ---------------- */

async function signedIn(email) {
  const c = client();
  const r = await c.req('POST', '/advisor/signup', { form: { email, password: 'profile-test-password-1', name: 'Pat' } });
  assert.equal(r.status, 303, r.text.slice(0, 200));
  const userId = store.read((d) => Object.values(d.users).find((u) => u.email === email).id);
  return { c, userId };
}

test('travel profile: optional, checked, at most 3 dream vacations', () => {
  assert.deepEqual(travelProfile.validate({}).profile, { homeAirport: null, homeZip: null, dreams: [] });
  assert.equal(travelProfile.validate({ homeAirport: 'msp' }).profile.homeAirport, 'MSP');
  assert.equal(travelProfile.validate({ homeAirport: 'Minneapolis' }).ok, false);
  assert.equal(travelProfile.validate({ homeZip: '5544' }).ok, false);
  const v = travelProfile.validate({ dreams: ['Cancún beach week', 'Iceland <b>lights</b>', 'Italy', 'Japan'] });
  assert.deepEqual(v.profile.dreams, ['Cancún beach week', 'Iceland blights/b', 'Italy']);
});

test('travel profile: save, edit, show on My trips, and delete', async () => {
  const { c, userId } = await signedIn('profile-a@example.test');
  const page0 = (await c.req('GET', '/advisor/account')).text;
  assert.match(page0, /id="travel-profile"/);
  assert.match(page0, /How we use this:/);
  assert.match(page0, /Optional · not filled in/);
  const bad = await c.req('POST', '/advisor/account/profile', { form: { homeAirport: 'XX1' } });
  assert.match(decodeURIComponent(bad.location), /3-letter airport code/);
  const ok = await c.req('POST', '/advisor/account/profile', { form: { homeAirport: 'den', homeZip: '80202', dream1: 'A beach week in Cancún', dream2: '', dream3: 'Northern Lights' } });
  assert.equal(ok.status, 303);
  assert.deepEqual(travelProfile.get(userId), { homeAirport: 'DEN', homeZip: '80202', dreams: ['A beach week in Cancún', 'Northern Lights'] });
  const page1 = (await c.req('GET', '/advisor/account')).text;
  assert.match(page1, /value="DEN"/);
  assert.match(page1, /From DEN · ZIP 80202 · 2 dream vacations/);
  // Edit: the third dream replaces the first; the airport stays.
  await c.req('POST', '/advisor/account/profile', { form: { homeAirport: 'DEN', homeZip: '80202', dream1: 'Italy' } });
  assert.deepEqual(travelProfile.get(userId).dreams, ['Italy']);
  const del = await c.req('POST', '/advisor/account/profile/delete');
  assert.equal(del.status, 303);
  assert.deepEqual(travelProfile.get(userId), { homeAirport: null, homeZip: null, dreams: [] });
  // Someone else cannot change it: the form needs the same site and a signed-in account.
  const guest = await client().req('POST', '/advisor/account/profile', { form: { homeAirport: 'LAX' } });
  assert.equal(guest.location, '/advisor/signin');
});

test('travel profile: included in "Download my data" and removed with the account', async () => {
  const { c, userId } = await signedIn('profile-b@example.test');
  await c.req('POST', '/advisor/account/profile', { form: { homeAirport: 'MSP', homeZip: '55449', dream1: 'Hawaii' } });
  const exported = JSON.parse((await c.req('GET', '/advisor/account/data')).text);
  assert.equal(exported.account.travelProfile.homeAirport, 'MSP');
  assert.equal(exported.account.travelProfile.homeZip, '55449');
  assert.deepEqual(exported.account.travelProfile.dreams, ['Hawaii']);
  dataRights.deleteAccount(userId);
  assert.equal(store.read((d) => d.users[userId]), undefined);
  assert.deepEqual(travelProfile.get(userId), { homeAirport: null, homeZip: null, dreams: [] });
});

test('travel profile: the home airport fills in "where from", and dream vacations are one-tap ideas', async () => {
  const { c, userId } = await signedIn('profile-c@example.test');
  await c.req('POST', '/advisor/account/profile', { form: { homeAirport: 'DEN', dream1: 'A beach week in Cancún' } });
  const home = (await c.req('GET', '/')).text;
  assert.match(home, /Your dream vacations:/);
  assert.match(home, /data-example="I dream of this: A beach week in Cancún\."/);
  const r = await planFromHome(c, 'Warm beach trip for 2 adults in January 2027, 5 nights, flying, hotel or resort, budget $3,500');
  assert.equal(r.status, 303, text(r.page).slice(0, 300));
  assert.equal(r.trip.profile.origin.airport, 'DEN');
  assert.ok(r.trip.profile.assumptions.some((a) => /DEN/.test(a)), r.trip.profile.assumptions.join(' | '));
  assert.match(r.page, /On your dream list: A beach week in Cancún/);
  // The dream only marks an option; it never changes the ranking.
  const plain = await planFromHome(client(), 'Warm beach trip for 2 adults from Denver in January 2027, 5 nights, flying, hotel or resort, budget $3,500');
  assert.deepEqual(r.trip.report.options.map((o) => o.id), plain.trip.report.options.map((o) => o.id));
  assert.ok(userId);
});

test('travel profile: people without one are not changed (no profile, no dream chips)', async () => {
  const { c } = await signedIn('profile-d@example.test');
  const home = (await c.req('GET', '/')).text;
  assert.ok(!/Your dream vacations:/.test(home));
  assert.match(home, /Add your dream vacations/);
  const guestHome = (await client().req('GET', '/')).text;
  assert.ok(!/Add your dream vacations/.test(guestHome), 'guests are not asked');
});

/* ---------------- the owner's earlier reports, through the same homepage ---------------- */

test('earlier reports: North Shore camping, Colorado mountain, Utah and San Francisco keep their place and get no beach extras', async () => {
  const c = client();
  const camping = await c.req('POST', '/plan', { form: { request: REPORTS.camping.request } });
  assert.equal(camping.status, 200);
  assert.match(camping.text, /id="intake"/);
  assert.ok(!/class="other-beaches"/.test(camping.text));

  const mountain = await c.req('POST', '/plan', { form: { request: REPORTS.mountain.request } });
  assert.equal(mountain.status, 303);
  assert.match(mountain.location, /^\/\?tab=colorado&q=/);

  const utah = await c.req('POST', '/plan', { form: { request: REPORTS.utah.request } });
  assert.equal(utah.status, 200);
  assert.match(utah.text, /id="intake"/);
  const utahState = utah.text.replace(/&quot;|&#34;/g, '"');
  assert.ok(/"unknown":"Utah"/.test(utahState), (utahState.match(/name="state" value="[^>]{0,300}/) || [""])[0]);
  assert.ok(!/id="first-screen"|class="other-beaches"/.test(utah.text), 'Utah is not swapped for a beach report');

  const sf = await c.req('POST', '/plan', { form: { request: REPORTS.sanFrancisco.request } });
  assert.equal(sf.status, 200);
  assert.match(sf.text, /San Francisco, CA/);
  assert.ok(!/class="other-beaches"/.test(sf.text));
});
