const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const geo = require('../src/geo/usGeo');
const store = require('../src/advisor/store');
const { createApp } = require('../src/app');

test('[GEO] real ZIPs are found with city and state; made-up ZIPs are not', () => {
  assert.equal(geo.placeLabel('80202'), 'Denver, CO');
  assert.equal(geo.placeLabel('76102'), 'Fort Worth, TX');
  assert.equal(geo.zipInfo('00000'), null);
  assert.equal(geo.zipInfo('8020'), null);
});

test('[GEO] nearest airports: the big airport of the metro comes first', () => {
  assert.equal(geo.nearestAirports('80202')[0].code, 'DEN');
  assert.equal(geo.nearestAirports('75201')[0].code, 'DFW');
  assert.equal(geo.nearestAirports('55449')[0].code, 'MSP');
  assert.ok(geo.isUsAirport('DEN') && !geo.isUsAirport('ZZZ'));
});

test('[GEO] a drive estimate is a sensible, rounded number of hours', () => {
  const h = geo.driveHoursEstimate('55449', '55803'); // Minneapolis to Duluth
  assert.ok(h >= 2 && h <= 3.5, `got ${h}`);
  assert.equal(geo.driveHoursEstimate('55449', '00000'), null);
});

test('[GEO] /api/geo/zip answers for a real ZIP and says not found for a fake one', async () => {
  store.resetForTests();
  const app = createApp({ testCenter: { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'geo-')) } });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const ok = await (await fetch(`${base}/api/geo/zip/80202`)).json();
  const missing = await fetch(`${base}/api/geo/zip/00000`);
  const bad = await fetch(`${base}/api/geo/zip/abc`);
  srv.closeAllConnections?.(); srv.close();
  assert.equal(ok.city, 'Denver');
  assert.equal(ok.airports[0].code, 'DEN');
  assert.equal(missing.status, 404);
  assert.equal(bad.status, 400);
});

test('[GEO] signup refuses a ZIP that does not exist, kindly', () => {
  const tp = require('../src/experience/travelProfile');
  const r = tp.validate({ homeAirport: 'DEN', homeZip: '00000' });
  assert.equal(r.ok, false);
  assert.match(r.error, /could not find ZIP 00000/);
  assert.equal(tp.validate({ homeAirport: 'DEN', homeZip: '80202' }).ok, true);
});
