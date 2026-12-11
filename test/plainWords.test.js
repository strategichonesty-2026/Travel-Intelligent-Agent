const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../src/views/plainWords');
const { createApp } = require('../src/app');

test('price labels: the same five words everywhere', () => {
  assert.equal(w.priceLabel('VERIFIED_LIVE'), 'Live price');
  assert.equal(w.priceLabel('ADVERTISED'), 'Listed price');
  assert.equal(w.priceLabel('ESTIMATED'), 'Our estimate');
  assert.equal(w.priceLabel('UNVERIFIED'), 'No price yet');
  assert.equal(w.priceLabel(undefined), 'No price yet');
  assert.equal(w.labelFor('Advertised price'), 'Listed price');
  assert.equal(w.labelFor('Price not confirmed'), 'No price yet');
});

test('codes become plain words', () => {
  assert.equal(w.waterfrontLabel('DIRECT_WATERFRONT'), 'On the water');
  assert.equal(w.waterfrontLabel('LAKE_ACCESS'), 'Near the lake');
  assert.equal(w.labelFor('BOOKING_READY'), 'Ready to book');
  assert.equal(w.labelFor('RESEARCH ONLY'), 'For planning only');
  assert.equal(w.confidenceLabel('HIGH'), 'High');
  assert.equal(w.requirementText('waterfrontStatus is "LAKE_ACCESS" — requires DIRECT_WATERFRONT'), 'Near the lake, not on the water.');
  assert.match(w.prose('Status: WARM_ESCAPE and DIRECT_WATERFRONT'), /warm escape and On the water/);
});

test('word swaps', () => {
  assert.equal(w.plain('Itinerary and Gratuities'), 'Trip plan and Tips');
  assert.equal(w.plain('Curated candidate'), 'Suggested place');
});

test('camping page shows no codes, debug lines or research notes', async () => {
  const server = createApp().listen(0);
  try {
    const res = await fetch(`http://localhost:${server.address().port}/?tab=camping`);
    const html = await res.text();
    assert.equal(res.status, 200);
    for (const bad of [/DIRECT_WATERFRONT/, /LAKE_ACCESS/, /Blocking:/, /Evidence (HIGH|MEDIUM|LOW)/, /MEETS YOUR STYLE/, /MISSING SOMETHING/, /NOT CONFIRMED YET/, /spec's own/, /waterfrontStatus/]) {
      assert.doesNotMatch(html, bad);
    }
    assert.match(html, /How sure we are/);
  } finally {
    server.close();
  }
});
