const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/advisor/store');
const unmet = require('../src/advisor/unmetPlaces');

test('[COUNTER] places we cannot price are tallied by name only, most asked first', () => {
  store.resetForTests();
  unmet.record('Oregon'); unmet.record('oregon'); unmet.record('Maine');
  unmet.record('<script>alert(1)</script>');
  const top = store.read((doc) => unmet.top(doc));
  assert.deepEqual(top[0], { name: 'Oregon', count: 2 });
  assert.equal(top[1].name, 'Maine');
  assert.ok(top.every((r) => !/[<>()]/.test(r.name)), 'odd characters are stripped');
  unmet.record('');
});
