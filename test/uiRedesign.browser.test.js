/**
 * UI redesign (2026-12) checks in a real browser (Playwright's Chromium) plus the matching HTTP
 * checks: controls and addresses kept, layouts at phone/tablet/desktop width with screenshots,
 * honest photos with attribution and fallbacks, and the menus, filters and expandable details.
 * If the browser cannot start here, each browser check is recorded as BLOCKED, never as passed.
 * All data is TEST DATA in temporary folders; image requests are answered locally (no network).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-ui-browser-'));
process.env.ADMIN_PASSWORD = 'test-only-admin-password';
process.env.TEST_CENTER_INGEST_TOKEN = 'test-only-ingest-token-0123456789';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;

const store = require('../src/advisor/store');
const { createApp } = require('../src/app');
const pagePhotos = require('../src/views/pagePhotos');
const campgroundService = require('../src/services/campgroundService');
const { recordActual, blocked } = require('./helpers/testCenter');

const ADMIN = { username: 'admin', password: 'test-only-admin-password' };
const adminHeader = { Authorization: `Basic ${Buffer.from(`${ADMIN.username}:${ADMIN.password}`).toString('base64')}` };
// A 1x1 PNG served for the TEST DATA photo URL, so no real image service is contacted.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const GOOD_URL = 'https://upload.wikimedia.org/test-data/colorado-hero.png';
const BROKEN_URL = 'https://upload.wikimedia.org/test-data/broken.png';

let server;
let base;
let browser = null;
let launchError = null;

function photoRecord({ subjectType, subjectId, subjectName, url, match = 'DESTINATION', caption }) {
  const label = match === 'EXACT_SUBJECT' ? `Photo of ${subjectName}` : `Destination photo: ${caption}`;
  return {
    id: `wikimedia_commons:${subjectId}`, url, srcset: null, width: 1, height: 1, provider: 'wikimedia_commons',
    sourcePage: 'https://commons.wikimedia.org/wiki/File:TEST_DATA.jpg', attribution: 'TEST DATA photographer', license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', subjectType, subjectId, subjectName, category: 'destination', match, label,
    altText: `${caption} — ${subjectName}`, retrievedAt: new Date().toISOString(), validity: 'VALID', problems: [],
  };
}

before(async () => {
  store.resetForTests();
  const now = new Date().toISOString();
  store.update((doc) => {
    doc.images['page:colorado'] = { status: 'FOUND', checkedAt: now, images: [photoRecord({ subjectType: 'page', subjectId: 'colorado', subjectName: 'Colorado', url: GOOD_URL, caption: 'Maroon Bells, Colorado' })] };
    doc.images['dest:co-rockies'] = { status: 'FOUND', checkedAt: now, images: [photoRecord({ subjectType: 'dest', subjectId: 'co-rockies', subjectName: 'Colorado Rockies', url: BROKEN_URL, caption: 'Rocky Mountain National Park, Colorado' })] };
    // An exact-subject record must never be used as a page photo (pages show places, not a specific resort).
    doc.images['page:mexico'] = { status: 'FOUND', checkedAt: now, images: [photoRecord({ subjectType: 'page', subjectId: 'mexico', subjectName: 'TEST DATA Resort', url: GOOD_URL, match: 'EXACT_SUBJECT', caption: 'TEST DATA Resort' })] };
  });
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tia-ui-browser-tc-')) } });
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

// asOwner: send the owner sign-in with every request, so the top-right research base shows (signed-out guests no longer get that chip).
async function newPage(viewport, { asOwner = false } = {}) {
  const context = await browser.newContext({ viewport, httpCredentials: ADMIN, ...(asOwner ? { extraHTTPHeaders: adminHeader } : {}) });
  await context.route('https://upload.wikimedia.org/**', (route) => (route.request().url() === GOOD_URL
    ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    : route.abort()));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { page, context, errors };
}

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

async function getText(url, headers = {}) {
  const res = await fetch(`${base}${url}`, { headers });
  return { status: res.status, text: await res.text() };
}

const htmlEsc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const names = (html) => [...new Set([...html.matchAll(/name="([^"]+)"/g)].map((m) => m[1]))].sort();

test('[REQ-15][TC-REQ15-003] every control, field name and address of the old pages is kept', async (t) => {
  const discover = await getText('/?tab=discover&startDate=2027-01-14&preferences=beach&filter=warm');
  const discoverAll = await getText('/?tab=discover&startDate=2027-01-14');
  const camping = await getText('/?tab=camping');
  const getaways = await getText('/?tab=getaways&startDate=2027-01-14&locationQuery=Minnesota&maxDriveHours=3&stayTypes=VACATION_RENTAL');
  const profile = await getText('/?tab=profile', adminHeader);
  const cruise = await getText('/?tab=cruise');
  const favorites = campgroundService.listFavorites();
  const discoveries = campgroundService.listSimilarDiscoveries();
  const missingCampgrounds = [...favorites, ...discoveries].filter((c) => !camping.text.includes(htmlEsc(c.resolvedName))).map((c) => c.resolvedName);
  const profileFields = ['travelers', 'homeZip', 'airport', 'roomCount', 'foodBudgetPerPersonPerDay',
    'budget.preferred.min', 'budget.preferred.max', 'budget.stretch.enabled', 'budget.stretch.max', 'budget.absoluteMax',
    'travelTime.preferred', 'travelTime.stretch.enabled', 'travelTime.stretch.max', 'travelTime.absoluteMax',
    'tripLength.preferred', 'tripLength.stretch.min', 'tripLength.stretch.max', 'tripLength.max',
    'vehicle.mpg', 'vehicle.fuelPricePerGallon', 'flight.maxConnections'];
  const got = {
    discoverFormFields: names(discover.text.slice(discover.text.indexOf('class="trip-form"'))).filter((n) => ['tab', 'filter', 'startDate', 'preferences'].includes(n)),
    discoverKeepsFilterAndPrefs: discover.text.includes('name="filter" value="warm"') && /value="beach"\s+checked/.test(discover.text),
    sortLinks: ['value', 'cost', 'travelTime'].map((k) => new RegExp(`sort=${k}&(amp;)?dir=`).test(discover.text)),
    quickActions: ['Find Me the Best Deal', 'Find Camping', 'Find a Warm Getaway', 'Find a Road Trip', 'View Saved Trips'].filter((l) => discover.text.includes(l)).length,
    tableKept: discoverAll.text.includes('class="deal-table"'),
    paginationKept: /class="[^"]*\bpagination\b[^"]*"/.test(discoverAll.text) && /Showing \d+–\d+ of \d+/.test(discoverAll.text),
    campingCounts: /\d+ researched favorites &middot; \d+ similar discoveries &middot; \d+ meet your saved camping style/.test(camping.text),
    missingCampgrounds,
    getawayFields: ['startDate', 'endDate', 'locationQuery', 'maxDriveHours', 'stayTypes'].filter((n) => getaways.text.includes(`name="${n}"`)),
    getawayPrefilled: getaways.text.includes('value="Minnesota"') && /value="VACATION_RENTAL"\s+checked/.test(getaways.text),
    profileStatus: profile.status,
    profilePostsTo: (profile.text.match(/<form class="profile-form[^"]*" method="post" action="([^"]+)"/) || [])[1] || null,
    missingProfileFields: profileFields.filter((f) => !profile.text.includes(`name="${f}"`)),
    profileHasCancel: profile.text.includes('href="/?tab=profile"') && /Cancel/.test(profile.text),
    cruiseLabels: ['Advertised price', 'Live price', 'Price not confirmed'].filter((l) => cruise.text.includes(`>${l}<`)),
  };
  recordActual(t, got);
  assert.deepEqual(got.discoverFormFields, ['filter', 'preferences', 'startDate', 'tab']);
  assert.ok(got.discoverKeepsFilterAndPrefs);
  assert.deepEqual(got.sortLinks, [true, true, true]);
  assert.equal(got.quickActions, 5);
  assert.ok(got.tableKept, 'the full comparison table is still on the page');
  assert.ok(got.paginationKept);
  assert.ok(got.campingCounts);
  assert.deepEqual(got.missingCampgrounds, [], 'every researched campground still appears, qualified or not');
  assert.equal(got.getawayFields.length, 5);
  assert.ok(got.getawayPrefilled);
  assert.equal(got.profileStatus, 200);
  assert.equal(got.profilePostsTo, '/profile');
  assert.deepEqual(got.missingProfileFields, []);
  assert.ok(got.profileHasCancel);
  assert.deepEqual(got.cruiseLabels, ['Advertised price', 'Live price', 'Price not confirmed']);
});

const LAYOUT_PAGES = [
  ['home', '/'], ['discover', '/?tab=discover&startDate=2027-01-14'], ['camping', '/?tab=camping'],
  ['getaways', '/?tab=getaways&startDate=2027-01-14'], ['colorado', '/?tab=colorado'], ['niagara', '/?tab=niagara'],
  ['mexico', '/?tab=mexico'], ['socal', '/?tab=socal'], ['florida', '/?tab=florida'], ['southwest', '/?tab=southwest'],
  ['cruise', '/?tab=cruise'], ['profile', '/?tab=profile'], ['trips', '/advisor/trips'], ['signin', '/advisor/signin'],
  ['test-center', '/test-center'],
];
const SCREENSHOT_PAGES = new Set(['discover', 'camping', 'test-center']);

test('[REQ-15][TC-REQ15-004] every page fits phone, tablet and desktop widths with no sideways scrolling (browser)', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const results = [];
  for (const width of [390, 768, 1280]) {
    const { page, context, errors } = await newPage({ width, height: 900 });
    try {
      for (const [name, url] of LAYOUT_PAGES) {
        const res = await page.goto(`${base}${url}`);
        const m = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          headerVisible: Boolean(document.querySelector('header.site-header')?.getBoundingClientRect().height),
          headerHeight: Math.round(document.querySelector('header.site-header')?.getBoundingClientRect().height || 0),
          h1: document.querySelectorAll('h1').length,
        }));
        results.push({ width, name, status: res.status(), ...m });
        if (SCREENSHOT_PAGES.has(name)) await saveScreenshot(page, `TC-REQ15-004__${name}-${width}px`);
      }
      results.push({ width, scriptErrors: errors.length });
    } finally {
      await context.close();
    }
  }
  recordActual(t, results.map((r) => (r.name ? `${r.width} ${r.name}: ${r.status}, scrollWidth ${r.scrollWidth}, header ${r.headerHeight}px, h1 ${r.h1}` : `${r.width}: script errors ${r.scriptErrors}`)));
  for (const r of results) {
    if (!r.name) { assert.equal(r.scriptErrors, 0, `${r.width}px: no script errors`); continue; }
    assert.equal(r.status, 200, `${r.name} at ${r.width}`);
    assert.ok(r.scrollWidth <= r.width, `${r.name} at ${r.width}px scrolls sideways (${r.scrollWidth})`);
    assert.ok(r.headerVisible, `${r.name} at ${r.width}px shows the header`);
    assert.ok(r.headerHeight <= 160, `${r.name} at ${r.width}px: compact header`);
    assert.ok(r.h1 >= 1, `${r.name} has a page heading`);
  }
});

test('[REQ-15][TC-REQ15-005] photos are honest: labeled, credited, lazy, with a fallback; no photo pretends to be a campground or resort (browser)', async (t) => {
  const subjectsWithSpecs = [...Object.values(pagePhotos.PAGE_SUBJECTS), ...Object.values(pagePhotos.DESTINATION_SUBJECTS)].filter((s) => s.specs.length).length;
  const allPlaces = [...Object.values(pagePhotos.PAGE_SUBJECTS), ...Object.values(pagePhotos.DESTINATION_SUBJECTS)].flatMap((s) => s.specs).every((s) => s.match === 'DESTINATION' && s.source === 'commons');
  // Warm-up never throws and never blocks pages, even when the photo service is unreachable.
  // (Run with a clock 40 days ahead so the cache counts as stale; it runs after the page checks
  // because it replaces the TEST DATA photos with "not found".)
  const offlineWarmup = () => pagePhotos.warmPagePhotos({ fetchImpl: async () => { throw new Error('TEST DATA: network off'); }, pauseMs: 0, now: Date.now() + 40 * 24 * 3600 * 1000 });
  if (!browser) {
    const offline = await offlineWarmup();
    recordActual(t, { offlineWarmup: offline, subjectsWithSpecs, allPlaces });
    return blocked(t, `Chromium could not start: ${launchError}`);
  }
  const { page, context, errors } = await newPage({ width: 1280, height: 900 });
  try {
    await page.goto(`${base}/?tab=colorado`);
    await page.waitForLoadState('load');
    await page.click('#ideas > summary'); // sections start closed (2026-12)
    // Scroll the lazy card photo into view so the browser requests it; its request fails on purpose.
    await page.locator('.ui-card figure.ui-media').first().scrollIntoViewIfNeeded();
    await page.waitForSelector('.ui-card .ui-media.broken', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => window.scrollTo(0, 0));
    const colorado = await page.evaluate(() => {
      const hero = document.querySelector('.page-hero');
      const heroImg = hero.querySelector('.page-hero-media img');
      const cards = [...document.querySelectorAll('.ui-card .ui-media')];
      return {
        heroImg: heroImg ? { alt: heroImg.alt, loaded: heroImg.complete && heroImg.naturalWidth > 0 } : null,
        heroLabel: hero.querySelector('.page-hero-label')?.textContent || null,
        heroCredit: hero.querySelector('.page-hero-credit')?.textContent.replace(/\s+/g, ' ').trim() || null,
        cardImgs: cards.filter((m) => m.querySelector('img')).map((m) => ({ loading: m.querySelector('img').getAttribute('loading'), alt: m.querySelector('img').alt, broken: m.classList.contains('broken'), label: m.querySelector('.ui-media-label')?.textContent || null })),
        fallbackPanels: cards.filter((m) => m.classList.contains('is-fallback')).map((m) => m.getAttribute('aria-label')),
      };
    });
    await saveScreenshot(page, 'TC-REQ15-005__colorado-photo-and-fallback');
    await page.goto(`${base}/?tab=mexico`);
    const mexicoHeroImg = await page.locator('.page-hero img').count();
    await page.goto(`${base}/?tab=camping`);
    const campCardImgs = await page.locator('.camp-card img').count();
    const campBands = await page.locator('.camp-card').first().textContent();
    await page.goto(`${base}/?tab=cruise`);
    const cruiseImgs = await page.locator('main .ui-card img').count();
    const cruiseNoPhotoText = await page.locator('main').textContent();
    const offline = await offlineWarmup();
    await page.goto(`${base}/?tab=discover`);
    const discoverAfterOfflineWarmup = { status: 200, heroImgs: await page.locator('.page-hero img').count() };
    const got = {
      discoverAfterOfflineWarmup,
      offlineWarmup: offline, subjectsWithSpecs, allPlaces, colorado, mexicoHeroImg, campCardImgs,
      campBandSaysNoPhoto: /no verified photo/i.test(campBands), cruiseImgs, cruiseSaysNoShipPhoto: /No verified photo of this ship yet/.test(cruiseNoPhotoText), scriptErrors: errors.length,
    };
    recordActual(t, got);
    assert.equal(offline.subjects, subjectsWithSpecs);
    assert.equal(offline.found, 0);
    assert.equal(discoverAfterOfflineWarmup.heroImgs, 0, 'with no photo the page shows its color panel');
    assert.ok(allPlaces, 'every photo subject is a place, with a destination label');
    assert.ok(colorado.heroImg?.loaded, 'the cached hero photo is shown');
    assert.match(colorado.heroImg.alt, /Maroon Bells/);
    assert.equal(colorado.heroLabel, 'Destination photo: Maroon Bells, Colorado');
    assert.match(colorado.heroCredit, /TEST DATA photographer · CC BY-SA 4\.0 · wikimedia_commons/);
    assert.ok(colorado.cardImgs.length >= 1);
    for (const c of colorado.cardImgs) assert.equal(c.loading, 'lazy');
    const broken = colorado.cardImgs.find((c) => c.broken);
    assert.ok(broken, 'a photo that fails to load switches to the designed fallback');
    assert.equal(broken.label, 'Photo unavailable');
    assert.equal(mexicoHeroImg, 0, 'an exact-subject (resort) photo is never used as a page photo');
    assert.equal(campCardImgs, 0, 'campgrounds never get a stand-in photo');
    assert.ok(got.campBandSaysNoPhoto);
    assert.equal(cruiseImgs, 0, 'no ship photo unless one was verified');
    assert.ok(got.cruiseSaysNoShipPhoto);
    assert.equal(errors.length, 0);
  } finally {
    await context.close();
  }
});

test('[REQ-15][TC-REQ15-006] menus, filters and expandable details work in a browser', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const got = {};
  // Phone: compact menu.
  let s = await newPage({ width: 390, height: 844 });
  try {
    await s.page.goto(`${base}/?tab=camping`);
    got.phoneNavHiddenAtStart = !(await s.page.locator('#site-nav').isVisible());
    await s.page.click('.sh-toggle');
    got.phoneMenuExpanded = await s.page.getAttribute('.sh-toggle', 'aria-expanded');
    got.phoneNavVisible = await s.page.locator('#site-nav').isVisible();
    got.phoneCurrentLink = (await s.page.locator('#site-nav [aria-current="page"]').first().textContent()).trim();
    got.phoneScrollWidth = await s.page.evaluate(() => document.documentElement.scrollWidth);
    await saveScreenshot(s.page, 'TC-REQ15-006__phone-menu-open');
    await s.page.click('.sh-toggle');
    got.phoneMenuClosed = await s.page.getAttribute('.sh-toggle', 'aria-expanded');
  } finally {
    await s.context.close();
  }
  // Desktop: destinations menu, camping filters, discover details.
  s = await newPage({ width: 1280, height: 900 });
  try {
    await s.page.goto(`${base}/?tab=discover&startDate=2027-01-14`);
    await s.page.click('.sh-dd > summary');
    got.destinationsOpen = await s.page.locator('.sh-dd-menu').isVisible();
    got.destinationLinks = await s.page.locator('.sh-dd-menu a').count();
    await s.page.keyboard.press('Escape');
    got.destinationsClosedByEscape = !(await s.page.locator('.sh-dd-menu').isVisible());
    const table = s.page.locator('details.table-view');
    got.tableClosedAtStart = !(await table.evaluate((d) => d.open));
    await table.locator('summary').click();
    got.tableOpens = await table.evaluate((d) => d.open);
    got.tableRowsVisible = await s.page.locator('.deal-table tbody tr').first().isVisible();

    await s.page.goto(`${base}/?tab=camping`);
    const counts = () => s.page.evaluate(() => ({
      visible: [...document.querySelectorAll('[data-filter-item]')].filter((e) => !e.hidden).length,
      total: document.querySelectorAll('[data-filter-item]').length,
      label: document.querySelector('[data-filter-count]')?.textContent || '',
    }));
    got.sectionsClosedAtStart = await s.page.evaluate(() => [...document.querySelectorAll('details.ui-sec')].every((d) => !d.open));
    await s.page.click('#camp-filter > summary');
    got.filterPanelShown = await s.page.locator('[data-filter-panel]').isVisible();
    got.atStart = await counts();
    await s.page.locator('label.ui-chip:has(input[data-filter="qualified"])').click();
    got.qualifiedOnly = await counts();
    got.rankedOpenedByFilter = await s.page.evaluate(() => document.getElementById('ranked').open);
    got.qualifiedExpected = campgroundService.getQualifiedFavorites().length;
    await s.page.click('[data-filter-reset]');
    await s.page.fill('[data-filter="text"]', 'Shell Lake');
    got.textFilter = await counts();
    await s.page.click('[data-filter-reset]');
    got.afterReset = await counts();
    const why = s.page.locator('#ranked .camp-card details').first();
    await why.locator('summary').click();
    got.cardDetailsOpen = await why.evaluate((d) => d.open);
    await saveScreenshot(s.page, 'TC-REQ15-006__camping-details-open');
    got.scriptErrors = s.errors.length;
  } finally {
    await s.context.close();
  }
  recordActual(t, got);
  assert.ok(got.phoneNavHiddenAtStart);
  assert.equal(got.phoneMenuExpanded, 'true');
  assert.ok(got.phoneNavVisible);
  assert.equal(got.phoneCurrentLink, 'Camping');
  assert.ok(got.phoneScrollWidth <= 390);
  assert.equal(got.phoneMenuClosed, 'false');
  assert.ok(got.sectionsClosedAtStart, 'camping sections start closed');
  assert.ok(got.rankedOpenedByFilter, 'a filter opens the groups that have matches');
  assert.ok(got.destinationsOpen);
  assert.equal(got.destinationLinks, 6);
  assert.ok(got.destinationsClosedByEscape);
  assert.ok(got.tableClosedAtStart);
  assert.ok(got.tableOpens);
  assert.ok(got.tableRowsVisible);
  assert.ok(got.filterPanelShown, 'the filter panel appears once the page script runs');
  assert.equal(got.atStart.visible, got.atStart.total);
  assert.equal(got.qualifiedOnly.visible, got.qualifiedExpected);
  assert.ok(got.textFilter.visible >= 1 && got.textFilter.visible < got.textFilter.total);
  assert.equal(got.afterReset.visible, got.afterReset.total);
  assert.ok(got.cardDetailsOpen);
  assert.equal(got.scriptErrors, 0);
});

test('[REQ-15][TC-REQ15-007] left menu except on phones, bottom bar on phones, name and research base top right, every main section starts closed (browser)', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const got = { menu: {}, sections: {} };
  // Menu: a left column on tablet and desktop; on phones folded behind the Menu button, plus a 4-item bottom bar.
  for (const width of [390, 768, 1280]) {
    const s = await newPage({ width, height: 900 }, { asOwner: true });
    try {
      await s.page.goto(`${base}/?tab=discover`);
      got.menu[width] = await s.page.evaluate(() => {
        const links = [...document.querySelectorAll('#site-nav > .sh-link, #site-nav > .sh-dd')].filter((l) => l.getBoundingClientRect().height > 0);
        const toggle = document.querySelector('.sh-toggle');
        return {
          visibleLinks: links.length,
          menuColumns: new Set(links.map((l) => Math.round(l.getBoundingClientRect().left))).size,
          menuRight: Math.max(0, ...links.map((l) => Math.round(l.getBoundingClientRect().right))),
          bottomBar: [...document.querySelectorAll('.sh-bottom a')].filter((a) => a.getBoundingClientRect().height > 0).map((a) => a.textContent.trim()),
          menuButtonShown: toggle.getBoundingClientRect().width > 0,
          name: document.querySelector('.sh-who-name')?.textContent.trim() || '',
          nameShown: (document.querySelector('.sh-who-name')?.getBoundingClientRect().width || 0) > 0,
          chipShown: (document.querySelector('.sh-who-btn')?.getBoundingClientRect().width || 0) > 0,
          base: document.querySelector('.sh-who-base')?.textContent.trim() || '',
          short: document.querySelector('.sh-who-short')?.textContent.trim() || '',
        };
      });
      if (width !== 390) await saveScreenshot(s.page, `TC-REQ15-007__header-${width}px`);
    } finally {
      await s.context.close();
    }
  }
  // Every main section starts closed; "Open all" opens them.
  const pages = [['discover', '/?tab=discover'], ['camping', '/?tab=camping'], ['getaways', '/?tab=getaways'], ['colorado', '/?tab=colorado'], ['cruise', '/?tab=cruise'], ['profile', '/?tab=profile'], ['test-center', '/test-center']];
  // My Trips follows the owner's prototype (2026-12-03): trip cards with no folded sections, so it is
  // checked by TC-REQ21-004 instead of the "every section closed" rule.
  const s = await newPage({ width: 1280, height: 900 }, { asOwner: true });
  try {
    for (const [name, url] of pages) {
      await s.page.goto(`${base}${url}`);
      got.sections[name] = await s.page.evaluate(() => {
        const secs = [...document.querySelectorAll('details.ui-sec')].filter((d) => !d.hidden);
        return { sections: secs.length, openAtLoad: secs.filter((d) => d.open).length, everyHasSummaryLine: secs.every((d) => d.querySelector(':scope > summary h2')?.textContent.trim()) };
      });
      if (name === 'discover' || name === 'test-center') await saveScreenshot(s.page, `TC-REQ15-007__${name}-closed`);
    }
    await s.page.goto(`${base}/?tab=camping`);
    await s.page.click('[data-sections][data-sections-open="1"]');
    got.campingAfterOpenAll = await s.page.evaluate(() => [...document.querySelectorAll('details.ui-sec')].filter((d) => !d.hidden && !d.open).length);
    // The research base quick form posts the existing profile fields to the existing POST /profile.
    let posted = null;
    await s.page.route('**/profile', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posted = Object.fromEntries(new URLSearchParams(route.request().postData() || ''));
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>TEST DATA saved</title>' });
    });
    await s.page.click('.sh-who > summary');
    got.quickFormShown = await s.page.locator('.sh-who-form').isVisible();
    await s.page.fill('.sh-who-form input[name="travelers"]', '3');
    await s.page.click('.sh-who-form button[type="submit"]');
    await s.page.waitForLoadState('load');
    got.quickFormPosted = posted;
    got.scriptErrors = s.errors.length;
  } finally {
    await s.context.close();
  }
  recordActual(t, got);
  assert.equal(got.menu[390].menuButtonShown, true, 'phones use the Menu button');
  assert.equal(got.menu[390].visibleLinks, 0, 'phone menu is folded at start');
  assert.deepEqual(got.menu[390].bottomBar, ['Discover', 'My Trips', 'My Tasks', 'Companion'], 'phone bottom bar with the 4 main items');
  for (const w of [768, 1280]) {
    assert.equal(got.menu[w].menuButtonShown, false, `${w}px: no Menu button`);
    assert.ok(got.menu[w].visibleLinks >= 8, `${w}px: the menu links are shown`);
    assert.equal(got.menu[w].menuColumns, 1, `${w}px: one left menu column`);
    assert.ok(got.menu[w].menuRight <= 260, `${w}px: the menu is on the left`);
    assert.deepEqual(got.menu[w].bottomBar, [], `${w}px: no phone bottom bar`);
    // The test signs in as the owner, whose header also holds the Customer / Planning Desk switch, so the
    // name text can be squeezed out on a tablet; the name chip itself must always be there.
    assert.ok(got.menu[w].name && got.menu[w].chipShown && (w < 1280 || got.menu[w].nameShown), `${w}px: a name chip is shown top right`);
    assert.match(got.menu[w].base, /^Base: \d+ travelers? · from [A-Z]{3}$/);
  }
  assert.match(got.menu[390].short, /^\d+ · [A-Z]{3}$/);
  for (const [name, r] of Object.entries(got.sections)) {
    assert.ok(r.sections >= 1, `${name} has collapsible sections`);
    assert.equal(r.openAtLoad, 0, `${name}: every section closed at load`);
    assert.ok(r.everyHasSummaryLine, `${name}: every section has a title`);
  }
  assert.equal(got.campingAfterOpenAll, 0, 'Open all opens every section');
  assert.ok(got.quickFormShown);
  assert.equal(got.quickFormPosted?.travelers, '3');
  assert.ok(got.quickFormPosted && 'airport' in got.quickFormPosted && 'homeZip' in got.quickFormPosted);
  assert.equal(got.scriptErrors, 0);
});
