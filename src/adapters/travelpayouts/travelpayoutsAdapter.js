/**
 * Typical round-trip fares from the Travelpayouts / Aviasales Data API (Phase 1, 2026-12-03).
 *
 * Access (checked 2026-12-03): a free Travelpayouts account gives an API token in Profile; the
 * Aviasales brand needs no approval. https://support.travelpayouts.com/hc/en-us/articles/203956083
 *
 * What this data IS: prices other travelers saw in Aviasales searches in the last few days
 * ("cached for 7 days", per the docs), for a month or a date. What it is NOT: a live quote for our
 * traveler. So every price is ADVERTISED (never VERIFIED_LIVE), carries its departure date, the
 * time we fetched it and a link to Aviasales where the traveler checks the real price.
 *
 * Price basis: the docs do not say whether `price` is per passenger. Aviasales shows one-adult
 * fares, so we count it per traveler and say so in the note. Confirm on the first live call.
 *
 * Off until TRAVELPAYOUTS_TOKEN is set. TRAVELPAYOUTS_MARKER (partner ID) is added to Aviasales links
 * when set. No booking happens here; the link goes to Aviasales.
 */

const { gatedCall, readJson } = require('../providerGate');

const PROVIDER = 'Travelpayouts';
const BASE = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
const WEEKLY_CAP = Number(process.env.TRAVELPAYOUTS_CALLS_PER_WEEK || 200);

function isConfigured() {
  return Boolean(process.env.TRAVELPAYOUTS_TOKEN);
}

function monthOf(iso) {
  return String(iso || '').slice(0, 7);
}

/** Builds the request URL (token goes in a header, not the URL, so it never lands in logs). */
function buildUrl({ origin, destination, departDate, returnDate, currency = 'usd' }) {
  const q = new URLSearchParams({
    origin, destination,
    departure_at: monthOf(departDate),
    return_at: monthOf(returnDate),
    one_way: 'false', currency: currency.toLowerCase(), market: 'us', sorting: 'price', limit: '30',
  });
  return `${BASE}?${q}`;
}

/**
 * Travelpayouts requires the partner ID ("marker") in links to its brands. It only tracks a
 * possible commission; it never changes which fare is shown or how trips are ranked.
 */
function withMarker(url) {
  const marker = String(process.env.TRAVELPAYOUTS_MARKER || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(marker)) return url;
  const u = new URL(url);
  u.searchParams.set('marker', marker);
  return u.toString();
}

/**
 * Picks the cheapest fare whose departure is within `toleranceDays` of the wanted date and whose
 * return is not before the wanted return. Returns null when nothing fits.
 */
function pickFare(rows, { departDate, returnDate, toleranceDays = 3 }) {
  const want = new Date(`${departDate}T00:00:00Z`).getTime();
  const fits = (rows || []).filter((r) => {
    if (!Number.isFinite(Number(r.price)) || !r.departure_at) return false;
    const dep = new Date(r.departure_at).getTime();
    if (Math.abs(dep - want) > toleranceDays * 86400000) return false;
    if (returnDate && r.return_at && String(r.return_at).slice(0, 10) < returnDate) return false;
    return true;
  });
  if (!fits.length) return null;
  return fits.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a));
}

/**
 * Returns { status, observation|null, note, fare|null }. observation is an ADVERTISED
 * PriceObservation per traveler, or null when nothing fits the dates.
 */
async function typicalFare({ origin, destination, departDate, returnDate, currency = 'USD', fetchImpl = fetch }) {
  if (!isConfigured()) return { status: 'NOT_CONFIGURED', observation: null, note: 'Travelpayouts token not set.' };
  if (!origin || !destination || !departDate) return { status: 'NOT_SEARCHED', observation: null, note: 'Needs origin, destination and dates.' };
  const url = buildUrl({ origin, destination, departDate, returnDate, currency });
  const res = await gatedCall({
    provider: PROVIDER,
    cacheKey: `travelpayouts:${origin}:${destination}:${monthOf(departDate)}:${monthOf(returnDate)}:${currency}`,
    ttlMs: 24 * 3600000,
    weeklyCap: WEEKLY_CAP,
    call: async () => {
      const r = await fetchImpl(url, { headers: { 'X-Access-Token': process.env.TRAVELPAYOUTS_TOKEN, Accept: 'application/json' } });
      const body = await readJson(r, PROVIDER);
      if (body && body.success === false) throw new Error(`${PROVIDER}: ${body.error || 'request refused'}`);
      return { rows: Array.isArray(body?.data) ? body.data : [], currency: String(body?.currency || currency).toUpperCase() };
    },
  });
  if (!res.data) return { status: res.status, observation: null, note: res.note };
  const fare = pickFare(res.data.rows, { departDate, returnDate });
  if (!fare) return { status: 'NO_MATCH', observation: null, note: `No recent Aviasales fare ${origin}→${destination} within 3 days of ${departDate}.`, source: res.status };
  const link = withMarker(fare.link ? `https://www.aviasales.com${String(fare.link).startsWith('/') ? '' : '/'}${fare.link}` : `https://www.aviasales.com/search/${origin}${departDate.slice(8, 10)}${departDate.slice(5, 7)}${destination}1`);
  return {
    status: res.status === 'LIVE' || res.status === 'CACHED' ? 'FOUND' : res.status,
    fare,
    observation: {
      amount: Number(fare.price),
      currency: res.data.currency,
      basis: 'per_person',
      status: 'ADVERTISED',
      provider: 'Aviasales via Travelpayouts (recent fare, not live)',
      sourceUrl: link,
      observedAt: res.cachedAt,
      maxAgeDays: 7,
      taxesIncluded: true,
      partnerLink: Boolean(process.env.TRAVELPAYOUTS_MARKER),
      note: `Advertised fare, not live: other travelers saw it in Aviasales searches up to 7 days before we fetched it on ${String(res.cachedAt).slice(0, 10)}. ${fare.airline || 'Airline'} ${String(fare.departure_at).slice(0, 10)} → ${String(fare.return_at || '').slice(0, 10)}, ${fare.transfers ?? '?'} stop(s). Counted per traveler. Bags usually extra. Check the live price on Aviasales before booking.`,
    },
    note: res.note,
  };
}

module.exports = { isConfigured, typicalFare, buildUrl, pickFare, withMarker, PROVIDER };
