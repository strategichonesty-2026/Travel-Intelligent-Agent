/**
 * "My pick" (owner review 2026-12-08, plain-English report card, fix 1): one clear pick in three
 * short lines (why, cost, next step) at the top of the trip report and the cruise, Colorado and
 * North Shore camping pages, and a plain answer to "Which one do you recommend?" in the trip chat.
 *
 * All data is TEST DATA in temporary folders; providers are TEST FIXTURES (MOCKED), no network.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-mypick-'));
process.env.BETA_INVITE_ONLY = 'off';
process.env.PAGE_PHOTOS = 'off';
process.env.RATE_LIMIT_PER_MINUTE = '5000';
process.env.LIVE_DATA_RATE_LIMIT_PER_MINUTE = '1000';
for (const k of ['ANTHROPIC_API_KEY', 'DUFFEL_ACCESS_TOKEN', 'TRAVELPAYOUTS_TOKEN', 'VIATOR_API_KEY', 'LITEAPI_KEY']) delete process.env[k];

const store = require('../src/advisor/store');
const coach = require('../src/advisor/coachChat');
const { createApp } = require('../src/app');
const { TODAY, fakeFetch } = require('./fixtures/advisorFixtures');

const BEACH = '2 adults from Minneapolis, warm beach, Jan 2027, 5 nights, flying, hotel/resort, $3,500';
const CRUISE = 'Two adults from Minneapolis, Caribbean cruise in March 2027, 7 nights, total budget $4,000';
const COLORADO = 'Two adults from Minneapolis, mountain trip in Colorado in February 2027, 4 nights, flying, hotel, total budget $2,500';
const CAMPING = 'I want to go camping in North Shore, Minnesota in July 2027, 3 nights, tent, 2 adults. Leaving from MSP.';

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
const pickOf = (html) => { const m = html.match(/<section class="my-pick"[\s\S]*?<\/section>/); return m ? m[0] : null; };
const words = (s) => s.split(' ').length;

function client() {
  const jar = {};
  return async (method, url, form) => {
    const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) { body = new URLSearchParams(form).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
    if (method !== 'GET') headers.Origin = base;
    const res = await fetch(`${base}${url}`, { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  };
}

function assertPick(html, nameRe) {
  const p = pickOf(html);
  assert.ok(p, 'the page has a "My pick" box');
  const t = text(p);
  assert.match(t, /^My pick( so far)?: /);
  assert.match(t, nameRe);
  for (const label of ['Why:', 'Cost:', 'Next step:']) assert.ok(t.includes(label), label);
  assert.ok(words(t) <= 75, `short (${words(t)} words): ${t}`);
  assert.ok(!/[→⇄]|\(s\)|adapter|curated/i.test(t), `plain words: ${t}`);
  return t;
}

test('My pick: the warm-beach trip report opens with the pick, the same option as the first card', async () => {
  const req = client();
  const r = await req('POST', '/plan', { request: BEACH });
  assert.equal(r.status, 303);
  const page = (await req('GET', r.location)).html;
  const t = assertPick(page, /My pick: Hotel Riu Cancún/);
  assert.match(t, /Cost: At least \$3,276 for both of you\./);
  const fsStart = page.indexOf('id="first-screen"');
  assert.ok(page.indexOf('class="my-pick"') > fsStart && page.indexOf('class="my-pick"') < page.indexOf('class="simple-options"'), 'the pick comes before the option cards');
  const firstCard = page.match(/<article class="simple-option[\s\S]*?<h3>([^<]+)<\/h3>/);
  assert.equal(firstCard[1], 'Hotel Riu Cancún');
});

test('My pick: the trip chat answers "Which one do you recommend?" with the same pick, with no AI call', async () => {
  const req = client();
  const r = await req('POST', '/plan', { request: BEACH });
  const id = r.location.split('/').pop().split('?')[0];
  const sent = await req('POST', `/advisor/trips/${id}/messages`, { message: 'Which one do you recommend?' });
  assert.equal(sent.status, 303);
  const trip = store.read((d) => d.trips[id]);
  const last = trip.history[trip.history.length - 1];
  assert.equal(last.kind, 'recommend');
  assert.match(last.reply, /^My pick is Hotel Riu Cancún\. /);
  assert.match(last.reply, /\$3,276 for both of you/);
  assert.ok(!/could not answer/.test(last.reply));
  assert.ok(words(last.reply) <= 50, last.reply);
  // Other messages still go to the frozen conversation engine unchanged.
  await req('POST', `/advisor/trips/${id}/messages`, { message: 'Our budget is now $3,000' });
  const after = store.read((d) => d.trips[id]);
  assert.equal(after.history[after.history.length - 1].kind, 'budget');
  // The chat suggests the question.
  const page = (await req('GET', `/advisor/trips/${id}`)).html;
  assert.match(page, /data-ask="Which one do you recommend\?"/);
});

test('My pick: recommend questions are recognised, other questions and messages with numbers are not', () => {
  for (const q of ['Which one do you recommend?', 'What do you suggest?', 'Which should we choose?', "What's your pick?", 'Which is best?', 'Should we book it?']) assert.ok(coach.isRecommendQuestion(q), q);
  for (const q of ['Our budget is now $3,000', 'Can we go in February instead?', 'Is it safe?', 'Find a cheaper option', 'Which one do you recommend? Call me at 612 555 0100']) assert.ok(!coach.isRecommendQuestion(q), q);
});

test('My pick: the cruise page picks the first sailing it shows, with stops, cost and the cabin question as the next step', async () => {
  const { html } = await client()('GET', `/?tab=cruise&q=${encodeURIComponent(CRUISE)}`);
  const t = assertPick(html, /My pick: Carnival Venezia, Mar 14 from Port Canaveral/);
  assert.match(t, /The lowest cost of the \d+ cruises that match\./);
  assert.match(t, /plus taxes and port fees/);
  assert.match(t, /Next step: Choose a cabin type below/);
  const first = html.match(/data-sailing="([^"]+)"/)[1];
  assert.equal(pickOf(html).match(/data-my-pick="([^"]+)"/)[1], first);
  const chosen = await client()('GET', `/?tab=cruise&q=${encodeURIComponent(CRUISE)}&cabin=balcony`);
  assert.match(text(pickOf(chosen.html)), /Next step: Check the live fare on the .+ site, then book there\./);
});

test('My pick: the cruise page has no pick when no sailing matches', async () => {
  const { html } = await client()('GET', `/?tab=cruise&q=${encodeURIComponent(CRUISE.replace('March', 'June'))}`);
  assert.equal(pickOf(html), null);
});

test('My pick: the Colorado page picks the first town and asks ski or scenery as the next step', async () => {
  const { html } = await client()('GET', `/?tab=colorado&q=${encodeURIComponent(COLORADO)}`);
  const t = assertPick(html, /My pick: Estes Park/);
  assert.match(t, /About 1 hour 30 minutes from Denver airport/);
  assert.match(t, /Cost: About \$1,266 to \$1,524 for both of you, plus the rental car\./);
  assert.match(t, /Next step: Tell me below if you want to ski or enjoy the scenery/);
  const first = html.match(/data-town="([^"]+)"/)[1];
  assert.equal(pickOf(html).match(/data-my-pick="([^"]+)"/)[1], first);
  const ski = await client()('GET', `/?tab=colorado&q=${encodeURIComponent(COLORADO)}&style=ski`);
  assert.equal(pickOf(ski.html).match(/data-my-pick="([^"]+)"/)[1], ski.html.match(/data-town="([^"]+)"/)[1]);
});

test('My pick: the North Shore camping page picks the first campground and says when booking opens', async () => {
  const { html } = await client()('GET', `/?tab=camping&q=${encodeURIComponent(CAMPING)}`);
  const t = assertPick(html, /My pick: Gooseberry Falls State Park/);
  assert.match(t, /Why: Open in July, about 3 hours' drive from home and you can book it online\. Sites are/);
  assert.match(t, /Sites are \$25 a night\./);
  assert.match(t, /Next step: Booking opens Wed, Mar 3, 2027 at 8 a\.m\. Central for a Jul 1 arrival\./);
});
