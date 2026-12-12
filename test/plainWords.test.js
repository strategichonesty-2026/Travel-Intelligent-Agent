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

test('chat replies: contractions, plain phrases, no codes', () => {
  assert.equal(w.plainChat('I could not answer that one from verified data.'), "I couldn't check that one.");
  assert.equal(w.plainChat('Same recommendation as before; costs were recalculated.'), 'Same pick as before. I updated the costs.');
  assert.match(w.plainChat('This option is DIRECT_WATERFRONT and you are over budget.'), /On the water and you're over budget/);
});

test('the AI helper gets the writing rule with the facts and its answer is cleaned', async () => {
  const aiClient = require('../src/advisor/aiClient');
  createApp(); // installs the wrapper
  let seen = null;
  aiClient.setClientForTests({ beta: { messages: { create: async (req) => { seen = req; return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: 'You are fine. It is not verified.' }] }; } } } });
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  try {
    const out = await aiClient.answerFromFacts('Is it warm?', { weather: 'warm' });
    assert.ok(seen, 'the AI was called');
    assert.match(seen.messages[0].content, /Write at grade 7\. Short sentences\. No jargon\. Never show codes or internal notes\./);
    assert.equal(out.text, "You're fine. It isn't verified.");
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev;
    aiClient.setClientForTests(null);
  }
});

test('long dashes between words become colons, except on legal pages', () => {
  assert.equal(w.plainHtml('<p>MSC Seaside — 3-night cruise</p>'), '<p>MSC Seaside: 3-night cruise</p>');
  assert.equal(w.plainHtml('<p>A &mdash; B</p>'), '<p>A: B</p>');
  assert.equal(w.plainHtml('<p>A — B</p>', { dashes: false }), '<p>A — B</p>');
  assert.equal(w.plainHtml('<a title="A — B">x</a>'), '<a title="A — B">x</a>');
});

test('long trip names keep two places and count the rest', () => {
  assert.equal(w.plainHtml('<a>Warm getaway: cruise or Cancún or Mexico or Minnesota · January 2027 from MSP</a>'), '<a>Warm getaway: Cruise or Cancún +2 more · January 2027 from MSP</a>');
  assert.equal(w.plainHtml('<a>Trip: Cancún or Florida · January 2027 from MSP</a>'), '<a>Trip: Cancún or Florida · January 2027 from MSP</a>');
});
