const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const store = require('../src/advisor/store');
const consents = require('../src/advisor/consents');
const legal = require('../src/legal/documents');
const { createApp } = require('../src/app');

const FORM = { firstName: 'Tess', lastName: 'T', email: 'tess.consent@example.test', password: 'Tester-Pass-2026-xyz', homeAirport: 'DEN', homeZip: '80202' };

async function start() {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-')) } });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  return { srv, base: `http://127.0.0.1:${srv.address().port}` };
}
const post = (base, body) => fetch(`${base}/beta/register`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: new URLSearchParams(body).toString() });
const close = (srv) => { srv.closeAllConnections?.(); srv.close(); };

test('[TERMS] the public pages exist and the signup form has an unticked, required agreement box with working links', async () => {
  process.env.BETA_INVITE_ONLY = 'off';
  const { srv, base } = await start();
  const terms = await (await fetch(`${base}/advisor/terms`)).text();
  const short = await fetch(`${base}/terms`, { redirect: 'manual' });
  const form = await (await fetch(`${base}/beta/register`)).text();
  const privacy = await (await fetch(`${base}/advisor/privacy`)).text();
  close(srv);
  assert.match(terms, /Terms of Service and Beta Agreement/);
  assert.match(terms, /not a travel agent/i);
  assert.match(terms, /18 or older/);
  assert.equal(short.status, 302);
  assert.match(form, /<input type="checkbox" name="agree" value="on" required>/);
  assert.doesNotMatch(form, /name="agree"[^>]*checked/);
  assert.match(form, /href="\/advisor\/terms"/);
  assert.match(form, /href="\/advisor\/privacy"/);
  assert.match(privacy, /Outside services that handle some of your information/);
  assert.match(privacy, new RegExp(legal.PRIVACY_CONTACT));
  assert.match(privacy, /effective December 11, 2026/);
});

test('[CONSENT] no account without the box ticked; ticking it records versions and a time; deleting the account removes the record', async () => {
  process.env.BETA_INVITE_ONLY = 'off';
  const { srv, base } = await start();
  const refused = await post(base, FORM);
  const usersAfterRefusal = store.read((d) => Object.values(d.users).filter((u) => u.email === FORM.email).length);
  const ok = await post(base, { ...FORM, agree: 'on' });
  const user = store.read((d) => Object.values(d.users).find((u) => u.email === FORM.email));
  const rec = consents.get(user.id);
  const exported = require('../src/advisor/dataRights').exportAccount(user.id);
  require('../src/advisor/dataRights').deleteAccount(user.id);
  const after = consents.get(user.id);
  close(srv);
  assert.equal(refused.status, 400);
  assert.equal(usersAfterRefusal, 0, 'no account is created for this email without agreement');
  assert.equal(ok.status, 303);
  assert.equal(rec.termsVersion, legal.TERMS_VERSION);
  assert.equal(rec.privacyVersion, legal.PRIVACY_VERSION);
  assert.ok(Date.parse(rec.acceptedAt) > Date.now() - 60000);
  assert.equal(rec.source, 'signup');
  assert.equal(exported.agreements[0].termsVersion, legal.TERMS_VERSION, 'the record is in "Download my data"');
  assert.equal(after, null, 'the record is deleted with the account');
});
