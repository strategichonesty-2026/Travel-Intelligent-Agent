/**
 * North Shore camping (owner request 2026-12-07, comparison with ChatGPT, Claude, Gemini and
 * Perplexity). The owner's exact query showed Split Rock, Burlington Bay and Grand Marais as the
 * three best matches, while the parks every assistant recommends (Gooseberry Falls, Tettegouche,
 * Temperance River) sat in "Possible alternatives" because no open season was recorded for them.
 * The page also judged a tent trip against the saved RV camping style, showed "Places named:
 * minnesota", and put the unrelated "Waterfront camping near home" list (Shell Lake, WI) below.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-northshore-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const engine = require('../src/intelligence/engine');
const camping = require('../src/views/campingTrip');
const { requestPanel } = require('../src/views/intelligenceViews');
const { NORTH_SHORE_CAMPGROUNDS } = require('../src/data/northShoreCampgrounds');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const REPORTS = require('./fixtures/customerReports/reports-2026-12-06.json');

const GOPU_QUERY = 'I want to go camping in North Shore, Minnesota in July 2027, 3 nights, tent, 2 adults. Leaving from MSP.';
const HOME = { airport: 'MSP', homeZip: '55449' };
const PARKS = ['Gooseberry Falls', 'Tettegouche', 'Temperance River', 'Cascade River', 'Judge C. R. Magney', 'Split Rock Lighthouse'];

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

const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const get = async (url) => { const r = await fetch(`${base}${url}`); return { status: r.status, html: await r.text() }; };
const campingPage = (q) => get(`/?tab=camping&q=${encodeURIComponent(q)}`);
const run = (q) => engine.run(q, { today: TODAY, homeProfile: HOME, fetchImpl: fakeFetch, dataMode: 'MOCKED' });

let gopu = null;
async function gopuPage() {
  if (!gopu) gopu = await campingPage(GOPU_QUERY);
  return gopu;
}

/* ---------------- 1. the parks are stored and shown ---------------- */

test('data: the six North Shore state parks are stored with DNR pages, own booking links and a rate', () => {
  for (const name of PARKS) {
    const c = NORTH_SHORE_CAMPGROUNDS.find((x) => x.resolvedName.includes(name));
    assert.ok(c, `${name} is stored`);
    assert.match(c.officialWebsiteUrl, /^https:\/\/www\.dnr\.state\.mn\.us\/state-parks\/park\.html\?id=spk\d{5}$/, name);
    assert.match(c.officialReservationUrl, /^https:\/\/reservemn\.usedirect\.com\/MinnesotaWeb\/#!park\/\d+/, name);
    assert.ok(c.verification.sources.some((s) => /dnr\.state\.mn\.us/.test(s)), `${name} cites a DNR page`);
    assert.ok(Number.isFinite(c.nightlyRate?.amount), `${name} has the DNR nightly rate`);
    assert.ok(c.seasonOfOperation, `${name} has a season`);
  }
  const rate = (n) => NORTH_SHORE_CAMPGROUNDS.find((x) => x.resolvedName.includes(n)).nightlyRate.amount;
  assert.deepEqual(PARKS.map(rate), [25, 25, 24, 24, 20, 45]);
});

test('data: Shipwreck Creek is the drive-in (all electric) campground; cart-in sites are separate', () => {
  const sr = NORTH_SHORE_CAMPGROUNDS.find((x) => /Shipwreck Creek/.test(x.resolvedName));
  assert.match(sr.siteTypes[0], /46 drive-in sites, all electric/);
  assert.ok(sr.siteTypes.some((s) => /20 cart-in sites about 2,000 feet from parking/.test(s)));
  assert.match(sr.verification.notes, /Shipwreck Creek is the drive-in campground, not cart-in/);
  const goose = NORTH_SHORE_CAMPGROUNDS.find((x) => /Gooseberry/.test(x.resolvedName));
  assert.equal(goose.electricHookup, 'NO', 'Gooseberry Falls has no electric sites (DNR)');
});

test('exact query: Gooseberry Falls, Tettegouche and Temperance River are the top 3, open in July', async () => {
  const out = await run(GOPU_QUERY);
  assert.deepEqual(out.understanding.routing.categories.map((c) => c.id), ['camping']);
  const r = camping.adjustResult(out);
  const best = r.items.filter((i) => i.group === 'best');
  assert.deepEqual(best.slice(0, 3).map((i) => i.name), ['Gooseberry Falls State Park', 'Tettegouche State Park', 'Temperance River State Park']);
  for (const name of PARKS) {
    const it = best.find((i) => i.name.includes(name));
    assert.ok(it, `${name} is a best match`);
    assert.equal(it.matches.open, true, `${name} is open in July`);
    assert.match(it.links[0].url, /reservemn\.usedirect\.com/, `${name} books on ReserveMN`);
  }
  // Same groups and counts as the engine: the view only changes the order.
  assert.equal(best.length, out.results[0].groups.best);
  assert.deepEqual(new Set(r.items.map((i) => i.id)), new Set(out.results[0].items.map((i) => i.id)));
});

test('exact query: the page shows the top 3 parks first, with official booking links', async () => {
  const { status, html } = await gopuPage();
  assert.equal(status, 200);
  const t = text(html);
  const first = t.indexOf('Best matches');
  const idx = (n) => t.indexOf(n, first);
  assert.ok(idx('Gooseberry Falls State Park') < idx('Tettegouche State Park'));
  assert.ok(idx('Tettegouche State Park') < idx('Temperance River State Park'));
  assert.ok(idx('Temperance River State Park') < idx('more best matches'));
  assert.ok(html.includes('href="https://reservemn.usedirect.com/MinnesotaWeb/#!park/118/990"'), 'Gooseberry Falls booking link');
  assert.ok(html.includes('href="https://www.dnr.state.mn.us/state-parks/park.html?id=spk00172"'), 'Gooseberry Falls DNR page');
  assert.match(t, /Every drive-in site here is electric, so a tent pays the electric rate\. The cart-in sites are the tent option\./);
});

/* ---------------- 2. when to book ---------------- */

test('when to book: 120 days before arrival at 8 a.m. Central; July 1, 2027 opens March 3, 2027', () => {
  const iso = (d) => d.toISOString().slice(0, 10);
  assert.equal(iso(camping.opensOn(new Date('2027-07-01T00:00:00Z'))), '2027-03-03');
  assert.equal(iso(camping.opensOn(new Date('2027-07-15T00:00:00Z'))), '2027-03-17');
  assert.equal(iso(camping.opensOn(new Date('2027-07-31T00:00:00Z'))), '2027-04-02');
  const days = camping.arrivals({ dates: { month: 'July', year: 2027, flexible: true } }).map(iso);
  assert.deepEqual(days, ['2027-07-01', '2027-07-15', '2027-07-31']);
  assert.deepEqual(camping.arrivals({ dates: { flexible: false, earliestDeparture: '2027-07-12', month: 'July', year: 2027 } }).map(iso), ['2027-07-12']);
});

test('when to book: the box is on the page with the dates, a verify note and weekday advice', async () => {
  const { html } = await gopuPage();
  const t = text(html);
  assert.ok(html.includes('id="cs-book"'));
  assert.match(t, /120 days before you arrive, at 8:00 a\.m\. Central/);
  assert.match(t, /Arrive Thu, Jul 1 : booking opens Wed, Mar 3, 2027 at 8:00 a\.m\. Central/);
  assert.match(t, /Verify the exact day on the DNR site/);
  assert.match(t, /Weekdays are easier/);
  assert.ok(html.includes('href="https://www.dnr.state.mn.us/reserve-faq/index.html"'));
});

/* ---------------- 3. trip cost table ---------------- */

test('trip cost: campsite, reservation fee and permit are Listed price; gas and food Our estimate; firewood No price yet', async () => {
  const out = await run(GOPU_QUERY);
  const r = camping.adjustResult(out);
  const cost = camping.tripCost(r.items[0], out);
  const row = (id) => cost.rows.find((x) => x.id === id);
  assert.deepEqual([row('site').state, row('site').low], ['verified', 75]);
  assert.deepEqual([row('reservation').state, row('reservation').low], ['verified', 8]);
  assert.deepEqual([row('permit').state, row('permit').low, row('permit').high], ['verified', 28, 35]);
  assert.equal(row('gas').state, 'estimate');
  assert.equal(row('food').state, 'estimate');
  assert.match(row('food').label, /2 people, 4 days/);
  assert.equal(row('firewood').state, 'missing');
  assert.equal(row('firewood').low, null, 'no invented firewood price');
  for (const x of cost.rows) assert.ok(x.help.text.length > 20, `${x.id} has help text`);
  assert.deepEqual(cost.total.missing, ['firewood']);
});

test('trip cost: the table is on the page with labels, help rows and links', async () => {
  const { html } = await gopuPage();
  const box = html.slice(html.indexOf('id="cs-cost"'), html.indexOf('id="cs-tips"'));
  assert.match(text(box), /Trip cost at Gooseberry Falls State Park/);
  for (const label of ['Listed price', 'Our estimate', 'No price yet']) assert.ok(box.includes(`>${label} <span class="bt-i"`), label);
  assert.ok(box.includes('class="bt-help-row"'));
  assert.ok(box.includes('href="https://www.dnr.state.mn.us/state-parks/permit.html"'));
  assert.ok(box.includes('href="https://dnr.state.mn.us/firewood/index.html"'));
  assert.match(text(box), /Firewood not included/);
  assert.match(text(box), /about \$300 to \$450 .*We have not checked that/);
});

/* ---------------- 4. tent: no RV style, no leftovers ---------------- */

test('tent trip: cards and summary do not judge against the saved RV camping style', async () => {
  const { html } = await gopuPage();
  const panel = html.slice(html.indexOf('class="req-panel"'), html.indexOf('id="cs-plan"'));
  const t = text(panel);
  assert.ok(!/0 of the matches and alternatives also meet your saved camping style/.test(t));
  assert.ok(!/Your saved camping style \(Profile\):/.test(t), 'no saved-style line on the cards');
  assert.match(t, /is for RV trips\. We do not use it to judge this tent trip/);
  assert.match(text(html), /Optional: check against my saved camping style/);
});

test('region named: no "Places named: Minnesota" and no "Waterfront camping near home" list', async () => {
  const { html } = await gopuPage();
  const t = text(html);
  assert.ok(!/Places named/i.test(t));
  assert.ok(!/Waterfront camping near home/.test(t));
  assert.ok(!/Shell Lake/.test(t.slice(0, t.indexOf('Not a match'))), 'Shell Lake is not shown above Not a match');
  assert.match(t, /Open the Camping page/);
});

test('tips: three short July tips (bugs, cool nights, offline maps and firewood)', async () => {
  const { html } = await gopuPage();
  const tips = text(html.slice(html.indexOf('id="cs-tips"'), html.indexOf('</div>', html.indexOf('id="cs-tips"'))));
  assert.match(tips, /Tips for July/);
  assert.match(tips, /head net and insect repellent/);
  assert.match(tips, /Cool nights/);
  assert.match(tips, /offline maps/);
  assert.match(tips, /firewood/i);
});

/* ---------------- earlier reports ---------------- */

test('earlier North Shore report (no nights, no tent): parks are best matches, saved style still shown', async () => {
  const out = await run(REPORTS.camping.request);
  const r = camping.adjustResult(out);
  const best = r.items.filter((i) => i.group === 'best').map((i) => i.name);
  for (const name of ['Gooseberry Falls', 'Tettegouche', 'Temperance River']) assert.ok(best.some((b) => b.includes(name)), name);
  assert.match(r.summary, /saved camping style/, 'not a tent trip: the engine summary is unchanged');
  const html = requestPanel(out, { today: TODAY });
  const t = text(html);
  assert.match(t, /When to book/);
  assert.match(t, /Tell me how many nights, and I will add the campsite cost/);
  assert.ok(!/Places named/i.test(t));
});

test('camping without a region keeps the old page (no plan boxes, saved list still there)', async () => {
  const { html } = await campingPage('Camping in Minnesota next July for two adults, tent site near a lake');
  assert.ok(!html.includes('id="cs-plan"'));
  assert.match(text(html), /Waterfront camping near home/);
});

test('earlier reports: warm beach, Colorado, Utah and San Francisco get no camping plan', async () => {
  const ids = (q) => engine.understand(q, { today: TODAY, homeProfile: HOME }).routing.categories.map((c) => c.id);
  for (const q of ['2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500', REPORTS.utah.request, REPORTS.sanFrancisco.request]) {
    assert.ok(!ids(q).includes('camping'), q);
  }
  const colorado = await get(`/?tab=colorado&q=${encodeURIComponent('Two adults from Minneapolis, mountain trip in Colorado in February 2027, 4 nights, flying, hotel, total budget $2,500')}`);
  assert.equal(colorado.status, 200);
  assert.ok(colorado.html.includes('id="co-towns"'), 'Colorado winter towns unchanged');
  assert.ok(!colorado.html.includes('id="cs-plan"'));
});
