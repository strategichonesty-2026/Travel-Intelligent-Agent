/**
 * Tours and excursions from the Viator Partner API, Basic (affiliate) access (Phase 1, 2026-12-03).
 *
 * Access (checked 2026-12-03): a free Viator affiliate account gives Basic Access immediately
 * ("no costs to sign up"). Basic access covers product content and availability; the traveler
 * books on viator.com through the product link. https://partnerresources.viator.com/travel-commerce/affiliate/
 *
 * Request shapes follow Viator's "golden path" guide for Basic access:
 *   GET  /partner/v1/taxonomy/destinations     destination ids by name
 *   POST /partner/products/search              products for one destination
 * with headers exp-api-key, Accept: application/json;version=2.0, Accept-Language: en-US.
 *
 * Prices are Viator's "from" price per person, so they are ADVERTISED, never VERIFIED_LIVE.
 * Product content is refreshed at least hourly and ratings are credited "collected by Viator and
 * Tripadvisor", as Viator's partner guide asks. Product links come from the API for your key;
 * Viator attaches partner tracking to them (confirm on the first live call). Tours are ordered by
 * traveler rating, never by commission.
 * Off until VIATOR_API_KEY is set.
 */

const { gatedCall, readJson } = require('../providerGate');

const PROVIDER = 'Viator';
const BASE = 'https://api.viator.com/partner';
const WEEKLY_CAP = Number(process.env.VIATOR_CALLS_PER_WEEK || 100);

function isConfigured() {
  return Boolean(process.env.VIATOR_API_KEY);
}

function headers() {
  return {
    'exp-api-key': process.env.VIATOR_API_KEY,
    Accept: 'application/json;version=2.0',
    'Accept-Language': 'en-US',
    'Content-Type': 'application/json',
  };
}

function normalizeName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Destination id for a city name, from Viator's own list (cached 30 days). */
async function destinationId(name, { fetchImpl = fetch } = {}) {
  const res = await gatedCall({
    provider: PROVIDER,
    cacheKey: 'viator:destinations',
    ttlMs: 30 * 86400000,
    weeklyCap: WEEKLY_CAP,
    call: async () => {
      const r = await fetchImpl(`${BASE}/v1/taxonomy/destinations`, { headers: headers() });
      const body = await readJson(r, PROVIDER);
      const rows = Array.isArray(body?.data) ? body.data : Array.isArray(body?.destinations) ? body.destinations : [];
      // Keep only what we need so the cache stays small.
      return rows.map((d) => ({ id: d.destinationId ?? d.id, name: d.destinationName ?? d.name, type: d.destinationType ?? d.type })).filter((d) => d.id != null && d.name);
    },
  });
  if (!res.data) return { id: null, status: res.status, note: res.note };
  const wanted = normalizeName(name);
  const exact = res.data.filter((d) => normalizeName(d.name) === wanted);
  const pick = exact.find((d) => String(d.type).toUpperCase() === 'CITY') || exact[0] || null;
  return { id: pick ? pick.id : null, status: pick ? 'FOUND' : 'NO_DESTINATION', note: pick ? null : `Viator has no destination named ${name}.` };
}

/**
 * Returns { status, activities[], observation|null, note }.
 * activities: up to `count` products with title, from-price, rating and link.
 * observation: a per-person ADVERTISED price for "one excursion each", using the middle price of
 * the products found (not the cheapest, so the plan is not unrealistically low).
 */
async function searchActivities({ destination, currency = 'USD', count = 5, fetchImpl = fetch }) {
  if (!isConfigured()) return { status: 'NOT_CONFIGURED', activities: [], observation: null, note: 'Viator key not set.' };
  if (!destination) return { status: 'NOT_SEARCHED', activities: [], observation: null, note: 'No activity destination for this option.' };
  const dest = await destinationId(destination, { fetchImpl });
  if (dest.id == null) return { status: dest.status, activities: [], observation: null, note: dest.note };
  const res = await gatedCall({
    provider: PROVIDER,
    cacheKey: `viator:products:${dest.id}:${currency}:${count}`,
    // Viator's partner guide asks for product content to be refreshed at least hourly.
    ttlMs: 3600000,
    weeklyCap: WEEKLY_CAP,
    call: async () => {
      const r = await fetchImpl(`${BASE}/products/search`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          filtering: { destination: String(dest.id) },
          sorting: { sort: 'TRAVELER_RATING', order: 'DESCENDING' },
          pagination: { start: 1, count },
          currency,
        }),
      });
      const body = await readJson(r, PROVIDER);
      return (body?.products || []).map((p) => ({
        code: p.productCode,
        title: String(p.title || '').slice(0, 160),
        url: p.productUrl || null,
        fromPrice: Number(p.pricing?.summary?.fromPrice),
        currency: p.pricing?.currency || currency,
        rating: p.reviews?.combinedAverageRating ?? null,
        reviews: p.reviews?.totalReviews ?? null,
      })).filter((p) => p.title);
    },
  });
  if (!res.data) return { status: res.status, activities: [], observation: null, note: res.note };
  const activities = res.data.map((a) => ({ ...a, provider: 'Viator', observedAt: res.cachedAt, status: 'ADVERTISED', partnerLink: true, ratingCredit: 'Ratings collected by Viator and Tripadvisor' }));
  const priced = activities.filter((a) => Number.isFinite(a.fromPrice) && a.currency === currency).map((a) => a.fromPrice).sort((a, b) => a - b);
  const middle = priced.length ? priced[Math.floor((priced.length - 1) / 2)] : null;
  return {
    status: res.status === 'LIVE' || res.status === 'CACHED' ? 'FOUND' : res.status,
    destinationId: dest.id,
    activities,
    observation: middle == null ? null : {
      amount: middle, currency, basis: 'per_person', status: 'ADVERTISED', provider: `Viator (${destination} tours, "from" prices)`,
      sourceUrl: activities.find((a) => a.fromPrice === middle)?.url || null, observedAt: res.cachedAt, maxAgeDays: 14,
      note: `Middle "from" price of ${priced.length} top-rated ${destination} tours on Viator. Prices vary by date and group size.`,
    },
    note: res.note,
  };
}

module.exports = { isConfigured, searchActivities, destinationId, PROVIDER };
