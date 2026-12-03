/**
 * Provider Adapter Registry (Phase 1, 2026-12-03): one list of every outside source the app can
 * use, what it covers, whether it is switched on, and its access and cost terms as last checked.
 *
 * It describes the existing adapters; it does not replace them. The research planner and the
 * report's "Data sources" panel read it, so the customer always sees which providers were really
 * used and which were not (product principle: never claim a provider was searched when it was not).
 *
 * Terms change: re-check `termsUrl` before turning a provider on, and update `termsCheckedAt`.
 */

const flightsAdapter = require('./flights/flightsAdapter');
const hotelsAdapter = require('./hotels/hotelsAdapter');
const travelpayouts = require('./travelpayouts/travelpayoutsAdapter');
const viator = require('./viator/viatorAdapter');
const liteapi = require('./liteapi/liteapiAdapter');

const CHECKED = '2026-12-03';

const PROVIDERS = [
  {
    id: 'duffel', name: 'Duffel', products: ['flights'], envKeys: ['DUFFEL_ACCESS_TOKEN'],
    state: () => (flightsAdapter.isConfigured() ? 'CONNECTED (only live-mode offers count as verified)' : 'OFF'),
    priceStatus: 'VERIFIED_LIVE for live-mode offers only',
    access: 'Self-service. Live key needs card billing.', cost: 'About $0.005 per search beyond the free allowance; no booking fees (we never book). Live key ON HOLD by owner decision.',
    termsUrl: 'https://duffel.com/pricing', termsCheckedAt: '2026-11-30',
  },
  {
    id: 'travelpayouts', name: 'Aviasales via Travelpayouts', products: ['flights'], envKeys: ['TRAVELPAYOUTS_TOKEN', 'TRAVELPAYOUTS_MARKER'], affiliate: true,
    state: () => (travelpayouts.isConfigured() ? 'CONNECTED' : 'OFF'),
    priceStatus: 'ADVERTISED (recent fares other travelers saw, up to 7 days old)',
    access: 'Free account; token in Profile; Aviasales needs no brand approval. Partner ID must be in links.', cost: 'Free (no fee stated). Partner links may earn a commission; this never affects ranking.',
    termsUrl: 'https://support.travelpayouts.com/hc/en-us/articles/203956083-Requirements-for-Aviasales-data-API-access', termsCheckedAt: CHECKED,
  },
  {
    id: 'liteapi', name: 'LiteAPI (Nuitee)', products: ['hotels', 'resorts'], envKeys: ['LITEAPI_KEY'],
    state: () => ({ OFF: 'OFF', SANDBOX: 'SANDBOX (test data, never shown as a price)', LIVE: 'CONNECTED' }[liteapi.mode()]),
    priceStatus: 'VERIFIED_LIVE with a production key; sandbox results are ignored',
    access: 'Free self-service account and sandbox key. Production key needs a credit card.', cost: 'Rate search free within a 5000:1 search-to-book ratio; extra search may be billed. Production NOT approved (free sources only).',
    termsUrl: 'https://docs.liteapi.travel/reference/api-pricing-usage-costs', termsCheckedAt: CHECKED,
  },
  {
    id: 'google_places', name: 'Google Places', products: ['hotels'], envKeys: ['GOOGLE_PLACES_API_KEY'],
    state: () => (hotelsAdapter.isConfigured() ? 'CONNECTED (names and ratings, no prices)' : 'OFF'),
    priceStatus: 'No prices', access: 'Self-service Google Cloud key.', cost: 'Pay per use with a monthly free credit.',
    termsUrl: 'https://developers.google.com/maps/documentation/places/web-service/usage-and-billing', termsCheckedAt: '2026-11-30',
  },
  {
    id: 'viator', name: 'Viator', products: ['activities', 'excursions'], envKeys: ['VIATOR_API_KEY'], affiliate: true,
    state: () => (viator.isConfigured() ? 'CONNECTED' : 'OFF'),
    priceStatus: 'ADVERTISED ("from" prices per person)',
    access: 'Free affiliate account gives Basic API access immediately. Travelers book on viator.com. Content refreshed hourly; ratings credited to Viator and Tripadvisor.', cost: 'Free ("no costs to sign up"). Bookings may earn a commission; this never affects ranking.',
    termsUrl: 'https://partnerresources.viator.com/travel-commerce/affiliate/', termsCheckedAt: CHECKED,
  },
  {
    id: 'open_meteo', name: 'Open-Meteo', products: ['weather'], envKeys: [],
    state: () => 'ON (free, non-commercial terms)', priceStatus: 'No prices',
    access: 'No key. Free tier for non-commercial sites, under 10,000 calls a day. Data CC BY 4.0 with attribution.', cost: 'Free for personal use and an invite-only beta. A paid plan is needed before subscriptions or advertising.',
    termsUrl: 'https://open-meteo.com/en/terms', termsCheckedAt: CHECKED,
  },
  {
    id: 'catalog', name: 'Curated catalog (cruise and resort fares from cited pages)', products: ['cruises', 'resorts', 'hotels'], envKeys: [],
    state: () => 'ON', priceStatus: 'ADVERTISED or UNVERIFIED, each with source and date',
    access: 'Built in.', cost: 'Free.', termsUrl: null, termsCheckedAt: CHECKED,
  },
  {
    id: 'customer_quotes', name: 'Quotes you enter (for example from a travel agent)', products: ['flights', 'cruises', 'hotels', 'resorts', 'activities', 'fees'], envKeys: [],
    state: () => 'ON', priceStatus: 'ADVERTISED (a quote, not a live price)',
    access: 'Built in.', cost: 'Free.', termsUrl: null, termsCheckedAt: CHECKED,
  },
  {
    id: 'cruise_partner', name: 'Cruise fare feeds (Widgety, Traveltek, cruise lines)', products: ['cruises'], envKeys: [],
    state: () => 'NOT AVAILABLE', priceStatus: 'None',
    access: 'By request or sales contact, for travel businesses.', cost: 'Not stated.',
    termsUrl: 'https://widgety.org/cruise-api/', termsCheckedAt: CHECKED,
  },
  {
    id: 'booking_com', name: 'Booking.com Demand API', products: ['hotels'], envKeys: [],
    state: () => 'NOT AVAILABLE', priceStatus: 'None',
    access: 'Managed affiliate partners only, after a contract.', cost: 'Not stated.',
    termsUrl: 'https://developers.booking.com/demand/docs/getting-started/prerequisites', termsCheckedAt: CHECKED,
  },
];

/** The registry with each provider's current state, safe to show (no keys). */
function list() {
  return PROVIDERS.map(({ state, envKeys, ...p }) => ({ affiliate: false, ...p, envKeys: [...envKeys], state: state() }));
}

/** Plain-English coverage lines for one product type, e.g. 'flights'. */
function coverage(product) {
  return list().filter((p) => p.products.includes(product)).map((p) => `${p.name}: ${p.state}`);
}

module.exports = { list, coverage, PROVIDERS };
