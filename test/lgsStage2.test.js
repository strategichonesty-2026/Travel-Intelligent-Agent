/**
 * Let's Go Somewhere UI, Stages 2 to 5 (REQ-21, owner prompt section 9 and the requirements audit):
 * Discover conversation, My Trips, My Tasks, Travel Companion, the "Need a hand?" helper and the
 * Planning Desk with real data only. HTTP checks plus a real browser (Chromium).
 * All data is TEST DATA in temporary folders; providers are MOCKED (no network).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-s2-'));
process.env.ADMIN_PASSWORD = 'test-only-admin-password';
process.env.ADMIN_EMAILS = 'owner@example.test';
process.env.PAGE_PHOTOS = 'off';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.TRAVELPAYOUTS_TOKEN;
delete process.env.VIATOR_API_KEY;
delete process.env.LITEAPI_KEY;

const store = require('../src/advisor/store');
const help = require('../src/experience/helpKnowledge');
const { createApp } = require('../src/app');
const { BENCHMARK_REQUEST, TODAY, fakeFetch } = require('./fixtures/advisorFixtures');
const { recordActual, recordCase, blocked } = require('./helpers/testCenter');

const ADMIN = { username: 'admin', password: 'test-only-admin-password' };
const adminAuth = { Authorization: `Basic ${Buffer.from(`${ADMIN.username}:${ADMIN.password}`).toString('base64')}` };
const JANUARY = 'I am evaluating a trip to warm place on Jan 2nd and 3rd week, what shall I do cruise or trip to mexico. if cruise what are the best rated cruise like norwegen or carnival, how about mexico trip cancun or more? my budget is around $1500 for two person, I am in Minnesota';
const OWNER_LINK = /planning-desk|test-center|\/advisor\/admin|\/api\/test-center/;

let server;
let base;
let browser = null;
let launchError = null;

function client() {
  const jar = {};
  return {
    jar,
    async req(method, url, { form, headers = {}, json } = {}) {
      const h = { ...headers, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) { body = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
      if (json) { body = JSON.stringify(json); h['Content-Type'] = 'application/json'; }
      if (method !== 'GET' && !('Origin' in h)) h.Origin = base;
      const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar[pair.slice(0, i)] = pair.slice(i + 1);
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    },
  };
}

async function newTrip(c, request = BENCHMARK_REQUEST) {
  const r = await c.req('POST', '/advisor/plan', { form: { request } });
  assert.equal(r.status, 303, `plan answers 303 (got ${r.status})`);
  const url = r.location.split('?')[0];
  return { url, id: url.split('/').pop() };
}

const savedTrip = (id) => store.read((d) => JSON.parse(JSON.stringify(d.trips[id])));

async function saveScreenshot(page, name) {
  const dir = process.env.TEST_CENTER_EVIDENCE_DIR;
  if (!dir) return;
  // Evidence only (CI). Chromium sometimes answers "Unable to capture screenshot"; try once more,
  // then go on without the picture rather than fail a test whose checks all passed.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
      return;
    } catch (err) {
      if (attempt === 2) console.warn(`[evidence] screenshot ${name} skipped: ${err.message.split('\n')[0]}`);
    }
  }
}

before(async () => {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-s2-tc-')) } });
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

/* ---------------- Discover, conversation and My Trips ---------------- */

test('[REQ-21][TC-REQ21-002] Discover starts a trip from plain English and asks at most one question', async (t) => {
  recordCase(t, { input: `Discover form, request: "${JANUARY}"`, expected: 'The homepage has the "Plan My Trip" form; the request starts a trip; the trip page shows exactly one next step with one question and the profile chips', mode: 'MOCKED' });
  const c = client();
  const home = await c.req('GET', '/');
  const { url, id } = await newTrip(c, JANUARY);
  const page = (await c.req('GET', url)).text;
  const nextSteps = (page.match(/class="next-step/g) || []).length;
  const questionBlock = (page.match(/<section class="next-step lgs-ask"[\s\S]*?<\/section>/) || [''])[0];
  const got = {
    homeHasComposer: /class="ask lgs-composer"/.test(home.text) && /Plan My Trip/.test(home.text),
    starterCards: (home.text.match(/<article class="lgs-card">/g) || []).length,
    sampleLink: /<div class="lgs-start-col"><button type="submit" class="lgs-start">Plan My Trip[\s\S]*?<a class="lgs-sample-link" href="#more-examples">[\s\S]*?Sample of questions/.test(home.text)
      && /id="more-examples"[\s\S]*?Click any box\./.test(home.text),
    tripId: Boolean(id),
    nextSteps,
    askBubble: /lgs-bubble/.test(questionBlock),
    questionMarks: (questionBlock.replace(/<[^>]+>/g, ' ').match(/\?/g) || []).length,
    profileChips: /class="lgs-chips-row"/.test(page),
    budgetChip: /<b>Budget<\/b>/.test(page),
  };
  recordActual(t, got);
  assert.ok(got.homeHasComposer, 'Discover has the request form');
  assert.equal(got.starterCards, 3, 'three starter ideas');
  assert.ok(got.sampleLink, '"Sample of questions" link next to Plan My Trip jumps to More examples');
  assert.equal(got.nextSteps, 1, 'exactly one next step');
  assert.ok(got.askBubble, 'the question is shown as the assistant asking');
  assert.equal(got.questionMarks, 1, 'one question only');
  assert.ok(got.profileChips && got.budgetChip, 'profile chips with the budget');
});

test('[REQ-21][TC-REQ21-003] answers are kept: an answered question is not asked again', async (t) => {
  recordCase(t, { input: 'The January request, then the answer "$1,500 is my maximum"', expected: 'The same trip is updated; the budget question is gone; origin MSP, 2 adults and the budget stay in the profile chips', mode: 'MOCKED' });
  const c = client();
  const { url, id } = await newTrip(c, JANUARY);
  const before1 = (await c.req('GET', url)).text;
  const asked = /Is \$1,500 your maximum total budget/.test(before1);
  const ans = await c.req('POST', `${url}/messages?tab=overview&from=question`, { form: { message: '$1,500 is my maximum' } });
  const after1 = (await c.req('GET', url)).text;
  const trip = savedTrip(id);
  const got = {
    askedFirst: asked,
    answerStatus: ans.status,
    askedAgain: /Is \$1,500 your maximum total budget/.test(after1),
    flex: trip.profile.budget.flex,
    origin: trip.profile.origin.airport,
    adults: trip.profile.travelers.adults,
    chips: (after1.match(/<span class="lgs-pchip">[\s\S]*?<\/span>/g) || []).map((s) => s.replace(/<[^>]+>/g, '').trim()),
    messages: (trip.history || []).length,
  };
  recordActual(t, got);
  assert.ok(got.askedFirst, 'the budget question is asked first');
  assert.equal(got.answerStatus, 303);
  assert.equal(got.askedAgain, false, 'not asked again');
  assert.equal(got.flex, 'firm');
  assert.equal(got.origin, 'MSP');
  assert.equal(got.adults, 2);
  assert.ok(got.chips.some((x) => /Budget.*Up to \$1,500/.test(x)), 'budget chip shows the firm maximum');
  assert.ok(got.messages >= 1, 'the conversation is stored on the trip');
});

test('[REQ-21][TC-REQ21-004] a saved trip appears in My Trips and reopens with its conversation', async (t) => {
  recordCase(t, { input: 'Customer account: plan the benchmark trip, ask a follow-up, save it, then open My Trips and the trip again', expected: 'My Trips lists the trip card (saved, with total and task progress); reopening shows the same request and the follow-up message', mode: 'MOCKED' });
  const c = client();
  await c.req('POST', '/advisor/signup', { form: { email: 'saver@example.test', password: 'saver-password-123' } });
  const { url, id } = await newTrip(c);
  await c.req('POST', `${url}/messages`, { form: { message: 'What if we go the third week of January?' } });
  const save = await c.req('POST', `${url}/save`);
  const trips = (await c.req('GET', '/advisor/trips')).text;
  const card = (trips.match(new RegExp(`<article[^>]*data-trip-card[^>]*>[\\s\\S]*?${id}[\\s\\S]*?</article>`)) || [''])[0];
  const reopened = (await c.req('GET', url)).text;
  const other = client();
  const stranger = await other.req('GET', url);
  const got = {
    saveStatus: save.status,
    saved: savedTrip(id).saved,
    cardFound: Boolean(card),
    cardHasResume: /Resume planning/.test(card),
    cardHasChange: /Change dates or budget/.test(card),
    cardHasProgress: /tasks done|of \d+ tasks/.test(card),
    reopenedHasFollowUp: /third week of January/.test(reopened),
    strangerStatus: stranger.status,
  };
  recordActual(t, got);
  assert.equal(got.saved, true);
  assert.ok(got.cardFound, 'trip card in My Trips');
  assert.ok(got.cardHasResume && got.cardHasChange, 'resume and change buttons');
  assert.ok(got.reopenedHasFollowUp, 'conversation restored');
  assert.notEqual(got.strangerStatus, 200, 'another visitor cannot open the trip');
});

/* ---------------- My Tasks ---------------- */

test('[REQ-21][TC-REQ21-005] My Tasks: view, tick, add and remove tasks; saved after reload; owner only', async (t) => {
  recordCase(t, { input: 'Guest plans the benchmark trip; ticks "cancellation"; adds "Renew passport"; reloads; removes it. A second visitor tries the same actions', expected: 'Tasks are listed for the trip; changes are saved on the trip and survive a reload; the second visitor and other websites are refused and nothing changes; typed HTML is shown as text', mode: 'MOCKED' });
  const c = client();
  const empty = (await client().req('GET', '/my-tasks')).text;
  const { id } = await newTrip(c);
  const page1 = (await c.req('GET', '/my-tasks')).text;
  const tick = await c.req('POST', `/my-tasks/${id}/cancellation`, { form: { done: '1' } });
  const add = await c.req('POST', `/my-tasks/${id}/add`, { form: { title: 'Renew passport' } });
  const page2 = (await c.req('GET', '/my-tasks')).text;
  const custom = savedTrip(id).customTasks || [];
  const intruder = client();
  const iTick = await intruder.req('POST', `/my-tasks/${id}/insurance`, { form: { done: '1' } });
  const iAdd = await intruder.req('POST', `/my-tasks/${id}/add`, { form: { title: 'Hacked' } });
  const iRemove = await intruder.req('POST', `/my-tasks/${id}/${custom[0]?.id}/remove`);
  const crossSite = await c.req('POST', `/my-tasks/${id}/insurance`, { form: { done: '1' }, headers: { Origin: 'https://evil.example' } });
  const autoTick = await c.req('POST', `/my-tasks/${id}/choose`, { form: { done: '1' } });
  const remove = await c.req('POST', `/my-tasks/${id}/${custom[0]?.id}/remove`);
  // Text a customer types is shown as text, never run as code.
  await c.req('POST', `/my-tasks/${id}/add`, { form: { title: '<script>alert(1)</script><img src=x onerror=alert(2)>' } });
  const xssPage = (await c.req('GET', '/my-tasks')).text;
  const xss = { raw: /<script>alert\(1\)|<img src=x/.test(xssPage), escaped: xssPage.includes('&lt;script&gt;alert(1)&lt;/script&gt;') };
  const xssId = (savedTrip(id).customTasks || [])[0]?.id;
  await c.req('POST', `/my-tasks/${id}/${xssId}/remove`);
  const final = savedTrip(id);
  const got = {
    emptyState: /No tasks yet/.test(empty),
    tasksListed: (page1.match(/data-task="/g) || []).length,
    progressBefore: (page1.match(/(\d+) of (\d+) tasks done/) || [])[0],
    tickRedirect: tick.location,
    addRedirect: add.location,
    afterReload: { cancellationDone: /data-task="cancellation"/.test(page2) && /<li class="lgs-task done"[^>]*data-task="cancellation"/.test(page2), customShown: /Renew passport/.test(page2), progress: (page2.match(/(\d+) of (\d+) tasks done/) || [])[0] },
    intruder: { tick: iTick.location, add: iAdd.location, remove: iRemove.location },
    crossSiteStatus: crossSite.status,
    autoTaskTick: autoTick.location,
    removeRedirect: remove.location,
    xss,
    final: { taskState: final.taskState, customTasks: (final.customTasks || []).map((x) => x.title) },
  };
  recordActual(t, got);
  assert.ok(got.emptyState, 'honest empty state for a new visitor');
  assert.ok(got.tasksListed >= 6, 'tasks listed for the trip');
  assert.match(got.tickRedirect, /saved=1/);
  assert.match(got.addRedirect, /saved=added/);
  assert.ok(got.afterReload.cancellationDone, 'tick survives reload');
  assert.ok(got.afterReload.customShown, 'own task shown');
  for (const loc of Object.values(got.intruder)) assert.match(loc, /saved=0/, 'intruder refused');
  assert.equal(got.crossSiteStatus, 403, 'cross-site form refused');
  assert.match(got.autoTaskTick, /saved=0/, 'automatic tasks cannot be ticked by hand');
  assert.match(got.removeRedirect, /saved=removed/);
  assert.equal(xss.raw, false, 'typed HTML is not run');
  assert.ok(xss.escaped, 'typed HTML is shown as text');
  assert.equal(final.taskState.cancellation.done, true);
  assert.equal(final.taskState.insurance, undefined, 'intruder and cross-site changed nothing');
  assert.deepEqual(got.final.customTasks, [], 'own task removed; intruder task never added');
});

/* ---------------- Travel Companion ---------------- */

test('[REQ-21][TC-REQ21-006] Travel Companion shows the trip details, or an honest empty state', async (t) => {
  recordCase(t, { input: 'New visitor opens /companion; then a guest plans the benchmark trip, chooses an option and opens /companion', expected: 'Empty state first; then itinerary, booking information ("not booked"), documents, notes, destination information, useful links and packing ideas, with only https external links', mode: 'MOCKED' });
  const empty = (await client().req('GET', '/companion')).text;
  const c = client();
  const { url, id } = await newTrip(c);
  const optionId = savedTrip(id).report.options[0].id;
  await c.req('POST', `${url}/choice`, { form: { optionId, choice: 'choose' } });
  const page = (await c.req('GET', `/companion?trip=${id}`)).text;
  const headings = (page.match(/<div class="lgs-ccard-h">[\s\S]*?<h2>([^<]+)<\/h2>/g) || []).map((h) => h.replace(/[\s\S]*<h2>/, '').replace('</h2>', ''));
  const external = [...page.matchAll(/href="(https?:[^"]+)"/g)].map((m) => m[1]);
  const got = {
    empty: /Nothing to show yet/.test(empty),
    chosenShown: /Your choice/.test(page),
    headings,
    notBooked: /No confirmed bookings yet/.test(page),
    externalLinks: external.length,
    allHttps: external.every((u) => u.startsWith('https://')),
    objectLeak: /\[object Object\]|undefined|NaN/.test(page.replace(/<script[\s\S]*?<\/script>/g, '')),
  };
  recordActual(t, got);
  assert.ok(got.empty, 'empty state');
  assert.ok(got.chosenShown, 'the chosen option is shown');
  for (const h of ['Itinerary', 'Booking information', 'Travel documents', 'Important notes', 'Destination information', 'Useful links', 'Packing ideas']) assert.ok(headings.includes(h), `section ${h}`);
  assert.ok(got.notBooked, 'never claims a booking');
  assert.ok(got.allHttps, 'external links are https only');
  assert.equal(got.objectLeak, false, 'no broken values');
});

/* ---------------- Helper ("Need a hand?") ---------------- */

const HELP_QUESTIONS = [
  ['Where is my saved trip?', 'saved-trips', '/advisor/trips'],
  ['What does estimated price mean?', 'estimated', null],
  ['What does ADVERTISED mean?', 'advertised', null],
  ['How do I change my dates?', 'budget', '/advisor/trips'],
  ['How do I add a task?', 'tasks', '/my-tasks'],
  ['What is Travel Companion?', 'companion', '/companion'],
  ['Can I compare trips?', 'compare', '/advisor/trips'],
  ['Do you take payments?', 'book', null],
  ['Is the match score a customer rating?', 'score', null],
  ['Is my data private?', 'privacy', '/privacy'],
  ['How do I delete my account?', 'privacy', '/privacy'],
  ['Do you earn a commission?', 'commission', null],
  ['Is it free to use?', 'plans', null],
  ['I don\'t know what to do next', 'next', '/advisor/trips'],
  ['Do I need a passport?', 'documents', '/companion'],
];

test('[REQ-21][TC-REQ21-008] helper answers common website questions from the site help text', async (t) => {
  recordCase(t, { input: `${HELP_QUESTIONS.length} questions sent to POST /api/help/ask, plus "asdf qwerty" and an empty question`, expected: 'Each question gets the right help topic and a short answer from the site text (source "help-text", no AI); nonsense gets the honest fallback with a link to all help topics', mode: 'NONE' });
  const c = client();
  const got = [];
  for (const [q, topic, link] of HELP_QUESTIONS) {
    const r = await c.req('POST', '/api/help/ask', { json: { question: q, path: '/my-tasks' } });
    const body = JSON.parse(r.text);
    got.push({ q, status: r.status, topic: body.topicId, expected: topic, words: body.answer.split(' ').length, links: body.links.map((l) => l.href), wantLink: link, source: body.source });
  }
  const nonsense = JSON.parse((await c.req('POST', '/api/help/ask', { json: { question: 'asdf qwerty' } })).text);
  const blank = JSON.parse((await c.req('POST', '/api/help/ask', { json: { question: '' } })).text);
  const noJs = await c.req('GET', `/help?q=${encodeURIComponent('Where is my saved trip?')}`);
  // Page-aware: the same question gets a tip for the page the customer is on.
  const tips = {};
  for (const where of ['/', '/advisor/trips', '/my-tasks', '/companion']) tips[where] = JSON.parse((await c.req('POST', '/api/help/ask', { json: { question: 'what do I do here', path: where } })).text).pageTip;
  recordActual(t, { answers: got.map((g) => `${g.q} -> ${g.topic} (${g.words} words) ${g.links.join(' ')}`), nonsense: { matched: nonsense.matched, links: nonsense.links.map((l) => l.href) }, blank: blank.answer, noJsStatus: noJs.status, tips });
  assert.match(tips['/'], /Discover/);
  assert.match(tips['/advisor/trips'], /My Trips/);
  assert.match(tips['/my-tasks'], /My Tasks/);
  assert.match(tips['/companion'], /Travel Companion/);
  for (const g of got) {
    assert.equal(g.status, 200, g.q);
    assert.equal(g.topic, g.expected, g.q);
    assert.equal(g.source, 'help-text', 'no AI service');
    assert.ok(g.words <= 80, `${g.q}: short answer`);
    if (g.wantLink) assert.ok(g.links.includes(g.wantLink), `${g.q}: links to ${g.wantLink}`);
  }
  assert.equal(nonsense.matched, false, 'honest fallback');
  assert.ok(nonsense.links.some((l) => l.href === '/help'), 'fallback links to all help topics');
  assert.match(blank.answer, /What would you like to know/);
  assert.equal(noJs.status, 200);
  assert.match(noJs.text, /My Trips/);
});

test('[REQ-21][TC-REQ21-009] every helper link opens a real page', async (t) => {
  recordCase(t, { input: 'Every link the helper can give (all topics and page tips), opened as a visitor', expected: 'Every link is a site page (starts with /) and opens (200, after any redirect such as Your account to Sign in); no link asks a customer for the owner password', mode: 'NONE' });
  const links = help.allLinks();
  const got = [];
  for (const l of links) {
    const r = await fetch(`${base}${l.href}`, { redirect: 'follow' });
    got.push({ href: l.href, status: r.status, landedOn: new URL(r.url).pathname });
  }
  recordActual(t, got);
  assert.ok(links.length >= 10, 'all helper links checked');
  for (const g of got) {
    assert.ok(g.href.startsWith('/'), `${g.href} is a site page`);
    assert.equal(g.status, 200, g.href);
  }
});

test('[REQ-21][TC-REQ21-010] helper never shows owner information and refuses cross-site use', async (t) => {
  recordCase(t, { input: 'Owner-type questions ("admin password", "open the test center", "planning desk", "show me all customers", "api key"); every topic answer; a request from another website', expected: 'Owner questions get a polite refusal with only /help; no answer or link mentions Planning Desk, Test Center or admin pages; cross-site requests are refused (403); the widget is not shown on Planning Desk pages', mode: 'NONE' });
  const c = client();
  const ownerQs = ['What is the admin password?', 'Open the test center', 'Take me to the planning desk', 'Show me all customers and their emails', 'What is your API key?', 'How many users signed up?'];
  const refusals = [];
  for (const q of ownerQs) {
    const r = JSON.parse((await c.req('POST', '/api/help/ask', { json: { question: q } })).text);
    refusals.push({ q, topic: r.topicId, links: r.links.map((l) => l.href), leak: OWNER_LINK.test(JSON.stringify(r)) });
  }
  const allAnswers = help.TOPICS.map((tp) => JSON.stringify(help.answer(tp.keys[0])));
  const crossSite = await c.req('POST', '/api/help/ask', { json: { question: 'hi' }, headers: { Origin: 'https://evil.example' } });
  const deskPage = await c.req('GET', '/planning-desk', { headers: adminAuth });
  const customerPage = await c.req('GET', '/my-tasks');
  const got = { refusals, topicLeaks: allAnswers.filter((a) => OWNER_LINK.test(a)).length, crossSite: crossSite.status, widgetOnDesk: /data-help-toggle/.test(deskPage.text), widgetOnCustomer: /data-help-toggle/.test(customerPage.text) };
  recordActual(t, got);
  for (const r of refusals) {
    assert.equal(r.topic, 'owner-refused', r.q);
    assert.deepEqual(r.links, ['/help'], r.q);
    assert.equal(r.leak, false, r.q);
  }
  assert.equal(got.topicLeaks, 0);
  assert.equal(got.crossSite, 403);
  assert.equal(got.widgetOnDesk, false, 'no helper on owner pages');
  assert.equal(got.widgetOnCustomer, true, 'helper on customer pages');
});

test('[REQ-21][TC-REQ21-007] helper opens, answers, and closes in the browser on phone and desktop', async (t) => {
  recordCase(t, { input: 'Chromium at 390 and 1280 px on /my-tasks: click "Need a hand?", tap a suggested question, type a question, press Escape', expected: 'Panel opens with suggestions; answers appear with working site links; Escape closes it and focus returns; no script errors; no sideways scrolling', mode: 'NONE' });
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const got = [];
  let errors = 0;
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 860 } });
    const page = await context.newPage();
    page.on('pageerror', () => { errors += 1; });
    try {
      await page.goto(`${base}/my-tasks`);
      const hiddenAtStart = await page.isHidden('#help-panel');
      await page.click('[data-help-toggle]');
      const openAfterClick = await page.isVisible('#help-panel');
      const suggestions = await page.locator('[data-help-q]').count();
      const bots0 = await page.locator('.help-msg.bot').count();
      await page.locator('[data-help-q]').first().click();
      await page.waitForFunction((n) => document.querySelectorAll('.help-msg.bot').length > n, bots0, { timeout: 5000 });
      await page.fill('#help-input', 'Where is my saved trip?');
      await page.press('#help-input', 'Enter');
      await page.waitForFunction((n) => document.querySelectorAll('.help-msg.bot').length > n + 1, bots0, { timeout: 5000 });
      const lastAnswer = await page.locator('.help-msg.bot').last().innerText();
      const links = await page.locator('.help-msg.bot a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      await saveScreenshot(page, `TC-REQ21-007__helper-open-${width}px`);
      await page.keyboard.press('Escape');
      const closed = await page.isHidden('#help-panel');
      got.push({ width, hiddenAtStart, openAfterClick, suggestions, lastAnswer: lastAnswer.slice(0, 100), links, scrollWidth, closed });
    } finally {
      await context.close();
    }
  }
  recordActual(t, { got, scriptErrors: errors });
  for (const g of got) {
    assert.ok(g.hiddenAtStart && g.openAfterClick && g.closed, `${g.width}px open and close`);
    assert.ok(g.suggestions >= 3, 'suggested questions');
    assert.match(g.lastAnswer, /My Trips/);
    assert.ok(g.links.every((h) => h.startsWith('/')), 'only site links');
    assert.ok(g.scrollWidth <= g.width, 'no sideways scrolling');
  }
  assert.equal(errors, 0);
});

/* ---------------- Engine unchanged ---------------- */

test('[REQ-21][TC-REQ21-013] the frozen travel engine is unchanged and still plans the benchmark trip', async (t) => {
  recordCase(t, { input: 'sha256 of every engine file (src/advisor, src/intelligence, src/domain, src/adapters) compared with the frozen baseline 4fcee34; then the benchmark request through the new Discover page', expected: 'No engine file differs from the baseline (src/advisor/dataRights.js, the privacy export, is listed separately); the benchmark trip gets options with totals and price labels', mode: 'MOCKED' });
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'engineFreeze.json'), 'utf8'));
  const root = path.join(__dirname, '..');
  const changed = [];
  const missing = [];
  for (const [file, hash] of Object.entries(manifest.files)) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) { missing.push(file); continue; }
    if (crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex') !== hash) changed.push(file);
  }
  const c = client();
  const { id } = await newTrip(c);
  const trip = savedTrip(id);
  const options = trip.report.options || [];
  const labels = [...new Set(JSON.stringify(trip.report).match(/\b(VERIFIED_LIVE|ADVERTISED|ESTIMATED|UNVERIFIED|UNAVAILABLE)\b/g) || [])];
  recordActual(t, { baseline: manifest.baseline, filesChecked: Object.keys(manifest.files).length, changed, missing, options: options.length, labels });
  assert.deepEqual(changed, [], 'engine files unchanged');
  assert.deepEqual(missing, [], 'no engine file removed');
  assert.ok(options.length >= 2, 'benchmark still gets options');
  assert.ok(labels.length >= 1, 'price labels kept');
});

/* ---------------- Planning Desk: real data only ---------------- */

test('[REQ-21][TC-REQ21-016] Planning Desk shows only real data: counts, evidence, providers and backlog', async (t) => {
  recordCase(t, { input: 'A customer trip and a feedback message are stored; the owner opens the five Planning Desk pages', expected: 'Counts match the store; evidence lists the catalog options with dates and sources; providers list the registry with no keys; the backlog only has items with a named source (test, release gate, known limitation or feedback) and says it has no AI suggestions; no sample data', mode: 'MOCKED' });
  const c = client();
  await newTrip(c);
  const counts = store.read((d) => ({ trips: Object.keys(d.trips).length, users: Object.keys(d.users).length }));
  const pages = {};
  for (const s of ['', '/insights', '/evidence', '/providers', '/backlog']) pages[s || '/'] = (await c.req('GET', `/planning-desk${s}`, { headers: adminAuth })).text;
  const catalog = require('../src/data/advisorCatalog');
  const registry = require('../src/adapters/registry');
  const backlogSources = [...pages['/backlog'].matchAll(/<span class="lgs-tag gray">([^<]+)<\/span><\/div><p><b>/g)].map((m) => m[1]);
  const got = {
    overviewTrips: (pages['/'].match(/Trips in the system<\/span><b>(\d+)<\/b>/) || [])[1],
    storeTrips: counts.trips,
    evidenceOptions: (pages['/evidence'].match(/<details class="lgs-evi">/g) || []).length,
    catalogOptions: catalog.OPTIONS.length,
    providersListed: registry.PROVIDERS.filter((p) => pages['/providers'].includes(p.name.replace(/&/g, '&amp;'))).length,
    registry: registry.PROVIDERS.length,
    keyNamesShown: /DUFFEL_ACCESS_TOKEN|LITEAPI_KEY|GOOGLE_PLACES_API_KEY/.test(pages['/providers']),
    backlogSources: [...new Set(backlogSources)],
    backlogItems: backlogSources.length,
    noAiNote: /no AI suggestions/.test(pages['/backlog']),
    sampleWords: Object.values(pages).some((p) => /lorem|sample data:|placeholder|being built/i.test(p)),
  };
  recordActual(t, got);
  assert.equal(Number(got.overviewTrips), got.storeTrips);
  assert.equal(got.evidenceOptions, got.catalogOptions);
  assert.equal(got.providersListed, got.registry);
  assert.equal(got.keyNamesShown, false, 'no key names or keys');
  assert.ok(got.backlogItems >= 1);
  for (const s of got.backlogSources) assert.ok(['Test result', 'Release gate', 'Known limitation', 'Customer feedback'].includes(s), s);
  assert.ok(got.noAiNote);
  assert.equal(got.sampleWords, false, 'no placeholders or sample data');
});

test('[REQ-21][TC-REQ21-017] Customer Insights is anonymous: counts only, owner test trips left out', async (t) => {
  recordCase(t, { input: 'A customer account plans a trip with a unique phrase; the owner account plans one too; the owner opens Customer Insights', expected: 'Insights shows counts only: no request text, email, name or trip id; the owner\'s own trip is not counted as a customer trip', mode: 'MOCKED' });
  const before1 = require('../src/experience/planningDesk').insights().totals.trips;
  const cust = client();
  await cust.req('POST', '/advisor/signup', { form: { email: 'private-person@example.test', password: 'private-password-123', name: 'Zelda Private' } });
  const unique = `${BENCHMARK_REQUEST} We love the purple-flamingo-7731 beach.`;
  const { id: custTrip } = await newTrip(cust, unique);
  const owner = client();
  await owner.req('POST', '/advisor/signup', { form: { email: 'owner@example.test', password: 'owner-password-1234' } });
  const { id: ownerTrip } = await newTrip(owner);
  const page = (await owner.req('GET', '/planning-desk/insights')).text;
  const after1 = require('../src/experience/planningDesk').insights();
  const got = {
    customerTripsBefore: before1,
    customerTripsAfter: after1.totals.trips,
    leftOut: after1.leftOut,
    // The owner's own email may appear in the header (signed in as); the customer's details may not.
    leaks: ['purple-flamingo-7731', 'private-person@example.test', 'Zelda Private', custTrip, ownerTrip].filter((s) => page.includes(s)),
  };
  recordActual(t, got);
  assert.equal(got.customerTripsAfter, got.customerTripsBefore + 1, 'customer trip counted, owner trip not');
  assert.ok(got.leftOut >= 1, 'owner trip left out');
  assert.deepEqual(got.leaks, [], 'nothing personal on the page');
});

test('[REQ-21][TC-REQ21-018] customer pages work on a phone and survive refresh, back and direct links (browser)', async (t) => {
  recordCase(t, { input: 'Chromium at 390 px as a guest: plan from Discover, open My Trips, My Tasks (tick a task), Companion; reload; go back; open each address directly', expected: 'Each page loads (200) with no sideways scrolling and no script errors; the ticked task is still ticked after reload and back; no broken images', mode: 'MOCKED' });
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 860 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  let errors = 0;
  page.on('pageerror', () => { errors += 1; });
  const got = [];
  try {
    await page.goto(`${base}/`);
    await page.fill('form.lgs-composer textarea, form.lgs-composer input[name="request"]', BENCHMARK_REQUEST);
    await Promise.all([page.waitForNavigation(), page.click('form.lgs-composer .lgs-start')]);
    got.push({ step: 'plan', url: new URL(page.url()).pathname });
    for (const u of ['/advisor/trips', '/my-tasks', '/companion']) {
      const res = await page.goto(`${base}${u}`);
      // A photo that has just failed is marked failed a moment before its error event runs (and
      // site.js swaps in the placeholder). Let pending events run first, as a person would see it.
      await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, broken: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && !i.closest('[hidden]')).length }));
      got.push({ step: u, status: res.status(), ...m });
      await saveScreenshot(page, `TC-REQ21-018__${u.split('/').pop() || 'trips'}-390px`);
    }
    await page.goto(`${base}/my-tasks`);
    await Promise.all([page.waitForNavigation(), page.locator('li[data-task="cancellation"] button.lgs-check').click()]);
    await page.reload();
    const afterReload = await page.locator('li.lgs-task.done[data-task="cancellation"]').count();
    await page.goto(`${base}/companion`);
    await page.goBack();
    const afterBack = await page.locator('li.lgs-task.done[data-task="cancellation"]').count();
    got.push({ step: 'tick, reload and back', afterReload, afterBack });
  } finally {
    await context.close();
  }
  recordActual(t, { got, scriptErrors: errors });
  assert.match(got[0].url, /^\/advisor\/trips\/[A-Za-z0-9_-]+$/, 'trip started from Discover');
  for (const g of got.filter((x) => x.status)) {
    assert.equal(g.status, 200, g.step);
    assert.ok(g.sw <= 390, `${g.step} scrolls sideways (${g.sw})`);
    assert.equal(g.broken, 0, `${g.step} broken images`);
  }
  const last = got[got.length - 1];
  assert.equal(last.afterReload, 1, 'tick kept after reload');
  assert.equal(last.afterBack, 1, 'tick kept after back');
  assert.equal(errors, 0);
});
