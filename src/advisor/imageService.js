/**
 * Reusable image service: retrieves, validates, caches and associates photos with travel subjects
 * (ships, resorts, hotels, destinations, ports, activities).
 *
 * Association rules (spec section 4E):
 * - EXACT_SUBJECT: photo comes from a curated Wikimedia Commons category that names this exact
 *   ship/property/place. Only these may be shown as "this ship" / "this resort".
 * - DESTINATION: photo of the destination area (e.g. Cancun hotel-zone beach), not the property.
 * - ILLUSTRATIVE: keyword stock photo (Unsplash/Pexels) or a generic category (e.g. cruise cabins
 *   in general). Always labeled "Illustrative — not this property".
 * - When nothing valid is found, the card shows a labeled placeholder. Nothing is silently swapped.
 * No AI-generated images are used anywhere.
 *
 * Every image record keeps: url/srcset, provider, source page, attribution, license, subject,
 * category, alt text, retrieval timestamp, validity status and match level.
 */

const store = require('./store');
const commons = require('../adapters/images/wikimediaCommons');
const stock = require('../adapters/images/stockPhotos');
const usageMeter = require('./usageMeter');

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // image metadata refreshed monthly
const FAILURE_TTL_MS = 6 * 60 * 60 * 1000; // retry failed lookups after 6 hours

const MATCH = { EXACT_SUBJECT: 'EXACT_SUBJECT', DESTINATION: 'DESTINATION', ILLUSTRATIVE: 'ILLUSTRATIVE' };
const VALIDITY = { VALID: 'VALID', INVALID: 'INVALID', UNCHECKED: 'UNCHECKED' };

const ALLOWED_IMAGE_HOSTS = ['upload.wikimedia.org', 'images.unsplash.com', 'images.pexels.com'];

function isAllowedImageUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && ALLOWED_IMAGE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

function isSafeLink(u) {
  try {
    return new URL(u).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Validates a provider candidate and turns it into a stored image record (or explains why not). */
function toRecord(candidate, spec, subject, retrievedAt) {
  const problems = [];
  if (!isAllowedImageUrl(candidate.url)) problems.push('image host not allowed or not https');
  if (!candidate.licenseOk) problems.push(`license not cleared for commercial use (${candidate.license || 'unknown'})`);
  if (candidate.sourcePage && !isSafeLink(candidate.sourcePage)) problems.push('source page is not https');
  if (!candidate.attribution) problems.push('missing attribution');
  const label = {
    [MATCH.EXACT_SUBJECT]: `Photo of ${subject.name}`,
    [MATCH.DESTINATION]: `Destination photo: ${spec.caption || subject.name}`,
    [MATCH.ILLUSTRATIVE]: `Illustrative — not ${subject.name}`,
  }[spec.match];
  return {
    id: `${candidate.provider}:${candidate.providerImageId}`,
    url: candidate.url,
    srcset: candidate.srcset || null,
    width: candidate.width || null,
    height: candidate.height || null,
    provider: candidate.provider,
    sourcePage: candidate.sourcePage || null,
    attribution: candidate.attribution,
    license: candidate.license || null,
    licenseUrl: candidate.licenseUrl || null,
    subjectType: subject.type,
    subjectId: subject.id,
    subjectName: subject.name,
    category: spec.category,
    match: spec.match,
    label,
    altText: `${spec.caption || spec.category.replace(/_/g, ' ')} — ${subject.name}${candidate.description ? `. ${candidate.description.slice(0, 120)}` : ''}`,
    retrievedAt,
    validity: problems.length ? VALIDITY.INVALID : VALIDITY.VALID,
    problems,
    downloadLocation: candidate.downloadLocation || null,
  };
}

async function fetchForSpec(spec, subject, { fetchImpl }) {
  if (spec.source === 'commons') {
    usageMeter.recordProviderCall('Wikimedia Commons');
    const res = await commons.listCategoryImages(spec.commonsCategory, { limit: spec.limit || 3, fetchImpl });
    if (!res.ok) {
      usageMeter.recordProviderError('Wikimedia Commons', res.error);
      // Surface the failure so the card says "service unreachable" rather than "no photo exists".
      if (!res.images?.length) throw new Error(res.error || 'Wikimedia Commons request failed');
    }
    return res.images || [];
  }
  if (spec.source === 'stock') {
    // Stock photos are always illustrative, whatever the spec says.
    const s = { ...spec, match: MATCH.ILLUSTRATIVE };
    const un = await stock.searchUnsplash(spec.query, { perPage: spec.limit || 2, fetchImpl });
    if (un.images?.length) return un.images.map((i) => ({ ...i, _spec: s }));
    const px = await stock.searchPexels(spec.query, { perPage: spec.limit || 2, fetchImpl });
    return (px.images || []).map((i) => ({ ...i, _spec: s }));
  }
  return [];
}

function cacheKey(subject) {
  return `${subject.type}:${subject.id}`;
}

/**
 * subject: { type, id, name, imageSpecs: [{ source:'commons', commonsCategory, category, match, caption, limit } | { source:'stock', query, category, caption }] }
 * Returns { images: [record...], status: 'FOUND'|'NONE'|'ERROR', fromCache, checkedAt }.
 */
async function getImagesForSubject(subject, { fetchImpl = fetch, maxImages = 6, now = Date.now() } = {}) {
  const key = cacheKey(subject);
  const cached = store.read((doc) => doc.images[key]);
  if (cached) {
    const age = now - new Date(cached.checkedAt).getTime();
    const ttl = cached.status === 'FOUND' ? CACHE_TTL_MS : FAILURE_TTL_MS;
    if (age < ttl) return { ...cached, fromCache: true };
  }
  const checkedAt = new Date(now).toISOString();
  const records = [];
  const seen = new Set();
  let hadError = false;
  for (const spec of subject.imageSpecs || []) {
    if (records.length >= maxImages) break;
    let candidates = [];
    try {
      candidates = await fetchForSpec(spec, subject, { fetchImpl });
    } catch {
      hadError = true;
    }
    for (const c of candidates) {
      const rec = toRecord(c, c._spec || spec, subject, checkedAt);
      if (seen.has(rec.id) || rec.validity !== VALIDITY.VALID) continue;
      seen.add(rec.id);
      records.push(rec);
      if (rec.downloadLocation) stock.trackUnsplashUse(rec.downloadLocation, { fetchImpl });
      if (records.length >= maxImages) break;
    }
  }
  const result = { images: records, status: records.length ? 'FOUND' : hadError ? 'ERROR' : 'NONE', checkedAt };
  store.update((doc) => {
    doc.images[key] = result;
  });
  return { ...result, fromCache: false };
}

/** Admin/test helper: mark an image broken (e.g. reported by the browser) so it is not shown again. */
function markImageInvalid(subjectKey, imageId, reason) {
  return store.update((doc) => {
    const entry = doc.images[subjectKey];
    const img = entry?.images?.find((i) => i.id === imageId);
    if (!img) return false;
    img.validity = VALIDITY.INVALID;
    img.problems = [...(img.problems || []), reason || 'reported broken'];
    entry.images = entry.images.filter((i) => i.validity === VALIDITY.VALID);
    return true;
  });
}

module.exports = { getImagesForSubject, toRecord, isAllowedImageUrl, markImageInvalid, cacheKey, MATCH, VALIDITY, ALLOWED_IMAGE_HOSTS };
