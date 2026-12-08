/**
 * Home page usage line (owner review 2026-12-08): a beta tester sees the real number of free trips
 * left, from the Planning Desk setting "Free trips per tester", instead of the old
 * "Limits are paused while the site is being tested" note.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-freetrips-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
delete process.env.TRIP_LIMITS;
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const accounts = require('../src/advisor/accounts');
const beta = require('../src/experience/beta');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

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

async function signIn(email, password) {
  const res = await fetch(`${base}/advisor/signin`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: new URLSearchParams({ email, password }).toString(), redirect: 'manual' });
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

test('home page: a tester sees "You have X of 50 free trips left", matching the Planning Desk setting', async () => {
  beta.updateSettings({ tripLimit: 50 });
  const r = accounts.register({ email: 'pat.tester@example.test', password: 'free-trips-test-pw-1', name: 'Pat' });
  assert.ok(r.ok);
  assert.equal(beta.selfRegister('pat.tester@example.test', { signedInUser: r.user }).state, 'joined');
  const cookie = await signIn('pat.tester@example.test', 'free-trips-test-pw-1');
  let t = text(await (await fetch(`${base}/`, { headers: { Cookie: cookie } })).text());
  assert.match(t, /You have 50 of 50 free trips left\./);
  assert.ok(!/Limits are paused/.test(t));
  beta.recordTripCreated(r.user.id);
  t = text(await (await fetch(`${base}/`, { headers: { Cookie: cookie } })).text());
  assert.match(t, /You have 49 of 50 free trips left\./);
  beta.updateSettings({ tripLimit: 20 });
  t = text(await (await fetch(`${base}/`, { headers: { Cookie: cookie } })).text());
  assert.match(t, /You have 19 of 20 free trips left\./);
});

test('home page: a guest sees no "Limits are paused" note', async () => {
  const t = text(await (await fetch(`${base}/`)).text());
  assert.ok(!/Limits are paused/.test(t), 'old note gone');
  assert.ok(!/free trips left/.test(t), 'guests are not testers');
});
