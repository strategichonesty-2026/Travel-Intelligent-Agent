/**
 * Colorado winter mountain trip (owner request 2026-12-07, comparison with ChatGPT, Claude, Gemini
 * and Perplexity). The owner's exact query showed one vague "Colorado (Rocky Mountain region)" card,
 * "No price", a season score of 30 ("shoulder"), the same scenic drive on Day 2 and Day 4, a
 * leftover "Places named: colorado" and no budget table. These tests pin the fixes and re-run the
 * owner's earlier reports (warm beach, Utah, North Shore camping, San Francisco).
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-colorado-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const engine = require('../src/intelligence/engine');
const mountain = require('../src/views/mountainTrip');
const { requestPanel } = require('../src/views/intelligenceViews');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const REPORTS = require('./fixtures/customerReports/reports-2026-12-06.json');

const GOPU_QUERY = 'Two adults from Minneapolis, mountain trip in Colorado in February 2027, 4 nights, flying, hotel, total budget $2,500';
const HOME = { airport: 'MSP', homeZip: '55449' };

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

const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const get = async (url) => { const r = await fetch(`${base}${url}`); return { status: r.status, html: await r.text() }; };
const coloradoPage = (q, extra = '') => get(`/?tab=colorado&q=${encodeURIComponent(q)}${extra}`);
const panelOf = (html) => html.slice(html.indexOf('class="req-panel"'), html.indexOf('req-appendix'));
const run = (q) => engine.run(q, { today: TODAY, homeProfile: HOME, fetchImpl: fakeFetch, dataMode: 'MOCKED' });

let gopu = null;
async function gopuPage() {
  if (!gopu) gopu = await coloradoPage(GOPU_QUERY);
  return gopu;
}

/* ---------------- the exact query ---------------- */

test('Colorado: the exact query goes to the Colorado page and keeps every fact', async () => {
  const u = engine.understand(GOPU_QUERY, { today: TODAY });
  assert.deepEqual(u.routing.categories.map((c) => c.id), ['colorado']);
  assert.equal(u.profile.origin.airport, 'MSP');
  assert.equal(u.profile.travelers.adults, 2);
  assert.equal(u.profile.dates.month, 'February');
  assert.equal(u.profile.dates.year, 2027);
  assert.equal(u.profile.dates.nights, 4);
  assert.equal(u.profile.budget.amount, 2500);
  const { status, html } = await gopuPage();
  assert.equal(status, 200);
  const t = text(panelOf(html));
  for (const fact of ['Minneapolis–St. Paul (MSP)', '2 people', 'February 2027', '4 nights', '$2,500 total', 'hotel']) assert.ok(t.includes(fact), fact);
});

test('Colorado: three real mountain towns, Breckenridge as the pricier alternative, with drive times from Denver', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  const towns = [...p.matchAll(/data-town="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(towns, ['estes-park', 'winter-park', 'glenwood-springs', 'breckenridge']);
  const t = text(p);
  assert.match(t, /1\. Estes Park/);
  assert.match(t, /2\. Winter Park/);
  assert.match(t, /3\. Glenwood Springs/);
  assert.match(t, /Pricier alternative: Breckenridge/);
  assert.equal((t.match(/Drive from Denver airport: about/g) || []).length, 4);
  assert.ok(!/Colorado \(Rocky Mountain region\) is the closest match/.test(t), 'no vague region card');
});

test('Colorado: winter things to do only, with official links; no summer-only sights', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  const t = text(p);
  for (const thing of [/Snowshoe/, /Hot Springs Pool/, /Ski or snowboard/, /Sledding/]) assert.match(t, thing);
  assert.ok(!/Trail Ridge Road (scenic )?drive|scenic drives\b/i.test(t.replace(/Trail Ridge Road over the top is closed in winter|Trail Ridge Road is closed/g, '')), 'no Trail Ridge Road outing in winter');
  assert.match(t, /Trail Ridge Road over the top is closed in winter/);
  for (const town of mountain.TOWNS) for (const thing of town.things) assert.match(thing.url, /^https:\/\//, thing.name);
  assert.ok(!/hiking|wildflowers|alpine lakes|summer/i.test(JSON.stringify(mountain.TOWNS.map((x) => x.things))), 'winter-only list');
});

test('Colorado: no "Places named: colorado", no season score of 30 and no "shoulder season"', async () => {
  const { html } = await gopuPage();
  const t = text(html);
  assert.ok(!/Places named/.test(t));
  assert.ok(!/Season score for February/.test(t));
  assert.ok(!/shoulder season/i.test(t), 'winter Colorado is snow season');
  assert.match(t, /February is snow season in the Colorado mountains/);
});

test('Colorado: example midweek dates Feb 8 to 12, 2027, Presidents\' Day warning, and the date question kept', async () => {
  const { html } = await gopuPage();
  const t = text(panelOf(html));
  assert.match(t, /Example dates: Mon, Feb 8 to Fri, Feb 12, 2027 \(4 nights\)/);
  assert.match(t, /midweek is often cheaper/);
  assert.match(t, /Presidents' Day weekend \(Sat, Feb 13 to Mon, Feb 15, 2027\)/);
  assert.match(t, /Which dates in February work for you\?/);
});

test('Colorado: one question, ski or scenery, as buttons in the one-question style', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  assert.equal((p.match(/class="co-q"/g) || []).length, 1);
  assert.match(text(p), /One question: Do you want to ski, or enjoy the snowy scenery\?/);
  const btns = [...p.matchAll(/class="co-q-btn" href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.equal(btns.length, 3);
  assert.ok(btns.every((h) => h.startsWith('/?tab=colorado&q=')));
  assert.deepEqual(btns.map((h) => new URLSearchParams(h.split('?')[1].split('#')[0]).get('style')), ['ski', 'scenery', 'both']);
  assert.equal(new URLSearchParams(btns[0].split('?')[1].split('#')[0]).get('q'), GOPU_QUERY, 'the request is kept');
});

test('Colorado: answering "ski" puts ski towns first and skiing first in the plan; the question is not asked again', async () => {
  const { html } = await coloradoPage(GOPU_QUERY, '&style=ski');
  const p = panelOf(html);
  assert.ok(!p.includes('class="co-q"'));
  assert.match(text(p), /Ski or scenery: Skiing\. Change/);
  const towns = [...p.matchAll(/data-town="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(towns.slice(0, 3), ['winter-park', 'glenwood-springs', 'estes-park']);
  const plan = text(p.slice(p.indexOf('Day-by-day plan for Winter Park')));
  assert.match(plan, /Day 2: Ski or snowboard at Winter Park Resort/);
});

test('Colorado: "scenery" leaves skiing out of the plans; a request that says "ski" is not asked again', async () => {
  const scenery = panelOf((await coloradoPage(GOPU_QUERY, '&style=scenery')).html);
  assert.ok(!/Ski or snowboard|Ski at Sunlight/.test(text(scenery.slice(scenery.indexOf('co-grid')))));
  assert.equal(mountain.styleFrom('Ski trip to Colorado in February for two', ''), 'ski');
  assert.equal(mountain.styleFrom('Colorado in February, hot springs and scenery, no skiing', ''), 'scenery');
  assert.equal(mountain.styleFrom(GOPU_QUERY, ''), null);
  assert.equal(mountain.styleFrom(GOPU_QUERY, 'nonsense'), null);
  const skiPage = panelOf((await coloradoPage('Ski trip to Colorado in February 2027 for two from Minneapolis, 4 nights, budget $2,500')).html);
  assert.ok(!skiPage.includes('class="co-q"'));
});

test('Colorado: each town has a budget table with flights, hotel, rental car, food & extras and total, each labeled with help', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  const tables = p.match(/<div class="budget-table"[\s\S]*?<\/table>/g) || [];
  assert.equal(tables.length, 4);
  for (const tb of tables) {
    const rows = [...tb.matchAll(/<tr[^>]*? data-row="([^"]+)" data-state="([^"]+)"/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(rows.map((r) => r[0]), ['flights', 'hotel', 'car', 'extras', 'total']);
    assert.ok(rows.every(([, s]) => ['estimate', 'missing'].includes(s)), 'nothing is called Verified: no live prices');
    const buttons = [...tb.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(buttons.length, 5);
    for (const id of buttons) assert.ok(tb.includes(`id="${id}" hidden`), `help line ${id}`);
  }
  const estes = text(tables[0]);
  assert.match(estes, /Flights MSP to Denver \(2\) \$376 to \$554/);
  assert.match(estes, /Hotel \(4 nights\) \$640 to \$720/);
  assert.match(estes, /Rental car or shuttle Not priced yet/);
  assert.match(estes, /Food & extras about \$250/);
  assert.match(estes, /Total for everyone \$1,266 to \$1,524 plus the rental car Rental car not included yet/);
  // Free live-price links: Google Flights with the airports and example dates, Google Hotels for the town.
  assert.match(tables[0], /google\.com\/travel\/flights\?q=Flights%20from%20MSP%20to%20DEN%20on%202027-02-08%20returning%202027-02-12/);
  assert.match(tables[0], /google\.com\/travel\/hotels\/Estes%20Park%2C%20Colorado/);
});

test('Colorado: "fits your budget if" wording, worked out from the higher estimates', async () => {
  const { html } = await gopuPage();
  const t = text(panelOf(html));
  assert.match(t, /Fits your \$2,500 budget if the rental car costs under \$976 \(using the higher estimates\)/); // 2500 - 554 - 720 - 250
  // Winter Park and Breckenridge: 2500 - 554 - 1000 - 250
  assert.equal((t.match(/Fits your \$2,500 budget if the rental car costs under \$696/g) || []).length, 2);
  assert.match(t, /At the lowest hotel prices, \$1,554 of your \$2,500 budget is left/); // Glenwood: no top hotel figure
});

test('Colorado: lift tickets are optional, separate and never added to the total', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  const t = text(p);
  assert.match(t, /Lift tickets \(optional, not in the total\): Winter Park Resort\. Up to \$267 per person per day/);
  assert.match(t, /Lift tickets \(optional, not in the total\): Breckenridge Ski Resort\. Up to \$332 per person per day/);
  assert.match(t, /Lift tickets \(optional\): No ski area in town/);
  const tables = p.match(/<div class="budget-table"[\s\S]*?<\/table>/g) || [];
  assert.ok(tables.every((tb) => !/lift/i.test(tb)), 'lift tickets are outside the table');
});

test('Colorado: every day-by-day plan has no repeated day and starts and ends with travel', async () => {
  const { html } = await gopuPage();
  const p = panelOf(html);
  const plans = p.match(/<ol class="req-itin">[\s\S]*?<\/ol>/g) || [];
  assert.equal(plans.length, 4);
  for (const plan of plans) {
    const titles = [...plan.matchAll(/<b>Day (\d+): ([^<]+)<\/b>/g)].map((m) => m[2]);
    assert.equal(titles.length, 5, '4 nights = 5 days');
    assert.equal(new Set(titles).size, titles.length, `no repeated day: ${titles}`);
    assert.match(titles[0], /^Fly MSP to Denver/);
    assert.match(titles[4], /^Drive back to Denver and fly home/);
  }
});

test('Colorado: the engine outline with a repeated day is shown without the repeat (any Colorado trip)', async () => {
  const out = await run(GOPU_QUERY);
  const titles = out.results[0].itinerary.map((d) => d.title);
  assert.notEqual(new Set(titles).size, titles.length, 'the frozen engine still repeats a day: the view must fix it');
  const html = requestPanel({ ...out, results: [{ ...out.results[0], categoryId: 'not-colorado' }] });
  const shown = [...html.matchAll(/<b>Day (\d+): ([^<]+)<\/b>/g)].map((m) => m[2]);
  assert.equal(new Set(shown).size, shown.length, `no repeated day shown: ${shown}`);
  assert.ok(shown.includes('Free day'));
});

test('Colorado: sample dates and holiday weekends are worked out, not typed in', () => {
  const feb = mountain.sampleDates({ dates: { month: 'February', year: 2027, nights: 4, flexible: true } });
  assert.deepEqual([feb.start, feb.end].map((d) => d.toISOString().slice(0, 10)), ['2027-02-08', '2027-02-12']);
  assert.deepEqual([feb.holiday.start, feb.holiday.end].map((d) => d.toISOString().slice(0, 10)), ['2027-02-13', '2027-02-15']);
  const long = mountain.sampleDates({ dates: { month: 'February', year: 2027, nights: 7, flexible: true } });
  assert.equal(long.start.toISOString().slice(0, 10), '2027-02-01', 'a long trip starts a week earlier to miss the holiday weekend');
  const jan = mountain.holidayWeekend(2027, 0);
  assert.equal(jan.end.toISOString().slice(0, 10), '2027-01-18', 'Martin Luther King Jr. Day 2027');
  const exact = mountain.sampleDates({ dates: { month: 'February', year: 2027, nights: 3, flexible: false, earliestDeparture: '2027-02-20', latestReturn: '2027-02-23' } });
  assert.equal(exact.example, false);
  assert.equal(exact.start.toISOString().slice(0, 10), '2027-02-20');
});

test('Colorado tab in winter: "Ski and snow season" instead of a low season score; summer is unchanged', async () => {
  const winter = text((await get('/?tab=colorado&startDate=2027-02-08')).html);
  assert.match(winter, /Ski and snow season/);
  assert.ok(!/Shoulder season|Off season|Not a strong season/.test(winter));
  const summer = text((await get('/?tab=colorado&startDate=2027-07-12')).html);
  assert.ok(!/Ski and snow season/.test(summer));
});

test('Colorado in summer keeps the usual page, with no winter towns', async () => {
  const { html } = await coloradoPage('Colorado road trip in July 2027 for two from Minneapolis, 5 nights, budget $3,000');
  assert.ok(!html.includes('id="co-towns"'));
  assert.match(text(panelOf(html)), /What I found in Colorado/);
});

/* ---------------- the owner's earlier reports still behave ---------------- */

test('earlier report: the February mountain getaway (no "Colorado" named) gets the winter towns and its $2,000 budget', async () => {
  const { html } = await coloradoPage(REPORTS.mountain.request);
  const t = text(panelOf(html));
  assert.ok(html.includes('id="co-towns"'));
  assert.match(t, /Hotel \(3 nights\)/, '3 to 4 nights: the same 3 nights as the engine\'s food line');
  assert.match(t, /Fits your \$2,000 budget if the rental car costs under \$706/); // 2000 - 554 - 540 - 200
  assert.ok(!/mountain place in mind/.test(t), 'the towns answer that question already');
});

test('earlier report: April Colorado weekend is not winter, keeps its own page', async () => {
  const { html } = await coloradoPage(REPORTS.coloradoApril.request);
  assert.ok(!html.includes('id="co-towns"'));
  assert.ok(!/Places named: colorado/i.test(text(html)));
});

test('earlier report: North Shore camping is unchanged by the mountain work', async () => {
  const { html } = await get(`/?tab=camping&q=${encodeURIComponent(REPORTS.camping.request)}`);
  assert.ok(!html.includes('id="co-towns"'));
  assert.match(text(html), /Best matches/);
});

test('earlier report: warm beach, Utah and San Francisco do not go to the Colorado page', () => {
  const ids = (q) => engine.understand(q, { today: TODAY, homeProfile: HOME }).routing.categories.map((c) => c.id);
  assert.ok(!ids('2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500').includes('colorado'));
  assert.ok(!ids(REPORTS.utah.request).includes('colorado'));
  assert.ok(!ids(REPORTS.sanFrancisco.request).includes('colorado'));
});
