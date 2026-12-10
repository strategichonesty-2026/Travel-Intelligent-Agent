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

test('[DRIVE] a customer outside 55449 gets drive times worked from their own ZIP, labelled an estimate', () => {
  const d = require('../src/views/driveFrom');
  const run = { understanding: { profile: { driveFrom: { zip: '55801' } } } };
  const h = d.hoursFrom(run, 'Two Harbors, MN (Lake County), North Shore of Lake Superior');
  assert.equal(h.fromLabel, 'Duluth (55801)');
  assert.ok(h.hours > 0 && h.hours < 1.5, `got ${h.hours}`);
  assert.equal(d.hoursFrom({ understanding: { profile: { driveFrom: { zip: '55449' } } } }, 'Two Harbors, MN'), null, 'the base ZIP keeps the researched numbers');
  assert.equal(d.hoursFrom(run, 'Nowhereville, MN'), null, 'unknown town falls back to the honest Minneapolis wording');
  const out = d.withOwnDriveTimes({ ...run, results: [{ items: [{ location: 'Two Harbors, MN', why: ["About 3 hours' drive from your home (55449), estimated."] }] }] });
  assert.match(out.results[0].items[0].why[0], /from Duluth \(55801\), estimated in a straight line/);
});
