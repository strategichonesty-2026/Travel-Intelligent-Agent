/* global document */
/**
 * Pre-launch questionnaire usability scenarios (REQ-46) in a real browser (Playwright's
 * Chromium) plus server-rendered HTML checks. If the browser cannot start, browser checks are
 * BLOCKED, never passed. TEST DATA only; providers are MOCKED; no network.
 */
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '100000';
process.env.GUEST_PLANS_PER_MONTH = '1000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, visitor } = require('./helpers');
const { CLARIFY_QUESTION } = require('../../src/intelligence/routing');
const { recordActual, recordCase, blocked } = require('../helpers/testCenter');

let srv;
let browser = null;
let launchError = null;
before(async () => {
  srv = await startApp();
  try {
    const { chromium } = require('playwright');
    browser = await chromium.launch();
  } catch (err) {
    launchError = String(err.message || err).split('\n')[0];
  }
});
after(async () => {
  if (browser) await browser.close();
  await srv.close();
});

async function page(t, width = 1280) {
  if (!browser) {
    blocked(t, `Browser could not start: ${launchError}`);
    return null;
  }
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e.message)));
  p.errors = errors;
  p.ctxClose = () => ctx.close();
  return p;
}

test('[REQ-46][TC-USE-001] The request box has a visible label', async (t) => {
  recordCase(t, { input: 'Home page, request box', expected: 'label or aria-label a screen reader can read', mode: 'NONE' });
  const p = await page(t);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    const info = await p.evaluate(() => {
      const box = document.querySelector('form[action="/plan"] textarea, form[action="/plan"] input[name="request"]');
      const label = box && (document.querySelector(`label[for="${box.id}"]`)?.textContent || box.getAttribute('aria-label') || '');
      return { found: Boolean(box), label: (label || '').trim() };
    });
    recordActual(t, info);
    assert.ok(info.found);
    assert.ok(info.label.length >= 5, 'the box has a readable name');
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-002] The request box works with the keyboard only', async (t) => {
  recordCase(t, { input: 'Tab to the box, type "help me plan something", Tab to the button, press Enter', expected: 'the form is submitted without a mouse', mode: 'NONE' });
  const p = await page(t);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    let reachedBox = false;
    for (let i = 0; i < 60 && !reachedBox; i += 1) {
      await p.keyboard.press('Tab');
      reachedBox = await p.evaluate(() => document.activeElement?.name === 'request');
    }
    await p.keyboard.type('help me plan something');
    let reachedButton = false;
    for (let i = 0; i < 10 && !reachedButton; i += 1) {
      await p.keyboard.press('Tab');
      reachedButton = await p.evaluate(() => document.activeElement?.type === 'submit' && Boolean(document.activeElement.closest('form[action="/plan"]')));
    }
    await Promise.all([p.waitForLoadState('domcontentloaded'), p.waitForURL(/\/plan$|\/advisor|\?tab=/), p.keyboard.press('Enter')]);
    recordActual(t, { reachedBox, reachedButton, url: new URL(p.url()).pathname, scriptErrors: p.errors.length });
    assert.ok(reachedBox, 'Tab reaches the request box');
    assert.ok(reachedButton, 'Tab reaches the submit button');
    assert.match(new URL(p.url()).pathname, /\/plan/);
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-003] The question asked is readable', async (t) => {
  recordCase(t, { input: 'Submit "help me plan something"', expected: 'the clarification question is shown as plain text', mode: 'NONE' });
  const p = await page(t);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    await p.fill('form[action="/plan"] [name="request"]', 'help me plan something');
    await Promise.all([p.waitForURL(/\/plan$/), p.click('form[action="/plan"] [type="submit"]')]);
    const visible = await p.getByText(CLARIFY_QUESTION.slice(0, 40)).first().isVisible().catch(() => false);
    recordActual(t, { visible });
    assert.ok(visible, 'question visible');
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-004] The typed request is kept after a question', async (t) => {
  recordCase(t, { input: 'Submit "help me plan something"', expected: 'the box still holds the typed text', mode: 'NONE' });
  const p = await page(t);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    await p.fill('form[action="/plan"] [name="request"]', 'help me plan something');
    await Promise.all([p.waitForURL(/\/plan$/), p.click('form[action="/plan"] [type="submit"]')]);
    const value = await p.inputValue('form[action="/plan"] [name="request"]');
    recordActual(t, { value });
    assert.equal(value, 'help me plan something');
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-005] Error messages are plain English', async (t) => {
  recordCase(t, { input: 'POST /plan with "hi"', expected: 'a plain sentence, no codes', mode: 'NONE' });
  const v = visitor(srv.base);
  const r = await v.req('POST', '/plan', { form: { request: 'hi' } });
  const msg = /Please describe your trip in a sentence or two\./.test(r.text);
  recordActual(t, { status: r.status, plainMessage: msg, hasCodes: /ERR_|Exception|undefined|null/.test(r.text.replace(/<script[\s\S]*?<\/script>/g, '')) });
  assert.equal(r.status, 400);
  assert.ok(msg);
});

test('[REQ-46][TC-USE-006] Phone width has no sideways scrolling', async (t) => {
  recordCase(t, { input: 'Home page and a question page at 390 px', expected: 'no horizontal scroll', mode: 'NONE' });
  const p = await page(t, 390);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    const home = await p.evaluate(() => document.documentElement.scrollWidth);
    await p.fill('form[action="/plan"] [name="request"]', 'help me plan something');
    await Promise.all([p.waitForURL(/\/plan$/), p.click('form[action="/plan"] [type="submit"]')]);
    const question = await p.evaluate(() => document.documentElement.scrollWidth);
    recordActual(t, { home, question });
    assert.ok(home <= 390 && question <= 390);
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-007] Buttons are big enough to tap', async (t) => {
  recordCase(t, { input: 'Home page at 390 px', expected: '"Plan My Trip" button and the starter-idea buttons at least 40 px tall', mode: 'NONE' });
  const p = await page(t, 390);
  if (!p) return;
  try {
    await p.goto(`${srv.base}/`);
    const box = await p.locator('form.lgs-composer [type="submit"]').boundingBox();
    const starters = await p.locator('form[action="/plan"]:not(.lgs-composer) [type="submit"]').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
    recordActual(t, { main: box, starterHeights: starters });
    assert.ok(box && box.height >= 40, `height ${box && box.height}`);
    for (const h of starters) assert.ok(h >= 40, `starter button height ${h}`);
  } finally {
    await p.ctxClose();
  }
});

test('[REQ-46][TC-USE-008] The page has one main heading', async (t) => {
  recordCase(t, { input: 'GET / and /advisor', expected: 'exactly one h1 each', mode: 'NONE' });
  const v = visitor(srv.base);
  const counts = {};
  for (const u of ['/', '/advisor']) counts[u] = ((await v.req('GET', u)).text.match(/<h1[\s>]/g) || []).length;
  recordActual(t, counts);
  assert.deepEqual(counts, { '/': 1, '/advisor': 1 });
});

test('[REQ-46][TC-USE-009] Images have text descriptions', async (t) => {
  recordCase(t, { input: 'GET / and /advisor', expected: 'every <img> has alt', mode: 'NONE' });
  const v = visitor(srv.base);
  const missing = [];
  let total = 0;
  for (const u of ['/', '/advisor']) {
    for (const tag of (await v.req('GET', u)).text.match(/<img\b[^>]*>/g) || []) {
      total += 1;
      if (!/\balt=/.test(tag)) missing.push(tag.slice(0, 80));
    }
  }
  recordActual(t, { total, missing });
  assert.deepEqual(missing, []);
});

test('[REQ-46][TC-USE-010] Assumptions are shown to the customer', async (t) => {
  const request = 'TEST DATA warm trip for 2 in January 2027 from Minneapolis under $3000, cruise or Cancun all-inclusive';
  recordCase(t, { input: request, expected: 'the results page shows the "for 2" assumption in words', mode: 'MOCKED' });
  const v = visitor(srv.base);
  const r = await v.req('POST', '/plan', { form: { request } });
  const page2 = r.location ? await v.req('GET', r.location) : r;
  const shown = /read as 2 adults/.test(page2.text);
  recordActual(t, { status: r.status, location: r.location, shown });
  assert.ok(shown, 'assumption shown');
});
