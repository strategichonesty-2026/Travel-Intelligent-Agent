/**
 * Phase 2 (2026-12-03): My Trips workspace. Shortlist and reject, edit requirements, refresh with
 * snapshots, snapshot comparison, side-by-side comparison, saved-trip comparison, stages, export,
 * migration and privacy. Providers are TEST FIXTURES (MOCKED); no network calls.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-phase2-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-only-admin-password';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const workspace = require('../src/advisor/tripWorkspace');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch, recordActual } = require('./fixtures/advisorFixtures');

let server;
let base;
let providerCalls = 0;

function client() {
  const jar = {};
  const req = async (method, url, form) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(form)) for (const one of [].concat(v)) params.append(k, one);
      body = params.toString();
      h['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (method !== 'GET') h.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    return res;
  };
  return { req, jar };
}

async function newTrip(c, request = BENCHMARK_REQUEST) {
  const res = await c.req('POST', '/advisor/plan', { request });
  assert.equal(res.status, 303);
  const url = res.headers.get('location').split('?')[0];
  return { url, id: url.split('/').pop() };
}

const saved = (id) => store.read((d) => JSON.parse(JSON.stringify(d.trips[id])));
const flash = (res) => decodeURIComponent(new URL(res.headers.get('location'), 'http://x').searchParams.get('flash') || '');

before(() => {
  store.resetForTests();
  const app = createApp();
  const inner = fakeFetch();
  app.locals.advisorFetch = async (...args) => { providerCalls += 1; return inner(...args); };
  app.locals.advisorToday = TODAY;
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

test('[REQ-17][TC-REQ17-001] shortlist, reject with a reason, choose and undo', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  const ids = saved(id).report.options.map((o) => o.id);
  const page0 = await (await c.req('GET', `${url}?tab=mytrip`)).text();
  assert.match(page0, /aria-selected="true" class="on">My Trip/);

  await c.req('POST', `${url}/choice`, { optionId: ids[0], choice: 'shortlist' });
  await c.req('POST', `${url}/choice`, { optionId: ids[1], choice: 'shortlist' });
  const rej = await c.req('POST', `${url}/choice`, { optionId: ids[2], choice: 'reject', reason: 'Too far over budget' });
  const afterShort = saved(id);
  await c.req('POST', `${url}/choice`, { optionId: ids[1], choice: 'choose' });
  const afterChoose = saved(id);
  const bad = await c.req('POST', `${url}/choice`, { optionId: 'not-an-option', choice: 'shortlist' });
  const page = await (await c.req('GET', `${url}?tab=mytrip`)).text();
  await c.req('POST', `${url}/choice`, { optionId: ids[2], choice: 'clear' });
  const afterUndo = saved(id);

  recordActual(t, { shortlist: afterShort.shortlist, stageAfterShortlist: afterShort.stage, chosen: afterChoose.chosenOptionId, stageAfterChoose: afterChoose.stage, rejectedAfterUndo: afterUndo.rejected.length, decisions: afterUndo.decisions.map((d) => d.kind) });
  assert.equal(rej.status, 303);
  assert.deepEqual(afterShort.shortlist, [ids[0], ids[1]]);
  assert.equal(afterShort.rejected[0].reason, 'Too far over budget');
  assert.equal(afterShort.stage, 'shortlisted');
  assert.equal(afterChoose.chosenOptionId, ids[1]);
  assert.equal(afterChoose.stage, 'chosen');
  assert.match(flash(bad), /not in this trip/);
  assert.match(page, /Rejected: Too far over budget/);
  assert.match(page, /Chosen/);
  assert.match(page, /Compare my shortlist side by side/);
  assert.equal(afterUndo.rejected.length, 0);
  assert.deepEqual(afterUndo.decisions.map((d) => d.kind), ['shortlist', 'shortlist', 'reject', 'choose', 'clear']);
});

test('[REQ-17][TC-REQ17-002] changing trip details keeps the shortlist, quotes, proposals and history', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  const first = saved(id);
  const keep = first.report.options[0].id;
  await c.req('POST', `${url}/choice`, { optionId: keep, choice: 'shortlist' });
  await c.req('POST', `${url}/quotes`, { target_pick: 'riu-cancun-ai|accommodation:ocean_view', amount: '1980', currency: 'USD', basis: 'total', provider: 'Linda (travel agent)', quotedOn: '2026-12-02' });
  await c.req('POST', `${url}/proposals`, { title: 'Linda cruise', provider: 'Linda (travel agent)', basedOn: keep, nights: '5', amount: '2300', currency: 'USD', basis: 'total', quotedOn: '2026-12-02', cancellation: 'Refundable until Oct 12' });

  const callsBefore = providerCalls;
  const budgetOnly = await c.req('POST', `${url}/edit`, { budget: '2,600', typesSubmitted: '1', types: [...first.profile.preferences.vacationTypes] });
  const callsAfterBudget = providerCalls;
  const afterBudget = saved(id);

  const datesChange = await c.req('POST', `${url}/edit`, { earliestDeparture: '2027-01-17', latestReturn: '2027-01-31' });
  const afterDates = saved(id);
  const badDates = await c.req('POST', `${url}/edit`, { earliestDeparture: '2027-02-10', latestReturn: '2027-02-01' });
  const same = await c.req('POST', `${url}/edit`, { budget: '2600' });

  recordActual(t, { budgetOnlyFlash: flash(budgetOnly), providerCallsForBudgetChange: callsAfterBudget - callsBefore, budget: afterBudget.profile.budget.amount, dates: [afterDates.profile.dates.earliestDeparture, afterDates.profile.dates.latestReturn], shortlist: afterDates.shortlist, quotes: afterDates.quotes.length, proposals: afterDates.proposals.length, snapshots: afterDates.snapshots.length, badDates: flash(badDates), same: flash(same) });
  assert.equal(budgetOnly.status, 303);
  assert.equal(afterBudget.profile.budget.amount, 2600);
  assert.equal(callsAfterBudget - callsBefore, 0, 'a budget-only change never calls a provider');
  assert.equal(afterBudget.research.generatedAt ?? null, first.research.generatedAt ?? null);
  assert.equal(datesChange.status, 303);
  assert.equal(afterDates.profile.dates.earliestDeparture, '2027-01-17');
  assert.deepEqual(afterDates.shortlist, [keep]);
  assert.equal(afterDates.quotes.length, 1);
  assert.equal(afterDates.proposals.length, 1);
  assert.equal(afterDates.profile.travelers.adults, first.profile.travelers.adults, 'fields not edited are unchanged');
  assert.ok(afterDates.snapshots.length >= 3);
  assert.match(flash(badDates), /latest return must be after/);
  assert.match(flash(same), /Nothing was different/);
});

test('[REQ-17][TC-REQ17-003] refresh keeps earlier results as snapshots that are never overwritten', async (t) => {
  // Limits are paused while the owner tests the site; this test checks them switched on.
  process.env.TRIP_LIMITS = 'on';
  t.after(() => { delete process.env.TRIP_LIMITS; });
  const c = client();
  const { url, id } = await newTrip(c);
  const r1 = await c.req('POST', `${url}/refresh`, {});
  const one = saved(id);
  const firstCopy = JSON.stringify(one.snapshots[0]);
  await c.req('POST', `${url}/refresh`, {});
  const three = saved(id);
  // A guest has 3 searches a month: the plan plus two refreshes. The next refresh is refused
  // plainly and changes nothing.
  const limited = await c.req('POST', `${url}/refresh`, {});
  const unchanged = saved(id);
  const changedPage = await (await c.req('GET', r1.headers.get('location').replace(/#.*$/, ''))).text();
  const history = await (await c.req('GET', `${url}?tab=history`)).text();
  recordActual(t, { snapshotsAfterOne: one.snapshots.length, snapshotsAfterTwo: three.snapshots.length, reasons: three.snapshots.map((s) => s.reason), firstUnchanged: JSON.stringify(three.snapshots[0]) === firstCopy, overLimit: flash(limited) });
  assert.equal(one.snapshots.length, 2);
  assert.equal(one.snapshots[0].reason, 'Original research');
  assert.equal(three.snapshots.length, 3);
  assert.match(flash(limited), /used all 3 searches/);
  assert.deepEqual(unchanged.snapshots, three.snapshots);
  assert.equal(JSON.stringify(three.snapshots[0]), firstCopy);
  assert.match(changedPage, /What changed in the last update/);
  assert.match(history, /Saved research snapshots/);
  assert.match(history, /Compare these two/);

  const [a, b] = [three.snapshots[0].id, three.snapshots[2].id];
  const cmp = await (await c.req('GET', `${url}?tab=history&a=${a}&b=${b}`)).text();
  assert.match(cmp, /<div class="diff-view" data-diff>/);
});

test('[REQ-17][TC-REQ17-004] snapshot comparison explains price changes, freshness and unavailability', (t) => {
  const line = (key, total, status, provider, observedAt) => ({ key, label: key, total, status, provider, observedAt, stale: false });
  const snap = (id, takenAt, profile, options) => ({ id, takenAt, reason: id, profile, options });
  const opt = (id, total, lines, fit = true, accommodation = 'Balcony') => ({ id, name: id, total, totalLabel: 'exact', status: 'ESTIMATED', dates: { start: '2027-01-10', nights: 5, fit }, accommodation, lines });
  const prof = { origin: 'MSP', adults: 2, children: 0, earliestDeparture: '2027-01-10', latestReturn: '2027-01-24', nights: 5, budget: 2000, budgetScope: 'total_for_all_travelers', types: [] };
  const before = snap('before', '2026-12-01T10:00:00Z', prof, [
    opt('cruise', 1800, [line('flights', 600, 'ADVERTISED', 'Aviasales', '2026-11-30T10:00:00Z'), line('accommodation', 1200, 'ADVERTISED', 'Catalog', '2026-11-01T00:00:00Z')]),
    opt('resort', 2100, [line('flights', 700, 'ESTIMATED', 'Planning estimate', null)]),
    opt('miami', 1500, [line('flights', 500, 'ESTIMATED', 'Planning estimate', null)]),
  ]);
  const after = snap('after', '2026-12-03T10:00:00Z', { ...prof, latestReturn: '2027-01-20' }, [
    opt('cruise', 1900, [line('flights', 700, 'ADVERTISED', 'Aviasales', '2026-12-02T10:00:00Z'), line('accommodation', 1200, 'ADVERTISED', 'Catalog', '2026-11-01T00:00:00Z')]),
    opt('resort', 2100, [line('flights', 700, 'ESTIMATED', 'Planning estimate', null)]),
    opt('miami', 1500, [line('flights', 500, 'ESTIMATED', 'Planning estimate', null)], false),
  ]);
  const d = workspace.diffSnapshots(before, after);
  const cruise = d.options.find((o) => o.id === 'cruise');
  recordActual(t, { counts: d.counts, cruise: { change: cruise.totalChange, lines: cruise.lineChanges }, profileChanges: d.profileChanges });
  assert.equal(cruise.state, 'changed');
  assert.equal(cruise.totalChange, 100);
  assert.equal(cruise.lineChanges.length, 1);
  assert.equal(cruise.lineChanges[0].freshness, 'newer');
  assert.match(cruise.lineChanges[0].reason, /source reported a different price/);
  assert.equal(d.options.find((o) => o.id === 'resort').state, 'same');
  assert.equal(d.options.find((o) => o.id === 'miami').state, 'unavailable');
  assert.deepEqual(d.profileChanges.map((p) => p.field), ['Latest return']);
});

test('[REQ-17][TC-REQ17-005] side-by-side comparison shows every cost part and can be limited to chosen options', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  const ids = saved(id).report.options.map((o) => o.id);
  const all = await (await c.req('GET', `${url}?tab=compare`)).text();
  const table = all.match(/<table class="compare">[\s\S]*?<\/table>/)?.[0] || '';
  const rows = ['Flights', 'Hotel or cabin', 'Taxes, port fees, gratuities', 'Transfers', 'Activities', 'Included', 'Missing costs', 'Price reliability (share of total)'];
  const picked = await (await c.req('GET', `${url}?tab=compare&pick=${ids[0]}&pick=${ids[2]}`)).text();
  const pickedTable = picked.match(/<table class="compare">[\s\S]*?<\/table>/)?.[0] || '';
  const cols = (pickedTable.match(/<th scope="col">/g) || []).length;
  recordActual(t, { rowsFound: rows.filter((r) => table.includes(`<th scope="row">${r.replace(/,/g, ',')}</th>`)), columnsAll: (table.match(/<th scope="col">/g) || []).length, columnsPicked: cols });
  for (const r of rows) assert.ok(table.includes(`<th scope="row">${r}</th>`), `row ${r}`);
  assert.equal(cols, 2);
  assert.match(all, /class="compare-pick"/);
});

test('[REQ-17][TC-REQ17-006] saved trips can be compared side by side, own trips only', async (t) => {
  const c = client();
  const a = await newTrip(c);
  const b = await newTrip(c, 'Two adults from Chicago, 5 nights in March 2027, about $2,500 total, beach hotel or all-inclusive resort.');
  const other = client();
  const theirs = await newTrip(other, 'Two adults from Denver, 6 nights in February 2027, $3,000 total, all-inclusive resort.');
  await c.req('POST', `${a.url}/choice`, { optionId: saved(a.id).report.options[1].id, choice: 'choose' });
  const list = await (await c.req('GET', '/advisor/trips')).text();
  const page = await (await c.req('GET', `/advisor/trips/compare?ids=${a.id}&ids=${b.id}&ids=${theirs.id}`)).text();
  const cols = (page.match(/<th scope="col">/g) || []).length;
  recordActual(t, { columns: cols, listHasCompare: list.includes('Compare saved trips'), includesOther: page.includes(theirs.id) });
  assert.match(list, /Compare saved trips/);
  assert.equal(cols, 2);
  assert.ok(!page.includes(theirs.id), 'another visitor\'s trip is never shown');
  assert.match(page, /chosen/);
  assert.match(page, /recommended/);
});

test('[REQ-17][TC-REQ17-007] trip stage can be changed and is logged', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  await c.req('POST', `${url}/stage`, { stage: 'booking' });
  const bad = await c.req('POST', `${url}/stage`, { stage: 'flying-to-mars' });
  const trip = saved(id);
  recordActual(t, { stage: trip.stage, log: trip.decisions.map((d) => d.text), bad: flash(bad) });
  assert.equal(trip.stage, 'booking');
  assert.match(trip.decisions.at(-1).text, /Booking/);
  assert.match(flash(bad), /Unknown stage/);
});

test('[REQ-17][TC-REQ17-008] export has the whole trip and never the owner key', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  await c.req('POST', `${url}/choice`, { optionId: saved(id).report.options[0].id, choice: 'shortlist' });
  await c.req('POST', `${url}/refresh`, {});
  const res = await c.req('GET', `${url}/export`);
  const text = await res.text();
  const body = JSON.parse(text);
  const stranger = await client().req('GET', `${url}/export`);
  recordActual(t, { status: res.status, disposition: res.headers.get('content-disposition'), keys: Object.keys(body.trip), snapshots: body.trip.snapshots.length, strangerStatus: stranger.status });
  assert.equal(res.status, 200);
  // One export for the whole app (dataRights.exportTrip, merged with pre-launch Phase B).
  assert.match(res.headers.get('content-disposition'), /attachment; filename="trip-/);
  assert.equal(body.format, 'tia-trip-export/v1');
  assert.ok(body.trip.report.options.length >= 3);
  assert.equal(body.trip.shortlist.length, 1);
  assert.equal(body.trip.snapshots.length, 2);
  assert.ok(!text.includes('ownerKey') && !text.includes('guest:'), 'no owner key');
  assert.equal(stranger.status, 404);
});

test('[REQ-17][TC-REQ17-009] share links never show decisions, reasons or history', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  await c.req('POST', `${url}/choice`, { optionId: saved(id).report.options[0].id, choice: 'reject', reason: 'secret reason xyz' });
  await c.req('POST', `${url}/refresh`, {});
  const share = await c.req('POST', `${url}/share`, {});
  const token = new URL(share.headers.get('location'), base).searchParams.get('share');
  const shared = await (await fetch(`${base}/advisor/s/${token}?tab=history`)).text();
  const sharedCompare = await (await fetch(`${base}/advisor/s/${token}?tab=compare`)).text();
  recordActual(t, { hasMyTripTab: shared.includes('>My Trip<'), hasHistoryTab: shared.includes('>History<'), hasReason: shared.includes('secret reason xyz') || sharedCompare.includes('secret reason xyz') });
  assert.ok(!shared.includes('>My Trip<'));
  assert.ok(!shared.includes('>History<'));
  assert.ok(!shared.includes('secret reason xyz'));
  assert.ok(!sharedCompare.includes('secret reason xyz'));
  assert.ok(!sharedCompare.includes('Your decision'));
});

test('[REQ-17][TC-REQ17-010] older trips gain the new fields only when opened, nothing else changes', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  // Make it look like a trip saved before Phase 2: no workspace fields at all.
  store.update((d) => {
    for (const k of ['shortlist', 'rejected', 'decisions', 'snapshots', 'stage', 'chosenOptionId']) delete d.trips[id][k];
  });
  const old = saved(id);
  const page = await c.req('GET', `${url}?tab=mytrip`);
  const html = await page.text();
  const afterView = saved(id);
  await c.req('POST', `${url}/choice`, { optionId: old.report.options[0].id, choice: 'shortlist' });
  const afterChoice = saved(id);
  const { updatedAt: u1, ...restOld } = old; // eslint-disable-line no-unused-vars
  const { updatedAt: u2, shortlist, rejected, decisions, snapshots, stage, chosenOptionId, ...restNew } = afterChoice; // eslint-disable-line no-unused-vars
  recordActual(t, { status: page.status, storeVersion: store.SCHEMA_VERSION, viewChangedStore: JSON.stringify(afterView) !== JSON.stringify(old), newFields: { shortlist, stage, decisions: decisions.length } });
  assert.equal(page.status, 200);
  assert.match(html, /Your options/);
  assert.deepEqual(afterView, old, 'opening the trip writes nothing');
  assert.deepEqual(restNew, restOld, 'every earlier field is unchanged');
  assert.deepEqual(shortlist, [old.report.options[0].id]);
  assert.equal(stage, 'shortlisted');
  assert.equal(store.SCHEMA_VERSION, 3, 'no store migration needed');
});

test('[REQ-17][TC-REQ17-011] leaving and returning keeps trips, shortlist, decisions and history', async (t) => {
  const c = client();
  const { url, id } = await newTrip(c);
  const ids = saved(id).report.options.map((o) => o.id);
  await c.req('POST', `${url}/choice`, { optionId: ids[0], choice: 'shortlist' });
  await c.req('POST', `${url}/choice`, { optionId: ids[1], choice: 'choose' });
  await c.req('POST', `${url}/refresh`, {});
  const before = saved(id);
  store.dropCache(); // as after a restart: next read comes from disk
  const page = await (await c.req('GET', `${url}?tab=mytrip`)).text();
  const afterTrip = saved(id);
  const list = await (await c.req('GET', '/advisor/trips')).text();
  recordActual(t, { shortlist: afterTrip.shortlist, chosen: afterTrip.chosenOptionId, decisions: afterTrip.decisions.length, snapshots: afterTrip.snapshots.length });
  assert.deepEqual(afterTrip.shortlist, before.shortlist);
  assert.equal(afterTrip.chosenOptionId, ids[1]);
  assert.deepEqual(afterTrip.decisions, before.decisions);
  assert.deepEqual(afterTrip.snapshots, before.snapshots);
  assert.match(page, /Chosen/);
  assert.ok(list.includes(id));
});

test('[REQ-17][TC-REQ17-012] Manual Test Center: owner only, scenarios A to J collapsed, results append-only', async (t) => {
  const auth = { Authorization: `Basic ${Buffer.from(`admin:${process.env.ADMIN_PASSWORD}`).toString('base64')}` };
  const visitor = await fetch(`${base}/test-center/manual`);
  const page = await (await fetch(`${base}/test-center/manual`, { headers: auth })).text();
  const lines = (page.match(/<details class="ui-sec" id="scenario-[A-J]"/g) || []).length;
  const openLines = (page.match(/<details class="ui-sec" id="scenario-[A-J]" open/g) || []).length;
  const post = (form, headers = auth) => fetch(`${base}/test-center/manual/C/result`, { method: 'POST', redirect: 'manual', headers: { ...headers, Origin: base, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
  const strangerPost = await post({ status: 'pass' }, {});
  const first = await post({ status: 'fail', actual: 'Reject button did nothing', defects: 'Fix reject', tester: 'Owner' });
  const second = await post({ status: 'pass', actual: 'Works now', tester: 'Owner' });
  const bad = await post({ status: 'maybe' });
  const after = await (await fetch(`${base}/test-center/manual`, { headers: auth })).text();
  const scenarioC = after.split('id="scenario-C"')[1].split('</details>')[0];
  recordActual(t, { visitorStatus: visitor.status, lines, openLines, strangerPostStatus: strangerPost.status, saved: [first.status, second.status], bad: decodeURIComponent(bad.headers.get('location')) });
  assert.equal(visitor.status, 401);
  assert.equal(lines, 10);
  assert.equal(openLines, 0, 'every scenario starts collapsed');
  assert.match(page, /Type this:/);
  assert.match(page, /Data on this server right now/);
  assert.match(page, /rehearsal/);
  assert.equal(strangerPost.status, 401);
  assert.equal(first.status, 303);
  assert.match(decodeURIComponent(bad.headers.get('location')), /Pick pass, fail or blocked/);
  assert.match(scenarioC, /Reject button did nothing/, 'the earlier result is kept');
  assert.match(scenarioC, /Works now/);
  assert.match(scenarioC, /ui-pill ok">Pass/, 'the latest result sets the line status');
});
