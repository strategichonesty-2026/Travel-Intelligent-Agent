const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/advisor/store');
const slugs = require('../src/advisor/tripSlugs');

test('[SLUG] a trip name becomes a short, safe address; same names get -2 in the order made', () => {
  store.resetForTests();
  store.update((doc) => {
    doc.trips.a = { id: 'a', ownerKey: 'user:1', title: 'Warm getaway · June 2027 from DFW', createdAt: '2026-01-01' };
    doc.trips.b = { id: 'b', ownerKey: 'user:1', title: 'Warm getaway · June 2027 from DFW', createdAt: '2026-01-02' };
    doc.trips.c = { id: 'c', ownerKey: 'user:2', title: 'Warm getaway · June 2027 from DFW', createdAt: '2026-01-03' };
    doc.trips.d = { id: 'd', ownerKey: 'user:1', title: '', createdAt: '2026-01-04' };
  });
  assert.equal(slugs.slugOf('user:1', 'a'), 'warm-getaway-june-2027-from-dfw');
  assert.equal(slugs.slugOf('user:1', 'b'), 'warm-getaway-june-2027-from-dfw-2');
  assert.equal(slugs.slugOf('user:1', 'd'), 'trip');
  assert.equal(slugs.idOf('user:1', 'warm-getaway-june-2027-from-dfw-2'), 'b');
  assert.equal(slugs.idOf('user:2', 'warm-getaway-june-2027-from-dfw'), 'c', 'each customer has their own names');
  assert.equal(slugs.idOf('user:2', 'warm-getaway-june-2027-from-dfw-2'), null, 'one customer cannot open another one\'s trip by name');
  assert.equal(slugs.baseSlug('<script>alert(1)</script>'), 'script-alert-1-script');
});
