'use strict';
/**
 * Friendly trip addresses: /trip/june-2027-from-dfw instead of /advisor/trips/<long code> (owner request 2026-12-10).
 * A name is only looked up among the signed-in customer's OWN trips, so it opens nothing for anyone else.
 * Two trips with the same name get -2, -3 ... in the order they were made, so a name never changes.
 */
const store = require('./store');

function baseSlug(title) {
  const s = String(title || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');
  return s || 'trip';
}

/** [{ id, slug }] for one owner's trips, oldest first. */
function slugsFor(ownerKey) {
  return store.read((doc) => {
    const mine = Object.values(doc.trips || {}).filter((t) => t.ownerKey === ownerKey)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id)));
    const seen = {};
    return mine.map((t) => {
      const base = baseSlug(t.title);
      seen[base] = (seen[base] || 0) + 1;
      return { id: t.id, slug: seen[base] === 1 ? base : `${base}-${seen[base]}` };
    });
  });
}

const slugOf = (ownerKey, id) => slugsFor(ownerKey).find((s) => s.id === id)?.slug || null;
const idOf = (ownerKey, slug) => slugsFor(ownerKey).find((s) => s.slug === slug)?.id || null;

module.exports = { baseSlug, slugOf, idOf };
