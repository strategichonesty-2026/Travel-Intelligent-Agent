/**
 * Hotel and resort room prices from LiteAPI (Nuitee) (Phase 1, 2026-12-03).
 *
 * Access (checked 2026-12-03): free self-service account with a sandbox key; a production key needs
 * a credit card on file. Searching rates is free within their terms and a 5000:1 search-to-book
 * ratio; extra searching "may be billed". https://docs.liteapi.travel/reference/api-pricing-usage-costs
 *
 * Product decision (Gopu, 2026-12-03): free sources only. A sandbox key ("sand_..." prefix) is used
 * to prove the connection works, but sandbox rates are TEST DATA: they are never shown as a price
 * or counted in a total (same rule as Duffel test mode). Only a production key gives
 * VERIFIED_LIVE prices, and that needs Gopu's approval first.
 *
 * Request: POST https://api.liteapi.travel/v3.0/hotels/rates with header X-API-Key.
 * Response used: data[].hotelId, data[].roomTypes[].rates[].{name, boardName, retailRate.total[0]},
 * and hotels[] (name) when includeHotelData is true.
 */

const { gatedCall, readJson } = require('../providerGate');

const PROVIDER = 'LiteAPI';
const BASE = 'https://api.liteapi.travel/v3.0';
const WEEKLY_CAP = Number(process.env.LITEAPI_CALLS_PER_WEEK || 50);

function isConfigured() {
  return Boolean(process.env.LITEAPI_KEY);
}

function isSandbox() {
  return String(process.env.LITEAPI_KEY || '').startsWith('sand_');
}

function mode() {
  if (!isConfigured()) return 'OFF';
  return isSandbox() ? 'SANDBOX' : 'LIVE';
}

function occupancies(adults, children) {
  const rooms = Math.max(1, Math.ceil(adults / 2));
  const out = [];
  let left = adults;
  for (let i = 0; i < rooms; i += 1) {
    const a = Math.min(2, left);
    left -= a;
    out.push({ adults: Math.max(1, a), children: i === 0 ? Array.from({ length: children }, () => 10) : [] });
  }
  return out;
}

function normalize(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Cheapest rate per hotel: { hotelId, name, roomName, board, amount, currency, refundable }. */
function cheapestRates(body) {
  const names = new Map((body?.hotels || []).map((h) => [h.id, h.name]));
  const out = [];
  for (const h of body?.data || []) {
    let best = null;
    for (const rt of h.roomTypes || []) {
      for (const rate of rt.rates || []) {
        const t = Array.isArray(rate.retailRate?.total) ? rate.retailRate.total[0] : rate.retailRate?.total;
        const amount = Number(t?.amount);
        if (!Number.isFinite(amount)) continue;
        if (!best || amount < best.amount) {
          best = { hotelId: h.hotelId, name: names.get(h.hotelId) || h.hotelId, roomName: rate.name || null, board: rate.boardName || null, amount, currency: t.currency, refundable: rate.cancellationPolicies?.refundableTag || null };
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/**
 * Returns { mode, status, observation|null, rate|null, note }.
 * observation is VERIFIED_LIVE (basis total, whole stay, all rooms) only with a production key.
 */
async function hotelRate({ hotelSearch, checkin, checkout, adults = 2, children = 0, currency = 'USD', fetchImpl = fetch }) {
  const m = mode();
  if (m === 'OFF') return { mode: m, status: 'NOT_CONFIGURED', observation: null, rate: null, note: 'LiteAPI key not set.' };
  if (!hotelSearch?.city || !checkin || !checkout) return { mode: m, status: 'NOT_SEARCHED', observation: null, rate: null, note: 'Needs a city and dates.' };
  const body = {
    cityName: hotelSearch.city, countryCode: hotelSearch.countryCode,
    ...(hotelSearch.name ? { hotelName: hotelSearch.name } : {}),
    checkin, checkout, currency, guestNationality: 'US',
    occupancies: occupancies(adults, children), limit: 10, maxRatesPerHotel: 3, includeHotelData: true,
  };
  const res = await gatedCall({
    provider: PROVIDER,
    cacheKey: `liteapi:${m}:${hotelSearch.city}:${hotelSearch.name || '*'}:${checkin}:${checkout}:${adults}:${children}:${currency}`,
    ttlMs: 6 * 3600000,
    weeklyCap: WEEKLY_CAP,
    call: async () => {
      const r = await fetchImpl(`${BASE}/hotels/rates`, { method: 'POST', headers: { 'X-API-Key': process.env.LITEAPI_KEY, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      return cheapestRates(await readJson(r, PROVIDER));
    },
  });
  if (!res.data) return { mode: m, status: res.status, observation: null, rate: null, note: res.note };
  const wanted = hotelSearch.name ? normalize(hotelSearch.name) : null;
  const candidates = wanted ? res.data.filter((h) => normalize(h.name) === wanted || normalize(h.name).includes(wanted)) : res.data;
  if (!candidates.length) return { mode: m, status: 'NO_MATCH', observation: null, rate: null, note: hotelSearch.name ? `LiteAPI returned no rooms at ${hotelSearch.name} for these dates.` : 'LiteAPI returned no rooms for these dates.' };
  const rate = candidates.reduce((a, b) => (b.amount < a.amount ? b : a));
  if (m === 'SANDBOX') {
    return { mode: m, status: 'SANDBOX_ONLY', observation: null, rate, note: 'LiteAPI is connected in sandbox (test) mode. Test rates are never shown as prices.' };
  }
  return {
    mode: m,
    status: 'FOUND',
    rate,
    observation: {
      amount: rate.amount, currency: rate.currency, basis: 'total', status: 'VERIFIED_LIVE', provider: `LiteAPI (live room rate, ${rate.name})`,
      sourceUrl: null, observedAt: res.cachedAt, maxAgeDays: 1, taxesIncluded: null,
      note: `Cheapest room LiteAPI found for ${checkin} to ${checkout}: ${rate.roomName || 'room'}${rate.board ? `, ${rate.board}` : ''}${rate.refundable ? ` (${rate.refundable})` : ''}. Taxes and resort fees may be extra. Book on the hotel's own site or a booking site.`,
    },
    note: res.note,
  };
}

module.exports = { isConfigured, isSandbox, mode, hotelRate, cheapestRates, occupancies, PROVIDER };
