/**
 * Pre-launch security (REQ-21) and API boundary (REQ-18, TC-NEG-016..020) scenarios.
 * TEST DATA: two throw-away visitors and accounts on temporary storage, MOCKED providers.
 */
process.env.ADMIN_PASSWORD = 'TEST-DATA-admin-password-0123';
// Many requests from one test address: lift the per-minute limits (TC-CRS-014 tests the limiter).
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '100000';
process.env.TEST_CENTER_INGEST_TOKEN = 'TEST-DATA-ingest-token-0123456789abcdef';
process.env.GOOGLE_PLACES_API_KEY = 'TEST-DATA-places-key-SHOULD-NEVER-APPEAR';
process.env.RIDB_API_KEY = 'TEST-DATA-ridb-key-SHOULD-NEVER-APPEAR';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const { Buffer } = require('buffer');
const { startApp, visitor, planTrip, signUp, PLANNABLE } = require('./helpers');
const store = require('../../src/advisor/store');
const { recordActual, recordCase } = require('../helpers/testCenter');

let srv;
before(async () => {
  srv = await startApp();
});
after(() => srv.close());

const MOCKED = 'MOCKED';
const SECRET_VALUES = [process.env.ADMIN_PASSWORD, process.env.TEST_CENTER_INGEST_TOKEN, process.env.GOOGLE_PLACES_API_KEY, process.env.RIDB_API_KEY];

/* ---------- REQ-18 API boundaries ---------- */

test('[REQ-18][TC-NEG-016] Request too short', async (t) => {
  recordCase(t, { input: 'POST /api/advisor/plan {"request":"Cancun"}', expected: '400 with a plain message; nothing saved', mode: MOCKED });
  const v = visitor(srv.base);
  const before = store.read((d) => Object.keys(d.trips).length);
  const r = await v.req('POST', '/api/advisor/plan', { json: { request: 'Cancun' } });
  const afterCount = store.read((d) => Object.keys(d.trips).length);
  recordActual(t, { status: r.status, body: r.json, tripsBefore: before, tripsAfter: afterCount });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /sentence/i);
  assert.equal(afterCount, before);
});

test('[REQ-18][TC-NEG-017] Request too long', async (t) => {
  recordCase(t, { input: 'POST /api/advisor/plan with 2,001 characters', expected: '400 with a plain message', mode: MOCKED });
  const v = visitor(srv.base);
  const r = await v.req('POST', '/api/advisor/plan', { json: { request: `${PLANNABLE} ${'x'.repeat(2001)}`.slice(0, 2001) } });
  recordActual(t, { status: r.status, body: r.json });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /2,000/);
});

test('[REQ-18][TC-NEG-018] Request is not text', async (t) => {
  recordCase(t, { input: 'request = 12345, ["a"], {"x":1}', expected: '400 for each, never 500', mode: MOCKED });
  const v = visitor(srv.base);
  const statuses = [];
  for (const bad of [12345, ['TEST DATA a long enough array value'], { x: 'TEST DATA object value here' }, null, true]) {
    const r = await v.req('POST', '/api/advisor/plan', { json: { request: bad } });
    statuses.push(r.status);
  }
  recordActual(t, { statuses });
  for (const s of statuses) assert.ok(s === 400, `expected 400, got ${s}`);
});

test('[REQ-18][TC-NEG-019] Empty or broken body', async (t) => {
  recordCase(t, { input: 'no body; "{broken"; text/plain body', expected: '400, never 500, no stack trace', mode: MOCKED });
  const v = visitor(srv.base);
  const empty = await v.req('POST', '/api/advisor/plan', {});
  const broken = await v.req('POST', '/api/advisor/plan', { raw: '{"request": "broken' });
  const plain = await v.req('POST', '/api/advisor/plan', { raw: 'hello', headers: { 'Content-Type': 'text/plain' } });
  recordActual(t, { empty: empty.status, broken: broken.status, brokenBody: broken.text.slice(0, 200), plain: plain.status });
  for (const r of [empty, broken, plain]) {
    assert.equal(r.status, 400, `got ${r.status}`);
    assert.doesNotMatch(r.text, /at \w+ \(|node_modules|\/src\//, 'no stack trace or file paths');
  }
});

test('[REQ-18][TC-NEG-020] Script in the request', async (t) => {
  const payload = 'TEST DATA <script>alert(1)</script> two adults from Minneapolis to Cancun in January 2027 <img src=x onerror=alert(2)>';
  recordCase(t, { input: payload, expected: 'shown as text, never run', mode: MOCKED });
  const v = visitor(srv.base);
  const page = await v.req('POST', '/advisor/plan', { form: { request: payload } });
  const tripUrl = page.location;
  const trip = tripUrl ? await v.req('GET', tripUrl) : page;
  const home = await v.req('POST', '/plan', { form: { request: payload } });
  const homeDone = home.location ? await v.req('GET', home.location) : home;
  const pages = [trip.text, homeDone.text, (await v.req('GET', '/advisor/trips')).text, (await v.req('GET', '/advisor')).text];
  const raw = pages.map((p) => ({ script: p.includes('<script>alert(1)'), img: p.includes('<img src=x onerror') }));
  recordActual(t, { statuses: [page.status, trip.status, home.status, homeDone.status], raw });
  for (const r of raw) {
    assert.equal(r.script, false, 'raw <script> must never appear');
    assert.equal(r.img, false, 'raw onerror image must never appear');
  }
});

/* ---------- REQ-21 security ---------- */

test('[REQ-21][TC-SEC-001] Another visitor cannot open my trip', async (t) => {
  recordCase(t, { input: 'Visitor A plans a trip; visitor B opens its page and API', expected: '404 for B', mode: MOCKED });
  const a = visitor(srv.base);
  const b = visitor(srv.base);
  const trip = await planTrip(a);
  const own = await a.req('GET', `/advisor/trips/${trip.id}`);
  const page = await b.req('GET', `/advisor/trips/${trip.id}`);
  const api = await b.req('GET', `/api/advisor/trips/${trip.id}`);
  const msg = await b.req('POST', `/api/advisor/trips/${trip.id}/messages`, { json: { message: 'TEST DATA make it 3 adults' } });
  const share = await b.req('POST', `/advisor/trips/${trip.id}/share`, { form: {} });
  recordActual(t, { own: own.status, page: page.status, api: api.status, message: msg.status, share: share.status });
  assert.equal(own.status, 200);
  assert.equal(page.status, 404);
  assert.equal(api.status, 404);
  assert.equal(msg.status, 404);
  assert.equal(share.status, 404);
});

test('[REQ-21][TC-SEC-002] Guessing trip IDs finds nothing', async (t) => {
  recordCase(t, { input: '200 random 22-character trip IDs', expected: 'all 404', mode: MOCKED });
  const v = visitor(srv.base);
  const statuses = {};
  for (let i = 0; i < 200; i += 1) {
    const r = await v.req('GET', `/api/advisor/trips/${crypto.randomBytes(16).toString('base64url')}`);
    statuses[r.status] = (statuses[r.status] || 0) + 1;
  }
  recordActual(t, { statuses });
  assert.deepEqual(statuses, { 404: 200 });
});

test('[REQ-21][TC-SEC-003] A signed-in customer cannot open another customer\'s trip', async (t) => {
  recordCase(t, { input: 'Customer A and customer B accounts', expected: 'B gets 404 for A\'s trip', mode: MOCKED });
  const a = visitor(srv.base);
  const b = visitor(srv.base);
  await signUp(a, `test-data-a-${Date.now()}@example.com`);
  await signUp(b, `test-data-b-${Date.now()}@example.com`);
  const trip = await planTrip(a, `${PLANNABLE} Customer A.`);
  const page = await b.req('GET', `/advisor/trips/${trip.id}`);
  const api = await b.req('GET', `/api/advisor/trips/${trip.id}`);
  recordActual(t, { page: page.status, api: api.status });
  assert.equal(page.status, 404);
  assert.equal(api.status, 404);
});

test('[REQ-21][TC-SEC-004] My trips list shows only my trips', async (t) => {
  recordCase(t, { input: 'A plans a trip with a unique marker; B opens My trips and account', expected: 'B never sees A\'s trip', mode: MOCKED });
  const a = visitor(srv.base);
  const b = visitor(srv.base);
  await signUp(b, `test-data-c-${Date.now()}@example.com`);
  const marker = `Marker${crypto.randomBytes(4).toString('hex')}`;
  const trip = await planTrip(a, `${PLANNABLE} ${marker}.`);
  const list = await b.req('GET', '/advisor/trips');
  const account = await b.req('GET', '/advisor/account');
  const home = await b.req('GET', '/advisor');
  const leaks = [list, account, home].map((r) => r.text.includes(trip.id) || r.text.includes(marker));
  recordActual(t, { leaks });
  assert.deepEqual(leaks, [false, false, false]);
});

test('[REQ-21][TC-SEC-005] Shared link hides the original request', async (t) => {
  const marker = `Grandma${crypto.randomBytes(4).toString('hex')}`;
  const request = `${PLANNABLE} Celebrating ${marker} birthday, call 612-555-0199.`;
  recordCase(t, { input: request, expected: 'The shared page contains neither the marker nor the phone number', mode: MOCKED });
  const a = visitor(srv.base);
  // Two ways a trip is made: the Advisor API and the unified home page search.
  const apiTrip = await planTrip(a, request);
  const home = await a.req('POST', '/plan', { form: { request: request.replace('Cancun all-inclusive', 'Cancun all-inclusive or a cruise') } });
  const homeTripId = /\/advisor\/trips\/([A-Za-z0-9_-]+)/.exec(home.location || '')?.[1];
  const out = {};
  for (const [label, id] of [['advisor', apiTrip.id], ['home', homeTripId]]) {
    assert.ok(id, `${label} trip created`);
    const share = await a.req('POST', `/advisor/trips/${id}/share`, { form: {} });
    const token = new URL(share.location, srv.base).searchParams.get('share');
    const shared = await visitor(srv.base).req('GET', `/advisor/s/${token}`);
    out[label] = { status: shared.status, noindex: shared.headers.get('x-robots-tag'), leaks: { marker: shared.text.includes(marker), phone: shared.text.includes('612-555-0199'), tripId: shared.text.includes(id) } };
  }
  recordActual(t, out);
  for (const r of Object.values(out)) {
    assert.equal(r.status, 200);
    assert.deepEqual(r.leaks, { marker: false, phone: false, tripId: false });
    assert.equal(r.noindex, 'noindex');
  }
});

test('[REQ-21][TC-SEC-006] Turned-off share link stops working', async (t) => {
  recordCase(t, { input: 'Create a share link, then turn sharing off', expected: 'link returns 404 afterwards', mode: MOCKED });
  const a = visitor(srv.base);
  const trip = await planTrip(a, `${PLANNABLE} Share test.`);
  const share = await a.req('POST', `/advisor/trips/${trip.id}/share`, { form: {} });
  const token = new URL(share.location, srv.base).searchParams.get('share');
  const anon = visitor(srv.base);
  const beforeOff = await anon.req('GET', `/advisor/s/${token}`);
  await a.req('POST', `/advisor/trips/${trip.id}/unshare`, { form: {} });
  const afterOff = await anon.req('GET', `/advisor/s/${token}`);
  recordActual(t, { before: beforeOff.status, after: afterOff.status });
  assert.equal(beforeOff.status, 200);
  assert.equal(afterOff.status, 404);
});

test('[REQ-21][TC-SEC-007] Made-up share link finds nothing', async (t) => {
  recordCase(t, { input: '50 random share tokens and 3 malformed ones', expected: 'all 404', mode: MOCKED });
  const v = visitor(srv.base);
  const statuses = {};
  const tokens = [...Array.from({ length: 50 }, () => crypto.randomBytes(18).toString('base64url')), '../../etc/passwd', '%00', 'a'.repeat(500)];
  for (const tok of tokens) {
    const r = await v.req('GET', `/advisor/s/${encodeURIComponent(tok)}`);
    statuses[r.status] = (statuses[r.status] || 0) + 1;
  }
  recordActual(t, { statuses });
  assert.deepEqual(statuses, { 404: tokens.length });
});

test('[REQ-21][TC-SEC-008] Changing data from another website is refused', async (t) => {
  recordCase(t, { input: 'POSTs with Origin https://evil.example and with no Origin', expected: '403 each time', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v, `${PLANNABLE} CSRF test.`);
  const attempts = [
    ['/api/advisor/plan', { json: { request: PLANNABLE } }],
    [`/advisor/trips/${trip.id}/share`, { form: {} }],
    [`/advisor/trips/${trip.id}/feedback`, { form: { rating: '1', message: 'TEST DATA' } }],
    ['/advisor/signup', { form: { email: 'test-data-evil@example.com', password: 'TEST-DATA-password-123' } }],
    ['/plan', { form: { request: PLANNABLE } }],
  ];
  const foreign = [];
  const missing = [];
  for (const [url, opts] of attempts) {
    foreign.push((await v.req('POST', url, { ...opts, origin: 'https://evil.example' })).status);
    missing.push((await v.req('POST', url, { ...opts, origin: null })).status);
  }
  recordActual(t, { foreign, missing });
  assert.ok(foreign.every((s) => s === 403), `foreign origin: ${foreign}`);
  assert.ok(missing.every((s) => s === 403), `missing origin: ${missing}`);
});

test('[REQ-21][TC-SEC-009] Admin pages refuse visitors and customers', async (t) => {
  recordCase(t, { input: 'Visitor, customer and wrong password open admin pages', expected: '401 or 403; admin password gets 200', mode: MOCKED });
  const anon = visitor(srv.base);
  const customer = visitor(srv.base);
  await signUp(customer, `test-data-d-${Date.now()}@example.com`);
  const wrong = { Authorization: `Basic ${Buffer.from('admin:wrong-password').toString('base64')}` };
  const right = { Authorization: `Basic ${Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString('base64')}` };
  const urls = ['/advisor/admin', '/test-center', '/api/test-center/summary'];
  const out = {};
  for (const u of urls) {
    out[u] = {
      anon: (await anon.req('GET', u)).status,
      customer: (await customer.req('GET', u)).status,
      wrong: (await anon.req('GET', u, { headers: wrong })).status,
      admin: (await anon.req('GET', u, { headers: right })).status,
    };
  }
  recordActual(t, out);
  for (const u of urls) {
    for (const who of ['anon', 'customer', 'wrong']) assert.ok([401, 403].includes(out[u][who]), `${u} ${who}: ${out[u][who]}`);
    assert.equal(out[u].admin, 200, `${u} admin`);
  }
});

test('[REQ-21][TC-SEC-010] Session cookie is protected', async (t) => {
  recordCase(t, { input: 'Sign up', expected: 'tia_session is HttpOnly, SameSite=Lax, Path=/', mode: MOCKED });
  const v = visitor(srv.base);
  const r = await signUp(v, `test-data-e-${Date.now()}@example.com`);
  const cookie = r.setCookies.find((c) => c.startsWith('tia_session='));
  recordActual(t, { cookie: cookie && cookie.replace(/=[^;]+/, '=<redacted>') });
  assert.ok(cookie, 'session cookie set');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
});

test('[REQ-21][TC-SEC-011] Signing out ends the session', async (t) => {
  recordCase(t, { input: 'Sign up, keep the cookie, sign out, reuse the old cookie', expected: 'old cookie no longer signs in', mode: MOCKED });
  const v = visitor(srv.base);
  await signUp(v, `test-data-f-${Date.now()}@example.com`);
  const oldCookie = v.jar.tia_session;
  const signedIn = await v.req('GET', '/advisor/account');
  await v.req('POST', '/advisor/signout', { form: {} });
  const replay = await fetch(`${srv.base}/advisor/account`, { headers: { Cookie: `tia_session=${oldCookie}` }, redirect: 'manual' });
  recordActual(t, { signedIn: signedIn.status, replay: replay.status, replayLocation: replay.headers.get('location') });
  assert.equal(signedIn.status, 200);
  assert.equal(replay.status, 303);
  assert.match(replay.headers.get('location'), /signin/);
});

test('[REQ-21][TC-SEC-012] Wrong password gives the same message as an unknown email', async (t) => {
  recordCase(t, { input: 'Sign in with a wrong password and with an unknown email', expected: 'same status and message', mode: MOCKED });
  const email = `test-data-g-${Date.now()}@example.com`;
  await signUp(visitor(srv.base), email);
  const wrongPw = await visitor(srv.base).req('POST', '/advisor/signin', { form: { email, password: 'TEST-DATA-wrong-password' } });
  const unknown = await visitor(srv.base).req('POST', '/advisor/signin', { form: { email: `nobody-${Date.now()}@example.com`, password: 'TEST-DATA-wrong-password' } });
  const msg = (r) => (/Email or password is incorrect/.exec(r.text) || [null])[0];
  recordActual(t, { wrongPw: [wrongPw.status, msg(wrongPw)], unknown: [unknown.status, msg(unknown)] });
  assert.equal(wrongPw.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(msg(wrongPw), msg(unknown));
  assert.ok(msg(wrongPw));
});

test('[REQ-21][TC-SEC-013] Passwords are never stored in plain text', async (t) => {
  const password = `TEST-DATA-pw-${crypto.randomBytes(6).toString('hex')}`;
  recordCase(t, { input: 'Sign up with a unique password, then read the data file', expected: 'password not in the file; salt and hash present', mode: MOCKED });
  await signUp(visitor(srv.base), `test-data-h-${Date.now()}@example.com`, password);
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  const users = Object.values(JSON.parse(raw).users);
  recordActual(t, { passwordInFile: raw.includes(password), everyUserHasHash: users.every((u) => u.salt && u.passwordHash && !('password' in u)) });
  assert.equal(raw.includes(password), false);
  assert.ok(users.every((u) => u.salt && /^[0-9a-f]{128}$/.test(u.passwordHash) && !('password' in u)));
});

test('[REQ-21][TC-SEC-014] Security headers are sent', async (t) => {
  recordCase(t, { input: 'GET /, /advisor, /api/advisor/trips/x', expected: 'CSP, nosniff, frame protection, no X-Powered-By', mode: MOCKED });
  const v = visitor(srv.base);
  const out = {};
  for (const u of ['/', '/advisor', '/api/advisor/trips/xxxxxxxxxxxx']) {
    const r = await v.req('GET', u);
    out[u] = { csp: Boolean(r.headers.get('content-security-policy')), nosniff: r.headers.get('x-content-type-options'), frame: r.headers.get('x-frame-options') || (/frame-ancestors/.test(r.headers.get('content-security-policy') || '') ? 'csp' : null), poweredBy: r.headers.get('x-powered-by') };
  }
  recordActual(t, out);
  for (const h of Object.values(out)) {
    assert.ok(h.csp);
    assert.equal(h.nosniff, 'nosniff');
    assert.ok(h.frame);
    assert.equal(h.poweredBy, null);
  }
});

test('[REQ-21][TC-SEC-015] Secrets never appear in errors or pages', async (t) => {
  recordCase(t, { input: 'Configured TEST DATA keys; visit pages, APIs, a 404 and bad requests', expected: 'no key value appears anywhere', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v, `${PLANNABLE} Secrets test.`);
  const answers = [];
  for (const [m, u, o] of [['GET', '/'], ['GET', '/advisor'], ['GET', `/advisor/trips/${trip.id}`], ['GET', `/api/advisor/trips/${trip.id}`], ['GET', '/no-such-page'], ['POST', '/api/advisor/plan', { raw: '{bad' }], ['GET', '/health'], ['GET', '/?tab=profile'], ['GET', '/test-center']]) {
    answers.push((await v.req(m, u, o || {})).text);
  }
  const found = SECRET_VALUES.filter((s) => answers.some((a) => a.includes(s)));
  recordActual(t, { pagesChecked: answers.length, secretsFound: found.length });
  assert.deepEqual(found, []);
});
