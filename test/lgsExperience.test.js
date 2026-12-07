/**
 * Let's Go Somewhere UI (REQ-21, owner prompt section 9), Stage 1: the 4 customer sections, the
 * restricted Planning Desk, and layouts on phone, tablet and desktop. HTTP checks plus a real
 * browser (Chromium). All data is TEST DATA in temporary folders.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-ui-'));
process.env.ADMIN_PASSWORD = 'test-only-admin-password';
process.env.ADMIN_EMAILS = 'owner@example.test';
process.env.PAGE_PHOTOS = 'off';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { createApp } = require('../src/app');
const { recordActual, recordCase, blocked } = require('./helpers/testCenter');

const ADMIN = { username: 'admin', password: 'test-only-admin-password' };
const adminAuth = { Authorization: `Basic ${Buffer.from(`${ADMIN.username}:${ADMIN.password}`).toString('base64')}` };
const CUSTOMER = [['Discover', '/'], ['My Trips', '/advisor/trips'], ['My Tasks', '/my-tasks'], ['Travel Companion', '/companion']];
const DESK = [['Overview', '/planning-desk'], ['Customer Insights', '/planning-desk/insights'], ['Research & Evidence', '/planning-desk/evidence'], ['Provider Monitoring', '/planning-desk/providers'], ['Test Center', '/test-center'], ['Improvement Backlog', '/planning-desk/backlog']];

let server;
let base;
let browser = null;
let launchError = null;

function client() {
  const jar = {};
  return {
    async req(method, url, { form, headers = {} } = {}) {
      const h = { ...headers, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
      if (method !== 'GET') h.Origin = base;
      const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar[pair.slice(0, i)] = pair.slice(i + 1);
      }
      return { status: res.status, text: await res.text() };
    },
  };
}

async function saveScreenshot(page, name) {
  const dir = process.env.TEST_CENTER_EVIDENCE_DIR;
  if (!dir) return;
  // Evidence only (CI). Chromium sometimes answers "Unable to capture screenshot"; try once more,
  // then go on without the picture rather than fail a test whose checks all passed.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
      return;
    } catch (err) {
      if (attempt === 2) console.warn(`[evidence] screenshot ${name} skipped: ${err.message.split('\n')[0]}`);
    }
  }
}

before(async () => {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-ui-tc-')) } });
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
  try {
    const { chromium } = require('playwright');
    browser = await chromium.launch();
  } catch (err) {
    launchError = String(err.message || err).split('\n')[0];
  }
});

after(async () => {
  if (browser) await browser.close();
  server.close();
});

test('[REQ-21][TC-REQ21-001] customer can open all four customer sections from the menu', async (t) => {
  recordCase(t, { input: 'A visitor (no sign-in) opens /, /advisor/trips, /my-tasks and /companion', expected: 'Each page answers 200, the menu lists all four, the current one is marked, and no Planning Desk link is shown', mode: 'NONE' });
  const visitor = client();
  const got = [];
  for (const [label, url] of CUSTOMER) {
    const { status, text } = await visitor.req('GET', url);
    const menu = (text.match(/<nav class="sh-nav"[\s\S]*?<\/nav>/) || [''])[0];
    const bottom = (text.match(/<nav class="sh-bottom"[\s\S]*?<\/nav>/) || [''])[0];
    got.push({
      label, url, status,
      menuHasAll: CUSTOMER.every(([, href]) => menu.includes(`href="${href}"`)),
      bottomHasAll: CUSTOMER.every(([, href]) => bottom.includes(`href="${href}"`)),
      currentMarked: new RegExp(`href="${url.replace(/[/?]/g, '\\$&')}" aria-current="page"`).test(menu),
      deskShown: /planning-desk|class="sh-mode"/.test(text),
      exploreKept: ['/?tab=camping', '/?tab=getaways', '/?tab=cruise', '/?tab=discover'].every((h) => menu.includes(`href="${h}"`)),
    });
  }
  recordActual(t, got);
  for (const r of got) {
    assert.equal(r.status, 200, r.url);
    assert.ok(r.menuHasAll, `${r.url}: left menu has all four`);
    assert.ok(r.bottomHasAll, `${r.url}: phone bottom bar has all four`);
    assert.ok(r.currentMarked, `${r.url}: current section marked`);
    assert.equal(r.deskShown, false, `${r.url}: no Planning Desk for customers`);
    assert.ok(r.exploreKept, `${r.url}: camping, getaways, cruise and deal board still in the menu`);
  }
});

test('[REQ-21][TC-REQ21-011] Planning Desk is restricted to the site owner', async (t) => {
  recordCase(t, { input: 'Visitor, wrong password, customer account and owner account open every Planning Desk address', expected: 'Visitor, wrong password and customer get 401 with no desk content; owner account gets 200; with no admin password the desk answers 403', mode: 'NONE' });
  const visitor = client();
  const customer = client();
  await customer.req('POST', '/advisor/signup', { form: { email: 'traveler@example.test', password: 'customer-password-123' } });
  const owner = client();
  await owner.req('POST', '/advisor/signup', { form: { email: 'owner@example.test', password: 'owner-password-1234' } });
  const wrong = { Authorization: `Basic ${Buffer.from('admin:wrong-password').toString('base64')}` };
  const deskUrls = DESK.filter(([, u]) => u.startsWith('/planning-desk')).map(([, u]) => u);
  const got = {};
  for (const url of deskUrls) {
    const v = await visitor.req('GET', url);
    const w = await visitor.req('GET', url, { headers: wrong });
    const c = await customer.req('GET', url);
    const o = await owner.req('GET', url);
    got[url] = { visitor: v.status, wrongPassword: w.status, customer: c.status, owner: o.status, visitorSeesDeskMenu: /Customer Insights|Provider Monitoring/.test(v.text) };
  }
  const unknown = await owner.req('GET', '/planning-desk/not-a-section');
  const saved = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  let noPassword;
  try {
    noPassword = (await visitor.req('GET', '/planning-desk')).status;
  } finally {
    process.env.ADMIN_PASSWORD = saved;
  }
  recordActual(t, { got, unknownSection: unknown.status, noPassword });
  for (const [url, r] of Object.entries(got)) {
    assert.equal(r.visitor, 401, `${url} visitor`);
    assert.equal(r.wrongPassword, 401, `${url} wrong password`);
    assert.equal(r.customer, 401, `${url} customer account`);
    assert.equal(r.owner, 200, `${url} owner account`);
    assert.equal(r.visitorSeesDeskMenu, false, `${url}: refusal page shows no desk menu`);
  }
  assert.equal(unknown.status, 404);
  assert.equal(noPassword, 403);
});

test('[REQ-21][TC-REQ21-012] owner can open all six Planning Desk sections', async (t) => {
  recordCase(t, { input: 'Admin password; open each of the six Planning Desk addresses', expected: 'Each answers 200, shows the desk menu with all six, marks the current one, and has the Customer / Planning Desk switch', mode: 'NONE' });
  const owner = client();
  const got = [];
  for (const [label, url] of DESK) {
    const { status, text } = await owner.req('GET', url, { headers: adminAuth });
    const menu = (text.match(/<nav class="sh-nav"[\s\S]*?<\/nav>/) || [''])[0];
    got.push({
      label, url, status,
      deskMode: /data-mode="desk"/.test(text),
      menuHasAll: DESK.every(([, href]) => menu.includes(`href="${href}"`)),
      currentMarked: menu.includes(`href="${url}" aria-current="page"`),
      switchShown: /class="sh-mode"/.test(text),
      wayBack: menu.includes('href="/"'),
    });
  }
  // The customer homepage shows the owner the switch, but keeps the customer menu.
  const home = await owner.req('GET', '/', { headers: adminAuth });
  recordActual(t, { got, homeForOwner: { switchShown: /class="sh-mode"/.test(home.text), customerMode: /data-mode="customer"/.test(home.text) } });
  for (const r of got) {
    assert.equal(r.status, 200, r.url);
    assert.ok(r.deskMode, `${r.url}: Planning Desk menu`);
    assert.ok(r.menuHasAll, `${r.url}: all six sections in the menu`);
    assert.ok(r.currentMarked, `${r.url}: current section marked`);
    assert.ok(r.switchShown, `${r.url}: Customer / Planning Desk switch`);
    assert.ok(r.wayBack, `${r.url}: a way back to the customer site`);
  }
  assert.match(home.text, /class="sh-mode"/);
  assert.match(home.text, /data-mode="customer"/);
});

test('[REQ-21][TC-REQ21-015] desktop and phone layouts work: left menu, phone bottom bar, no sideways scrolling (browser)', async (t) => {
  recordCase(t, { input: 'Chromium at 390, 768 and 1280 px; customer pages as a visitor, Planning Desk pages as the owner', expected: 'No page scrolls sideways; left menu on 768 and 1280 px; bottom bar with 4 items and a folded menu on 390 px', mode: 'NONE' });
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const pages = [...CUSTOMER.map(([l, u]) => ['customer', l, u]), ...DESK.map(([l, u]) => ['owner', l, u])];
  const got = [];
  let errors = 0;
  for (const width of [390, 768, 1280]) {
    for (const who of ['customer', 'owner']) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, ...(who === 'owner' ? { httpCredentials: ADMIN } : {}) });
      const page = await context.newPage();
      page.on('pageerror', () => { errors += 1; });
      try {
        for (const [, label, url] of pages.filter((p) => p[0] === who)) {
          const res = await page.goto(`${base}${url}`);
          const m = await page.evaluate(() => {
            const visible = (el) => el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).display !== 'none';
            const nav = document.querySelector('#site-nav');
            return {
              scrollWidth: document.documentElement.scrollWidth,
              sideMenu: visible(nav) && nav.getBoundingClientRect().left === 0 && nav.getBoundingClientRect().width < 260,
              bottomItems: [...document.querySelectorAll('.sh-bottom a')].filter(visible).length,
              menuButton: visible(document.querySelector('.sh-toggle')),
            };
          });
          got.push({ width, who, label, status: res.status(), ...m });
          if (['Discover', 'Overview', 'My Tasks'].includes(label)) await saveScreenshot(page, `TC-REQ21-015__${label.replace(/\s+/g, '-').toLowerCase()}-${width}px`);
        }
      } finally {
        await context.close();
      }
    }
  }
  recordActual(t, { pages: got.map((r) => `${r.width} ${r.who} ${r.label}: ${r.status}, scrollWidth ${r.scrollWidth}, side menu ${r.sideMenu}, bottom ${r.bottomItems}, menu button ${r.menuButton}`), scriptErrors: errors });
  for (const r of got) {
    const name = `${r.width}px ${r.label}`;
    assert.equal(r.status, 200, name);
    assert.ok(r.scrollWidth <= r.width, `${name} scrolls sideways (${r.scrollWidth})`);
    if (r.width === 390) {
      assert.equal(r.sideMenu, false, `${name}: menu folded on phones`);
      assert.equal(r.bottomItems, 4, `${name}: phone bottom bar`);
      assert.ok(r.menuButton, `${name}: Menu button`);
    } else {
      assert.ok(r.sideMenu, `${name}: left menu`);
      assert.equal(r.bottomItems, 0, `${name}: no bottom bar`);
      assert.equal(r.menuButton, false, `${name}: no Menu button`);
    }
  }
  assert.equal(errors, 0);
});
