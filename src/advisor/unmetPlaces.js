'use strict';
/**
 * A simple tally of places customers asked for that the app cannot price (owner request 2026-12-10), so
 * the owner can see real demand after a month of beta. Only the place name and a count are kept: no user,
 * no trip text. Shown on Planning Desk > Customer Insights.
 */
const store = require('./store');

const MAX_PLACES = 200;

function clean(place) {
  return String(place || '').replace(/[^\p{L}\p{N} ,.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function record(place) {
  const name = clean(place);
  if (!name) return;
  const key = name.toLowerCase();
  store.update((doc) => {
    doc.unmetPlaces = doc.unmetPlaces || {};
    const row = doc.unmetPlaces[key];
    if (row) { row.count += 1; row.last = new Date().toISOString(); return; }
    if (Object.keys(doc.unmetPlaces).length >= MAX_PLACES) return;
    doc.unmetPlaces[key] = { name, count: 1, last: new Date().toISOString() };
  });
}

/** Most-asked first. Takes the store document (inside store.read). */
function top(doc, n = 15) {
  return Object.values(doc.unmetPlaces || {}).sort((a, b) => b.count - a.count).slice(0, n).map(({ name, count }) => ({ name, count }));
}

module.exports = { record, top };
