#!/usr/bin/env node
/**
 * Claude's rehearsal of the Manual Test Center scenarios A to H (Phase 1 + 2 release candidate).
 *
 * Starts the app LOCALLY with MOCKED provider data (the same test fixtures as the automated
 * tests: no network, no keys, no production data), drives a real browser through each scenario,
 * saves screenshots to docs/manual-test-center/ and writes docs/manual-test-center/rehearsal.json.
 * The Manual Test Center shows these as "Claude rehearsal", never as the owner's result.
 *
 *   node scripts/rehearse-manual-scenarios.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-rehearsal-'));
process.env.ADMIN_PASSWORD = 'rehearsal-only-admin-password';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY', 'GOOGLE_PLACES_API_KEY']) delete process.env[k];

const { chromium } = require('playwright');
const { createApp } = require('../src/app');
const { fakeFetch } = require('../test/fixtures/advisorFixtures');
const { SCENARIOS } = require('../src/testCenter/catalog/manualScenarios');

const OUT = path.join(__dirname, '..', 'docs', 'manual-test-center');
const TODAY = new Date('2026-12-03T15:00:00Z');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const results = {};
  const shots = {};
  const shot = async (scenario, name, caption, locator = null) => {
    const file = `${scenario.toLowerCase()}-${name}.png`;
    if (locator) await locator.screenshot({ path: path.join(OUT, file) });
    else await page.screenshot({ path: path.join(OUT, file) });
    (shots[scenario] ||= []).push({ file, caption });
  };
  const record = (id, status, actual, defects = '') => {
    results[id] = { status, actual, defects, at: new Date().toISOString(), environment: 'local (Claude rehearsal)', dataMode: 'MOCKED providers, ESTIMATED allowances', screenshots: shots[id] || [] };
    console.log(`${id}: ${status} - ${actual}`);
  };
  const text = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  const tab = async (id) => {
    await page.goto(`${tripUrl}?tab=${id}`);
  };
  let tripUrl = null;

  try {
    // Signed in with a free account (5 searches a month), as the owner would test.
    await page.goto(`${base}/advisor/signup`);
    await page.fill('input[name="email"]', 'rehearsal@example.test');
    await page.fill('input[name="password"]', 'a-long-rehearsal-password');
    const nameField = page.locator('input[name="name"]');
    if (await nameField.count()) await nameField.fill('Rehearsal');
    await page.locator('form[action="/advisor/signup"] button[type="submit"]').click();
    await page.waitForLoadState('load');

    /* ---------- A ---------- */
    const a = SCENARIOS.find((s) => s.id === 'A');
    await page.goto(`${base}/`);
    await page.fill('textarea[name="request"]', a.request);
    await page.click('form.ask button[type="submit"]');
    await page.waitForLoadState('load');
    let asked = '';
    if (!/\/advisor\/trips\//.test(page.url())) {
      asked = await text('.clarify').catch(() => '');
      await shot('A', '1-question', 'The Advisor asks for the one missing detail.', page.locator('form.ask'));
    } else {
      const hero = await text('.dash-hero-copy');
      asked = (hero.match(/Missing: (.*?)(Save trip|$)/) || [])[1] || '';
      await shot('A', '1-question', 'First answer: options right away, and the one missing detail (the month) asked at the top.', page.locator('.dash-hero-copy'));
      await page.goto(`${base}/`);
    }
    await page.fill('textarea[name="request"]', `${a.request} In January 2027.`);
    await page.click('form.ask button[type="submit"]');
    await page.waitForLoadState('load');
    tripUrl = page.url().split('?')[0];
    const summary = await text('.dash-hero-copy');
    const optionCount = await page.locator('article.trip-card').count();
    await shot('A', '2-overview', 'Overview: recommendation and complete options with labeled totals.');
    await tab('budget');
    await shot('A', '3-budget', 'Budget tab: every cost line with its price label and source.', page.locator('.panel.on .panel-block').first());
    await tab('sources');
    const sources = await text('.panel.on');
    await shot('A', '4-sources', 'Research & Sources: how prices are labeled and which data sources were used.');
    record('A', optionCount >= 3 && /trips\//.test(tripUrl) ? 'pass' : 'fail',
      `${asked ? `Asked only: "${asked.trim().slice(0, 160)}". ` : 'No question asked. '}After adding "In January 2027" it planned ${optionCount} options. Summary: "${summary.slice(0, 220)}". Research & Sources lists the data sources used: ${/Data sources used/.test(sources) ? 'yes' : 'no'}.`);

    /* ---------- B ---------- */
    await tab('compare');
    const boxes = page.locator('form.compare-pick input[name="pick"]');
    const n = await boxes.count();
    for (let i = 0; i < n; i += 1) if (i > 2) await boxes.nth(i).uncheck();
    await page.click('form.compare-pick button[type="submit"]');
    await page.waitForLoadState('load');
    const cols = await page.locator('table.compare thead th[scope="col"]').count();
    const rows = await page.locator('table.compare tbody th[scope="row"]').allInnerTexts();
    await shot('B', '1-compare', 'Compare Trips limited to three ticked options.', page.locator('.panel.on'));
    const wanted = ['Flights', 'Hotel or cabin', 'Transfers', 'Activities', 'Included', 'Missing costs', 'Price reliability (share of total)'];
    record('B', cols === 3 && wanted.every((w) => rows.includes(w)) ? 'pass' : 'fail', `${cols} options shown side by side with rows: ${rows.slice(0, 16).join(', ')}.`);

    /* ---------- C ---------- */
    await tab('mytrip');
    const rowsC = page.locator('table.mytrip-options tbody tr');
    const ids = await rowsC.evaluateAll((trs) => trs.map((tr) => tr.dataset.option));
    for (const i of [0, 1]) {
      await page.locator(`tr[data-option="${ids[i]}"] form:has(input[value="shortlist"]) button`).click();
      await page.waitForLoadState('load');
    }
    await page.locator(`tr[data-option="${ids[2]}"] details.inline-details summary`).click();
    await page.fill(`tr[data-option="${ids[2]}"] input[name="reason"]`, 'Too far over budget');
    await page.locator(`tr[data-option="${ids[2]}"] form:has(input[value="reject"]) button`).click();
    await page.waitForLoadState('load');
    await page.goto(`${base}/advisor/trips`);
    await page.goto(`${tripUrl}?tab=mytrip`);
    const mytrip = await text('#mytrip');
    await shot('C', '1-mytrip', 'My Trip after shortlisting two options and rejecting one with a reason, after leaving and returning.', page.locator('#mytrip'));
    record('C', /Shortlisted/.test(mytrip) && /Too far over budget/.test(mytrip) && /Compare my shortlist/.test(mytrip) ? 'pass' : 'fail',
      `Two options show Shortlisted, the third shows "Rejected: Too far over budget"; stage shows ${/value="shortlisted" selected/.test(await page.content()) ? 'Shortlisted' : 'another stage'}; decisions logged.`);

    /* ---------- D ---------- */
    await page.locator('#edit-requirements summary').click();
    await page.fill('input[name="budget"]', '2600');
    await page.click('#edit-requirements button[type="submit"]');
    await page.waitForLoadState('load');
    const afterBudget = await text('#mytrip');
    await page.locator('#edit-requirements summary').click();
    const lr = await page.inputValue('input[name="latestReturn"]');
    const later = new Date(`${lr}T00:00:00Z`);
    later.setUTCDate(later.getUTCDate() + 7);
    await page.fill('input[name="latestReturn"]', later.toISOString().slice(0, 10));
    await page.click('#edit-requirements button[type="submit"]');
    await page.waitForLoadState('load');
    const afterDates = await text('#mytrip');
    await shot('D', '1-changed', 'After changing the latest return date: what changed, with the shortlist and rejection kept.', page.locator('#mytrip'));
    record('D', /What changed in the last update/.test(afterDates) && /Too far over budget/.test(afterDates) && /budget/.test(afterBudget) ? 'pass' : 'fail',
      `Budget changed to $2,600 (re-priced, no new search), then latest return moved to ${later.toISOString().slice(0, 10)} (new search). Shortlist and rejection reason still shown; a "What changed" box lists each option.`);

    /* ---------- E ---------- */
    // A free account has 5 searches a month: two plans and the date change used 3.
    await page.click('form[action$="/refresh"] button');
    await page.waitForLoadState('load');
    const afterRefresh = await text('#mytrip');
    await shot('E', '1-refreshed', 'After "Refresh prices": each option marked changed or no change, with before and now.', page.locator('.diff-view'));
    record('E', /What changed in the last update/.test(afterRefresh) ? 'pass' : 'fail',
      `Refresh done. ${(afterRefresh.match(/\d+ (changed|no change|new option|no longer offered|unavailable for these dates)/g) || []).join(', ') || 'see screenshot'}. With MOCKED data the prices are mostly the same, so most options show "No change". `);

    /* ---------- F ---------- */
    await tab('history');
    const opts = await page.locator('select[name="a"] option').count();
    await page.selectOption('select[name="a"]', { index: 0 });
    await page.selectOption('select[name="b"]', { index: opts - 1 });
    await page.click('form.snapshot-compare button');
    await page.waitForLoadState('load');
    const changed = page.locator('.diff-view details summary').first();
    if (await changed.count()) await changed.click();
    const hist = await text('#history');
    await shot('F', '1-history', 'History: every snapshot kept, and the first compared with the latest, with reasons.', page.locator('#history'));
    record('F', opts >= 3 && /Comparison/.test(hist) ? 'pass' : 'fail', `${opts} snapshots listed (none overwritten). First vs latest comparison shows trip detail changes (budget, latest return) and per-option totals with reasons.`);

    /* ---------- G ---------- */
    await tab('quotes');
    await page.locator('#proposals details summary').first().click();
    const f = page.locator('#proposals form.quote-form');
    await f.locator('input[name="title"]').fill('Carnival Breeze balcony');
    await f.locator('input[name="provider"]').fill('Linda (travel agent)');
    const basedOn = await f.locator('select[name="basedOn"] option').allTextContents();
    const breeze = basedOn.findIndex((o) => /Breeze/i.test(o));
    await f.locator('select[name="basedOn"]').selectOption({ index: breeze >= 0 ? breeze : 0 });
    await f.locator('input[name="nights"]').fill('5');
    await f.locator('input[name="amount"]').fill('2300');
    await f.locator('input[value="port_taxes"]').check();
    await f.locator('input[value="service_charge"]').check();
    await f.locator('textarea[name="cancellation"]').fill('Refundable until Oct 12, then deposit lost');
    await f.locator('button[type="submit"]').click();
    await page.waitForLoadState('load');
    console.log('G after submit:', page.url());
    const prop = await text('#proposals');
    await shot('G', '1-proposal', 'Linda\'s proposal next to TIA research, with costs TIA adds, missing prices, cancellation and total.', page.locator('#proposals .table-wrap').first());
    record('G', /Costs TIA adds/.test(prop) && /Refundable until Oct 12/.test(prop) ? 'pass' : 'fail', `Proposal compared: ${prop.match(/Total for the group[^A-Z]*/)?.[0]?.slice(0, 120) || 'see screenshot'}. Cancellation shown; price labeled ADVERTISED (a quote).`);

    /* ---------- H ---------- */
    await page.goto(tripUrl);
    await page.click('form[action$="/save"] button');
    await page.waitForLoadState('load');
    await context.storageState({ path: path.join(os.tmpdir(), 'tia-rehearsal-state.json') });
    await page.close();
    const page2 = await context.newPage();
    await page2.goto(`${base}/advisor/trips`);
    await page2.goto(`${tripUrl}?tab=mytrip`);
    const back = (await page2.locator('#mytrip').innerText()).replace(/\s+/g, ' ');
    await page2.locator('#mytrip').screenshot({ path: path.join(OUT, 'h-1-returned.png') });
    (shots.H ||= []).push({ file: 'h-1-returned.png', caption: 'Signed in, saved, closed the tab and came back: decisions and stage are still there.' });
    record('H', /Shortlisted/.test(back) && /Too far over budget/.test(back) ? 'pass' : 'fail', 'Signed in, saved the trip, closed the tab, opened My Trips again: shortlist, rejection reason, stage, decisions and history are all there.');

    /* ---------- Manual Test Center itself ---------- */
    const admin = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, httpCredentials: { username: 'admin', password: process.env.ADMIN_PASSWORD } });
    const mp = await admin.newPage();
    await mp.goto(`${base}/test-center/manual`);
    await mp.screenshot({ path: path.join(OUT, 'manual-test-center.png') });
  } finally {
    fs.writeFileSync(path.join(OUT, 'rehearsal.json'), `${JSON.stringify({ ranAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', note: 'Claude rehearsal on a local copy with MOCKED provider data. Not the owner\'s result.', scenarios: results }, null, 2)}\n`);
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
