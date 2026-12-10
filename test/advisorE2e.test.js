/**
 * Browser tests for the advisor pages. They need Playwright with a Chromium build; where that is
 * not installed (e.g. a plain CI image) each test is reported as BLOCKED instead of failing.
 * External image and map hosts are blocked, so photos fall back to their labeled placeholders.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-e2e-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

let chromium = null;
let blockedReason = null;
try {
  ({ chromium } = require('playwright'));
} catch {
  blockedReason = 'BLOCKED: Playwright is not installed in this environment';
}

let server;
let base;
let browser;

before(async () => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
  if (chromium) {
    try {
      browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {});
    } catch (err) {
      blockedReason = `BLOCKED: Chromium could not start (${String(err.message).split('\n')[0]})`;
    }
  }
});

after(async () => {
  if (browser) await browser.close();
  server.close();
});

async function newPage(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

async function planFromLanding(page) {
  await page.goto(`${base}/advisor`);
  await page.fill('textarea[name="request"]', BENCHMARK_REQUEST);
  await Promise.all([page.waitForURL(/\/(advisor\/trips|trip)\//), page.click('form.ask button[type="submit"]')]);
  return page.url();
}

test('[REQ-04][TC-REQ04-001] Compare Trips shows cruise and resort options side by side', async (t) => {
  if (blockedReason) return t.skip(blockedReason);
  const { context, page, errors } = await newPage(1280);
  try {
    await planFromLanding(page);
    await page.click('[data-tab="compare"]');
    const table = page.locator('#panel-compare table.compare');
    await table.waitFor({ state: 'visible' });
    const headers = await table.locator('thead th[scope="col"]').allInnerTexts();
    const text = await table.innerText();
    recordActual(t, { headers, errors });
    assert.ok(headers.length >= 3);
    assert.match(text, /Cruise/);
    assert.match(text, /All-inclusive resort/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('[REQ-04][TC-REQ04-002] switching tabs preserves the search context', async (t) => {
  if (blockedReason) return t.skip(blockedReason);
  const { context, page } = await newPage(1280);
  try {
    const tripUrl = await planFromLanding(page);
    const title = await page.locator('h1').first().innerText();
    await page.click('[data-tab="budget"]');
    assert.match(page.url(), /tab=budget/);
    await page.reload();
    const selected = await page.locator('[role="tab"][aria-selected="true"]').getAttribute('data-tab');
    const titleAfter = await page.locator('h1').first().innerText();
    await page.click('[data-tab="flights"]');
    recordActual(t, { tripUrl, selectedAfterReload: selected, title, titleAfter });
    assert.equal(selected, 'budget');
    assert.equal(titleAfter, title);
    assert.match(new URL(page.url()).pathname, /^\/(advisor\/trips|trip)\//, 'still on the same trip page');
    assert.ok(await page.locator('#panel-flights').isVisible());
  } finally {
    await context.close();
  }
});

test('[REQ-12][TC-REQ12-004] customer pages work at 390 px and 1280 px wide', async (t) => {
  if (blockedReason) return t.skip(blockedReason);
  const results = [];
  let tripPath = null;
  for (const width of [390, 1280]) {
    const { context, page, errors } = await newPage(width);
    try {
      if (!tripPath) tripPath = new URL(await planFromLanding(page)).pathname;
      else await page.goto(`${base}/advisor`);
      const landing = await page.evaluate(() => globalThis.document.documentElement.scrollWidth);
      // Each context is a new guest; open the landing page's form again to get a trip this guest owns.
      const own = width === 390 ? tripPath : new URL(await planFromLanding(page)).pathname;
      await page.goto(`${base}${own}`);
      const dashboard = await page.evaluate(() => globalThis.document.documentElement.scrollWidth);
      const placeholders = await page.locator('.photo.placeholder, .photo.broken').count();
      results.push({ width, landing, dashboard, errors: errors.length, placeholders });
    } finally {
      await context.close();
    }
  }
  recordActual(t, results);
  for (const r of results) {
    assert.ok(r.landing <= r.width, `landing fits at ${r.width}px (scrollWidth ${r.landing})`);
    assert.ok(r.dashboard <= r.width, `dashboard fits at ${r.width}px (scrollWidth ${r.dashboard})`);
    assert.equal(r.errors, 0);
  }
});
