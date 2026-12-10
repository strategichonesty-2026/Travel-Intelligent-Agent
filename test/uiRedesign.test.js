/**
 * UI redesign (2026-12) checks over HTTP: the shared header on every page and the admin-only
 * Quality & Test Center. Browser checks (layouts, menus, screenshots) are in
 * uiRedesign.browser.test.js. All data is TEST DATA in temporary folders.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-ui-'));
process.env.ADMIN_PASSWORD = 'test-only-admin-password';
process.env.TEST_CENTER_INGEST_TOKEN = 'test-only-ingest-token-0123456789';
process.env.ADMIN_EMAILS = 'owner@example.test';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { createApp } = require('../src/app');
const { recordActual } = require('./helpers/testCenter');
const { makeReport } = require('./helpers/testCenterApp');

let server;
let base;
const adminAuth = { Authorization: `Basic ${Buffer.from('admin:test-only-admin-password').toString('base64')}` };

function browser() {
  const jar = {};
  return {
    jar,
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
      return { status: res.status, text: await res.text(), headers: res.headers };
    },
  };
}

before(async () => {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tia-ui-tc-')) } });
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

// Customer menu (Let's Go Somewhere, 2026-12-03): Discover (/), My Trips, My Tasks, Travel Companion,
// then "More ways to explore" (deal board, categories, destinations, cruise) and Profile.
const MAIN_LINKS = ['href="/"', 'href="/my-tasks"', 'href="/companion"', 'href="/?tab=discover"', 'href="/?tab=camping"', 'href="/?tab=getaways"', 'href="/?tab=colorado"', 'href="/?tab=niagara"', 'href="/?tab=mexico"', 'href="/?tab=socal"', 'href="/?tab=florida"', 'href="/?tab=southwest"', 'href="/?tab=cruise"', 'href="/advisor/trips"', 'href="/?tab=profile"'];

test('[REQ-15][TC-REQ15-001] every page has the one shared header with all main links and the current page marked', async (t) => {
  const pages = [
    ['/', 'advisor'], ['/advisor', 'advisor'], ['/advisor/trips', 'trips'], ['/advisor/signin', ''],
    ['/?tab=discover', 'discover'], ['/?tab=camping', 'camping'], ['/?tab=getaways', 'getaways'],
    ['/?tab=colorado', 'colorado'], ['/?tab=niagara', 'niagara'], ['/?tab=mexico', 'mexico'], ['/?tab=socal', 'socal'],
    ['/?tab=florida', 'florida'], ['/?tab=southwest', 'southwest'], ['/?tab=cruise', 'cruise'],
    ['/?tab=profile', 'profile', adminAuth], ['/test-center', 'test-center', adminAuth], ['/test-center/admin', 'test-center', adminAuth],
  ];
  const results = [];
  // Owner pages (Test Center) show the Planning Desk menu instead, with a way back to the customer site.
  const DESK_LINKS = ['href="/"', 'href="/planning-desk"', 'href="/planning-desk/insights"', 'href="/planning-desk/evidence"', 'href="/planning-desk/providers"', 'href="/test-center"', 'href="/planning-desk/backlog"'];
  for (const [url, , headers] of pages) {
    const { status, text } = await browser().req('GET', url, { headers });
    const headerCount = (text.match(/<header class="site-header"/g) || []).length;
    // A signed-out guest has no profile chip (owner test 2026-12-10), so no Edit-in-Profile link.
    const missing = (url.startsWith('/test-center') ? DESK_LINKS : MAIN_LINKS).filter((l) => !text.includes(l) && !(l === 'href="/?tab=profile"' && !headers));
    const activeAttr = (text.match(/<header class="site-header" data-active="([^"]*)"/) || [])[1];
    const usesSharedCss = text.includes('href="/ui/site.css"');
    results.push({ url, status, headerCount, missing, activeAttr, usesSharedCss });
  }
  recordActual(t, results);
  for (const r of results) {
    assert.equal(r.status, 200, r.url);
    assert.equal(r.headerCount, 1, `${r.url}: exactly one shared header`);
    assert.deepEqual(r.missing, [], `${r.url}: all main links`);
    assert.ok(r.usesSharedCss, `${r.url}: shared stylesheet`);
  }
  for (const [url, active] of pages) assert.equal(results.find((r) => r.url === url).activeAttr, active, `${url} marks ${active || 'nothing'}`);
  // The Test Center page has the header, so the owner can always go back.
  const tc = await browser().req('GET', '/test-center', { headers: adminAuth });
  assert.match(tc.text, /class="sh-brand" href="\/"/);
  // Deal-desk links keep the chosen start date and preferences, as the old tab row did.
  const dd = await browser().req('GET', '/?tab=colorado&startDate=2027-01-14&preferences=hiking&preferences=beach');
  assert.ok(dd.text.includes('href="/?tab=camping&amp;startDate=2027-01-14&amp;preferences=hiking&amp;preferences=beach"'));
  // The shared assets are served.
  const css = await fetch(`${base}/ui/site.css`);
  const js = await fetch(`${base}/ui/site.js`);
  assert.equal(css.status, 200);
  assert.equal(js.status, 200);
});

test('[REQ-15][TC-REQ15-002] the Quality & Test Center is for the site owner only; GitHub uploads still work', async (t) => {
  const visitor = browser();
  const customer = browser();
  await customer.req('POST', '/advisor/signup', { form: { email: 'traveler@example.test', password: 'customer-password-123' } });
  const owner = browser();
  await owner.req('POST', '/advisor/signup', { form: { email: 'owner@example.test', password: 'owner-password-1234' } });
  const wrong = { Authorization: `Basic ${Buffer.from('admin:wrong-password').toString('base64')}` };

  const upload = await fetch(`${base}/api/test-center/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.tia-test-report+json', Authorization: 'Bearer test-only-ingest-token-0123456789' },
    body: JSON.stringify(makeReport({ results: [{ name: '[TC-REQ06-001] TEST DATA result', file: 'test/sample.test.js', status: 'pass', durationMs: 2 }] })),
  });

  const got = {
    visitorPage: await visitor.req('GET', '/test-center'),
    visitorAdminPage: await visitor.req('GET', '/test-center/admin'),
    visitorSummary: await visitor.req('GET', '/api/test-center/summary'),
    visitorStatus: await visitor.req('GET', '/api/test-center/status'),
    wrongPassword: await visitor.req('GET', '/test-center', { headers: wrong }),
    customerPage: await customer.req('GET', '/test-center'),
    passwordAdminPage: await visitor.req('GET', '/test-center', { headers: adminAuth }),
    accountAdminPage: await owner.req('GET', '/test-center'),
    accountAdminSummary: await owner.req('GET', '/api/test-center/summary'),
    home: await visitor.req('GET', '/'),
    homeAsCustomer: await customer.req('GET', '/'),
    homeAsOwner: await owner.req('GET', '/'),
    dealDeskAsAdmin: await visitor.req('GET', '/?tab=camping', { headers: adminAuth }),
  };
  const statuses = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.status]));
  const navLink = (r) => /class="sh-link sh-admin" href="\/test-center"/.test(r.text);
  const checks = {
    uploadStatus: upload.status,
    visitorChallenge: got.visitorPage.headers.get('www-authenticate') || null,
    visitorPageShowsNoData: !/REQ-0\d|TIA-0\d|data-latest-run/.test(got.visitorPage.text),
    visitorPageHasHeader: got.visitorPage.text.includes('<header class="site-header"'),
    adminSeesUploadedRun: got.passwordAdminPage.text.includes('TC-REQ06-001'),
    menuLink: { visitor: navLink(got.home), customer: navLink(got.homeAsCustomer), owner: navLink(got.homeAsOwner), passwordAdmin: navLink(got.dealDeskAsAdmin) },
    homepageCardLink: /class="home-link" href="\/test-center"/.test(got.home.text),
  };
  recordActual(t, { statuses, checks });
  assert.equal(upload.status, 201, 'GitHub upload with the ingest token still works');
  assert.equal(statuses.visitorPage, 401);
  assert.equal(statuses.visitorAdminPage, 401);
  assert.equal(statuses.visitorSummary, 401);
  assert.equal(statuses.visitorStatus, 401);
  assert.equal(statuses.wrongPassword, 401);
  assert.equal(statuses.customerPage, 401, 'a normal customer account is not the owner');
  assert.equal(statuses.passwordAdminPage, 200);
  assert.equal(statuses.accountAdminPage, 200, 'an Advisor admin account (ADMIN_EMAILS) is the owner');
  assert.equal(statuses.accountAdminSummary, 200);
  assert.match(checks.visitorChallenge, /^Basic realm=/);
  assert.ok(checks.visitorPageShowsNoData);
  assert.ok(checks.visitorPageHasHeader, 'the refusal page still has the header, so there is a way back');
  assert.ok(checks.adminSeesUploadedRun);
  assert.deepEqual(checks.menuLink, { visitor: false, customer: false, owner: true, passwordAdmin: true });
  assert.equal(checks.homepageCardLink, false);

  // With no admin password on the server, the Test Center fails closed for visitors (403).
  const saved = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    const page = await visitor.req('GET', '/test-center');
    const api = await visitor.req('GET', '/api/test-center/summary');
    recordActual(t, { noPasswordSet: { page: page.status, summaryApi: api.status } });
    assert.equal(page.status, 403);
    assert.equal(api.status, 403);
  } finally {
    process.env.ADMIN_PASSWORD = saved;
  }
});
