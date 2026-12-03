const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-api-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

let server;
let base;

/** A tiny browser: keeps its own cookies and sends a same-origin Origin header on writes. */
function browser() {
  const jar = {};
  return {
    jar,
    async req(method, url, { form, json, origin = base, headers = {} } = {}) {
      const h = { ...headers, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
      if (json) { body = JSON.stringify(json); h['Content-Type'] = 'application/json'; }
      if (method !== 'GET' && origin) h.Origin = origin;
      const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar[pair.slice(0, i)] = pair.slice(i + 1);
      }
      return res;
    },
  };
}

async function planAsJson(b, request = BENCHMARK_REQUEST) {
  const res = await b.req('POST', '/api/advisor/plan', { json: { request } });
  return { res, body: await res.json() };
}

before(async () => {
  store.resetForTests();
  const app = createApp();
  app.locals.advisorFetch = fakeFetch();
  // The benchmark says "January 2027"; pin the parser's "today" so the year logic is deterministic.
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

test('[REQ-01][TC-REQ01-004] request can be submitted from the main page without a long form', async (t) => {
  const b = browser();
  const page = await (await b.req('GET', '/advisor')).text();
  const textareas = (page.match(/<textarea[^>]*name="request"/g) || []).length;
  const inputs = (page.match(/<form class="ask"[\s\S]*?<\/form>/)?.[0].match(/<(input|select)\b/g) || []).length;
  const res = await b.req('POST', '/advisor/plan', { form: { request: BENCHMARK_REQUEST } });
  recordActual(t, { textareas, extraInputs: inputs, status: res.status, location: res.headers.get('location') });
  assert.equal(textareas, 1, 'one free-text box');
  assert.ok(inputs <= 1, 'no long form');
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/advisor\/trips\/[A-Za-z0-9_-]+$/);
  const dash = await b.req('GET', res.headers.get('location'));
  assert.equal(dash.status, 200);
});

test('[REQ-03][TC-REQ03-004] benchmark recommendation cards show 3 to 6 relevant photos', async (t) => {
  const b = browser();
  const { body } = await planAsJson(b);
  const html = await (await b.req('GET', `/advisor/trips/${body.trip.id}`)).text();
  const cards = html.split('<article class="trip-card').slice(1).map((c) => (c.split('</article>')[0].match(/<figure class="photo m-/g) || []).length);
  recordActual(t, { photosPerCard: cards });
  assert.ok(cards.length >= 3);
  assert.ok(cards.every((n) => n >= 3 && n <= 6), `photos per card: ${cards.join(', ')}`);
});

test('[REQ-04][TC-REQ04-001] Compare Trips shows cruise and resort options side by side (markup)', async (t) => {
  const b = browser();
  const { body } = await planAsJson(b);
  const html = await (await b.req('GET', `/advisor/trips/${body.trip.id}?tab=compare`)).text();
  const table = html.match(/<table class="compare">[\s\S]*?<\/table>/)?.[0] || '';
  const columns = (table.match(/<th scope="col">/g) || []).length;
  recordActual(t, { columns, hasCruise: /Cruise/.test(table), hasResort: /All-inclusive resort/.test(table) });
  assert.ok(columns >= 3);
  assert.match(table, /Cruise/);
  assert.match(table, /All-inclusive resort/);
  assert.match(html, /aria-selected="true" class="on">Compare Trips/);
});

test('[REQ-11][TC-REQ11-001] saved trip report reloads unchanged', async (t) => {
  const b = browser();
  const signup = await b.req('POST', '/advisor/signup', { form: { email: 'saver@example.test', password: 'a-long-test-password', name: 'Test Saver' } });
  assert.equal(signup.status, 303);
  const { body } = await planAsJson(b);
  const id = body.trip.id;
  const save = await b.req('POST', `/advisor/trips/${id}/save`, { form: {} });
  assert.equal(save.status, 303);
  const first = await (await b.req('GET', `/api/advisor/trips/${id}`)).json();
  store.dropCache(); // next read comes from the file on disk, as after a restart
  const second = await (await b.req('GET', `/api/advisor/trips/${id}`)).json();
  recordActual(t, { saved: first.trip?.saved, sameReport: JSON.stringify(first.trip?.report) === JSON.stringify(second.trip?.report) });
  assert.equal(first.trip.saved, true);
  assert.deepEqual(second.trip.report, first.trip.report);
  const account = await (await b.req('GET', '/advisor/account')).text();
  assert.match(account, new RegExp(`/advisor/trips/${id}`));
});

test('[REQ-11][TC-REQ11-002] share link is read-only and has no private data', async (t) => {
  const owner = browser();
  const { body } = await planAsJson(owner);
  const id = body.trip.id;
  const share = await owner.req('POST', `/advisor/trips/${id}/share`, { form: {} });
  const token = new URL(share.headers.get('location'), base).searchParams.get('share');
  assert.ok(token && token.length >= 20);

  const stranger = browser();
  const shared = await stranger.req('GET', `/advisor/s/${token}`);
  const html = await shared.text();
  const privateBits = ['first-time cruisers but are also interested', 'guest:', 'ownerKey'];
  const leaks = privateBits.filter((s) => html.includes(s));
  const writeForms = (html.match(/<form[^>]+method="post"/g) || []).filter((f) => !/signout/.test(f));
  recordActual(t, { status: shared.status, leaks, writeForms: writeForms.length, robots: shared.headers.get('x-robots-tag') });
  assert.equal(shared.status, 200);
  assert.deepEqual(leaks, []);
  assert.equal(writeForms.length, 0, 'no chat, save, share or feedback forms on a shared copy');
  assert.equal(shared.headers.get('x-robots-tag'), 'noindex');

  // The token does not give access to the owner's trip or its chat.
  assert.equal((await stranger.req('GET', `/api/advisor/trips/${id}`)).status, 404);
  assert.equal((await stranger.req('POST', `/api/advisor/trips/${id}/messages`, { json: { message: 'budget $9,000' } })).status, 404);

  await owner.req('POST', `/advisor/trips/${id}/unshare`, { form: {} });
  assert.equal((await stranger.req('GET', `/advisor/s/${token}`)).status, 404, 'revoked links stop working');
});

test('[REQ-12][TC-REQ12-002] APIs reject cross-site and unauthorized requests', async (t) => {
  const b = browser();
  const noOrigin = await b.req('POST', '/api/advisor/plan', { json: { request: BENCHMARK_REQUEST }, origin: null });
  const crossSite = await b.req('POST', '/api/advisor/plan', { json: { request: BENCHMARK_REQUEST }, origin: 'https://evil.example' });
  const crossForm = await b.req('POST', '/advisor/signin', { form: { email: 'a@b.co', password: 'x' }, origin: 'https://evil.example' });
  const admin = await b.req('GET', '/advisor/admin');
  const adminPost = await b.req('POST', '/advisor/admin/plan', { form: { userId: 'x', plan: 'plus' } });
  const badId = await b.req('GET', '/api/advisor/trips/..%2F..%2Fetc');
  const tooLong = await b.req('POST', '/api/advisor/plan', { json: { request: 'x'.repeat(2500) } });
  const got = { noOrigin: noOrigin.status, crossSite: crossSite.status, crossForm: crossForm.status, admin: admin.status, adminPost: adminPost.status, badId: badId.status, tooLong: tooLong.status };
  recordActual(t, got);
  assert.equal(got.noOrigin, 403);
  assert.equal(got.crossSite, 403);
  assert.equal(got.crossForm, 403);
  assert.ok([401, 403].includes(got.admin));
  assert.ok([401, 403].includes(got.adminPost));
  assert.equal(got.badId, 404);
  assert.equal(got.tooLong, 400);

  // Another visitor cannot open someone else's trip by id.
  const { body } = await planAsJson(b);
  assert.equal((await browser().req('GET', `/advisor/trips/${body.trip.id}`)).status, 404);
  // Security headers are on advisor pages.
  const page = await b.req('GET', '/advisor');
  assert.match(page.headers.get('content-security-policy') || '', /img-src[^;]*upload\.wikimedia\.org/);
  const cookie = (await browser().req('GET', '/advisor')).headers.getSetCookie().join(';');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
});

test('[REQ-12] wrong passwords are refused and passwords are never stored in plain text', async () => {
  const b = browser();
  await b.req('POST', '/advisor/signup', { form: { email: 'pw@example.test', password: 'correct-horse-battery', name: '' } });
  const bad = await browser().req('POST', '/advisor/signin', { form: { email: 'pw@example.test', password: 'wrong-password-123' } });
  assert.equal(bad.status, 401);
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  assert.ok(!raw.includes('correct-horse-battery'));
  assert.ok(b.jar.tia_session, 'signed in after sign-up');
  assert.ok(!raw.includes(b.jar.tia_session), 'session tokens are stored hashed');
});

test('[REQ-12][TC-REQ12-005] storage migrations are non-destructive and safe to re-run', (t) => {
  const v1 = { meta: { schemaVersion: 1 }, trips: { keep: { id: 'keep', title: 'Existing trip' } }, usage: { '2026-11': { searches: 3 } }, extra: 'unknown field kept' };
  const once = store.migrate(JSON.parse(JSON.stringify(v1)));
  const twice = store.migrate(JSON.parse(JSON.stringify(once.doc)));
  recordActual(t, { from: once.from, to: once.doc.meta.schemaVersion, rerunMigrated: twice.migrated });
  assert.equal(once.migrated, true);
  assert.equal(once.doc.meta.schemaVersion, store.SCHEMA_VERSION);
  assert.deepEqual(once.doc.trips, v1.trips);
  assert.deepEqual(once.doc.usage, v1.usage);
  assert.equal(once.doc.extra, 'unknown field kept');
  for (const k of ['images', 'priceObservations', 'providerErrors', 'users', 'sessions', 'shares', 'feedback', 'searches']) assert.ok(k in once.doc, k);
  assert.equal(twice.migrated, false);
  assert.deepEqual(twice.doc, once.doc);

  // On disk: an old file is backed up before it is upgraded.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-mig-'));
  const prev = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    store.dropCache();
    fs.writeFileSync(store.storePath(), JSON.stringify(v1));
    store.read(() => null);
    const backups = fs.readdirSync(dir).filter((f) => f.includes('.backup-v1'));
    assert.equal(backups.length, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, backups[0]), 'utf8')), v1);
    assert.equal(JSON.parse(fs.readFileSync(store.storePath(), 'utf8')).trips.keep.title, 'Existing trip');
  } finally {
    process.env.DATA_DIR = prev;
    store.dropCache();
  }
});

test('[REQ-12][TC-REQ12-003] trip-plan limits and duplicate prevention stop repeated provider calls', async (t) => {
  // Limits are paused while the owner tests the site; this test checks them switched on.
  process.env.TRIP_LIMITS = 'on';
  t.after(() => { delete process.env.TRIP_LIMITS; });
  const b = browser();
  const first = await planAsJson(b);
  const again = await planAsJson(b);
  recordActual(t, { first: first.res.status, again: again.res.status, duplicate: again.body.duplicate, sameTrip: first.body.trip.id === again.body.trip.id });
  assert.equal(first.res.status, 201);
  assert.equal(again.body.duplicate, true, 'the same request within 10 minutes reuses the trip');
  assert.equal(again.body.trip.id, first.body.trip.id);
  // Guests get 3 plans a month.
  const statuses = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await planAsJson(b, `${BENCHMARK_REQUEST} Variant ${i}.`);
    statuses.push(r.res.status);
  }
  recordActual(t, { guestStatuses: statuses });
  assert.equal(statuses.at(-1), 429);
});

test('[REQ-12][TC-REQ12-007] trip-plan limits can be paused for testing and switched back on', async (t) => {
  const { limitsPaused } = require('../src/data/subscriptionPlans');
  const saved = process.env.TRIP_LIMITS;
  t.after(() => { if (saved === undefined) delete process.env.TRIP_LIMITS; else process.env.TRIP_LIMITS = saved; });
  delete process.env.TRIP_LIMITS;
  assert.equal(limitsPaused(), true, 'paused while the site is being tested');
  const b = browser();
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await b.req('POST', '/api/advisor/plan', { json: { request: `${BENCHMARK_REQUEST} Option ${i} please.` } })).status);
  recordActual(t, { statuses });
  assert.ok(statuses.every((s) => s === 201 || s === 200), 'a guest can plan more than 3 trips while limits are paused');
  process.env.TRIP_LIMITS = 'on';
  assert.equal(limitsPaused(), false, 'TRIP_LIMITS=on turns the limits back on');
});
