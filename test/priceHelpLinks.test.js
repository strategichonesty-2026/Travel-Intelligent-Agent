/**
 * Help and live-price links for Estimate and Missing prices (owner request 2026-12-07).
 *
 * The owner saw "Hotel: Not priced yet (Missing)" and "Total: at least $1,568 (Missing)" for Miami
 * Beach and asked for a short explanation that also works on a phone, and a link to a free site
 * where the customer can check the price. View layer only: no price, rank or budget changes.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-pricehelp-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const clarity = require('../src/views/reportClarity');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

const QUERY = '2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

let server;
let base;
let planned = null;

before(() => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

async function plan() {
  if (planned) return planned;
  const r = await fetch(`${base}/plan`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: new URLSearchParams({ request: QUERY }).toString(), redirect: 'manual' });
  assert.equal(r.status, 303);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const loc = r.headers.get('location');
  const page = await (await fetch(`${base}${loc}`, { headers: { Cookie: cookie } })).text();
  const id = loc.split('/').pop().split('?')[0];
  planned = { page, report: store.read((d) => d.trips[id]).report };
  return planned;
}

function tableOf(page, optionId) {
  const i = page.indexOf(`data-budget-table="${optionId}"`);
  assert.ok(i > 0, `budget table for ${optionId}`);
  return page.slice(i, page.indexOf('</details></div>', i));
}

test('Miami Beach: the missing hotel shows a Google Hotels link right away, and tap-to-open help', async () => {
  const { page } = await plan();
  const t = tableOf(page, 'miami-beach-flight-hotel');
  const hotelRow = t.match(/<tr data-row="hotel"[\s\S]*?<\/tr>/)[0];
  assert.match(hotelRow, /Not priced yet/);
  assert.match(hotelRow, /href="https:\/\/www\.google\.com\/travel\/hotels\/Miami%20Beach"[^>]*target="_blank" rel="noopener">Check hotel prices ↗/);
  // The label is a button (works with a tap on a phone, not hover only) tied to a help line.
  assert.match(hotelRow, /<button type="button" class="bt-tag bt-missing bt-info" aria-expanded="false" aria-controls="bth-miami-beach-flight-hotel-hotel"/);
  const help = t.match(/<tr class="bt-help-row" id="bth-miami-beach-flight-hotel-hotel" hidden>[\s\S]*?<\/tr>/)[0];
  assert.match(help, /We don&#39;t have a verified hotel price\. Check the live price here, then add it to the total\./);
});

test('Miami Beach: the estimated flight links to Google Flights for MSP to MIA on the shown dates', async () => {
  const { page } = await plan();
  const t = tableOf(page, 'miami-beach-flight-hotel');
  const help = t.match(/<tr class="bt-help-row" id="bth-miami-beach-flight-hotel-flights"[\s\S]*?<\/tr>/)[0];
  assert.match(help, /not a live price/);
  const url = new URL(help.match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&'));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/travel/flights');
  assert.equal(url.searchParams.get('q'), 'Flights from MSP to MIA on Jan 1 2027 returning Jan 6 2027');
});

test('Miami Beach: the total says "Hotel not included yet", not a bare Missing, and keeps the same amount', async () => {
  const { page, report } = await plan();
  const t = tableOf(page, 'miami-beach-flight-hotel');
  const total = t.match(/<tr class="bt-total"[\s\S]*?<\/tr>/)[0];
  assert.match(total, />Hotel not included yet <span class="bt-i"/);
  assert.doesNotMatch(total, />Missing </);
  assert.match(total, /at least \$1,568/);
  const o = report.options.find((x) => x.id === 'miami-beach-flight-hotel');
  assert.equal(Math.round(o.cost.total), 1568, 'the engine total is unchanged');
  assert.match(t, /This total adds up only the costs we know\. It does not include the hotel yet/);
});

test('Miami Beach: the optional hotel price box carries the right numbers and is screen-only', async () => {
  const { page } = await plan();
  const t = tableOf(page, 'miami-beach-flight-hotel');
  assert.match(t, /<div class="bt-calc" data-bt-calc data-base="1568" data-rate="0\.08" data-currency="USD" data-budget="3500">/);
  assert.match(t, /Found a hotel price\? Type the total for all nights:/);
  assert.match(t, /Only on your screen\. Nothing is saved\./);
  assert.doesNotMatch(t, /<form/);
});

test('Cancún resorts: hotel links go to the official RIU site, and the Visitax gap links to its official page', async () => {
  const { page } = await plan();
  const t = tableOf(page, 'riu-cancun-ai');
  const hotelHelp = t.match(/id="bth-riu-cancun-ai-hotel"[\s\S]*?<\/tr>/)[0];
  assert.match(hotelHelp, /published hotel price for other dates/);
  assert.match(hotelHelp, /href="https:\/\/www\.riu\.com\/en\/hotel\/mexico\/cancun\/"/);
  const extrasHelp = t.match(/id="bth-riu-cancun-ai-extras"[\s\S]*?<\/tr>/)[0];
  assert.match(extrasHelp, /Quintana Roo visitor fee \(Visitax\)/);
  assert.match(extrasHelp, /href="https:\/\/www\.visitax\.gob\.mx\/"[^>]*>Check this fee ↗/);
  // The total is incomplete only because of a small fee: it says so plainly, and no hotel box.
  assert.match(t, />Not complete yet <span/);
  assert.doesNotMatch(t, /data-bt-calc/);
});

test('every link in the budget tables is https, opens in a new tab and names a free site', async () => {
  const { page } = await plan();
  const tables = page.match(/<div class="budget-table"[\s\S]*?<\/details><\/div>/g);
  assert.ok(tables.length >= 3);
  for (const t of tables) {
    for (const a of t.match(/<a [^>]*>/g) || []) {
      assert.match(a, /href="https:\/\//);
      assert.match(a, /target="_blank" rel="noopener"/);
    }
    // Every Estimate / Missing label opens a help line; a Verified one has nothing to explain.
    const buttons = (t.match(/aria-controls="([^"]+)"/g) || []).map((m) => m.slice(15, -1));
    for (const id of buttons) assert.ok(t.includes(`id="${id}" hidden`), `help line ${id}`);
    assert.equal((t.match(/class="bt-tag bt-(estimate|missing)"/g) || []).length, 0, 'no Estimate/Missing label without help');
  }
});

test('the page script opens help lines and adds the hotel price on the client only', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'public', 'advisor', 'advisor.js'), 'utf8');
  // The tap-for-help toggle moved to the shared site.js (2026-12-07) so the Colorado page has it too.
  const site = fs.readFileSync(path.join(__dirname, '..', 'src', 'public', 'ui', 'site.js'), 'utf8');
  assert.match(site, /button\.bt-info\[aria-controls\]/);
  assert.match(site, /row\.hidden = open/);
  assert.match(js, /base \+ h \* \(1 \+ rate\)/);
  const block = js.slice(js.indexOf('[data-bt-calc]'));
  assert.doesNotMatch(block.slice(0, block.indexOf('});\n  });') + 10), /fetch\(|sameOriginPost/, 'nothing is sent');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'public', 'advisor', 'advisor.css'), 'utf8');
  assert.match(css, /\.no-js \.budget-table \.bt tr\.bt-help-row\[hidden\] \{ display: table-row; \}/, 'help shows without JavaScript');
});

test('unit: a cruise with no flights in the plan, and a fully verified option, read plainly', () => {
  const cruise = {
    id: 'c1', shortName: 'Cruise', type: 'cruise', dates: {},
    bookingLinks: [{ label: 'Official', url: 'https://www.carnival.com/cruise-search', official: true }],
    cost: { currency: 'USD', total: 900, lines: [{ key: 'accommodation', label: 'Cruise fare', total: 900, status: 'ADVERTISED' }] },
  };
  const t = clarity.budgetTable(cruise);
  assert.equal(clarity.totalStatus(t, cruise).label, 'Flights not included yet');
  const html = clarity.budgetTableHtml(cruise, esc, null);
  assert.match(html, /This plan does not include flights/);
  assert.match(html, /href="https:\/\/www\.carnival\.com\/cruise-search"[^>]*>Check cruise fare prices ↗/);
  assert.doesNotMatch(html, /data-bt-calc/, 'no hotel box when the hotel is priced');

  const verified = {
    id: 'v1', shortName: 'V', type: 'beach_hotel', dates: {}, bookingLinks: [],
    cost: { currency: 'USD', total: 1000, lines: [{ key: 'flights', label: 'F', total: 400, status: 'VERIFIED_LIVE' }, { key: 'accommodation', label: 'H', total: 600, status: 'VERIFIED_LIVE' }] },
  };
  const vh = clarity.budgetTableHtml(verified, esc, null);
  assert.doesNotMatch(vh, /bt-info|bt-help-row|<a /);
  assert.match(vh, /<span class="bt-tag bt-verified">Verified<\/span>/);
});

test('unit: an unsafe link from data is never shown', () => {
  const o = {
    id: 'x', shortName: 'X', type: 'beach_hotel', dates: {},
    bookingLinks: [{ label: 'bad', url: 'javascript:alert(1)', official: true }],
    cost: { currency: 'USD', total: 100, lines: [{ key: 'flights', label: 'F', total: 100, status: 'ESTIMATED' }, { key: 'accommodation', label: 'H', total: null, status: 'UNVERIFIED' }] },
  };
  const html = clarity.budgetTableHtml(o, esc, null);
  assert.doesNotMatch(html, /javascript:/);
});

test('unit: a hotel with no price shows a labelled planning range that is not added to the total', () => {
  const o = {
    id: 'r1', shortName: 'R', type: 'beach_hotel', dates: { nights: 4 }, bookingLinks: [],
    cost: { currency: 'USD', total: 400, nights: 4, lines: [{ key: 'flights', label: 'F', total: 400, status: 'ESTIMATED' }, { key: 'accommodation', label: 'H', total: null, status: 'UNVERIFIED' }] },
  };
  const html = clarity.budgetTableHtml(o, esc, null);
  assert.match(html, /Planning range: about \$440 to \$880 for 4 nights\. A rough guide, not a quote, and not in the total\./);
  const t = clarity.budgetTable(o);
  assert.equal(t.total.amount, 400, 'the total is unchanged');
  const cruise = { ...o, id: 'r2', type: 'cruise' };
  assert.doesNotMatch(clarity.budgetTableHtml(cruise, esc, null), /Planning range/);
  const noNights = { ...o, id: 'r3', dates: {}, cost: { ...o.cost, nights: undefined } };
  assert.doesNotMatch(clarity.budgetTableHtml(noNights, esc, null), /Planning range/);
});
