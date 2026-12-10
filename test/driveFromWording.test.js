const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../src/views/driveFrom');

test('[WORDING] drive-from text is honest for a customer who does not live near 55449', () => {
  const out = d.localizeText("About 2.75 hours' drive from your home (55449), estimated. Gas from home and back");
  assert.match(out, /from Minneapolis \(55449\), not from your home/);
  assert.match(out, /Gas from Minneapolis and back/);
  assert.ok(!/your home \(55449\)/.test(out));
});

test('[WORDING] the note only applies when the home ZIP is not 55449', () => {
  assert.equal(d.needsNote({ understanding: { profile: { driveFrom: { zip: '80202' } } } }), true);
  assert.equal(d.needsNote({ understanding: { profile: { driveFrom: { zip: '55449' } } } }), false);
  assert.equal(d.needsNote({}), false);
});
