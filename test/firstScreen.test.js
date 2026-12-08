/**
 * Test 5.1 refinement (2026-12-03): a simple first screen in plain friendly English, exact price
 * calculations (a $18.50 gratuity is never shown as $19) and the Let's Go Somewhere name.
 * Providers are TEST FIXTURES (MOCKED); no network calls. The customer retest is the real check.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-fs-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const { parseWithRules } = require('../src/advisor/intentParser');
const { buildReport } = require('../src/advisor/planService');
const { calculateTripCost } = require('../src/advisor/costCalculator');
const { buildFirstScreen } = require('../src/advisor/firstScreen');
const { OPTIONS } = require('../src/data/advisorCatalog');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

const TEST51 = 'We are two people from Minnesota. We want somewhere warm in January. Maybe a cruise or Mexico. Our budget is around $1,500.';
const parse = (t) => parseWithRules(t, { today: TODAY });
const reportFor = async (text) => (await buildReport(parse(text), { fetchImpl: fakeFetch() })).report;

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

async function planPage(text) {
  const jar = {};
  const req = async (method, url, form) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
    if (method !== 'GET') h.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    return res;
  };
  const res = await req('POST', '/plan', { request: text });
  const url = res.headers.get('location').split('?')[0];
  return { url, page: await (await req('GET', url)).text() };
}

const decode = (h) => h.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const textOf = (h) => decode(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** The first screen without its folded sections: what a customer reads first. */
function firstScreenText(page) {
  const start = page.indexOf('id="first-screen"');
  const end = page.indexOf('full-report', start);
  // The budget table (owner request 2026-12-07) is four short rows of numbers, not prose: it is
  // checked on its own (test/warmBeachReport.test.js) and left out of the word count.
  return textOf(page.slice(start, end).replace(/<div class="budget-table"[\s\S]*?<\/details><\/div>/g, '').replace(/<details class="simple-more">[\s\S]*?<\/details>/g, ''));
}

/** Parses "$18.50 per person per night × 2 people × 7 nights = $259" and checks the arithmetic. */
function checkCalc(l) {
  const num = (s) => Number(s.replace(/[$,]/g, ''));
  const m = l.calc.match(/^(\$[\d,]+(?:\.\d\d)?) [a-z ,]+?((?: × \d+ [a-z]+)*) = (\$[\d,]+(?:\.\d\d)?)$/);
  assert.ok(m, `calculation text is readable: ${l.calc}`);
  const unit = num(m[1]);
  const qty = (m[2].match(/\d+/g) || []).map(Number).reduce((a, b) => a * b, 1);
  assert.equal(unit, l.unitAmount, `${l.label}: the unit shown is the unit used, with its cents`);
  assert.equal(qty, l.multiplier, `${l.label}: the quantity shown is the quantity used`);
  assert.equal(Math.round(unit * qty * 100) / 100, l.total, `${l.label}: unit × quantity = total`);
  assert.equal(num(m[3]), l.total, `${l.label}: the total shown is the total used`);
}

/* ---------- Calculations ---------- */

test('[REQ-20][TC-REQ20-001] every price line is unit × quantity = total, unit prices keep their cents', async (t) => {
  const report = await reportFor(TEST51);
  const rc = report.options.find((o) => o.id === 'independence-western-caribbean-7n');
  const grat = rc.cost.lines.find((l) => l.key === 'service_charge');
  recordActual(t, { royalCaribbean: grat.calc, lines: report.options.flatMap((o) => o.cost.lines.filter((l) => l.calc).map((l) => `${o.id}: ${l.calc}`)) });
  assert.equal(grat.calc, '$18.50 per person per night × 2 people × 7 nights = $259', 'the reported "$19 × 14 = $259" is fixed at its root');
  let checked = 0;
  for (const o of report.options) {
    for (const a of o.accommodation) {
      for (const l of [...a.cost.lines, ...a.cost.optionalLines]) {
        if (l.unitAmount == null) continue;
        checkCalc(l);
        checked += 1;
      }
    }
    // The lines add up to the total exactly.
    const sum = Math.round(o.cost.lines.reduce((s, l) => s + (l.total || 0), 0) * 100) / 100;
    assert.equal(sum, o.cost.total, `${o.id}: lines add up to the total`);
  }
  assert.ok(checked > 100, `checked ${checked} lines`);

  // The page shows the same text, never a rounded unit.
  const { page } = await planPage(TEST51);
  assert.match(page, /\$18\.50 per person per night × 2 people × 7 nights = \$259/);
  assert.doesNotMatch(page, /\$19 per person per night/);
});

test('[REQ-20][TC-REQ20-002] cruise gratuities are correct for Royal Caribbean, Carnival and MSC', (t) => {
  const cruises = [['independence-western-caribbean-7n', 18.5], ['carnival-breeze-galveston-5n', 17], ['msc-seaside-bahamas-3n', 17]];
  const parties = [{ adults: 1, children: 0 }, { adults: 2, children: 0 }, { adults: 2, children: 1 }, { adults: 4, children: 2 }];
  const rows = [];
  for (const [id, rate] of cruises) {
    const option = OPTIONS.find((o) => o.id === id);
    assert.ok(option, id);
    for (const party of parties) {
      for (const nights of [3, 4, 7, 10]) {
        const profile = { travelers: party, origin: { airport: 'MSP' }, budget: { amount: 3000, currency: 'USD', scope: 'total_for_all_travelers' }, dates: { nights } };
        const cost = calculateTripCost({ option, accommodationId: option.accommodationOptions[0].id, profile, nights });
        const g = cost.lines.find((l) => l.key === 'service_charge');
        const people = party.adults + party.children;
        const expected = Math.round(rate * people * nights * 100) / 100;
        rows.push(`${id} ${people}p ${nights}n: ${g.calc}`);
        assert.equal(g.unitAmount, rate);
        assert.equal(g.total, expected, `${id}, ${people} people, ${nights} nights`);
        checkCalc(g);
      }
    }
  }
  recordActual(t, { sample: rows.filter((r) => /2p 7n/.test(r)) });
  assert.ok(rows.includes('independence-western-caribbean-7n 2p 7n: $18.50 per person per night × 2 people × 7 nights = $259'));
  assert.ok(rows.includes('carnival-breeze-galveston-5n 2p 7n: $17 per person per night × 2 people × 7 nights = $238'));
  assert.ok(rows.includes('msc-seaside-bahamas-3n 3p 3n: $17 per person per night × 3 people × 3 nights = $153'));
});

/* ---------- First screen ---------- */

test('[REQ-20][TC-REQ20-003] first screen: request, budget, 2 or 3 options, totals, budget fit, reasons, one next step', async (t) => {
  const { page } = await planPage(TEST51);
  const text = firstScreenText(page);
  const words = text.split(' ').length;
  const cards = page.match(/<article class="simple-option/g) || [];
  recordActual(t, { words, options: cards.length, text });
  assert.match(text, /2 people from Minneapolis/);
  assert.match(text, /January 2027/);
  assert.match(text, /Your budget: \$1,500 for both of you/);
  assert.ok(cards.length >= 2 && cards.length <= 3, '2 or 3 options first');
  assert.ok((text.match(/for both of you/g) || []).length >= cards.length, 'each option gives the total for both');
  assert.ok((text.match(/(above|within) your budget/gi) || []).length >= cards.length, 'each option says within or above budget');
  assert.equal((page.match(/class="next-step[" ]/g) || []).length, 1, 'exactly one next step');
  // Owner review 2026-12-08: the 3-line "My pick" now opens the first screen (about 25 extra words,
  // with the longer "nothing fits" headline dropped), so the limit is 280 words, still under a minute.
  assert.ok(words < 280, `short enough to read in under a minute (${words} words)`);
  for (const ul of page.match(/<ul class="simple-reasons">[\s\S]*?<\/ul>/g) || []) {
    const n = (ul.match(/<li>/g) || []).length;
    assert.ok(n >= 1 && n <= 2, 'one or two reasons per option');
  }
});

test('[REQ-20][TC-REQ20-004] option labels only when the numbers support them', async (t) => {
  const tight = await reportFor(TEST51);
  const fs1 = buildFirstScreen(tight);
  const roomy = await reportFor(TEST51.replace('$1,500', '$4,000'));
  const fs2 = buildFirstScreen(roomy);
  recordActual(t, { at1500: fs1.options.map((o) => [o.name, o.label, o.fit.state]), at4000: fs2.options.map((o) => [o.name, o.label, o.fit.state]) });
  // $1,500: nothing fits. No "Best fit"; the closest is the cheapest priced option above budget.
  assert.equal(fs1.nothingFits, true);
  assert.ok(!fs1.options.some((o) => o.label === 'Best fit for your budget'));
  const closest = fs1.options.find((o) => o.label === 'Closest to your budget');
  const pricedOver = tight.options.filter((o) => !o.cost.coreMissing && o.cost.budgetFit.state === 'over').sort((a, b) => a.cost.total - b.cost.total);
  assert.equal(closest.id, pricedOver[0].id);
  assert.equal(fs1.headline, "We haven't found a complete vacation within $1,500 yet. But we have a few ideas we can explore.");
  // "Worth considering" is the other kind of trip they asked for, never hidden.
  const worth = fs1.options.find((o) => o.label === 'Worth considering');
  assert.ok(worth && worth.type !== closest.type);
  // $4,000: the best fit really fits, and "Closest to your budget" is not used.
  const best = fs2.options.find((o) => o.label === 'Best fit for your budget');
  assert.ok(best, 'an option that fits gets the label');
  assert.equal(best.fit.state, 'within');
  assert.ok(!fs2.options.some((o) => o.label === 'Closest to your budget'));
  for (const o of [...fs1.options, ...fs2.options]) {
    if (o.label === 'Best fit for your budget') assert.equal(o.fit.state, 'within');
  }
});

test('[REQ-20][TC-REQ20-005] plain friendly wording, with no hidden facts', async (t) => {
  const report = await reportFor(TEST51);
  const { page } = await planPage(TEST51);
  const first = firstScreenText(page);
  const unknown = report.options.filter((o) => o.cost.coreMissing).map((o) => o.cost.headline.text);
  recordActual(t, { unknown, summary: report.choices.summary });
  assert.ok(unknown.includes('We still need the hotel price to calculate the full cost.'));
  assert.equal(report.choices.summary, "We haven't found a complete vacation within $1,500 yet. But we have a few ideas we can explore.");
  assert.match(page, /Price not confirmed/);
  for (const jargon of [/UNVERIFIED/, /total vacation cost unknown/i, /known main price/i, /\bTIA\b/, /coreMissing/]) {
    assert.doesNotMatch(first, jargon, `no jargon on the first screen: ${jargon}`);
  }
  const salesy = /\b(hurry|limited time|book now|don'?t miss|only \d+ left|act fast|best deal)\b/i;
  assert.doesNotMatch(first, salesy, 'no pressure');
});

test('[REQ-20][TC-REQ20-006] missing prices stay visible on the first screen', async (t) => {
  const report = await reportFor(TEST51);
  const { page } = await planPage(TEST51);
  const first = firstScreenText(page);
  const fs1 = buildFirstScreen(report);
  recordActual(t, { totals: fs1.options.map((o) => [o.name, o.total.text, o.total.note]) });
  for (const o of fs1.options) {
    const opt = report.options.find((x) => x.id === o.id);
    if (opt.cost.missing.length) {
      assert.ok(o.total.amount == null || /^At least/.test(o.total.text), `${o.name}: a partial total says "at least"`);
      for (const m of opt.cost.missing) assert.ok(first.includes(m.label) || first.includes(opt.cost.headline.text), `${o.name}: "${m.label}" is still shown as missing`);
    }
  }
  assert.match(first, /Still needs a price: Taxes and port fees/);
});

test('[REQ-20][TC-REQ20-007] details folded under the five sections; the full report and sources are kept', async (t) => {
  const { page } = await planPage(TEST51);
  const sections = ['View price details', "What's included?", 'What is not included?', 'Where did these prices come from?', 'Why did you recommend this option?'];
  const cards = page.match(/<article class="simple-option[\s\S]*?<\/article>/g) || [];
  recordActual(t, { cards: cards.length });
  for (const card of cards) {
    const c = decode(card);
    for (const s of sections) assert.ok(c.includes(`<summary>${s}</summary>`), `${s} is folded on every option`);
    assert.match(c, /source<\/a>/, 'evidence links are kept');
    assert.match(c, /checked 20\d\d-\d\d-\d\d/, 'when each price was checked is kept');
    assert.match(c, /How well this matches your preferences/);
  }
  assert.match(page, /<details class="more-options full-report"><summary>See all \d+ options and the full report<\/summary>/);
  for (const kept of ['What I understood', 'Your choices at a glance', 'My recommendation', 'Ways to stay within your']) assert.ok(page.includes(kept), `${kept} is kept`);
  assert.match(page, /data-tab="sources"/, 'Research & Sources tab is kept');
});

test("[REQ-20][TC-REQ20-008] customer pages use the Let's Go Somewhere name and the new match wording", async (t) => {
  const { page } = await planPage(TEST51);
  const home = await (await fetch(`${base}/`)).text();
  recordActual(t, { title: (page.match(/<title>[^<]*<\/title>/) || [])[0] });
  for (const p of [page, home]) {
    const d = decode(p);
    assert.match(d, /Let's Go Somewhere/);
    assert.doesNotMatch(d, /Travel Intelligence Agent/);
    assert.doesNotMatch(d, /TIA match|TIA's|\bTIA (adds|research|recommended)/);
  }
  assert.match(decode(page), /How well this matches your preferences/);
  assert.match(decode(page), /not a customer rating/);
});

test('[REQ-20][TC-REQ20-009] a cruise line that cannot be researched is explained simply, with no invented price', async (t) => {
  const text = `${TEST51} We like Norwegian.`;
  const report = await reportFor(text);
  const { page } = await planPage(text);
  const ncl = report.choices.brands.find((b) => b.id === 'norwegian');
  recordActual(t, { ncl });
  assert.equal(ncl.state, 'not_available');
  assert.match(ncl.text, /we could not research Norwegian sailings/);
  assert.match(ncl.text, /will not guess/);
  assert.match(ncl.text, /add it under Advisor Quotes/);
  assert.ok(!report.options.some((o) => /norwegian/i.test(o.operator || '')), 'no Norwegian option or price is invented');
  assert.match(decode(page), /Cruise lines you asked about[\s\S]*we could not research Norwegian sailings[\s\S]*Add a quote to compare/);
});

test('[REQ-20][TC-REQ20-010] reports saved before the fix still show unit prices with cents', async (t) => {
  const { url } = await planPage(TEST51);
  const id = url.split('/').pop();
  // A report saved before this release has no calc text on any line.
  const trip = JSON.parse(JSON.stringify(store.read((d) => d.trips[id])));
  for (const o of trip.report.options) for (const l of o.cost.lines) delete l.calc;
  const { dashboardPage } = require('../src/views/advisorViews');
  const view = decode(dashboardPage({ trip, user: null, tab: 'budget' }));
  recordActual(t, { has1850: /\$18\.50 per person per night × 14 = \$259/.test(view) });
  assert.match(view, /\$18\.50 per person per night × 14 = \$259/);
  assert.doesNotMatch(view, /\$19 per person per night/);
});

test('[REQ-20][TC-REQ20-011] no status codes or old names on any customer page', async (t) => {
  const BAD = /UNVERIFIED|ESTIMATED|ADVERTISED|VERIFIED_LIVE|\bUnverified\b|\bTIA\b|Travel Intelligence|cost unknown|known main price/g;
  const found = {};
  const { url, page } = await planPage(`${TEST51} We like Norwegian.`);
  const visible = (h) => decode(h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' '));
  const pages = { [`${url}`]: page };
  for (const p of ['/', '/?tab=discover', '/?tab=camping', '/?tab=mexico', '/?tab=cruise', '/?tab=getaways', '/?filter=camping']) pages[p] = await (await fetch(`${base}${p}`)).text();
  for (const [p, h] of Object.entries(pages)) {
    const m = [...new Set(visible(h).match(BAD) || [])];
    if (m.length) found[p] = m;
  }
  recordActual(t, { pagesChecked: Object.keys(pages).length, found });
  assert.deepEqual(found, {}, 'customer pages use plain words only');
});
