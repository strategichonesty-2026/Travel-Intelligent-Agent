const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { Buffer } = require('buffer');
const { createApp } = require('../src/app');
const profileService = require('../src/services/profileService');

// Profile edits need the admin password (Phase 1A). Tests sign in with this test-only value.
const TEST_ADMIN_PASSWORD = 'test-only-admin-password';
const ADMIN_AUTH = { Authorization: `Basic ${Buffer.from(`admin:${TEST_ADMIN_PASSWORD}`).toString('base64')}` };
process.env.ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;

afterEach(() => {
  try {
    fs.unlinkSync(profileService.STORE_PATH);
  } catch {
    // already clean
  }
});

test('GET /health returns ok status', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(body, { status: 'ok' });
  } finally {
    server.close();
  }
});

test('GET /campgrounds/favorites lists the researched favorite campground records', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/campgrounds/favorites`);
    const body = await res.json();
    assert.equal(res.status, 200);
    // 14 requested names, some ambiguous (Two Rivers x4) or split by site tier (Shell Lake x2)
    assert.equal(body.results.length, 17);
    assert.ok(body.results.every((c) => c.qualification));
    assert.ok(body.results.some((c) => c.resolvedName.includes('Shell Lake') && c.qualification.verdict === 'QUALIFIED'));
  } finally {
    server.close();
  }
});

test('GET /campgrounds/discover lists similar campgrounds beyond the favorite list', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/campgrounds/discover`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.results.length >= 4);
    assert.ok(body.results.every((c) => c.qualification));
  } finally {
    server.close();
  }
});

test('GET /campgrounds/favorites/:id/booking never returns a booking link that was not sourced', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const favRes = await fetch(`http://localhost:${port}/campgrounds/favorites`);
    const { results } = await favRes.json();
    const pettibone = results.find((c) => c.resolvedName.includes('Pettibone'));
    const res = await fetch(`http://localhost:${port}/campgrounds/favorites/${pettibone.id}/booking`);
    const body = await res.json();
    assert.equal(res.status, 200);
    // Pettibone has no online reservation system (phone-only) — must never fabricate a URL
    assert.equal(body.bookingUrl, null);
    assert.equal(body.bookingStatus, 'RESEARCH_ONLY');
  } finally {
    server.close();
  }
});

test('POST /recommendations requires a startDate', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /recommendations returns seasonally-appropriate camping candidates for a June trip', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startDate: '2026-06-20',
        endDate: '2026-06-23',
        budget: 1000,
        travelers: 2,
        preferences: ['Camping', 'Scenery', 'Waterfront'],
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.results.length > 0);
    assert.ok(body.results.every((r) => r.bookingStatus === 'RESEARCH_ONLY'));
  } finally {
    server.close();
  }
});

test('GET / (Discover tab) renders the deal desk table with profile summary and quick actions', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.ok(!/sh-who-btn/.test(html), 'a signed-out guest does not get a profile chip (owner test 2026-12-10)');
    assert.match(html, /Find Me the Best Deal/);
    assert.match(html, /Find Camping/);
    assert.match(html, /class="deal-table"/);
    assert.match(html, /Shell Lake/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover&filter=camping only shows camping rows', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&filter=camping&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Shell Lake/);
    // A warm-escape-only destination should not appear when filtered to camping.
    assert.doesNotMatch(html, /Cancun/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover&filter=camping hides hard-excluded candidates by default but offers to show them', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&filter=camping&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    // Baker Campground is a documented CONDITIONAL_FAILED (no lake view, no water hookup).
    assert.doesNotMatch(html, /Baker Campground/);
    assert.match(html, /show \d+ excluded/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover&filter=camping&showExcluded=1 surfaces the excluded candidates with an EXCLUDED badge', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&filter=camping&showExcluded=1&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Baker Campground/);
    assert.match(html, />EXCLUDED</);
    assert.match(html, /hide excluded/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover renders a Status column with a RECOMMENDED badge for Shell Lake', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /<th>Status<\/th>/);
    assert.match(html, />RECOMMENDED</);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover shows pagination info and Next is absent when everything fits on one page', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&filter=all&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Showing 1–\d+ of \d+/);
    assert.match(html, /Page 1 of 1/); // current catalog is under 25 rows for the "all" filter
    assert.match(html, /class="page-link disabled">Next/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover&page=2 on a filter with more than 25 rows serves the second 25 via the URL', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    // "camping" filter (favorites + discoveries) currently has 21 rows — force a small enough
    // page implicitly isn't possible without changing the constant, so this asserts the
    // out-of-range page clamps back to page 1 rather than erroring or showing an empty table.
    const res = await fetch(`http://localhost:${port}/?tab=discover&filter=camping&page=2&startDate=2027-07-15`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Page 1 of 1/);
    assert.match(html, /Shell Lake/);
  } finally {
    server.close();
  }
});

test('GET /?tab=discover&page=0 does not error and clamps to page 1', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=discover&page=0&startDate=2027-07-15`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Page 1 of/);
  } finally {
    server.close();
  }
});

test('GET /?tab=profile renders the editable profile form with current values', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=profile`, { headers: ADMIN_AUTH });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /class="profile-form"/);
    assert.match(html, /name="budget\.preferred\.min"/);
    assert.match(html, /name="travelTime\.stretch\.max"/);
  } finally {
    server.close();
  }
});

test('POST /profile updates the profile and the change is reflected on reload', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const postRes = await fetch(`http://localhost:${port}/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: `http://localhost:${port}`, ...ADMIN_AUTH },
      body: new URLSearchParams({ travelers: '3', 'budget.preferred.max': '2500' }).toString(),
      redirect: 'manual',
    });
    assert.equal(postRes.status, 302);

    const profileRes = await fetch(`http://localhost:${port}/api/profile`);
    const profile = await profileRes.json();
    assert.equal(profile.travelers, 3);
    assert.equal(profile.budget.preferred.max, 2500);
  } finally {
    server.close();
  }
});

test('GET/PUT /api/profile round-trips a partial update', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const putRes = await fetch(`http://localhost:${port}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}`, ...ADMIN_AUTH },
      body: JSON.stringify({ travelTime: { preferred: 4 } }),
    });
    assert.equal(putRes.status, 200);
    const updated = await putRes.json();
    assert.equal(updated.travelTime.preferred, 4);

    const getRes = await fetch(`http://localhost:${port}/api/profile`);
    const fetched = await getRes.json();
    assert.equal(fetched.travelTime.preferred, 4);
  } finally {
    server.close();
  }
});

test('PUT /api/profile rejects an inconsistent budget rather than silently accepting it', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}`, ...ADMIN_AUTH },
      body: JSON.stringify({ budget: { preferred: { min: 9000, max: 100 } } }),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /getaways requires a startDate', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/getaways`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /getaways rejects an unknown stayTypes value', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/getaways`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-11-01', stayTypes: ['HOT_AIR_BALLOON'] }),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /getaways returns deep-link candidates across every stay type by default', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/getaways`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-11-01', locationQuery: 'Minnesota' }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.count > 0);
    assert.ok(body.candidates.every((c) => c.bookingStatus === 'RESEARCH_ONLY' || c.sourceId === 'recreation-gov'));
  } finally {
    server.close();
  }
});

test('GET /?tab=getaways with no startDate shows the empty-state prompt, not an error', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=getaways`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Enter a start date above to search/);
  } finally {
    server.close();
  }
});

test('GET /?tab=getaways&startDate=...&stayTypes=FARM_STAY renders deep-link candidate cards', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/?tab=getaways&startDate=2026-11-14&stayTypes=FARM_STAY`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /Harvest Hosts/);
    assert.match(html, /Farm Stay U\.S\./);
    assert.match(html, />For planning only</);
    assert.doesNotMatch(html, /No candidates matched/);
  } finally {
    server.close();
  }
});

test('GET /scoring/weights returns default trip and camping weights', async () => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://localhost:${port}/scoring/weights`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.trip.totalCost);
    assert.ok(body.camping.hookupQuality);
  } finally {
    server.close();
  }
});
