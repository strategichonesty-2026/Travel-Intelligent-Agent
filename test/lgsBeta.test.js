/**
 * Private beta access (REQ-22, owner message 2026-12-03 "Private Beta Access and Architecture
 * Protection"): invitation-only sign-up, data isolation, admin restrictions, trip limit, reset and
 * delete, category routing with the gate on, and the single "Need help?" button.
 * All data is TEST DATA in temporary folders; providers are MOCKED (no network).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-beta-'));
process.env.ADMIN_PASSWORD = 'test-only-admin-password';
process.env.ADMIN_EMAILS = 'owner@example.test';
process.env.PAGE_PHOTOS = 'off';
process.env.BETA_INVITE_ONLY = 'on';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
process.env.BETA_SIGNUP_PER_MINUTE = '100';
process.env.BETA_LINK_PER_MINUTE = '1000';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const beta = require('../src/experience/beta');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const { recordActual, recordCase, blocked } = require('./helpers/testCenter');

const adminAuth = { Authorization: `Basic ${Buffer.from('admin:test-only-admin-password').toString('base64')}` };
const PASSWORD = 'tester-password-123';

let server;
let base;
let browser = null;
let launchError = null;

function client(extraHeaders = {}) {
  const jar = {};
  return {
    jar,
    async req(method, url, { form, headers = {}, json } = {}) {
      const h = { ...extraHeaders, ...headers, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) { body = new URLSearchParams(/^\/beta\/(register|notify|join)/.test(url) && !('agree' in form) ? { agree: 'on', ...form } : form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
      if (json) { body = JSON.stringify(json); h['Content-Type'] = 'application/json'; }
      if (method !== 'GET' && !('Origin' in h)) h.Origin = base;
      const send = () => fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
      // A long test can leave an idle connection that the server has closed; try once more.
      const res = await send().catch(() => send());
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const v = pair.slice(i + 1);
        if (v) jar[pair.slice(0, i)] = v; else delete jar[pair.slice(0, i)];
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    },
  };
}

const owner = () => client(adminAuth);

/** The owner invites someone through the Planning Desk; returns the one-time link path. */
async function invite(nickname, email) {
  const r = await owner().req('POST', '/planning-desk/testers/invite', { form: { nickname, email } });
  const m = r.text.match(/value="(https?:\/\/[^"]+\/beta\/join\/[^"]+)"/);
  return { status: r.status, text: r.text, path: m ? new URL(m[1]).pathname : null };
}

/** Invite + join: returns a signed-in tester client. */
async function newTester(nickname, email) {
  const inv = await invite(nickname, email);
  assert.ok(inv.path, `invite link shown (${inv.status})`);
  const c = client();
  const j = await c.req('POST', inv.path, { form: { password: PASSWORD } });
  assert.equal(j.status, 303, 'join redirects');
  return { c, path: inv.path, userId: store.read((d) => Object.values(d.users).find((u) => u.email === email).id) };
}

async function plan(c, request = BENCHMARK_REQUEST) {
  return c.req('POST', '/advisor/plan', { form: { request } });
}

function resetBeta() {
  store.update((d) => { delete d.beta; d.feedback = []; });
}

before(async () => {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-beta-tc-')) } });
  app.locals.advisorFetch = fakeFetch();
  app.locals.advisorToday = TODAY;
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

/* ---------------- Invitations ---------------- */

test('[REQ-22][TC-REQ22-001] owner invites a tester; the link works once and only the hash is stored', async (t) => {
  recordCase(t, { input: 'Owner creates an invite for "Ana", ana@example.test on the Planning Desk; Ana opens the link (Discover with a hello), taps Register and joins with one tap (no password); the link is opened again', expected: 'A one-time link is shown once; the store holds only a sha256 hash, never the token; the link opens Discover with "Hi Ana" and a Register button to the join step; Ana gets a tester account with her nickname, no password, and is signed in; the second use is refused', mode: 'MOCKED' });
  resetBeta();
  const inv = await invite('Ana', 'ana@example.test');
  const token = decodeURIComponent(inv.path.split('/').pop());
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  const stored = store.read((d) => Object.values(d.beta.invites)[0]);
  const c = client();
  const discover = await c.req('GET', inv.path);
  const page = await c.req('GET', `${inv.path}?step=join`);
  const join = await c.req('POST', inv.path, { form: {} });
  const account = await c.req('GET', '/advisor/account');
  const again = await client().req('GET', inv.path);
  const againPost = await client().req('POST', inv.path, { form: { password: PASSWORD } });
  const got = {
    linkShown: Boolean(inv.path), tokenInStore: raw.includes(token), hashStored: stored.tokenHash === beta.hashToken(token),
    discover: discover.status, discoverHello: /Hi Ana, thank you for joining us!/.test(discover.text) && discover.text.includes(`action="${inv.path}"`) && /value="ana@example.test" readonly/.test(discover.text) && />Sign me up/.test(discover.text) && /lgs-discover/.test(discover.text),
    joinPage: page.status, emailFixed: /value="ana@example.test" readonly/.test(page.text), noPasswordBox: !/type="password"/.test(page.text), join: join.status, joinTo: join.location,
    noPassword: store.read((d) => Object.values(d.users).find((u) => u.email === 'ana@example.test')?.noPassword === true),
    accountShowsBeta: /Private beta/.test(account.text) && /Welcome, Ana/.test(account.text),
    secondOpen: again.status, secondPost: againPost.status, expiresInDays: Math.round((stored.expiresAt - Date.parse(stored.createdAt)) / 86400000),
  };
  recordActual(t, got);
  assert.ok(got.linkShown);
  assert.equal(got.tokenInStore, false, 'plain token never stored');
  assert.equal(got.hashStored, true);
  assert.equal(got.discover, 200);
  assert.ok(got.discoverHello, 'the invite link opens Discover with a hello and Register');
  assert.equal(got.joinPage, 200);
  assert.equal(got.emailFixed, true, 'email comes from the invite');
  assert.ok(got.noPasswordBox, 'no password needed');
  assert.equal(got.join, 303);
  assert.equal(got.joinTo, '/beta/welcome');
  assert.ok(got.noPassword);
  assert.equal(got.accountShowsBeta, true);
  assert.equal(got.secondOpen, 410, 'used link refused');
  assert.equal(got.secondPost, 410);
  assert.equal(got.expiresInDays, 7);
});

test('[REQ-22][TC-REQ22-002] wrong, expired, revoked and replaced invitation links are refused', async (t) => {
  recordCase(t, { input: 'A made-up token; an invite whose 7 days have passed; an invite the owner revoked; an invite the owner replaced with a new link', expected: 'Made-up link: 404; expired: 410 "has expired"; revoked: 410; replaced (old link): 410 and the new link works; none of them creates an account; statuses show Expired, Revoked, Pending', mode: 'MOCKED' });
  resetBeta();
  const wrong = await client().req('GET', `/beta/join/${'x'.repeat(43)}`);
  const old = await invite('Ben', 'ben@example.test');
  store.update((d) => { Object.values(d.beta.invites)[0].expiresAt = Date.now() - 1000; });
  const expired = await client().req('POST', old.path, { form: { password: PASSWORD } });
  const cy = await invite('Cy', 'cy@example.test');
  const cyId = store.read((d) => Object.values(d.beta.invites).find((i) => i.email === 'cy@example.test').id);
  const replace = await owner().req('POST', `/planning-desk/testers/invites/${cyId}/replace`);
  const newPath = new URL(replace.text.match(/value="(https?:\/\/[^"]+\/beta\/join\/[^"]+)"/)[1]).pathname;
  const oldCy = await client().req('GET', cy.path);
  const dee = await invite('Dee', 'dee2@example.test');
  const deeId = store.read((d) => Object.values(d.beta.invites).find((i) => i.email === 'dee2@example.test').id);
  await owner().req('POST', `/planning-desk/testers/invites/${deeId}/cancel`);
  const revoked = await client().req('GET', dee.path);
  const page = (await owner().req('GET', '/planning-desk/testers')).text;
  const users = store.read((d) => Object.values(d.users).filter((u) => /ben@|cy@|dee2@/.test(u.email)).length);
  const got = { wrong: wrong.status, expired: expired.status, expiredText: /expired/.test(expired.text), replaceShown: /New link ready/.test(replace.text), oldLinkAfterReplace: oldCy.status, newLinkWorks: (await client().req('GET', newPath)).status, revoked: revoked.status, accountsCreated: users, statuses: ['Expired', 'Revoked', 'Pending'].filter((x) => page.includes(`>${x}</span>`)) };
  recordActual(t, got);
  assert.equal(got.wrong, 404);
  assert.equal(got.expired, 410);
  assert.ok(got.expiredText);
  assert.ok(got.replaceShown);
  assert.equal(got.oldLinkAfterReplace, 410);
  assert.equal(got.newLinkWorks, 200);
  assert.equal(got.revoked, 410);
  assert.equal(got.accountsCreated, 0);
  assert.deepEqual(got.statuses, ['Expired', 'Revoked', 'Pending']);
});

test('[REQ-22][TC-REQ22-003] knowing an email address is not enough to get in', async (t) => {
  recordCase(t, { input: 'An invite for dee@example.test exists. A stranger tries open sign-up with that email, signs in with it and a guessed password, and plans a trip', expected: 'Open sign-up is closed (403, private beta message); sign-in fails (401); planning is refused (403); no account is created', mode: 'MOCKED' });
  resetBeta();
  await invite('Dee', 'dee@example.test');
  const s = client();
  const signupPage = await s.req('GET', '/advisor/signup');
  const signup = await s.req('POST', '/advisor/signup', { form: { email: 'dee@example.test', password: 'guessed-password-1', name: 'x' } });
  const signin = await s.req('POST', '/advisor/signin', { form: { email: 'dee@example.test', password: 'guessed-password-1' } });
  const p = await plan(s);
  const got = { signupPageNotice: /private beta/.test(signupPage.text), signup: signup.status, signin: signin.status, plan: p.status, account: store.read((d) => Object.values(d.users).some((u) => u.email === 'dee@example.test')) };
  recordActual(t, got);
  assert.ok(got.signupPageNotice);
  assert.equal(got.signup, 403);
  assert.equal(got.signin, 401);
  assert.equal(got.plan, 403);
  assert.equal(got.account, false);
});

test('[REQ-22][TC-REQ22-004] visitors see the homepage but only invited testers can plan', async (t) => {
  recordCase(t, { input: 'A visitor opens / and asks for a trip (Discover, /advisor/plan, JSON APIs); an account made before the beta (not invited) tries too; the owner plans', expected: 'Homepage 200; every planning route refuses visitors and non-invited accounts with the private-beta message; no trip is created; the owner can still plan', mode: 'MOCKED' });
  resetBeta();
  store.update((d) => { d.users.legacy1 = { id: 'legacy1', email: 'legacy@example.test', name: '', role: 'customer', plan: 'free', createdAt: new Date().toISOString(), ...require('../src/advisor/accounts').hashPassword(PASSWORD) }; });
  // hashPassword returns {salt, hash}; accounts expect passwordHash
  store.update((d) => { d.users.legacy1.passwordHash = d.users.legacy1.hash; delete d.users.legacy1.hash; });
  const before = store.read((d) => Object.keys(d.trips).length);
  const v = client();
  const home = await v.req('GET', '/');
  const discover = await v.req('POST', '/plan', { form: { request: BENCHMARK_REQUEST } });
  const adv = await plan(v);
  const apiPlan = await v.req('POST', '/api/advisor/plan', { json: { request: BENCHMARK_REQUEST } });
  const intel = await v.req('POST', '/api/intelligence/plan', { json: { request: BENCHMARK_REQUEST } });
  const cat = await v.req('POST', '/advisor/trips/from-category', { form: { request: 'camping near Duluth in July', category: 'camping' } });
  const legacy = client();
  await legacy.req('POST', '/advisor/signin', { form: { email: 'legacy@example.test', password: PASSWORD } });
  const legacyPlan = await plan(legacy);
  const after = store.read((d) => Object.keys(d.trips).length);
  const ownerPlan = await plan(owner());
  const got = { homeNotice: /Thank you for stopping by/.test(home.text) && /action="\/beta\/register"/.test(home.text) && !/sign in with the account you made from your invitation/.test(home.text), home: home.status, discover: discover.status, discoverMsg: /Please sign up as a beta tester first/.test(discover.text) && !/data-gate-msg hidden/.test(discover.text), adv: adv.status, apiPlan: apiPlan.status, intel: intel.status, cat: cat.status, legacySignedIn: Boolean(legacy.jar.tia_session || Object.keys(legacy.jar).some((k) => /session/.test(k))), legacyPlan: legacyPlan.status, tripsCreated: after - before, ownerPlan: ownerPlan.status };
  recordActual(t, got);
  assert.equal(got.home, 200);
  assert.ok(got.homeNotice, 'visitors are told about the private beta');
  for (const k of ['discover', 'adv', 'apiPlan', 'intel', 'cat', 'legacyPlan']) assert.equal(got[k], 403, `${k} refused`);
  assert.ok(got.discoverMsg);
  assert.equal(got.tripsCreated, 0);
  assert.equal(got.ownerPlan, 303, 'owner can plan');
});

test('[REQ-22][TC-REQ22-005] tester capacity: 15 places by default, owner can change it, expired and revoked invites free a place', async (t) => {
  recordCase(t, { input: 'Owner invites 16 people; one invite expires and one is revoked, then 2 more are invited; then the owner raises the maximum to 20', expected: 'Invites 1 to 15 work, the 16th is refused with "The beta is full"; an expired and a revoked invite each free a place; after raising the maximum, more invites work; no code change needed', mode: 'MOCKED' });
  resetBeta();
  const results = [];
  for (let i = 1; i <= 16; i += 1) results.push((await invite(`T${i}`, `t${i}@example.test`)).status);
  const full = await invite('T16', 't16@example.test');
  const pageFull = (await owner().req('GET', '/planning-desk/testers')).text;
  store.update((d) => { Object.values(d.beta.invites).find((i) => i.email === 't1@example.test').expiresAt = Date.now() - 1000; });
  const t2 = store.read((d) => Object.values(d.beta.invites).find((i) => i.email === 't2@example.test').id);
  await owner().req('POST', `/planning-desk/testers/invites/${t2}/cancel`);
  const afterFree = [(await invite('T16', 't16@example.test')).status, (await invite('T17', 't17@example.test')).status, (await invite('T18', 't18@example.test')).status];
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '1', maxTesters: '20', inviteOnly: 'on' } });
  const afterRaise = await invite('T18', 't18@example.test');
  const got = { defaultMax: beta.DEFAULT_MAX_TESTERS, statuses: results, fullMessage: /The beta is full/.test(full.text), fullBanner: /all 15 places are taken/.test(pageFull), afterFree, afterRaise: afterRaise.status };
  recordActual(t, got);
  assert.equal(got.defaultMax, 15);
  assert.deepEqual(got.statuses, [...Array(15).fill(200), 400]);
  assert.ok(got.fullMessage);
  assert.ok(got.fullBanner);
  assert.deepEqual(got.afterFree, [200, 200, 400], 'two places freed, third still full');
  assert.equal(got.afterRaise, 200);
});

test('[REQ-22][TC-REQ22-016] no duplicate invitations for the same email', async (t) => {
  recordCase(t, { input: 'Owner invites rae@example.test twice (also with different capitals); Rae registers; owner invites her again; another tester is revoked and invited again', expected: 'The second invite is refused ("already has a pending invitation"); after she registers a new invite is refused ("already a registered tester"); a revoked tester is pointed to "Give access back"; only one invitation record exists for Rae', mode: 'MOCKED' });
  resetBeta();
  const first = await invite('Rae', 'rae@example.test');
  const dup = await invite('Rae', 'Rae@Example.test');
  await client().req('POST', first.path, { form: { password: PASSWORD } });
  const afterJoin = await invite('Rae', 'rae@example.test');
  const sam = await newTester('Sam', 'sam@example.test');
  await owner().req('POST', `/planning-desk/testers/${sam.userId}/revoke`);
  const revokedAgain = await invite('Sam', 'sam@example.test');
  const got = { first: first.status, dup: dup.status, dupMsg: /already has a pending invitation/.test(dup.text), afterJoin: afterJoin.status, afterJoinMsg: /already a registered tester/.test(afterJoin.text), revokedAgain: revokedAgain.status, revokedMsg: /Give access back/.test(revokedAgain.text), raeInvites: store.read((d) => Object.values(d.beta.invites).filter((i) => i.email === 'rae@example.test').length) };
  recordActual(t, got);
  assert.equal(got.first, 200);
  assert.equal(got.dup, 400);
  assert.ok(got.dupMsg);
  assert.equal(got.afterJoin, 400);
  assert.ok(got.afterJoinMsg);
  assert.equal(got.revokedAgain, 400);
  assert.ok(got.revokedMsg);
  assert.equal(got.raeInvites, 1);
});

test('[REQ-22][TC-REQ22-017] beta activity summary and journey match the stored data', async (t) => {
  recordCase(t, { input: 'Stored data: 4 invitations (1 still pending); 3 testers register; 2 create a trip; 1 saves a trip; 1 sends feedback; 1 was last active 10 days ago. Owner opens Beta Testers', expected: 'Summary: max 15, pending 1, registered 3, with a trip 2, trips created 2, active in 7 days 2, feedback 1. Journey: 4 → 3 → 2 → 1 → 1. Each tester row matches; activity lists event types only', mode: 'MOCKED' });
  resetBeta();
  const a = await newTester('Ada', 'ada@example.test');
  const b = await newTester('Bo', 'bo@example.test');
  const c = await newTester('Cal', 'cal@example.test');
  await invite('Dot', 'dot@example.test');
  const aTrip = (await plan(a.c)).location.split('?')[0];
  await plan(b.c);
  await a.c.req('POST', `${aTrip}/save`);
  await b.c.req('POST', '/advisor/account/feedback', { form: { rating: '5', message: 'great' } });
  store.update((d) => { d.beta.testers[c.userId].lastActiveAt = new Date(Date.now() - 10 * 86400000).toISOString(); });
  const page = (await owner().req('GET', '/planning-desk/testers')).text;
  const data = beta.overview();
  const tileVal = (label) => (page.match(new RegExp(`<span class="ui-lbl">${label}</span><b>([^<]*)</b>`)) || [])[1];
  const got = {
    summary: data.summary,
    tiles: { max: tileVal('Maximum testers'), pending: tileVal('Invitations pending'), registered: tileVal('Registered testers'), withTrip: tileVal('Testers with a trip'), trips: tileVal('Trips created'), active7d: tileVal('Active in last 7 days'), feedback: tileVal('Feedback received') },
    journey: data.journey.map((j) => j.n),
    adaRow: data.testers.find((x) => x.nickname === 'Ada') && (({ tripsTotal, savedTrips, feedback }) => ({ tripsTotal, savedTrips, feedback }))(data.testers.find((x) => x.nickname === 'Ada')),
    adaEvents: data.testers.find((x) => x.nickname === 'Ada').activity.map((e) => e.type),
    eventKeys: [...new Set(data.testers.flatMap((x) => x.activity.flatMap((e) => Object.keys(e))))],
  };
  recordActual(t, got);
  assert.deepEqual(got.tiles, { max: '15', pending: '1', registered: '3', withTrip: '2', trips: '2', active7d: '2', feedback: '1' });
  assert.deepEqual(got.journey, [4, 3, 2, 1, 1]);
  assert.deepEqual(got.adaRow, { tripsTotal: 1, savedTrips: 1, feedback: 0 });
  assert.deepEqual(got.adaEvents, ['trip_saved', 'trip_created', 'registered']);
  assert.deepEqual(got.eventKeys.sort(), ['at', 'type']);
});

test('[REQ-22][TC-REQ22-006] one free trip per tester; reopening, chatting and saving do not use another', async (t) => {
  recordCase(t, { input: 'A tester plans one trip, reopens it, sends a chat message, saves it, then tries a second new trip; the owner sets the limit to 2', expected: 'First trip created; reopen, chat and save work and do not count; second new trip refused (429, "used your free trip"); after the owner sets 2, one more trip is allowed', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '1', maxTesters: '15', inviteOnly: 'on' } });
  const { c, userId } = await newTester('Eve', 'eve@example.test');
  const first = await plan(c);
  const tripUrl = first.location.split('?')[0];
  const reopen = await c.req('GET', tripUrl);
  const chat = await c.req('POST', `${tripUrl}/messages`, { form: { message: 'What if our budget is $2,300?' } });
  const save = await c.req('POST', `${tripUrl}/save`);
  const counted = beta.testerRecord(userId).tripsCreated;
  const second = await plan(c, `${BENCHMARK_REQUEST} Second idea.`);
  const discover = await c.req('POST', '/plan', { form: { request: 'Camping in Minnesota next July for two adults' } });
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '2', maxTesters: '5', inviteOnly: 'on' } });
  const third = await plan(c, `${BENCHMARK_REQUEST} Third idea.`);
  const got = { first: first.status, reopen: reopen.status, chat: chat.status, save: save.status, saveFlash: /Your%20trip%20is%20saved/.test(save.location || ''), countedAfterEdits: counted, second: second.status, secondMsg: /free trip/.test(second.text), discoverAtLimit: discover.status, afterOwnerRaise: third.status };
  recordActual(t, got);
  assert.equal(got.first, 303);
  assert.equal(got.reopen, 200);
  assert.equal(got.chat, 303);
  assert.equal(got.save, 303);
  assert.ok(got.saveFlash, 'clear save confirmation');
  assert.equal(got.countedAfterEdits, 1);
  assert.equal(got.second, 429);
  assert.ok(got.secondMsg);
  assert.equal(got.discoverAtLimit, 429);
  assert.equal(got.afterOwnerRaise, 303);
});

test('[REQ-22][TC-REQ22-007] testers never see each other\'s trips', async (t) => {
  recordCase(t, { input: 'Testers Fay and Gus each plan a trip; each tries to open, chat on, save, export and read the other\'s trip by direct URL and JSON API', expected: 'Every attempt on the other tester\'s trip answers 404; My Trips lists only their own trip', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '1', maxTesters: '5', inviteOnly: 'on' } });
  const fay = await newTester('Fay', 'fay@example.test');
  const gus = await newTester('Gus', 'gus@example.test');
  const fTrip = (await plan(fay.c)).location.split('?')[0];
  const gTrip = (await plan(gus.c)).location.split('?')[0];
  const gId = gTrip.split('/').pop();
  const attempts = {
    open: (await fay.c.req('GET', gTrip)).status,
    chat: (await fay.c.req('POST', `${gTrip}/messages`, { form: { message: 'hi' } })).status,
    save: (await fay.c.req('POST', `${gTrip}/save`)).status,
    export: (await fay.c.req('GET', `${gTrip}/export`)).status,
    api: (await fay.c.req('GET', `/api/advisor/trips/${gId}`)).status,
    apiChat: (await fay.c.req('POST', `/api/advisor/trips/${gId}/messages`, { json: { message: 'hi' } })).status,
  };
  const fayList = (await fay.c.req('GET', '/advisor/trips')).text;
  const got = { attempts, fayListHasOwn: fayList.includes(fTrip.split('/').pop()), fayListHasGus: fayList.includes(gId) };
  recordActual(t, got);
  for (const [k, v] of Object.entries(attempts)) assert.equal(v, 404, `${k} refused`);
  assert.ok(got.fayListHasOwn);
  assert.equal(got.fayListHasGus, false);
});

test('[REQ-22][TC-REQ22-008] owner tools stay Super Admin only (pages, direct links and APIs)', async (t) => {
  recordCase(t, { input: 'A tester and a visitor open the Planning Desk (all sections incl. Beta testers), Test Center, its API, the old admin page, and post owner actions (invite, settings, revoke)', expected: 'Every request is refused (401/403); tester pages carry no owner links; the owner opens Beta testers (200)', mode: 'MOCKED' });
  resetBeta();
  const tester = await newTester('Hal', 'hal@example.test');
  const urls = ['/planning-desk', '/planning-desk/testers', '/planning-desk/insights', '/planning-desk/providers', '/planning-desk/evidence', '/planning-desk/backlog', '/test-center', '/api/test-center/summary', '/advisor/admin'];
  const posts = ['/planning-desk/testers/invite', '/planning-desk/testers/settings', `/planning-desk/testers/${tester.userId}/revoke`, `/planning-desk/testers/${tester.userId}/reset`];
  const out = {};
  for (const who of [['tester', tester.c], ['visitor', client()]]) {
    for (const u of urls) out[`${who[0]} GET ${u}`] = (await who[1].req('GET', u)).status;
    for (const u of posts) out[`${who[0]} POST ${u}`] = (await who[1].req('POST', u, { form: { nickname: 'x', email: 'x@example.test', tripLimit: '99', maxTesters: '50' } })).status;
  }
  const pages = ['/', '/advisor/trips', '/my-tasks', '/companion', '/help', '/advisor/account'];
  const ownerLinks = [];
  for (const p of pages) if (/href="\/(planning-desk|test-center|advisor\/admin)/.test((await tester.c.req('GET', p)).text)) ownerLinks.push(p);
  const ownerPage = await owner().req('GET', '/planning-desk/testers');
  const got = { refused: Object.values(out).every((s) => s === 401 || s === 403), out, ownerLinks, ownerPage: ownerPage.status, settingsUnchanged: beta.settings().tripLimit === 10, stillActive: beta.testerRecord(tester.userId).status === 'active' };
  recordActual(t, got);
  assert.ok(got.refused, JSON.stringify(out));
  assert.deepEqual(ownerLinks, []);
  assert.equal(got.ownerPage, 200);
  assert.ok(got.settingsUnchanged);
  assert.ok(got.stillActive);
});

test('[REQ-22][TC-REQ22-009] "Reset my test data" deletes trips and tasks but keeps the account and access', async (t) => {
  recordCase(t, { input: 'Tester Ivy plans a trip and ticks a task; another tester Jo plans a trip; Ivy resets without ticking the confirm box, then with it', expected: 'Without confirmation nothing is deleted; with it Ivy\'s trips, tasks and search history are gone; she is still signed in and still a tester; Jo\'s trip is untouched', mode: 'MOCKED' });
  resetBeta();
  const ivy = await newTester('Ivy', 'ivy@example.test');
  const jo = await newTester('Jo', 'jo@example.test');
  const ivyTrip = (await plan(ivy.c)).location.split('?')[0].split('/').pop();
  store.update((d) => { d.trips[ivyTrip].taskState = { passport: { done: true } }; });
  const joTrip = (await plan(jo.c)).location.split('?')[0].split('/').pop();
  const noConfirm = await ivy.c.req('POST', '/advisor/account/reset', { form: {} });
  const keptWithout = store.read((d) => Boolean(d.trips[ivyTrip]));
  const reset = await ivy.c.req('POST', '/advisor/account/reset', { form: { confirm: 'yes' } });
  const account = await ivy.c.req('GET', '/advisor/account');
  const got = {
    keptWithoutConfirm: keptWithout, reset: reset.status, confirmation: /test%20data%20was%20reset/.test(reset.location || ''),
    ivyTrips: store.read((d) => Object.values(d.trips).filter((x) => x.ownerKey === `user:${ivy.userId}`).length),
    ivySearches: store.read((d) => d.searches.filter((s) => s.ownerKey === `user:${ivy.userId}`).length),
    stillSignedIn: account.status === 200, stillTester: beta.testerRecord(ivy.userId)?.status === 'active', joTripKept: store.read((d) => Boolean(d.trips[joTrip])),
    noConfirmStatus: noConfirm.status,
  };
  recordActual(t, got);
  assert.ok(got.keptWithoutConfirm);
  assert.ok(got.confirmation);
  assert.equal(got.ivyTrips, 0);
  assert.equal(got.ivySearches, 0);
  assert.ok(got.stillSignedIn);
  assert.ok(got.stillTester);
  assert.ok(got.joTripKept);
});

test('[REQ-22][TC-REQ22-010] "Delete my account and data" removes everything and ends access', async (t) => {
  recordCase(t, { input: 'Tester Kim (with a trip and feedback) deletes her account with password and confirmation; another tester Lou keeps hers; Kim tries to sign in and reuse her invite link', expected: 'Kim\'s account, trips, feedback and tester record are gone; the confirmation page says so; she cannot sign in or rejoin with the used link; Lou\'s data is untouched', mode: 'MOCKED' });
  resetBeta();
  const kim = await newTester('Kim', 'kim@example.test');
  const lou = await newTester('Lou', 'lou@example.test');
  await plan(kim.c);
  const louTrip = (await plan(lou.c)).location.split('?')[0].split('/').pop();
  await kim.c.req('POST', '/advisor/account/feedback', { form: { rating: '4', message: 'Nice' } });
  const del = await kim.c.req('POST', '/advisor/account/delete', { form: { password: PASSWORD, confirm: 'yes' } });
  const done = await kim.c.req('GET', del.location);
  const signin = await client().req('POST', '/advisor/signin', { form: { email: 'kim@example.test', password: PASSWORD } });
  const rejoin = await client().req('GET', kim.path);
  const got = {
    deleted: del.status, confirmation: /account and all its data were deleted/.test(done.text),
    user: store.read((d) => Boolean(d.users[kim.userId])), trips: store.read((d) => Object.values(d.trips).filter((x) => x.ownerKey === `user:${kim.userId}`).length),
    feedback: store.read((d) => d.feedback.filter((f) => f.userId === kim.userId).length), testerRecord: beta.testerRecord(kim.userId),
    emailLeftInInvites: JSON.stringify(store.read((d) => d.beta.invites)).includes('kim@example.test'), activityLeft: store.read((d) => (d.beta.activity || []).filter((x) => x.userId === kim.userId).length),
    signin: signin.status, rejoin: rejoin.status, louTrip: store.read((d) => Boolean(d.trips[louTrip])), louActive: beta.testerRecord(lou.userId)?.status === 'active',
  };
  recordActual(t, got);
  assert.equal(got.deleted, 303);
  assert.ok(got.confirmation);
  assert.equal(got.user, false);
  assert.equal(got.trips, 0);
  assert.equal(got.feedback, 0);
  assert.equal(got.testerRecord, null);
  assert.equal(got.emailLeftInInvites, false);
  assert.equal(got.activityLeft, 0, 'activity events deleted with the account');
  assert.equal(got.signin, 401);
  assert.equal(got.rejoin, 410);
  assert.ok(got.louTrip);
  assert.ok(got.louActive);
});

test('[REQ-22][TC-REQ22-011] owner revokes and resets a tester; a revoked tester is signed out at once', async (t) => {
  recordCase(t, { input: 'Tester Max plans his one trip; the owner resets his trip data, then revokes him, then gives access back', expected: 'Reset deletes his trips and gives the free trip back; revoke signs him out (his next page is signed out), sign-in is refused with "access has ended", planning refused; restore lets him sign in again', mode: 'MOCKED' });
  resetBeta();
  const max = await newTester('Max', 'max@example.test');
  await plan(max.c);
  await owner().req('POST', `/planning-desk/testers/${max.userId}/reset`);
  const afterReset = { trips: store.read((d) => Object.values(d.trips).filter((x) => x.ownerKey === `user:${max.userId}`).length), counter: beta.testerRecord(max.userId).tripsCreated };
  await owner().req('POST', `/planning-desk/testers/${max.userId}/revoke`);
  const sessions = store.read((d) => Object.values(d.sessions).filter((s) => s.userId === max.userId).length);
  const account = await max.c.req('GET', '/advisor/account');
  const signin = await client().req('POST', '/advisor/signin', { form: { email: 'max@example.test', password: PASSWORD } });
  const p = await plan(max.c);
  await owner().req('POST', `/planning-desk/testers/${max.userId}/restore`);
  const back = await client().req('POST', '/advisor/signin', { form: { email: 'max@example.test', password: PASSWORD } });
  const got = { afterReset, sessionsAfterRevoke: sessions, accountRedirect: account.status, signin: signin.status, signinMsg: /access to the private beta has ended/.test(signin.text), plan: p.status, restoredSignin: back.status };
  recordActual(t, got);
  assert.deepEqual(got.afterReset, { trips: 0, counter: 0 });
  assert.equal(got.sessionsAfterRevoke, 0);
  assert.equal(got.accountRedirect, 303, 'signed out');
  assert.equal(got.signin, 403);
  assert.ok(got.signinMsg);
  assert.equal(got.plan, 403);
  assert.equal(got.restoredSignin, 303);
});

test('[REQ-22][TC-REQ22-012] Beta testers table shows the agreed columns and nothing private (no tokens, passwords or conversations)', async (t) => {
  recordCase(t, { input: 'Tester Nia plans a trip with a private sentence and chats; owner opens Planning Desk > Beta testers', expected: 'Her row shows nickname, email, registration date, last activity, status, trips created, saved trips, categories and feedback count; her feedback message is readable in "Feedback messages" (owner request 2026-12-05); the page has no request or chat text, no password hash or salt, no invite token hash, and no link for her used invitation', mode: 'MOCKED' });
  resetBeta();
  const nia = await newTester('Nia', 'nia@example.test');
  const secret = 'Our private anniversary surprise';
  const tripUrl = (await plan(nia.c, `${BENCHMARK_REQUEST} ${secret}.`)).location.split('?')[0];
  await nia.c.req('POST', `${tripUrl}/messages`, { form: { message: 'zebra-chat-marker please' } });
  await nia.c.req('POST', '/advisor/account/feedback', { form: { message: 'feedback-marker' } });
  const page = (await owner().req('GET', '/planning-desk/testers')).text;
  const u = store.read((d) => d.users[nia.userId]);
  const inv = store.read((d) => Object.values(d.beta.invites)[0]);
  const got = {
    nickname: page.includes('Nia'), email: page.includes('nia@example.test'), status: />Active</.test(page), trips: /data-label="Trips created">1</.test(page), saved: /data-label="Saved trips">0</.test(page), registered: /data-label="Registered">\d{4}-\d\d-\d\d</.test(page), lastActive: /data-label="Last active">\d{4}-\d\d-\d\d</.test(page), feedbackCount: /data-label="Feedback">1</.test(page), categories: /data-label="Explored">(?!none)[A-Z]/.test(page) && !page.includes('[object'),
    feedbackShown: page.includes('feedback-marker') && /Nia \(tester\)/.test(page),
    leaks: { request: page.includes(secret), chat: page.includes('zebra-chat-marker'), hash: page.includes(u.passwordHash), salt: page.includes(u.salt), inviteHash: page.includes(inv.tokenHash), joinLink: /\/beta\/join\//.test(page) },
  };
  recordActual(t, got);
  for (const k of ['nickname', 'email', 'status', 'trips', 'saved', 'registered', 'lastActive', 'feedbackCount', 'categories', 'feedbackShown']) assert.ok(got[k], k);
  assert.ok(Object.values(got.leaks).every((v) => v === false), JSON.stringify(got.leaks));
});

/* ---------------- Architecture protection ---------------- */

test('[REQ-22][TC-REQ22-013] category routing and the frozen engine still work with the beta gate on', async (t) => {
  recordCase(t, { input: 'A tester asks Discover for camping (single category) and for cruise vs Mexico (multi); the engine files are hashed', expected: 'Camping routes to the camping engine (redirect to the camping tab with the request); cruise vs Mexico gets one Advisor report with options and price labels; no engine file changed since baseline 4fcee34', mode: 'MOCKED' });
  resetBeta();
  const ola = await newTester('Ola', 'ola@example.test');
  const camping = await ola.c.req('POST', '/plan', { form: { request: 'Camping in Minnesota next July for two adults, tent site near a lake. Leaving from MSP.' } });
  const multi = await ola.c.req('POST', '/plan', { form: { request: `${BENCHMARK_REQUEST} Leaving from MSP.` } });
  const trip = multi.location ? store.read((d) => d.trips[multi.location.split('?')[0].split('/').pop()]) : null;
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'engineFreeze.json'), 'utf8'));
  const changed = Object.entries(manifest.files).filter(([f, h]) => !fs.existsSync(path.join(__dirname, '..', f)) || crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', f))).digest('hex') !== h).map(([f]) => f);
  const got = { camping: camping.status, campingTarget: camping.location, multi: multi.status, options: trip?.report?.options?.length || 0, labels: [...new Set(JSON.stringify(trip?.report || {}).match(/\b(ADVERTISED|ESTIMATED|UNVERIFIED|UNAVAILABLE|VERIFIED_LIVE)\b/g) || [])], changed };
  recordActual(t, got);
  assert.equal(got.camping, 303);
  assert.match(String(got.campingTarget), /tab=camping/);
  assert.equal(got.multi, 303);
  assert.ok(got.options >= 2);
  assert.ok(got.labels.length >= 1);
  assert.deepEqual(got.changed, []);
});

test('[REQ-22][TC-REQ22-014] privacy page explains the beta data in plain words', async (t) => {
  recordCase(t, { input: 'GET /privacy', expected: 'A "Private beta" section says what is collected, why email is needed, what activity is recorded, how long test data is kept, how to reset or delete, and that there are no bookings or payments', mode: 'MOCKED' });
  const page = (await client().req('GET', '/advisor/privacy')).text;
  const sec = (page.match(/<section class="beta-privacy"[\s\S]*?<\/section>/) || [''])[0];
  const got = { collected: /What we collect from testers/.test(sec), email: /Why we need your email/.test(sec), activity: /What activity we record/.test(sec), retention: /How long test data is kept/.test(sec), resetDelete: /Reset my test data/.test(sec) && /Delete my account and data/.test(sec), noPayments: /no bookings, no payments/.test(sec) };
  recordActual(t, got);
  for (const [k, v] of Object.entries(got)) assert.ok(v, k);
});

test('[REQ-22][TC-REQ22-015] one "Need help?" button opens website help or the trip advisor; Save my trip is easy to find (phone and desktop)', async (t) => {
  recordCase(t, { input: 'Chromium at 390 and 1280 px: a tester opens their trip page, counts floating buttons, opens "Need help?", picks "Talk to my Travel Advisor", then saves the trip', expected: 'Exactly one floating help button; the panel offers both choices; the advisor choice opens the trip chat; "Save my trip" is visible in the first screen and saving shows a clear confirmation; no sideways scrolling or script errors', mode: 'NONE' });
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  resetBeta();
  const pia = await newTester('Pia', 'pia@example.test');
  const tripUrl = (await plan(pia.c)).location.split('?')[0];
  const cookies = Object.entries(pia.c.jar).map(([name, value]) => ({ name, value, url: base }));
  const out = {};
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
    await ctx.addCookies(cookies);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}${tripUrl}`);
    const visibleFloating = await page.evaluate(() => [...document.querySelectorAll('.help-launch, .chat-toggle')].filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; }).length);
    const save = page.locator('.save-trip-btn');
    const saveVisible = await save.isVisible();
    const saveInView = await save.evaluate((el) => el.getBoundingClientRect().top < window.innerHeight);
    await page.click('.help-launch');
    const choices = await page.locator('.help-choice').allInnerTexts();
    await page.click('[data-open-advisor]');
    const chatOpen = await page.evaluate(() => document.getElementById('chat').classList.contains('open'));
    const helpClosed = await page.evaluate(() => document.getElementById('help-panel').hidden);
    if (width === 390) {
      const dir = process.env.TEST_CENTER_EVIDENCE_DIR;
      if (dir) await page.screenshot({ path: path.join(dir, 'TC-REQ22-015-advisor-open-390.png') });
    }
    await page.click('.chat-toggle');
    await page.click('.save-trip-btn');
    await page.waitForLoadState('load');
    const flash = await page.locator('.flash').first().innerText().catch(() => '');
    const saved = await page.locator('.save-trip-btn').innerText();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    const dir = process.env.TEST_CENTER_EVIDENCE_DIR;
    if (dir) await page.screenshot({ path: path.join(dir, `TC-REQ22-015-saved-${width}.png`) });
    out[width] = { visibleFloating, saveVisible, saveInView, choices: choices.map((c) => c.split('\n')[0]), chatOpen, helpClosed, flash, saved, overflow, errors };
    await ctx.close();
  }
  recordActual(t, out);
  for (const r of Object.values(out)) {
    assert.equal(r.visibleFloating, 1, 'one floating button');
    assert.ok(r.saveVisible && r.saveInView, 'Save my trip visible');
    assert.deepEqual(r.choices, ['Help using Let\'s Go Somewhere', 'Talk to my Travel Advisor']);
    assert.ok(r.chatOpen && r.helpClosed, 'advisor chat opens from Need help');
    assert.match(r.flash, /Your trip is saved/);
    assert.match(r.saved, /Saved to My Trips/);
    assert.equal(r.overflow, false);
    assert.deepEqual(r.errors, []);
  }
});

test('[REQ-22][TC-REQ22-018] Beta Testers page works on a phone and a desktop (browser)', async (t) => {
  recordCase(t, { input: 'Chromium at 390 and 1280 px: the owner opens Planning Desk > Beta Testers with 2 testers and 1 pending invite, opens a tester\'s Activity, and creates an invitation', expected: 'Summary, journey, tester table and invitations are visible; Activity opens; the link box and Copy button appear; no sideways scrolling or script errors', mode: 'NONE' });
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  resetBeta();
  const a = await newTester('Uma', 'uma@example.test');
  await newTester('Vic', 'vic@example.test');
  await plan(a.c);
  await invite('Wes', 'wes@example.test');
  const out = {};
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, httpCredentials: { username: 'admin', password: 'test-only-admin-password' } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/planning-desk/testers`);
    const tiles = await page.locator('.lgs-beta-stats .lgs-stat').count();
    const journey = await page.locator('.lgs-funnel li').count();
    const rows = await page.locator('.lgs-testers-table tbody tr').count();
    const closedAtStart = await page.locator('details.lgs-fold').evaluateAll((els) => els.every((el) => !el.open));
    await page.locator('#testers-list > summary').click();
    await page.locator('.lgs-activity summary').first().click();
    const activityOpen = await page.locator('.lgs-activity').first().evaluate((el) => el.open);
    const overflowList = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    const dir = process.env.TEST_CENTER_EVIDENCE_DIR;
    if (dir) await page.screenshot({ path: path.join(dir, `TC-REQ22-018-testers-${width}.png`) });
    await page.fill('input[name=nickname]', `X${width}`);
    await page.fill('input[name=email]', `x${width}@example.test`);
    await page.click('text=Create invitation link');
    await page.waitForLoadState('load');
    const linkBox = await page.locator('.lgs-invite-ok [data-copy-src]').isVisible();
    const copyBtn = await page.locator('.lgs-invite-ok [data-copy]').isVisible();
    const overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    out[width] = { tiles, journey, rows, closedAtStart, activityOpen, linkBox, copyBtn, overflow: overflowList || overflowAfter, errors };
    await ctx.close();
  }
  recordActual(t, out);
  for (const r of Object.values(out)) {
    assert.equal(r.tiles, 8);
    assert.equal(r.journey, 5);
    assert.equal(r.rows, 2);
    assert.ok(r.closedAtStart, 'sections start closed');
    assert.ok(r.activityOpen);
    assert.ok(r.linkBox && r.copyBtn);
    assert.equal(r.overflow, false);
    assert.deepEqual(r.errors, []);
  }
});

/* ---------------- Owner requests 2026-12-05 ---------------- */

test('[REQ-22][TC-REQ22-019] the link of every pending invitation stays copyable for the owner, stored only encrypted', async (t) => {
  recordCase(t, { input: 'Owner creates invites for Lea and Max, then opens Beta testers again later; Lea joins; an older invite made before links were kept (no encrypted copy) is in the list; a visitor and a signed-in tester open the page', expected: 'Both pending links are shown with a Copy button on later visits and work; the plain token is not in the data file; after Lea joins her link is no longer shown and its encrypted copy is deleted; the older invite says to use Replace link; visitors and testers cannot see the page', mode: 'MOCKED' });
  resetBeta();
  const lea = await invite('Lea', 'lea@example.test');
  const max = await invite('Max', 'max@example.test');
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  const later = (await owner().req('GET', '/planning-desk/testers')).text;
  const shown = (p) => later.includes(`${base}${p}`);
  const got = { leaShown: shown(lea.path), maxShown: shown(max.path), tokenInFile: [lea.path, max.path].some((p) => raw.includes(decodeURIComponent(p.split('/').pop()))), boxStored: store.read((d) => Object.values(d.beta.invites).every((i) => typeof i.tokenBox === 'string')) };
  await client().req('POST', lea.path, { form: { password: PASSWORD } });
  store.update((d) => { delete Object.values(d.beta.invites).find((i) => i.email === 'max@example.test').tokenBox; });
  const after = (await owner().req('GET', '/planning-desk/testers')).text;
  got.leaGoneAfterJoin = !after.includes(`${base}${lea.path}`);
  got.leaBoxDeleted = store.read((d) => !Object.values(d.beta.invites).find((i) => i.email === 'lea@example.test').tokenBox);
  got.olderHint = /older link was not saved/.test(after);
  got.maxLinkStillWorks = (await client().req('GET', max.path)).status;
  got.visitor = (await client().req('GET', '/planning-desk/testers')).status;
  const ned = await newTester('Ned', 'ned@example.test');
  got.tester = (await ned.c.req('GET', '/planning-desk/testers')).status;
  recordActual(t, got);
  assert.ok(got.leaShown && got.maxShown, 'links shown again later');
  assert.equal(got.tokenInFile, false);
  assert.ok(got.boxStored);
  assert.ok(got.leaGoneAfterJoin && got.leaBoxDeleted);
  assert.ok(got.olderHint);
  assert.equal(got.maxLinkStillWorks, 200);
  assert.ok([401, 403].includes(got.visitor) && [401, 403].includes(got.tester));
});

test('[REQ-22][TC-REQ22-020] feedback is kept when trip data is reset, and every message is readable on Beta testers', async (t) => {
  recordCase(t, { input: 'Tester Oli sends feedback on their trip and general feedback; a visitor sends general feedback; then Oli resets their test data and the owner also resets it', expected: 'All 3 messages stay in the store and appear under "Feedback messages" with who sent them; Oli\'s trip feedback now says the trip was deleted', mode: 'MOCKED' });
  resetBeta();
  const ola = await newTester('Oli', 'oli@example.test');
  const trip = (await plan(ola.c)).location.split('?')[0];
  await ola.c.req('POST', `${trip}/feedback`, { form: { rating: '4', message: 'trip-fb-marker' } });
  await ola.c.req('POST', '/advisor/account/feedback', { form: { message: 'general-fb-marker' } });
  store.update((d) => { d.feedback.push({ at: new Date().toISOString(), userId: null, tripId: null, rating: 2, message: 'visitor-fb-marker' }); });
  await ola.c.req('POST', '/advisor/account/reset', { form: { confirm: 'yes' } });
  await owner().req('POST', `/planning-desk/testers/${ola.userId}/reset`);
  const page = (await owner().req('GET', '/planning-desk/testers')).text;
  const got = {
    stored: store.read((d) => d.feedback.map((f) => f.message).sort()),
    tripsLeft: store.read((d) => Object.values(d.trips).filter((x) => x.ownerKey === `user:${ola.userId}`).length),
    shown: ['trip-fb-marker', 'general-fb-marker', 'visitor-fb-marker'].every((m) => page.includes(m)),
    who: /Oli \(tester\)/.test(page) && /Visitor \(not signed in\)/.test(page),
    deletedNote: /trip since deleted/.test(page),
  };
  recordActual(t, got);
  assert.deepEqual(got.stored, ['general-fb-marker', 'trip-fb-marker', 'visitor-fb-marker']);
  assert.equal(got.tripsLeft, 0);
  assert.ok(got.shown && got.who && got.deletedNote);
});

test('[REQ-22][TC-REQ22-021] public beta page: screenshots, helper wording, email-only sign-up; waiting list when sign-up is paused', async (t) => {
  recordCase(t, { input: 'A visitor opens /beta/register. The owner pauses public sign-up; visitors then leave an email twice (once in capitals, once through the older /beta/notify form), a bad email, and a bot fills the hidden box; the owner opens Beta testers, invites the person from the waiting list, then removes another entry', expected: 'The page is public, says it is a helper that never sells or books, shows 4 customer screenshots and asks only for an email; with sign-up paused each email goes on the waiting list once, with a date, and nobody gets an account; bad email refused; bot entry not stored; the owner sees the waiting list and can invite or remove', mode: 'MOCKED' });
  resetBeta();
  const v = client();
  const pageRes = await v.req('GET', '/beta/register');
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: 1, maxTesters: 15, inviteOnly: 'on', signupsPerDay: 10 } });
  const one = await v.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'pat@example.test' } });
  const two = await v.req('POST', '/beta/notify', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'PAT@example.test' } });
  const bad = await v.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'not-an-email' } });
  await v.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'bot@example.test', website: 'http://spam' } });
  await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'quin@example.test' } });
  const list = store.read((d) => d.beta.waitlist.map((w) => ({ ...w })));
  const desk = (await owner().req('GET', '/planning-desk/testers')).text;
  const inviteFromList = await owner().req('POST', '/planning-desk/testers/invite', { form: { nickname: 'Pat', email: 'pat@example.test' } });
  const quin = list.find((w) => w.email === 'quin@example.test');
  await owner().req('POST', `/planning-desk/testers/waitlist/${quin.id}/remove`);
  const imgs = [...pageRes.text.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  const imgStatus = await Promise.all(imgs.map(async (src) => (await fetch(`${base}${src}`)).status));
  const got = {
    status: pageRes.status, helper: /never sell trips, take bookings or take payments/.test(pageRes.text), emailOnly: (() => { const f = (pageRes.text.match(/<form method="post" action="\/beta\/register"[\s\S]*?<\/form>/) || [''])[0]; return [...f.matchAll(/name="([^"]+)"/g)].map((m) => m[1]).join(',') === 'firstName,lastName,email,password,homeAirport,homeZip,agree,website'; })(),
    imgs: imgs.length, imgStatus, noOwnerPages: !/planning-desk|privacy\.jpg|account\.jpg|admin/.test(imgs.join(' ')),
    one: one.location, two: two.location, bad: bad.status, botStored: list.some((w) => w.email === 'bot@example.test'),
    stored: list.map((w) => w.email).sort(), keys: Object.keys(list[0]).sort(), accounts: store.read((d) => Object.values(d.users).filter((u) => /pat@|quin@/.test(u.email)).length),
    deskShows: desk.includes('pat@example.test') && /Waiting list/.test(desk), invited: inviteFromList.status,
    afterRemove: store.read((d) => d.beta.waitlist.map((w) => ({ email: w.email, invited: Boolean(w.invitedAt) }))),
  };
  recordActual(t, got);
  assert.equal(got.status, 200);
  assert.ok(got.helper && got.emailOnly);
  assert.equal(got.imgs, 4);
  assert.deepEqual(got.imgStatus, [200, 200, 200, 200]);
  assert.ok(got.noOwnerPages);
  assert.equal(got.one, '/beta/register?joined=closed#signup');
  assert.equal(got.two, '/beta/register?joined=closed#signup');
  assert.equal(got.bad, 400);
  assert.equal(got.botStored, false);
  assert.deepEqual(got.stored, ['pat@example.test', 'quin@example.test']);
  assert.deepEqual(got.keys, ['at', 'email', 'id', 'invitedAt']);
  assert.equal(got.accounts, 0, 'nobody gets an account while sign-up is paused');
  assert.ok(got.deskShows);
  assert.equal(got.invited, 200);
  assert.deepEqual(got.afterRemove, [{ email: 'pat@example.test', invited: true }]);
});

/* ---------------- Public sign-up with just an email (owner decision 2026-12-05) ---------------- */

test('[REQ-22][TC-REQ22-022] the shared /beta link opens Discover; planning asks visitors to register first', async (t) => {
  recordCase(t, { input: 'A visitor opens /beta (the link for Facebook), then presses Plan my trip without JavaScript; a signed-in tester opens /beta and /beta/register', expected: '/beta shows Discover with a thank-you message, an email box with "Sign me up" instead of the trip box, and the hidden "Please sign up as a beta tester first" message; planning without registering shows that message (403) and creates no trip; a tester sees Discover with no prompt and /beta/register sends them to Discover', mode: 'MOCKED' });
  resetBeta();
  const v = client();
  const page = await v.req('GET', '/beta');
  const before = store.read((d) => Object.keys(d.trips).length);
  const tryPlan = await v.req('POST', '/plan', { form: { request: BENCHMARK_REQUEST } });
  const ted = await newTester('Ted', 'ted@example.test');
  const tedBeta = await ted.c.req('GET', '/beta');
  const tedRegister = await ted.c.req('GET', '/beta/register');
  const got = {
    status: page.status, discover: /lgs-discover/.test(page.text) && /data-beta-gate/.test(page.text), banner: /Thank you for stopping by/.test(page.text),
    emailBox: (() => { const f = (page.text.match(/<form class="ask lgs-composer lgs-signup-composer" method="post" action="\/beta\/register"[\s\S]*?<\/form>/) || [''])[0]; return [...f.matchAll(/name="([^"]+)"/g)].map((m) => m[1]).join(',') === 'firstName,lastName,email,password,homeAirport,homeZip,website' && />Sign me up/.test(f) && /placeholder="Your email address"/.test(f); })(),
    noTripBox: !/id="request"/.test(page.text), hiddenMsg: /data-gate-msg hidden/.test(page.text) && /Please sign up as a beta tester first/.test(page.text),
    plan: tryPlan.status, planMsg: /Please sign up as a beta tester first/.test(tryPlan.text) && !/data-gate-msg hidden/.test(tryPlan.text), trips: store.read((d) => Object.keys(d.trips).length) - before,
    tester: tedBeta.status, testerGate: /data-beta-gate/.test(tedBeta.text), testerRegister: tedRegister.location,
  };
  recordActual(t, got);
  assert.equal(got.status, 200);
  assert.ok(got.discover && got.banner && got.hiddenMsg);
  assert.ok(got.emailBox, 'the trip box is replaced by an email box with "Sign me up"');
  assert.ok(got.noTripBox);
  assert.equal(got.plan, 403);
  assert.ok(got.planMsg);
  assert.equal(got.trips, 0);
  assert.equal(got.tester, 200);
  assert.equal(got.testerGate, false);
  assert.equal(got.testerRegister, '/');
});

test('[REQ-22][TC-REQ22-023] sign up with just an email, get a personal link, come back and continue; an email alone never opens an account', async (t) => {
  recordCase(t, { input: 'Visitor Zoe signs up on /beta/register with only her email, plans a trip, then comes back on another device with her personal link; a stranger types Zoe\'s email on the sign-up page and on sign-in; Zoe adds a password; the owner makes a new personal link', expected: 'Zoe is signed in at once (no password, no email check), sees her personal link on the welcome and account pages, and her device remembers her for 90 days; she can plan; her personal link signs her in elsewhere and Discover offers "Continue where you left off" with her trip; the stranger is never signed in; the link is stored only as a hash plus an encrypted copy; after a new link is made the old one stops working; a revoked tester\'s link does not work', mode: 'MOCKED' });
  resetBeta();
  const zoe = client();
  const join = await zoe.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Zoe', lastName: 'Lake', email: 'Zoe.Lake@example.test' } });
  const welcome = await zoe.req('GET', '/beta/welcome');
  const m = welcome.text.match(/value="(https?:\/\/[^"]+\/beta\/me\/([^"]+))"/);
  const sess = store.read((d) => Object.values(d.sessions).find((x) => d.users[x.userId]?.email === 'zoe.lake@example.test'));
  const planned = await zoe.req('POST', '/plan', { form: { request: BENCHMARK_REQUEST } });
  const account = await zoe.req('GET', '/advisor/account');
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  const other = client();
  const viaLink = await other.req('GET', new URL(m[1]).pathname);
  const home = await other.req('GET', '/');
  const stranger = client();
  const again = await stranger.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'zoe.lake@example.test' } });
  const strangerAccount = await stranger.req('GET', '/advisor/account');
  const signinNoPw = await client().req('POST', '/advisor/signin', { form: { email: 'zoe.lake@example.test', password: '' } });
  const setPw = await zoe.req('POST', '/advisor/account/password', { form: { password: 'zoe-password-123' } });
  const signinPw = await client().req('POST', '/advisor/signin', { form: { email: 'zoe.lake@example.test', password: 'tester-pass-12345' } });
  const userId = store.read((d) => Object.values(d.users).find((u) => u.email === 'zoe.lake@example.test').id);
  const firstHash = store.read((d) => d.beta.testers[userId].linkHash);
  await owner().req('POST', `/planning-desk/testers/${userId}/newlink`);
  const oldLink = await client().req('GET', new URL(m[1]).pathname);
  const newLink = beta.personalLinks(base)[userId];
  const newWorks = await client().req('GET', new URL(newLink).pathname);
  await owner().req('POST', `/planning-desk/testers/${userId}/revoke`);
  const revoked = await client().req('GET', new URL(newLink).pathname);
  const tester = store.read((d) => d.beta.testers[userId]);
  const got = {
    join: join.location, welcome: welcome.status, linkShown: Boolean(m), days: sess ? Math.round((sess.expiresAt - sess.createdAt) / 86400000) : 0,
    nickname: tester.nickname, nameTopRight: /sh-who-name">Zoe Lake</.test(welcome.text),
    feedbackButton: /<a class="feedback-launch" href="\/advisor\/feedback">[\s\S]*?Share feedback/.test(home.text), guestFeedbackButton: /feedback-launch/.test((await client().req('GET', '/')).text), source: tester.source, planned: planned.status, accountLink: m ? account.text.includes(m[1]) : false, addPassword: /Add a password/.test(account.text),
    tokenStored: m ? raw.includes(decodeURIComponent(m[2])) : true, hashStored: m ? firstHash === beta.hashToken(decodeURIComponent(m[2])) : false,
    viaLink: viaLink.location, continueLink: /Continue where you left off/.test(home.text),
    strangerState: again.location, strangerSignedIn: strangerAccount.status === 200, signinNoPw: signinNoPw.status,
    setPw: /Password%20saved/.test(setPw.location || ''), signinPw: signinPw.status, oldLink: oldLink.status, newWorks: newWorks.location, revoked: revoked.status,
  };
  recordActual(t, got);
  assert.equal(got.join, '/beta/welcome');
  assert.equal(got.welcome, 200);
  assert.ok(got.linkShown);
  assert.equal(got.days, 90);
  assert.equal(got.nickname, 'Zoe Lake');
  assert.ok(got.nameTopRight, 'her name is shown top right');
  assert.ok(got.feedbackButton, '"Share feedback" button on every page for a signed-in tester');
  assert.equal(got.guestFeedbackButton, false, 'no feedback button for a visitor who has not signed up');
  assert.equal(got.source, 'public');
  assert.equal(got.planned, 303, 'can plan straight away');
  assert.ok(got.accountLink, 'the password chosen at sign-up means no Add-a-password box');
  assert.equal(got.addPassword, false);
  assert.equal(got.tokenStored, false);
  assert.ok(got.hashStored);
  assert.equal(got.viaLink, '/');
  assert.ok(got.continueLink, 'Discover offers to continue the latest trip');
  assert.equal(got.strangerState, '/beta/register?joined=exists#signup');
  assert.equal(got.strangerSignedIn, false, 'typing an email never signs anyone in');
  assert.equal(got.signinNoPw, 401);
  assert.equal(got.signinPw, 303);
  assert.equal(got.oldLink, 404);
  assert.equal(got.newWorks, '/');
  assert.equal(got.revoked, 404);
});

test('[REQ-22][TC-REQ22-024] when the beta is full or today\'s limit is reached, new sign-ups go on the waiting list', async (t) => {
  recordCase(t, { input: 'Maximum testers 2 and 1 sign-up per day: three people sign up on /beta/register; the owner raises the daily limit; then the beta fills', expected: 'The first joins; the second goes on the waiting list ("Lots of people joined today"); after raising the daily limit the next joins; once 2 places are used the next goes on the waiting list ("The beta is full"); waiting people get no account; the owner sees them under Waiting list', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: 1, maxTesters: 2, inviteOnly: 'on', publicSignup: 'on', signupsPerDay: 1 } });
  const a = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'amy.w@example.test' } });
  const b = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'bo.w@example.test' } });
  const bPage = await client().req('GET', b.location);
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: 1, maxTesters: 2, inviteOnly: 'on', publicSignup: 'on', signupsPerDay: 10 } });
  const c = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'cal.w@example.test' } });
  const d = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Tess', email: 'dot.w@example.test' } });
  const dPage = await client().req('GET', d.location);
  const desk = (await owner().req('GET', '/planning-desk/testers')).text;
  const got = {
    a: a.location, b: b.location, bMsg: /Lots of people joined today/.test(bPage.text), c: c.location, d: d.location, dMsg: /The beta is full/.test(dPage.text),
    testers: store.read((x) => Object.values(x.beta.testers).length), waiting: store.read((x) => x.beta.waitlist.map((w) => w.email).sort()),
    accountsForWaiting: store.read((x) => Object.values(x.users).filter((u) => /bo\.w@|dot\.w@/.test(u.email)).length), deskWaiting: /Waiting list/.test(desk) && desk.includes('dot.w@example.test'),
  };
  recordActual(t, got);
  assert.equal(got.a, '/beta/welcome');
  assert.equal(got.b, '/beta/register?joined=daily#signup');
  assert.ok(got.bMsg);
  assert.equal(got.c, '/beta/welcome');
  assert.equal(got.d, '/beta/register?joined=full#signup');
  assert.ok(got.dMsg);
  assert.equal(got.testers, 2);
  assert.deepEqual(got.waiting, ['bo.w@example.test', 'dot.w@example.test']);
  assert.equal(got.accountsForWaiting, 0);
  assert.ok(got.deskWaiting);
});

test('[REQ-22][TC-REQ22-025] feedback form: likes, nice-to-haves and feature ratings reach the owner; counts and journey link to their sections', async (t) => {
  recordCase(t, { input: 'Tester Uma saves her first trip, then fills the feedback form (rating 4, 2 likes, 1 nice-to-have, 3 feature ratings incl. "did not try"); she sends an empty form; the owner opens Beta testers', expected: 'After the first save she is asked once for feedback; the form has an overall rating, 3 like boxes, 3 nice-to-have boxes, 8 features to rate and a free text box; her answers are stored and shown on her feedback card plus an average per feature; an empty form is refused; Maximum testers, Invitations pending, Registered testers, Waiting list and Feedback tiles and the "Feedback submitted" journey step link to their sections', mode: 'MOCKED' });
  resetBeta();
  const uma = await newTester('Uma', 'uma.w@example.test');
  const p = await plan(uma.c);
  const tripId = p.location.split('?')[0].split('/').pop();
  const save = await uma.c.req('POST', `/advisor/trips/${tripId}/save`);
  const save2 = await uma.c.req('POST', `/advisor/trips/${tripId}/save`);
  const nudgePage = await uma.c.req('GET', save.location);
  const form = await uma.c.req('GET', `/advisor/feedback?trip=${tripId}`);
  const sent = await uma.c.req('POST', '/advisor/feedback', { form: { trip: tripId, rating: '4', likes1: 'Honest prices', likes2: 'Easy to start', wishes1: 'Hotel photos', f_discover: '5', f_options: '3', f_companion: 'na', message: 'nice-marker' } });
  const empty = await uma.c.req('POST', '/advisor/feedback', { form: { trip: tripId } });
  const desk = (await owner().req('GET', '/planning-desk/testers')).text;
  const entry = store.read((d) => d.feedback[d.feedback.length - 1]);
  const got = {
    nudge: /ask=feedback/.test(save.location || ''), nudgeOnce: !/ask=feedback/.test(save2.location || ''), nudgeShown: /Give feedback/.test(nudgePage.text) && /lgs-ask-feedback/.test(nudgePage.text),
    form: form.status, likeBoxes: (form.text.match(/name="likes\d"/g) || []).length, wishBoxes: (form.text.match(/name="wishes\d"/g) || []).length,
    features: (form.text.match(/name="f_[a-z]+" value="na"/g) || []).length, textBox: /name="message"/.test(form.text),
    sent: sent.location, empty: empty.location, stored: { rating: entry.rating, likes: entry.likes, wishes: entry.wishes, features: entry.features, tripId: entry.tripId === tripId },
    deskCard: desk.includes('Honest prices') && desk.includes('Hotel photos') && /Discover: asking for a trip in your own words: <b>5 of 5<\/b>/.test(desk) && /Travel Companion: <b>did not try<\/b>/.test(desk),
    avgTable: /Average rating per feature/.test(desk),
    tileLinks: ['#settings', '#invitations', '#testers-list', '#signups', '#feedback'].filter((h) => desk.includes(`class="ui-tile lgs-stat lgs-stat-link" href="${h}"`)),
    journeyLink: /<a href="#feedback">Feedback submitted<\/a>/.test(desk), settingsId: /id="settings"/.test(desk),
  };
  recordActual(t, got);
  assert.ok(got.nudge && got.nudgeOnce && got.nudgeShown);
  assert.equal(got.form, 200);
  assert.equal(got.likeBoxes, 3);
  assert.equal(got.wishBoxes, 3);
  assert.equal(got.features, 8);
  assert.ok(got.textBox);
  assert.match(got.sent, /sent=1/);
  assert.match(got.empty, /sent=0/);
  assert.deepEqual(got.stored, { rating: 4, likes: ['Honest prices', 'Easy to start'], wishes: ['Hotel photos'], features: { discover: 5, options: 3, companion: 0 }, tripId: true });
  assert.ok(got.deskCard && got.avgTable);
  assert.equal(got.tileLinks.length, 5);
  assert.ok(got.journeyLink && got.settingsId);
});

test('[REQ-22][TC-REQ22-026] sign-up asks for a name, shows it top right, and greets a returning email kindly without signing anyone in', async (t) => {
  recordCase(t, { input: 'A visitor signs up with first name "Ria", last name "Patel" and an email; another visitor leaves the name empty; a stranger types Ria\'s email; someone types the owner\'s email', expected: 'Ria is in and "Ria Patel" is shown top right on Discover (not Guest); no name: refused with "Please tell us your first name"; Ria\'s email again: a "Welcome back" message with Sign in, and nobody is signed in; the owner\'s email: a "site owner" message asking to sign in with the password', mode: 'MOCKED' });
  resetBeta();
  const ria = client();
  const join = await ria.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Ria', lastName: 'Patel', email: 'ria.p@example.test' } });
  const home = await ria.req('GET', '/');
  const noName = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: ' ', email: 'noname@example.test' } });
  const stranger = client();
  const again = await stranger.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'X', email: 'ria.p@example.test' } });
  const againPage = await stranger.req('GET', again.location);
  const strangerHome = await stranger.req('GET', '/');
  const ownerTry = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'O', email: 'owner@example.test' } });
  const ownerPage = await client().req('GET', ownerTry.location || '/');
  const got = {
    join: join.location, topRight: /sh-who-name">Ria Patel</.test(home.text), noGate: !/data-beta-gate/.test(home.text),
    noName: noName.status, noNameMsg: /Please tell us your first name/.test(noName.text), noNameAccount: store.read((d) => Object.values(d.users).some((u) => u.email === 'noname@example.test')),
    again: again.location, welcomeBack: /Welcome back! You are already a beta tester/.test(againPage.text) && /href="\/advisor\/signin">Sign in</.test(againPage.text), strangerGuest: !/sh-who-name">(?!Guest)/.test(strangerHome.text),
    owner: ownerTry.location, ownerMsg: /This is the site owner/.test(ownerPage.text),
  };
  recordActual(t, got);
  assert.equal(got.join, '/beta/welcome');
  assert.ok(got.topRight && got.noGate);
  assert.equal(got.noName, 400);
  assert.ok(got.noNameMsg);
  assert.equal(got.noNameAccount, false);
  assert.equal(got.again, '/beta/register?joined=exists#signup');
  assert.ok(got.welcomeBack);
  assert.ok(got.strangerGuest, 'the stranger is not signed in');
  assert.equal(got.owner, '/beta/register?joined=owner#signup');
  assert.ok(got.ownerMsg);
});

test('[REQ-22][TC-REQ22-027] room for 150 Facebook testers in one day; the 151st waits', async (t) => {
  recordCase(t, { input: 'Owner sets Maximum testers 150 and sign-ups per day 150, then 151 people sign up the same day; also tries 200 and 201', expected: '200 is accepted and 201 refused; 150 people join, the 151st goes on the waiting list as "full"', mode: 'MOCKED' });
  resetBeta();
  const okHigh = beta.updateSettings({ maxTesters: '200', signupsPerDay: '200' }).ok;
  const tooHigh = beta.updateSettings({ maxTesters: '201' });
  const tooHighDaily = beta.updateSettings({ signupsPerDay: '201' });
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: 1, maxTesters: 150, inviteOnly: 'on', publicSignup: 'on', signupsPerDay: 150 } });
  const states = {};
  for (let i = 1; i <= 151; i += 1) {
    const r = beta.selfRegister(`fb.tester${i}@example.test`, { firstName: `Fb${i}` });
    states[r.state] = (states[r.state] || 0) + 1;
  }
  const got = {
    okHigh, tooHigh: tooHigh.ok, tooHighError: tooHigh.error, tooHighDaily: tooHighDaily.ok, states,
    maxTesters: store.read((x) => x.beta.settings.maxTesters),
    waiting: store.read((x) => x.beta.waitlist.map((w) => w.email)),
  };
  recordActual(t, got);
  assert.equal(got.okHigh, true);
  assert.equal(got.tooHigh, false);
  assert.match(got.tooHighError, /1 to 200/);
  assert.equal(got.tooHighDaily, false);
  assert.equal(got.maxTesters, 150);
  assert.deepEqual(got.states, { joined: 150, full: 1 });
  assert.deepEqual(got.waiting, ['fb.tester151@example.test']);
});

/* ---------------- Beta fixes 2026-12-06 (tester feedback) ---------------- */

test('[TC-BETA-DOUBLETAP] the same request sent twice at once makes and counts only one trip', async (t) => {
  recordCase(t, { input: 'A tester with 3 trips sends the same plan request twice at the same moment (double tap)', expected: 'Both answers open the same trip; one trip is made and 1 of 3 is used', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '3', maxTesters: '5', inviteOnly: 'on' } });
  const tester = await newTester('Dee', 'dee-tap@example.test');
  const [a, b] = await Promise.all([plan(tester.c), plan(tester.c)]);
  const got = { a: a.status, b: b.status, sameTrip: a.location === b.location, used: beta.testerRecord(tester.userId).tripsCreated, trips: store.read((d) => Object.values(d.trips).filter((x) => x.ownerKey === `user:${tester.userId}`).length) };
  recordActual(t, got);
  assert.equal(got.a, 303);
  assert.equal(got.b, 303);
  assert.equal(got.sameTrip, true);
  assert.equal(got.used, 1);
  assert.equal(got.trips, 1);
});

test('[TC-BETA-UNKNOWN-PLACE] a place the advisor does not know gets a question, not a guess, and uses no trip', async (t) => {
  recordCase(t, { input: 'A tester types "Two of us from Minnesota plan to go to Oregon in Feb. 1st weekend. Coastal area."', expected: 'No trip is made or counted; the page asks where they want to go', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '3', maxTesters: '5', inviteOnly: 'on' } });
  const tester = await newTester('Rae', 'rae-oregon@example.test');
  const r = await plan(tester.c, 'Two of us from Minnesota plan to go to Oregon in Feb. 1st weekend. Coastal area.');
  // Ravi used the homepage box (the unified route), so test that route with his exact words too.
  const home = await tester.c.req('POST', '/plan', { form: { request: 'Two of us from Minnesota plan to go to Oregon in Feb.  1st weekend. Coastal area.' } });
  assert.equal(home.status, 200, 'homepage: asks instead of planning');
  assert.match(home.text, /Oregon sounds lovely/);
  const known = await plan(tester.c);
  const got = { status: r.status, asks: /Oregon/.test(r.text) && /Oregon sounds lovely/.test(r.text), usedAfterOregon: 0, usedAfterKnown: beta.testerRecord(tester.userId).tripsCreated, knownStatus: known.status };
  recordActual(t, got);
  assert.equal(got.status, 200);
  assert.equal(got.asks, true);
  assert.equal(got.knownStatus, 303, 'a normal request still plans');
  assert.equal(got.usedAfterKnown, 1, 'only the normal request used a trip');
});

test('[TC-BETA-SAVELINK] the welcome page offers Copy link and Email it to myself, and the returning-tester message says where the link is', async (t) => {
  recordCase(t, { input: 'A visitor joins with first name, last name and email; the welcome page opens; the same email is typed again in a new browser', expected: 'Welcome page shows the personal link, a Copy link button, an "Email it to myself" mail button addressed to them and a "please save it now" note; the second browser is NOT signed in and sees the clear "open the link you saved" message', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const c = client();
  const join = await c.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Sam', lastName: 'Lee', email: 'sam-save@example.test' } });
  const welcome = await c.req('GET', '/beta/welcome');
  const again = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', password: 'tester-pass-12345', firstName: 'Sam', lastName: 'Lee', email: 'sam-save@example.test' } });
  const againPage = await client().req('GET', again.location || '/beta/register');
  const got = {
    join: join.status, welcome: welcome.status,
    copy: /data-copy>Copy link/.test(welcome.text),
    mailto: /href="mailto:sam-save@example.test\?subject=[^"]*&amp;body=[^"]*beta%2Fme%2F/.test(welcome.text) && /Email it to myself/.test(welcome.text),
    saveNote: /Please save it now/.test(welcome.text),
    againStatus: again.status, againMsg: /My Let&#39;s Go Somewhere link|My Let's Go Somewhere link/.test(againPage.text) && /Can&#39;t find your link|Can't find your link/.test(againPage.text),
  };
  recordActual(t, got);
  assert.equal(got.welcome, 200);
  assert.ok(got.copy && got.mailto && got.saveNote, 'welcome page buttons and note');
  assert.ok(got.againMsg, 'returning message');
});

test('[TC-BETA-PASSWORD] sign-up asks for a password; without one no account is made; the same email and password sign in again', async (t) => {
  recordCase(t, { input: 'Join with no password; join with a 5-letter password; join with a good password; sign out; sign in with the email and password; type the email into the sign-up box again', expected: 'The first two are refused (400) and make no account; the third joins and signs in; later sign-in with the password works; the sign-up box still never signs anyone in', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const none = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Pia', email: 'pia-pw@example.test' } });
  const short = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Pia', email: 'pia-pw@example.test', password: 'short' } });
  const accountsBefore = store.read((d) => Object.values(d.users).filter((u) => u.email === 'pia-pw@example.test').length);
  const c = client();
  const ok = await c.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Pia', email: 'pia-pw@example.test', password: 'a-good-password-1' } });
  const back = await client().req('POST', '/advisor/signin', { form: { email: 'pia-pw@example.test', password: 'a-good-password-1' } });
  const wrong = await client().req('POST', '/advisor/signin', { form: { email: 'pia-pw@example.test', password: 'not-the-password' } });
  const again = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Pia', email: 'pia-pw@example.test', password: 'a-good-password-1' } });
  const got = { none: none.status, short: short.status, accountsBefore, ok: ok.status, okTo: ok.location, back: back.status, wrong: wrong.status, againState: again.location };
  recordActual(t, got);
  assert.equal(got.none, 400);
  assert.equal(got.short, 400);
  assert.equal(got.accountsBefore, 0);
  assert.equal(got.ok, 303);
  assert.equal(got.back, 303);
  assert.equal(got.wrong, 401);
  assert.match(got.againState, /joined=exists/);
});

test('[TC-BETA-GUIDED] an unknown place shows the friendly question form; answering it plans the closest matches and keeps the original wish', async (t) => {
  recordCase(t, { input: 'A tester types the Oregon sentence on the homepage box, then fills the friendly form (beach, fly, $2,000) and submits', expected: 'The form shows 10 numbered questions with the understood facts filled in; submitting makes one trip (1 trip used) that mentions Oregon was not planned and keeps the original words', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const tester = await newTester('Gia', 'gia-guided@example.test');
  const sentence = 'Two of us from Minnesota plan to go to Oregon in Feb.  1st weekend. Coastal area.';
  const first = await tester.c.req('POST', '/plan', { form: { request: sentence } });
  const labels = (first.text.match(/<label>\d+\. /g) || []).length;
  const prefilled = /name="when"[^>]*value="February 2027/.test(first.text) && /name="adults" type="number"[^>]*value="2"/.test(first.text);
  const usedAfterAsk = beta.testerRecord(tester.userId).tripsCreated;
  const sent = await tester.c.req('POST', '/plan/guided', { form: { place: 'Oregon', original: sentence, when: 'February 2027', adults: '2', from: 'Minneapolis', mood: 'relax', budget: '2000', mode: 'fly', length: 'a weekend getaway of 2 nights', placeType: 'beach', stay: 'resort', notes: '' } });
  const tripId = (sent.location || '').split('/').pop();
  const trip = store.read((d) => d.trips[tripId]);
  const note = (trip?.profile?.assumptions || []).find((a) => /Oregon/.test(a)) || '';
  const tripPage = await tester.c.req('GET', `/advisor/trips/${tripId}`);
  const got = { status: first.status, labels, prefilled, usedAfterAsk, sent: sent.status, used: beta.testerRecord(tester.userId).tripsCreated, onPage: /cannot plan Oregon yet/.test(tripPage.text), noteHasWords: /Coastal area/.test(note) && /cannot plan Oregon yet/.test(note), budget: trip?.profile?.budget?.amount };
  recordActual(t, got);
  assert.equal(got.status, 200);
  assert.equal(got.labels, 10);
  assert.ok(got.prefilled, 'facts already understood are filled in');
  assert.equal(got.usedAfterAsk, 0);
  assert.equal(got.sent, 303);
  assert.equal(got.used, 1);
  assert.ok(got.noteHasWords, 'the trip keeps the original wish');
  assert.ok(got.onPage, 'the trip page tells the person Oregon was not planned');
  assert.equal(got.budget, 2000);
});

test('[TC-BETA-OWNER-DELETE] the owner can delete a tester so the same email can sign up again; feedback is kept; the owner account is protected', async (t) => {
  recordCase(t, { input: 'A tester joins with a password, plans a trip and sends feedback; the owner deletes the tester; the same email signs up again; the owner tries to delete the owner account', expected: 'Account, trips and sessions are gone; the feedback text is still on Beta testers marked as a deleted account; the same email can join again; the owner account is refused', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const c = client();
  await c.req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Ned', lastName: 'Fox', email: 'ned-del@example.test', password: 'ned-password-123' } });
  const userId = store.read((d) => Object.values(d.users).find((u) => u.email === 'ned-del@example.test').id);
  await plan(c);
  beta.addFeedback({ userId, tripId: null, rating: 4, message: 'Loved the questions', likes: [], wishes: [], features: {} });
  const del = await owner().req('POST', `/planning-desk/testers/${userId}/delete`, { form: {} });
  const after = store.read((d) => ({ user: Boolean(d.users[userId]), trips: Object.values(d.trips).filter((x) => x.ownerKey === `user:${userId}`).length, sessions: Object.values(d.sessions).filter((x) => x.userId === userId).length, feedback: d.feedback.filter((f) => /Loved the questions/.test(f.message || '')).length, tester: Boolean(d.beta.testers[userId]) }));
  const desk = await owner().req('GET', '/planning-desk/testers');
  const again = await client().req('POST', '/beta/register', { form: { homeAirport: 'MSP', homeZip: '55449', firstName: 'Ned', email: 'ned-del@example.test', password: 'ned-password-456' } });
  const ownerAcct = require('../src/advisor/accounts').register({ email: 'owner@example.test', password: 'owner-password-123', name: 'Owner' });
  const ownerTry = beta.ownerDeleteTester(ownerAcct.user.id);
  const ownerUser = ownerAcct.user;
  const got = { del: del.status, after, deskShowsKept: /Ned Fox \(account deleted\)/.test(desk.text), again: again.location, ownerRefused: ownerTry.ok === false, ownerStillThere: store.read((d) => Boolean(d.users[ownerUser.id])) };
  recordActual(t, got);
  assert.equal(got.after.user, false);
  assert.equal(got.after.trips, 0);
  assert.equal(got.after.sessions, 0);
  assert.equal(got.after.tester, false);
  assert.equal(got.after.feedback, 1, 'the feedback text is kept');
  assert.ok(got.deskShowsKept, 'the desk shows the kept feedback as a deleted account');
  assert.equal(got.again, '/beta/welcome', 'the same email can join again');
  assert.equal(got.ownerRefused, true);
  assert.equal(got.ownerStillThere, true);
});

test('[TC-BETA-TYPOS] a misspelled place and a past month are fixed; a lowercase unknown place gets the question form', async (t) => {
  recordCase(t, { input: '"i want to go to colarado road trip on feb 2026" (test date is 1 Dec 2026), "go to oregon" in lowercase, and "road trip to Colorado" spelled correctly', expected: 'Colarado is read as Colorado (with a note); Feb 2026 is NOT changed silently: the app asks "Did you mean February 2027?" and plans nothing; Yes plans Colorado, not Cancun; lowercase oregon gets the question form; correct spelling still works', mode: 'MOCKED' });
  const { cleanRequest } = require('../src/routes/requestCleanup');
  const fixed = cleanRequest('i want to go to colarado road trip on feb 2026', new Date('2026-12-06T12:00:00Z'));
  const untouched = cleanRequest('road trip to Colorado in January 2027 and a Mexican cruise', new Date('2026-12-06T12:00:00Z'));
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const tester = await newTester('Tia', 'tia-typo@example.test');
  const past = await tester.c.req('POST', '/plan', { form: { request: 'Plan a trip for two people to Colorado in February 2026 from Chicago.' } });
  const pastState = ((past.text.match(/name="state" value="([^"]*)"/) || [])[1] || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const yes = await tester.c.req('POST', '/plan/step', { form: { state: pastState, answer: 'yes' } });
  const colorado = await tester.c.req('POST', '/plan', { form: { request: 'i want to go to colarado road trip on feb 2027 from Chicago' } });
  const oregon = await tester.c.req('POST', '/plan', { form: { request: 'i want to go to oregon road trip in feb 2027' } });
  const got = { fixedText: fixed.text, fixedNotes: fixed.notes.length, pastFixed: fixed.pastDate?.fixedYear, pastAsk: /February 2026 has already passed/.test(past.text) && /Did you mean[\s\S]{0,40}February 2027/.test(past.text) && !/Here are the options that match/.test(past.text), pastStatus: past.status, pastUsed: beta.testerRecord(tester.userId).tripsCreated, yesTo: yes.location, untouched: untouched.text === 'road trip to Colorado in January 2027 and a Mexican cruise' && untouched.notes.length === 0, colorado: colorado.status, coloradoTo: colorado.location, oregon: oregon.status, oregonAsks: /Oregon sounds lovely/.test(oregon.text), used: beta.testerRecord(tester.userId).tripsCreated };
  recordActual(t, got);
  assert.equal(got.fixedText, 'i want to go to colorado road trip on feb 2026', 'the date is never changed silently');
  assert.equal(got.fixedNotes, 1);
  assert.equal(got.pastFixed, 2027);
  assert.equal(got.pastAsk, true);
  assert.equal(got.pastStatus, 200);
  assert.equal(got.pastUsed, 0);
  assert.match(got.yesTo, /colorado/);
  assert.ok(got.untouched, 'correct spelling and real words are left alone');
  assert.equal(got.colorado, 303);
  assert.match(got.coloradoTo, /colorado/);
  assert.equal(got.oregon, 200);
  assert.ok(got.oregonAsks);
  assert.equal(got.used, 0);
});

test('[TC-BETA-INTAKE] unclear, undated or unknown requests get the friendly form; clear ones plan at once; the form always plans', async (t) => {
  recordCase(t, { input: 'Gibberish; "a warm vacation with beaches" (no date); a full clear request; then the form is sent with only a date typed', expected: 'Gibberish and the undated request show the form and use no trip; the clear request plans; the form plans with the defaults for what was skipped (no loop)', mode: 'MOCKED' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const tester = await newTester('Ivy', 'ivy-intake@example.test');
  const gibberish = await tester.c.req('POST', '/plan', { form: { request: 'asdf qwerty zxcv lorem ipsum' } });
  const noDate = await tester.c.req('POST', '/plan', { form: { request: 'i want a warm vacation with beaches' } });
  const clear = await tester.c.req('POST', '/plan', { form: { request: 'we want a warm beach vacation in January 2027 from Minneapolis' } });
  const usedBeforeForm = beta.testerRecord(tester.userId).tripsCreated;
  const sent = await tester.c.req('POST', '/plan/guided', { form: { place: '', original: 'i want a warm vacation with beaches', when: 'March 2027', adults: '2', from: 'Minneapolis', mood: 'relax', placeType: 'beach' } });
  const got = {
    gibberish: gibberish.status, gibberishForm: /Let me make sure I get this right/.test(gibberish.text) && (gibberish.text.match(/<label>\d+\. /g) || []).length === 10,
    noDate: noDate.status, noDateForm: /Just a few quick details/.test(noDate.text),
    clear: clear.status, usedBeforeForm, sent: sent.status, usedAfter: beta.testerRecord(tester.userId).tripsCreated,
  };
  recordActual(t, got);
  assert.equal(got.gibberish, 200);
  assert.ok(got.gibberishForm);
  assert.equal(got.noDate, 200);
  assert.ok(got.noDateForm);
  assert.equal(got.clear, 303);
  assert.equal(got.usedBeforeForm, 1, 'only the clear request used a trip');
  assert.equal(got.sent, 303);
  assert.equal(got.usedAfter, 2);
});

test('[TC-BETA-CONVO] one question at a time: five scenarios, change of mind, Oregon, sanitising', async (t) => {
  recordCase(t, { input: 'Past-date Colorado; "somewhere warm"; "cheap vacation"; "Surprise me"; the full-detail request; "actually March"; "forget Colorado, Florida"; Oregon closest/note; tampered state', expected: 'Each unclear request gets exactly one relevant question; clear requests plan at once; answers update only the changed field; Oregon is never planned; bad state is made safe', mode: 'MOCKED' });
  const intake = require('../src/routes/intake');
  const { parseTravelRequest } = require('../src/advisor/intentParser');
  const now = new Date('2026-12-06T12:00:00Z');
  const parse = async (text) => parseTravelRequest(text, { today: now, allowAi: false });
  const { cleanRequest } = require('../src/routes/requestCleanup');
  const { unknownPlace } = require('../src/routes/advisor');
  const start = async (raw) => { const c = cleanRequest(raw, now); const text = c.text; const pf = (await parse(text)).profile; const st = intake.startState(pf, text, { now, pastDate: c.pastDate, unknownPlace: unknownPlace(pf, text), note: c.notes[0] || '' }); const step = intake.nextStep(st, now); st.field = step.kind === 'ask' ? step.field : ''; return { state: st, step }; };
  const say = async (state, answer) => intake.turn(state, { answer }, { now, parse });
  const got = {};
  // 1. Past-date Colorado: asks once, yes keeps Colorado and fixes the year
  let r = await start('Plan two people for Colorado in February 2026.');
  got.s1ask = r.step.text;
  r = await say(r.state, 'yes');
  got.s1 = [r.step.kind, r.state.dest, r.state.month, r.state.year];
  // 2. Somewhere warm: asks only when
  r = await start('I want to go somewhere warm.');
  got.s2 = [r.step.field, r.state.weather];
  r = await say(r.state, 'February');
  got.s2done = r.step.kind;
  // 3. Cheap vacation: where, then when, then plan on flexible
  r = await start('Plan a cheap vacation.');
  got.s3 = [r.step.field, r.state.cheap];
  r = await say(r.state, 'suggest ideas');
  got.s3b = r.step.field;
  r = await say(r.state, 'flexible');
  got.s3c = [r.step.kind, /affordable/.test(intake.composeRequest(r.state, now))];
  // 4. Surprise me
  r = await start('Surprise me with somewhere beautiful.');
  got.s4 = [r.step.field, r.state.discovery];
  // 5. Full detail: no question, the words are kept
  r = await start('Two adults, Minneapolis to Colorado, February 2027, seven days, flying, $2,500');
  got.s5 = [r.step.kind, /2,500|2500/.test(intake.composeRequest(r.state, now)), /Colorado/.test(intake.composeRequest(r.state, now))];
  // change of mind updates only that field
  r = await start('Two of us want to go to Colorado in February 2027.');
  const changed = await intake.turn(r.state, { edit: 'when' }, { now, parse });
  const march = await say(changed.state, 'actually March');
  got.march = [march.state.month, march.state.dest];
  const florida = await say(r.state, 'forget Colorado, Florida');
  got.florida = florida.state.dest;
  // Oregon: never planned; closest keeps the wish, note stops
  r = await start('i want to go to oregon in march 2027');
  got.oregon = [r.step.field, r.state.unknown];
  const close = await intake.turn(r.state, { answer: 'closest' }, { now, parse });
  got.close = [close.step.kind, close.state.unknownDone];
  const note = await intake.turn(r.state, { answer: 'note' }, { now, parse });
  got.note = note.step.kind;
  // tampered state is made safe
  const bad = intake.sanitize({ dest: ['<script>', 'colorado'], adults: 9999, month: 'Nope', year: 'x', asked: 'zzz', field: 'evil' });
  got.bad = [bad.dest, bad.adults, bad.month, Array.isArray(bad.asked)];
  recordActual(t, got);
  assert.match(got.s1ask, /February 2026 has already passed/);
  assert.deepEqual([got.s1[0], got.s1[1], got.s1[2], got.s1[3]], ['plan', ['colorado'], 'February', 2027]);
  assert.deepEqual(got.s2, ['when', 'warm']);
  assert.equal(got.s2done, 'plan');
  assert.deepEqual(got.s3, ['where', true]);
  assert.equal(got.s3b, 'when');
  assert.deepEqual(got.s3c, ['plan', true]);
  assert.deepEqual(got.s4, ['when', true]);
  assert.deepEqual(got.s5, ['plan', true, true]);
  assert.equal(got.march[0], 'March');
  assert.deepEqual(got.march[1], ['colorado']);
  assert.ok(!got.florida.includes('colorado'));
  assert.equal(got.oregon[0], 'unknown');
  assert.equal(got.close[0], 'plan');
  assert.equal(got.note, 'noted');
  assert.ok(!JSON.stringify(got.bad[0]).includes('<'));
  assert.ok(got.bad[1] <= 12);
  assert.ok(got.bad[3]);
});

test('[TC-BETA-ORIGIN] a tester is asked where they leave from (anywhere in the world); the owner keeps the profile airport', async (t) => {
  recordCase(t, { input: 'A tester asks for Colorado in March with no departure city, answers Kathmandu; a bad answer; the owner asks the same', expected: 'The tester is asked once, the trip starts from KTM, an unknown answer is asked again kindly, and the owner is not asked', mode: 'MOCKED' });
  resetBeta();
  const tester = await newTester('Anu', 'anu-origin@example.test');
  const dec = (x) => ((x.match(/name="state" value="([^"]*)"/) || [])[1] || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const first = await tester.c.req('POST', '/plan', { form: { request: 'Two of us want to go to Colorado in March 2027.' } });
  const askedFrom = /Where will you be leaving from/.test(first.text);
  const bad = await tester.c.req('POST', '/plan/step', { form: { state: dec(first.text), answer_text: 'zzzz nowhere' } });
  const askedAgain = /don't know that airport/i.test(bad.text.replace(/&#39;/g, "'"));
  const done = await tester.c.req('POST', '/plan/step', { form: { state: dec(bad.text), answer_text: 'Kathmandu' } });
  const trip = done.location && /colorado|trips/.test(done.location) ? done.location : '';
  const own = await owner().req('POST', '/plan', { form: { request: 'Two of us want to go to Colorado in March 2027.' } });
  const got = { askedFrom, askedAgain, doneStatus: done.status, to: done.location, ownerAsked: /Where will you be leaving from/.test(own.text || ''), ownerStatus: own.status };
  recordActual(t, got);
  assert.ok(askedFrom);
  assert.ok(askedAgain);
  assert.equal(done.status, 303);
  assert.match(decodeURIComponent(String(trip)), /KTM/);
  assert.equal(got.ownerAsked, false);
});

test('[TC-BETA-HOME] sign-up requires a home airport and ZIP, keeps them on the account, and the form says it is an AI-assisted beta', async (t) => {
  recordCase(t, { input: 'Sign up with no airport, a bad airport, a bad ZIP, then with both', expected: 'First three refused (400) with a plain message and what was typed kept; the last joins and the profile holds MSP and 55449', mode: 'NONE' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const base = { firstName: 'Hana', email: 'hana-home@example.test', password: 'hana-password-123' };
  const none = await client().req('POST', '/beta/register', { form: base });
  const badAirport = await client().req('POST', '/beta/register', { form: { ...base, homeAirport: 'MINNEAPOLIS', homeZip: '55449' } });
  const badZip = await client().req('POST', '/beta/register', { form: { ...base, homeAirport: 'msp', homeZip: '5544' } });
  const ok = await client().req('POST', '/beta/register', { form: { ...base, homeAirport: 'msp', homeZip: '55449' } });
  const prof = store.read((d) => Object.values(d.users).find((u) => u.email === base.email)?.travelProfile);
  const page = await client().req('GET', '/beta/register');
  const got = { none: none.status, noneText: /home airport/i.test(none.text), badAirport: badAirport.status, badZip: badZip.status, keptName: /value="Hana"/.test(none.text), ok: ok.status, airport: prof?.homeAirport, zip: prof?.homeZip, ai: /AI-assisted helper/.test(page.text) && /commission/.test(page.text) };
  recordActual(t, got);
  assert.equal(got.none, 400);
  assert.ok(got.noneText);
  assert.equal(got.badAirport, 400);
  assert.equal(got.badZip, 400);
  assert.ok(got.keptName);
  assert.equal(got.ok, 303);
  assert.equal(got.airport, 'MSP');
  assert.equal(got.zip, '55449');
  assert.ok(got.ai);
});

test('[TC-BETA-HOMEZIP] a signed-in customer\'s own ZIP is used for drive times on the Getaways page', async (t) => {
  recordCase(t, { input: 'Sign up with ZIP 80202, then open the Getaways page with a cabin request that gives no starting place', expected: 'Drive times are from 80202, never the site default 55449', mode: 'NONE' });
  resetBeta();
  await owner().req('POST', '/planning-desk/testers/settings', { form: { tripLimit: '10', maxTesters: '50', inviteOnly: 'on', publicSignup: 'on', signupsPerDay: '100' } });
  const c = client();
  await c.req('POST', '/beta/register', { form: { homeAirport: 'DEN', homeZip: '80202', firstName: 'Zed', email: 'zed-zip@example.test', password: 'zed-password-123' } });
  const page = await c.req('GET', `/?tab=getaways&q=${encodeURIComponent('A cozy cabin weekend within a few hours drive in February 2027.')}`);
  const got = { status: page.status, own: /80202/.test(page.text), site: /55449/.test(page.text) };
  recordActual(t, got);
  assert.equal(got.status, 200);
  assert.ok(got.own, 'drive times start from the customer ZIP');
  assert.ok(!got.site, 'the site default ZIP is not shown');
});
