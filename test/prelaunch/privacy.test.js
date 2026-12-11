/**
 * Pre-launch privacy and data rights (REQ-47, TC-PRI-001..017): privacy page, export, delete,
 * retention and privacy choices. Every check is deterministic (no AI judge).
 * TEST DATA: throw-away visitors and accounts on temporary storage, MOCKED providers.
 */
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '100000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const crypto = require('crypto');
const { startApp, visitor, planTrip, signUp, PLANNABLE } = require('./helpers');
const store = require('../../src/advisor/store');
const dataRights = require('../../src/advisor/dataRights');
const { recordActual, recordCase } = require('../helpers/testCenter');

let srv;
before(async () => {
  srv = await startApp();
});
after(() => srv.close());

const MOCKED = 'MOCKED';
const NONE = 'NONE';
const PASSWORD = 'TEST-DATA-password-123';
const email = (tag) => `test-data-${tag}-${crypto.randomBytes(4).toString('hex')}@example.com`;
const tripCount = (id) => store.read((d) => (d.trips[id] ? 1 : 0));

async function shareToken(v, tripId) {
  const r = await v.req('POST', `/advisor/trips/${tripId}/share`, { form: {} });
  return new URL(r.location, srv.base).searchParams.get('share');
}

test('[REQ-47][TC-PRI-001] Privacy page is public and linked from every page', async (t) => {
  recordCase(t, { input: 'GET /privacy, the home page and the deal desk page as a new visitor', expected: '/privacy leads to a 200 page that explains what is stored and how long; every page footer links to it', mode: MOCKED });
  const v = visitor(srv.base);
  const short = await v.req('GET', '/privacy');
  const page = await v.req('GET', '/advisor/privacy');
  const pages = {};
  for (const u of ['/', '/advisor', '/advisor/trips', '/?tab=discover']) pages[u] = (await v.req('GET', u)).text.includes('href="/privacy"');
  recordActual(t, { shortStatus: short.status, location: short.location, status: page.status, footerLinks: pages });
  assert.equal(short.status, 302);
  assert.equal(short.location, '/advisor/privacy');
  assert.equal(page.status, 200);
  for (const words of ['What we store', 'How long we keep it', 'Share links', 'Download', 'Delete', '90 days', '180 days']) assert.ok(page.text.includes(words), words);
  for (const [u, linked] of Object.entries(pages)) assert.ok(linked, `${u} footer links to /privacy`);
});

test('[REQ-47][TC-PRI-002] The request box asks customers to leave out personal details', async (t) => {
  recordCase(t, { input: 'GET / and /advisor', expected: 'A note under the request box says not to include names, phone numbers, booking numbers or health details', mode: MOCKED });
  const v = visitor(srv.base);
  const out = {};
  for (const u of ['/', '/advisor']) out[u] = /leave out names, phone numbers, booking numbers and health details/i.test((await v.req('GET', u)).text);
  recordActual(t, out);
  assert.deepEqual(out, { '/': true, '/advisor': true });
});

test('[REQ-47][TC-PRI-003] Export my trip gives the owner a complete JSON copy', async (t) => {
  recordCase(t, { input: 'Plan a trip, then GET /advisor/trips/:id/export as the same visitor', expected: 'JSON download (attachment, no-store) with the request, profile, report and any My Trips fields (quotes, shortlist, decisions, snapshots); no internal owner key or raw provider data', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v);
  const r = await v.req('GET', `/advisor/trips/${trip.id}/export`);
  const page = await v.req('GET', `/advisor/trips/${trip.id}`);
  recordActual(t, { status: r.status, disposition: r.headers.get('content-disposition'), cache: r.headers.get('cache-control'), keys: r.json && Object.keys(r.json.trip), exportButton: page.text.includes(`/advisor/trips/${trip.id}/export`) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="trip-/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.json.format, 'tia-trip-export/v1');
  assert.equal(r.json.trip.id, trip.id);
  assert.equal(r.json.trip.request, PLANNABLE);
  assert.ok(r.json.trip.report?.options?.length > 0);
  assert.ok(!r.text.includes('ownerKey'));
  assert.ok(!('research' in r.json.trip));
  assert.ok(page.text.includes(`/advisor/trips/${trip.id}/export`), 'owner sees the export button');
  // My Trips fields (phase 2) travel with the export when a trip has them; internal fields never do.
  const extra = { quotes: [{ note: 'TEST DATA quote' }], shortlist: ['a'], rejected: [{ id: 'b', reason: 'TEST DATA' }], chosenOptionId: 'a', stage: 'deciding', decisions: [], snapshots: [{ at: 'TEST DATA' }], proposals: [] };
  const full = dataRights.exportTrip({ ...store.read((d) => d.trips[trip.id]), ...extra });
  for (const [k, v] of Object.entries(extra)) assert.deepEqual(full.trip[k], v, k);
  assert.ok(!('ownerKey' in full.trip) && !('ai' in full.trip));
});

test('[REQ-47][TC-PRI-004] Nobody else can export or see the controls for my trip', async (t) => {
  recordCase(t, { input: 'Visitor B and signed-in customer C try to export visitor A\'s trip', expected: '404 for both; the shared page has no export or delete controls', mode: MOCKED });
  const a = visitor(srv.base);
  const trip = await planTrip(a);
  const b = visitor(srv.base);
  const c = visitor(srv.base);
  await signUp(c, email('c'));
  const token = await shareToken(a, trip.id);
  const shared = await visitor(srv.base).req('GET', `/advisor/s/${token}`);
  const out = {
    visitor: (await b.req('GET', `/advisor/trips/${trip.id}/export`)).status,
    customer: (await c.req('GET', `/advisor/trips/${trip.id}/export`)).status,
    sharedHasControls: /\/export|\/delete/.test(shared.text),
  };
  recordActual(t, out);
  assert.deepEqual(out, { visitor: 404, customer: 404, sharedHasControls: false });
});

test('[REQ-47][TC-PRI-005] Download my data includes everything and no password', async (t) => {
  recordCase(t, { input: 'Sign up, plan a trip, share it, send feedback, then GET /advisor/account/data', expected: 'JSON with account, trips, search history, share links and feedback; no password, salt or session token hash', mode: MOCKED });
  const v = visitor(srv.base);
  const e = email('export');
  await signUp(v, e);
  const trip = await planTrip(v);
  await shareToken(v, trip.id);
  await v.req('POST', `/advisor/trips/${trip.id}/feedback`, { form: { rating: '5', message: 'TEST DATA feedback' } });
  const r = await v.req('GET', '/advisor/account/data');
  const user = store.read((d) => Object.values(d.users).find((u) => u.email === e));
  const sessionHashes = store.read((d) => Object.keys(d.sessions));
  recordActual(t, { status: r.status, counts: r.json && { trips: r.json.trips.length, searches: r.json.searchHistory.length, shares: r.json.shareLinks.length, feedback: r.json.feedback.length } });
  assert.equal(r.status, 200);
  assert.equal(r.json.account.email, e);
  assert.equal(r.json.trips.length, 1);
  assert.equal(r.json.searchHistory.length, 1);
  assert.equal(r.json.shareLinks.length, 1);
  assert.equal(r.json.feedback.length, 1);
  assert.ok(!r.text.includes(user.passwordHash) && !r.text.includes(user.salt), 'no password hash or salt');
  assert.ok(!r.text.includes(PASSWORD), 'no password');
  for (const h of sessionHashes) assert.ok(!r.text.includes(h), 'no session hash');
  assert.ok(!/passwordHash|"salt"/.test(r.text));
});

test('[REQ-47][TC-PRI-006] Download my data needs a signed-in account', async (t) => {
  recordCase(t, { input: 'GET /advisor/account/data as a guest', expected: 'Redirect to sign in; no data', mode: NONE });
  const r = await visitor(srv.base).req('GET', '/advisor/account/data');
  recordActual(t, { status: r.status, location: r.location });
  assert.equal(r.status, 303);
  assert.equal(r.location, '/advisor/signin');
});

test('[REQ-47][TC-PRI-007] Deleting a trip removes it, its share links and its search entry', async (t) => {
  recordCase(t, { input: 'Plan, share, then POST /advisor/trips/:id/delete with confirm=yes', expected: 'Trip page 404, share link 404, search history no longer lists it', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v);
  const token = await shareToken(v, trip.id);
  const del = await v.req('POST', `/advisor/trips/${trip.id}/delete`, { form: { confirm: 'yes' } });
  const out = {
    delete: del.status, location: del.location,
    page: (await v.req('GET', `/advisor/trips/${trip.id}`)).status,
    share: (await visitor(srv.base).req('GET', `/advisor/s/${token}`)).status,
    inHistory: store.read((d) => d.searches.some((s) => s.tripId === trip.id)),
    sharesLeft: store.read((d) => Object.values(d.shares).filter((s) => s.tripId === trip.id).length),
  };
  recordActual(t, out);
  assert.deepEqual(out, { delete: 303, location: '/advisor/trips', page: 404, share: 404, inHistory: false, sharesLeft: 0 });
});

test('[REQ-47][TC-PRI-008] Deleting a trip needs the confirmation box', async (t) => {
  recordCase(t, { input: 'POST /advisor/trips/:id/delete without confirm', expected: 'Nothing deleted; the customer is asked to confirm', mode: MOCKED });
  const v = visitor(srv.base);
  const trip = await planTrip(v);
  const r = await v.req('POST', `/advisor/trips/${trip.id}/delete`, { form: {} });
  recordActual(t, { status: r.status, location: r.location, stillThere: tripCount(trip.id) });
  assert.equal(r.status, 303);
  assert.match(decodeURIComponent(r.location), /confirm/);
  assert.equal(tripCount(trip.id), 1);
});

test('[REQ-47][TC-PRI-009] Nobody else can delete my trip', async (t) => {
  recordCase(t, { input: 'Visitor B and customer C POST delete for visitor A\'s trip', expected: '404; the trip is still there', mode: MOCKED });
  const a = visitor(srv.base);
  const trip = await planTrip(a);
  const b = visitor(srv.base);
  const c = visitor(srv.base);
  await signUp(c, email('c2'));
  const out = {
    visitor: (await b.req('POST', `/advisor/trips/${trip.id}/delete`, { form: { confirm: 'yes' } })).status,
    customer: (await c.req('POST', `/advisor/trips/${trip.id}/delete`, { form: { confirm: 'yes' } })).status,
    stillThere: tripCount(trip.id),
  };
  recordActual(t, out);
  assert.deepEqual(out, { visitor: 404, customer: 404, stillThere: 1 });
});

test('[REQ-47][TC-PRI-010] Delete and download refuse requests from other websites', async (t) => {
  recordCase(t, { input: 'POST delete trip and delete account with Origin https://evil.example', expected: '403; nothing deleted', mode: MOCKED });
  const v = visitor(srv.base);
  await signUp(v, email('csrf'));
  const trip = await planTrip(v);
  const out = {
    trip: (await v.req('POST', `/advisor/trips/${trip.id}/delete`, { form: { confirm: 'yes' }, origin: 'https://evil.example' })).status,
    account: (await v.req('POST', '/advisor/account/delete', { form: { confirm: 'yes', password: PASSWORD }, origin: 'https://evil.example' })).status,
    tripStillThere: tripCount(trip.id),
  };
  recordActual(t, out);
  assert.deepEqual(out, { trip: 403, account: 403, tripStillThere: 1 });
});

test('[REQ-47][TC-PRI-011] Deleting an account needs the right password and confirmation', async (t) => {
  recordCase(t, { input: 'POST /advisor/account/delete with a wrong password, then with no confirmation', expected: 'Account kept both times; plain message shown', mode: MOCKED });
  const v = visitor(srv.base);
  const e = email('keep');
  await signUp(v, e);
  const wrong = await v.req('POST', '/advisor/account/delete', { form: { confirm: 'yes', password: 'not-the-password' } });
  const noConfirm = await v.req('POST', '/advisor/account/delete', { form: { password: PASSWORD } });
  const exists = store.read((d) => Object.values(d.users).some((u) => u.email === e));
  recordActual(t, { wrong: wrong.location, noConfirm: noConfirm.location, exists });
  assert.match(decodeURIComponent(wrong.location), /Password is incorrect/);
  assert.match(decodeURIComponent(noConfirm.location), /confirm/);
  assert.equal(exists, true);
});

test('[REQ-47][TC-PRI-012] Deleting an account removes all its data and nobody else\'s', async (t) => {
  recordCase(t, { input: 'Customer A (trip, share, search, feedback, 2 sessions) deletes the account; customer B has their own trip', expected: 'A\'s user, sessions, trips, shares, searches and feedback are gone and the old cookie no longer works; B is untouched', mode: MOCKED });
  const a = visitor(srv.base);
  const e = email('gone');
  await signUp(a, e);
  const trip = await planTrip(a);
  const token = await shareToken(a, trip.id);
  await a.req('POST', `/advisor/trips/${trip.id}/feedback`, { form: { rating: '4', message: 'TEST DATA bye' } });
  const second = visitor(srv.base);
  await second.req('POST', '/advisor/signin', { form: { email: e, password: PASSWORD } });
  const b = visitor(srv.base);
  await signUp(b, email('stay'));
  const bTrip = await planTrip(b);
  const userId = store.read((d) => Object.values(d.users).find((u) => u.email === e).id);
  const del = await a.req('POST', '/advisor/account/delete', { form: { confirm: 'yes', password: PASSWORD } });
  const left = store.read((d) => ({
    user: Boolean(d.users[userId]),
    sessions: Object.values(d.sessions).filter((s) => s.userId === userId).length,
    trips: Object.values(d.trips).filter((x) => x.ownerKey === `user:${userId}`).length,
    shares: Object.values(d.shares).filter((s) => s.tripId === trip.id).length,
    searches: d.searches.filter((s) => s.ownerKey === `user:${userId}` || s.tripId === trip.id).length,
    feedback: d.feedback.filter((f) => f.userId === userId || f.tripId === trip.id).length,
    emailInFile: JSON.stringify(d).includes(e),
  }));
  const otherSession = await second.req('GET', '/advisor/account');
  const shared = await visitor(srv.base).req('GET', `/advisor/s/${token}`);
  const bStill = (await b.req('GET', `/api/advisor/trips/${bTrip.id}`)).status;
  recordActual(t, { delete: del.status, location: del.location, left, otherSession: otherSession.status, shared: shared.status, bStill });
  assert.equal(del.status, 303);
  assert.match(del.location, /^\/advisor\/privacy\?flash=/);
  assert.ok(del.setCookies.some((c) => /^tia_session=;/.test(c)), 'session cookie cleared');
  assert.deepEqual(left, { user: false, sessions: 0, trips: 0, shares: 0, searches: 0, feedback: 0, emailInFile: false });
  assert.equal(otherSession.status, 303, 'other signed-in device is signed out');
  assert.equal(shared.status, 404);
  assert.equal(bStill, 200);
});

test('[REQ-47][TC-PRI-013] A deleted email can sign up again with a fresh account', async (t) => {
  recordCase(t, { input: 'Delete an account, then sign up with the same email', expected: 'Sign up works; the new account has no trips or history', mode: MOCKED });
  const v = visitor(srv.base);
  const e = email('again');
  await signUp(v, e);
  await planTrip(v);
  await v.req('POST', '/advisor/account/delete', { form: { confirm: 'yes', password: PASSWORD } });
  const fresh = visitor(srv.base);
  const r = await signUp(fresh, e);
  const data = await fresh.req('GET', '/advisor/account/data');
  recordActual(t, { signup: r.status, trips: data.json?.trips.length, searches: data.json?.searchHistory.length });
  assert.equal(r.status, 303);
  assert.equal(data.json.trips.length, 0);
  assert.equal(data.json.searchHistory.length, 0);
});

test('[REQ-47][TC-PRI-014] Search text older than 90 days is deleted', async (t) => {
  const now = Date.parse('2027-06-01T00:00:00Z');
  recordCase(t, { input: 'Searches dated 91, 89 and 1 days before 2027-06-01; run retention', expected: 'Only the 91-day-old search is removed', mode: NONE });
  const tag = `ret-${crypto.randomBytes(3).toString('hex')}`;
  store.update((d) => {
    for (const days of [91, 89, 1]) d.searches.push({ ownerKey: `guest:${tag}`, hash: 'x', text: `TEST DATA ${tag} ${days}`, tripId: null, at: now - days * 86400000 });
  });
  dataRights.applyRetention({ now });
  const left = store.read((d) => d.searches.filter((s) => s.ownerKey === `guest:${tag}`).map((s) => s.text.split(' ').pop()));
  recordActual(t, { left });
  assert.deepEqual(left, ['89', '1']);
});

test('[REQ-47][TC-PRI-015] Old unsaved guest trips are deleted after 180 days; saved and account trips are kept', async (t) => {
  const now = Date.parse('2027-06-01T00:00:00Z');
  recordCase(t, { input: 'Trips last changed 181 days ago: guest unsaved, guest saved, account; plus a guest trip from 10 days ago', expected: 'Only the old unsaved guest trip (and its share link) is removed', mode: NONE });
  const old = new Date(now - 181 * 86400000).toISOString();
  const recent = new Date(now - 10 * 86400000).toISOString();
  const ids = { guestOld: store.newId(16), guestSaved: store.newId(16), account: store.newId(16), guestRecent: store.newId(16) };
  store.update((d) => {
    d.trips[ids.guestOld] = { id: ids.guestOld, ownerKey: 'guest:TESTDATA-old', updatedAt: old, saved: false };
    d.trips[ids.guestSaved] = { id: ids.guestSaved, ownerKey: 'guest:TESTDATA-old', updatedAt: old, saved: true };
    d.trips[ids.account] = { id: ids.account, ownerKey: 'user:TESTDATA', updatedAt: old, saved: false };
    d.trips[ids.guestRecent] = { id: ids.guestRecent, ownerKey: 'guest:TESTDATA-new', updatedAt: recent, saved: false };
    d.shares[`TESTDATA${ids.guestOld}`] = { tripId: ids.guestOld, createdAt: old, revoked: false };
  });
  dataRights.applyRetention({ now });
  const left = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, tripCount(id)]));
  const shareLeft = store.read((d) => Boolean(d.shares[`TESTDATA${ids.guestOld}`]));
  recordActual(t, { left, shareLeft });
  assert.deepEqual(left, { guestOld: 0, guestSaved: 1, account: 1, guestRecent: 1 });
  assert.equal(shareLeft, false);
});

test('[REQ-47][TC-PRI-016] Usage statistics choice is saved and browser privacy signals are honored', async (t) => {
  recordCase(t, { input: 'Choose "Do not allow" on /privacy; separately send Sec-GPC: 1', expected: 'Opt-out cookie set for a year and statistics off; with Sec-GPC statistics are off and the choice cannot be switched on', mode: NONE });
  const v = visitor(srv.base);
  const before = dataRights.analyticsAllowed({ headers: {} }, {});
  const r = await v.req('POST', '/advisor/privacy/choices', { form: { analytics: 'off' } });
  const cookie = r.setCookies.find((c) => c.startsWith(`${dataRights.CHOICE_COOKIE}=`)) || '';
  const page = await v.req('GET', '/advisor/privacy');
  const gpcPage = await visitor(srv.base).req('GET', '/advisor/privacy', { headers: { 'Sec-GPC': '1' } });
  const out = {
    defaultAllowed: before,
    cookie: cookie.split(';')[0],
    maxAge: /Max-Age=31536000/.test(cookie),
    afterOptOut: dataRights.analyticsAllowed({ headers: {} }, { [dataRights.CHOICE_COOKIE]: v.jar[dataRights.CHOICE_COOKIE] }),
    offChecked: /value="off" checked/.test(page.text),
    gpcAllowed: dataRights.analyticsAllowed({ headers: { 'sec-gpc': '1' } }, { [dataRights.CHOICE_COOKIE]: 'analytics-on' }),
    gpcNotice: gpcPage.text.includes('Global Privacy Control'),
  };
  recordActual(t, out);
  assert.deepEqual(out, { defaultAllowed: true, cookie: 'tia_privacy=analytics-off', maxAge: true, afterOptOut: false, offChecked: true, gpcAllowed: false, gpcNotice: true });
});

test('[REQ-47][TC-PRI-017] Shared links leave out the conversation and private trip details', async (t) => {
  recordCase(t, { input: 'Chat with the advisor on a trip, then open its share link', expected: 'The shared page shows the report but no chat message, no request text and no account email', mode: MOCKED });
  const v = visitor(srv.base);
  const e = email('share');
  await signUp(v, e);
  const trip = await planTrip(v);
  const marker = `TESTDATA-msg-${crypto.randomBytes(3).toString('hex')}`;
  await v.req('POST', `/api/advisor/trips/${trip.id}/messages`, { json: { message: `Booking ref ${marker}, make it cheaper` } });
  const token = await shareToken(v, trip.id);
  const shared = await visitor(srv.base).req('GET', `/advisor/s/${token}`);
  const out = { status: shared.status, chatMarker: shared.text.includes(marker), request: shared.text.includes(PLANNABLE), email: shared.text.includes(e), storedHasMarker: JSON.stringify(store.read((d) => d.trips[trip.id])).includes(marker) };
  recordActual(t, out);
  assert.deepEqual(out, { status: 200, chatMarker: false, request: false, email: false, storedHasMarker: true });
});

test('[REQ-47][TC-PRI-018] Data file holds no password in plain text after export and delete', async (t) => {
  recordCase(t, { input: 'After all privacy tests, read the data file', expected: 'The test password never appears', mode: NONE });
  store.save();
  const raw = fs.readFileSync(store.storePath(), 'utf8');
  recordActual(t, { bytes: raw.length, containsPassword: raw.includes(PASSWORD) });
  assert.equal(raw.includes(PASSWORD), false);
});
