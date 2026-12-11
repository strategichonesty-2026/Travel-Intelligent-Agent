const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const store = require('../src/advisor/store');
const { createApp } = require('../src/app');

async function boot() {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'so-')) } });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const form = (b) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: new URLSearchParams(b), redirect: 'manual' });
  const close = () => { srv.closeAllConnections?.(); srv.close(); };
  return { srv, base, form, close };
}
const cookieOf = (r) => (r.headers.getSetCookie() || []).map((c) => c.split(';')[0]).join('; ');
const SIGNUP = { firstName: 'Tess', lastName: 'T', email: 'tess@example.test', password: 'Tester-Pass-2026-xyz', homeAirport: 'DEN', homeZip: '80202', agree: 'on' };

test('[TC-SIGNOUT-ASK] signed-out visitors see a Join link next to Sign in', async () => {
  const { close, base } = await boot();
  const html = await (await fetch(`${base}/`)).text();
  close();
  assert.match(html, /href="\/beta\/register"[^>]*>New here\?/);
  assert.match(html, /href="\/advisor\/signin"/);
});

test('[TC-SIGNOUT-ASK] signing out asks first; a 1-10 score and note are saved, then the session ends', async () => {
  const { close, base, form } = await boot();
  const reg = await fetch(`${base}/beta/register`, form(SIGNUP));
  const cookie = cookieOf(reg);
  const home = await (await fetch(`${base}/`, { headers: { cookie } })).text();
  assert.match(home, /10 of 10<\/strong> free trips left/);
  assert.match(home, /action="\/advisor\/before-you-go"/);
  const ask = await fetch(`${base}/advisor/before-you-go`, { headers: { cookie } });
  const askHtml = await ask.text();
  assert.equal(ask.status, 200);
  assert.match(askHtml, /Before you go, Tess/);
  assert.match(askHtml, /No thanks, just sign me out/);
  const sent = await fetch(`${base}/advisor/signout/feedback`, { ...form({ score: '8', message: 'Loved the beach ideas' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie } });
  const sentHtml = await sent.text();
  assert.equal(sent.status, 200);
  assert.match(sentHtml, /Thank you!/);
  const fb = store.read((d) => d.feedback.at(-1));
  assert.match(fb.message, /Sign-out rating: 8\/10\. Loved the beach ideas/);
  assert.equal(fb.rating, 4);
  const after = await fetch(`${base}/advisor/account`, { headers: { cookie }, redirect: 'manual' });
  close();
  assert.equal(after.status, 303);
});

test('[TC-SIGNOUT-ASK] skipping still signs out, and an empty form saves nothing', async () => {
  const { close, base, form } = await boot();
  const cookie = cookieOf(await fetch(`${base}/beta/register`, form(SIGNUP)));
  const before = store.read((d) => d.feedback.length);
  const r = await fetch(`${base}/advisor/signout/feedback`, { ...form({}), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie } });
  const html = await r.text();
  assert.match(html, /You are signed out/);
  assert.equal(store.read((d) => d.feedback.length), before);
  const skip = await fetch(`${base}/advisor/signout`, { ...form({}), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie } });
  close();
  assert.equal(skip.status, 303);
});

test('[TC-SIGNOUT-ASK] a signed-out visitor is not shown the ask', async () => {
  const { close, base } = await boot();
  const r = await fetch(`${base}/advisor/before-you-go`, { redirect: 'manual' });
  close();
  assert.equal(r.status, 303);
});

test('[TC-SIGNOUT-ASK] the long review from the sign-out ask also signs the customer out; the goodbye page looks signed out', async () => {
  const { close, base, form } = await boot();
  const cookie = cookieOf(await fetch(`${base}/beta/register`, form(SIGNUP)));
  const ask = await (await fetch(`${base}/advisor/before-you-go`, { headers: { cookie } })).text();
  assert.match(ask, /Share a longer review/);
  assert.match(ask, /Send my quick rating and sign out/);
  const page = await (await fetch(`${base}/advisor/feedback?from=signout`, { headers: { cookie } })).text();
  assert.match(page, /name="from" value="signout"/);
  const send = await fetch(`${base}/advisor/feedback`, { ...form({ from: 'signout', rating: '4', message: 'Nice' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie } });
  const html = await send.text();
  assert.equal(send.status, 200);
  assert.match(html, /Thank you!/);
  assert.ok(!/Tess Tester|tess@example\.test/.test(html), 'the goodbye page must not show the customer as signed in');
  const after = await fetch(`${base}/advisor/account`, { headers: { cookie }, redirect: 'manual' });
  close();
  assert.equal(after.status, 303);
});

test('[TC-SIGNOUT-ASK] a guest sees no profile chip, and sample questions use the customer\'s own city', async () => {
  const { close, base, form } = await boot();
  const guest = await (await fetch(`${base}/`)).text();
  assert.ok(!/sh-who-btn/.test(guest), 'guests get no base chip');
  const cookie = cookieOf(await fetch(`${base}/beta/register`, form({ ...SIGNUP, homeAirport: 'DFW', homeZip: '75201' })));
  const home = await (await fetch(`${base}/`, { headers: { cookie } })).text();
  close();
  assert.ok(!/within 90 minutes of Minneapolis/.test(home), 'no Minneapolis in the samples for a Dallas customer');
  assert.match(home, /within 90 minutes of Dallas/);
});
