/**
 * Browser checks for the Product Quality & Test Center (spec 19J items 2, 3, 4, 12 and 15),
 * using Playwright's Chromium. If the browser cannot start here, each check is recorded as
 * BLOCKED (an environment issue), never as passed.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { recordActual, blocked } = require('../helpers/testCenter');
const { useTestSecrets, startApp, makeReport, ingest, ADMIN_PASSWORD } = require('../helpers/testCenterApp');

let browser = null;
let launchError = null;
let app = null;

before(async () => {
  useTestSecrets();
  try {
    const { chromium } = require('playwright');
    browser = await chromium.launch();
  } catch (err) {
    launchError = String(err.message || err).split('\n')[0];
  }
  app = await startApp({ pollMs: 1000 });
  await ingest(app.base, makeReport({ results: [{ name: '[TC-REQ06-001] TEST DATA result', file: 'test/sample.test.js', status: 'fail', error: { message: 'TEST DATA failure' } }] }));
});

after(async () => {
  if (browser) await browser.close();
  if (app) await app.close();
});

async function openPage(viewport = { width: 1280, height: 900 }) {
  // 2026-12: the Test Center is for the site owner only; the browser signs in with the admin password.
  const context = await browser.newContext({ viewport, httpCredentials: { username: 'admin', password: ADMIN_PASSWORD } });
  const page = await context.newPage();
  await page.goto(`${app.base}/test-center`);
  return { page, context };
}

// 2026-12: page sections start closed; the requirement rows live in the All requirements section.
async function openRequirements(page) {
  await page.click('#all-requirements > summary');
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

test('[TQC-01][TC-TQC-002] All rows are collapsed on initial page load (browser)', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const { page, context } = await openPage();
  try {
    const total = await page.locator('details').count();
    const open = await page.locator('details[open]').count();
    const visibleBodies = await page.locator('.req-body:visible').count();
    recordActual(t, { detailsElements: total, openOnLoad: open, visibleDetailBodies: visibleBodies });
    assert.ok(total >= 13);
    assert.equal(open, 0);
    assert.equal(visibleBodies, 0);
  } finally {
    await context.close();
  }
});

test('[TQC-01][TC-TQC-003] Clicking a row expands its details directly underneath', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const { page, context } = await openPage();
  try {
    await openRequirements(page);
    await page.click('#REQ-06 > summary');
    const isOpen = await page.$eval('#REQ-06', (d) => d.open);
    const summaryBox = await page.locator('#REQ-06 > summary').boundingBox();
    const bodyBox = await page.locator('#REQ-06 > .req-body').boundingBox();
    const nextBox = await page.locator('#REQ-07 > summary').boundingBox();
    const otherOpen = await page.locator('details.req[open]').count();
    await page.click('#REQ-03 > summary');
    const bothOpen = await page.locator('details.req[open]').count();
    recordActual(t, { isOpen, bodyTop: bodyBox.y, summaryBottom: summaryBox.y + summaryBox.height, nextRowTop: nextBox.y, openRowsAfterOneClick: otherOpen, openRowsAfterSecondRow: bothOpen });
    await saveScreenshot(page, 'TC-TQC-003__expanded-requirement-desktop');
    assert.equal(isOpen, true);
    assert.ok(bodyBox.y >= summaryBox.y + summaryBox.height - 1, 'details start below the row');
    assert.ok(nextBox.y >= bodyBox.y + bodyBox.height - 1, 'next row moves below the details');
    assert.equal(otherOpen, 1);
    assert.equal(bothOpen, 2, 'several rows can stay open');
  } finally {
    await context.close();
  }
});

test('[TQC-01][TC-TQC-004] Clicking again collapses it', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const { page, context } = await openPage();
  try {
    await openRequirements(page);
    await page.click('#REQ-06 > summary');
    const afterFirst = await page.$eval('#REQ-06', (d) => d.open);
    await page.click('#REQ-06 > summary');
    const afterSecond = await page.$eval('#REQ-06', (d) => d.open);
    const bodyVisible = await page.locator('#REQ-06 > .req-body').isVisible();
    recordActual(t, { afterFirstClick: afterFirst, afterSecondClick: afterSecond, bodyVisible });
    assert.equal(afterFirst, true);
    assert.equal(afterSecond, false);
    assert.equal(bodyVisible, false);
  } finally {
    await context.close();
  }
});

test('[TQC-01][TC-TQC-012] The dashboard works on desktop and mobile', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const sizes = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 } };
  const measured = {};
  for (const [label, viewport] of Object.entries(sizes)) {
    const { page, context } = await openPage(viewport);
    try {
      await openRequirements(page);
      const m = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('details.req > summary')];
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          rowCount: rows.length,
          tallestRow: Math.max(...rows.map((r) => r.getBoundingClientRect().height)),
          titlesSingleLine: rows.every((r) => {
            const title = r.querySelector('.title');
            return title.getBoundingClientRect().height < parseFloat(getComputedStyle(title).lineHeight) * 1.5;
          }),
          statusVisible: rows.every((r) => r.querySelector('.pill').getBoundingClientRect().width > 0),
          dateVisible: rows.every((r) => r.querySelector('.when').getBoundingClientRect().width > 0),
        };
      });
      await page.click('#REQ-06 > summary');
      const expandedScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      await saveScreenshot(page, `TC-TQC-012__${label}-${viewport.width}px`);
      measured[label] = { ...m, expandedScrollWidth };
    } finally {
      await context.close();
    }
  }
  recordActual(t, measured);
  for (const [label, m] of Object.entries(measured)) {
    assert.ok(m.scrollWidth <= m.clientWidth, `${label}: no horizontal scroll`);
    assert.ok(m.expandedScrollWidth <= m.clientWidth, `${label}: no horizontal scroll when expanded`);
    assert.ok(m.titlesSingleLine, `${label}: each row is one line`);
    assert.ok(m.tallestRow <= 60, `${label}: compact rows`);
    assert.ok(m.statusVisible && m.dateVisible, `${label}: status and date visible`);
  }
});

test('[TQC-01][TC-TQC-015] A new test execution updates the dashboard automatically', async (t) => {
  if (!browser) return blocked(t, `Chromium could not start: ${launchError}`);
  const { page, context } = await openPage();
  try {
    await openRequirements(page);
    const before = await page.getAttribute('body', 'data-latest-run');
    await page.click('#REQ-06 > summary');
    const up = await ingest(app.base, makeReport({ results: [{ name: '[TC-REQ06-001] TEST DATA result', file: 'test/sample.test.js', status: 'pass' }] }));
    await page.waitForFunction((id) => document.body.getAttribute('data-latest-run') === id, up.body.runId, { timeout: 15000 });
    const status = await page.locator('#TC-REQ06-001 > summary .pill').textContent();
    const reopened = await page.$eval('#REQ-06', (d) => d.open);
    const openCount = await page.locator('details.req[open]').count();
    recordActual(t, { before, after: up.body.runId, caseStatusShown: status, openRowKept: reopened, openRows: openCount });
    assert.notEqual(before, up.body.runId);
    assert.equal(status.trim(), 'PASS');
    assert.equal(reopened, true);
    assert.equal(openCount, 1);
  } finally {
    await context.close();
  }
});
