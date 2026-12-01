const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-img-'));

const store = require('../src/advisor/store');
const images = require('../src/advisor/imageService');
const commons = require('../src/adapters/images/wikimediaCommons');
const views = require('../src/views/advisorViews');
const catalog = require('../src/data/advisorCatalog');
const { fakeFetch, commonsFile, recordActual, TODAY } = require('./fixtures/advisorFixtures');

const NOW = TODAY.getTime();

beforeEach(() => store.resetForTests());

const ship = catalog.OPTIONS.find((o) => o.id === 'msc-seaside-bahamas-3n');
function subjectFor(option) {
  return { type: option.type, id: option.id, name: option.shortName, imageSpecs: option.images };
}

test('[REQ-03][TC-REQ03-001] every image record carries source and attribution metadata', async (t) => {
  const res = await images.getImagesForSubject(subjectFor(ship), { fetchImpl: fakeFetch(), now: NOW });
  const fields = ['url', 'provider', 'sourcePage', 'attribution', 'license', 'subjectId', 'category', 'altText', 'retrievedAt', 'validity', 'match', 'label'];
  const missing = res.images.flatMap((img) => fields.filter((f) => !img[f]).map((f) => `${img.id}:${f}`));
  recordActual(t, { count: res.images.length, missing, sample: res.images[0] && Object.fromEntries(fields.map((f) => [f, res.images[0][f]])) });
  assert.ok(res.images.length >= 3, 'at least three photos from the fixture categories');
  assert.deepEqual(missing, []);
  assert.ok(res.images.every((i) => i.url.startsWith('https://upload.wikimedia.org/')));
  assert.ok(res.images.every((i) => i.validity === 'VALID'));
});

test('[REQ-03][TC-REQ03-001] licenses that do not allow commercial use are rejected', () => {
  const nc = commons.mapPage(commonsFile(1, 'X', { license: 'CC BY-NC 4.0' }));
  const ok = commons.mapPage(commonsFile(2, 'X', { license: 'CC BY-SA 4.0' }));
  const subject = { type: 'cruise', id: 'x', name: 'X' };
  const spec = { category: 'ship_exterior', match: images.MATCH.EXACT_SUBJECT };
  const a = images.toRecord(nc, spec, subject, 'now');
  const b = images.toRecord(ok, spec, subject, 'now');
  assert.equal(a.validity, 'INVALID');
  assert.equal(b.validity, 'VALID');
  assert.equal(images.isAllowedImageUrl('http://upload.wikimedia.org/a.jpg'), false, 'plain http is refused');
  assert.equal(images.isAllowedImageUrl('https://evil.example.com/a.jpg'), false, 'unknown hosts are refused');
});

test('[REQ-03][TC-REQ03-002] images are associated with the correct property and labeled by match level', async (t) => {
  const fetchImpl = fakeFetch();
  const cancun = catalog.OPTIONS.find((o) => o.id === 'riu-cancun-ai');
  const shipImgs = await images.getImagesForSubject(subjectFor(ship), { fetchImpl, now: NOW });
  const resortImgs = await images.getImagesForSubject(subjectFor(cancun), { fetchImpl, now: NOW });
  const exactShip = shipImgs.images.filter((i) => i.match === 'EXACT_SUBJECT');
  recordActual(t, { ship: shipImgs.images.map((i) => [i.match, i.label]), resort: resortImgs.images.map((i) => [i.match, i.label]) });
  assert.ok(exactShip.length >= 1);
  assert.ok(exactShip.every((i) => i.subjectId === ship.id && i.label === `Photo of ${ship.shortName}`));
  // The Riu Cancun has no exact-property category: nothing may claim to be the resort itself.
  assert.ok(resortImgs.images.every((i) => i.match !== 'EXACT_SUBJECT'));
  assert.ok(resortImgs.images.every((i) => i.subjectId === cancun.id));
  for (const i of [...shipImgs.images, ...resortImgs.images].filter((x) => x.match === 'ILLUSTRATIVE')) {
    assert.match(i.label, /^Illustrative — not /);
  }
});

test('[REQ-03][TC-REQ03-003] missing or failing image providers fall back to a labeled placeholder', async (t) => {
  const failed = await images.getImagesForSubject(subjectFor(ship), { fetchImpl: fakeFetch({ commons: 'fail' }), now: NOW });
  store.resetForTests();
  const empty = await images.getImagesForSubject(subjectFor(ship), { fetchImpl: fakeFetch({ commons: 'empty' }), now: NOW });
  const html = views.__test.gallery({ shortName: ship.shortName, images: failed });
  recordActual(t, { failed: failed.status, empty: empty.status, placeholder: /No verified photo/.test(html) });
  assert.equal(failed.status, 'ERROR');
  assert.equal(failed.images.length, 0);
  assert.equal(empty.status, 'NONE');
  assert.match(html, /class="photo placeholder"/);
  assert.match(html, /No verified photo of MSC Seaside/);
  assert.doesNotMatch(html, /<img /, 'no broken <img> is rendered');
});

test('[REQ-03][TC-REQ03-003] a failed lookup is retried after 6 hours, a good one is cached for 30 days', async () => {
  const subject = subjectFor(ship);
  await images.getImagesForSubject(subject, { fetchImpl: fakeFetch({ commons: 'fail' }), now: NOW });
  const soon = await images.getImagesForSubject(subject, { fetchImpl: fakeFetch(), now: NOW + 60 * 60000 });
  assert.equal(soon.fromCache, true);
  const later = await images.getImagesForSubject(subject, { fetchImpl: fakeFetch(), now: NOW + 7 * 3600000 });
  assert.equal(later.fromCache, false);
  assert.equal(later.status, 'FOUND');
  const f = fakeFetch();
  const cached = await images.getImagesForSubject(subject, { fetchImpl: f, now: NOW + 20 * 86400000 });
  assert.equal(cached.fromCache, true);
  assert.equal(f.calls.length, 0);
});

test('[REQ-03][TC-REQ03-004] gallery shows at most 6 photos, each with attribution and license', async (t) => {
  const res = await images.getImagesForSubject(subjectFor(ship), { fetchImpl: fakeFetch(), now: NOW });
  const html = views.__test.gallery({ shortName: ship.shortName, images: res });
  const figures = (html.match(/<figure class="photo m-/g) || []).length;
  recordActual(t, { figures });
  assert.ok(figures >= 3 && figures <= 6);
  assert.equal((html.match(/<figcaption>/g) || []).length, figures);
  assert.match(html, /CC BY-SA 4\.0/);
});
