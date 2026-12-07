/**
 * Cruise sailings: the ONE file to refresh (owner request 2026-12-07: "I don't want a monthly fix").
 *
 * This file is PERISHABLE DATA only. All the thinking (month and nights matching, Easter and spring
 * break, booking dates, the budget table) lives in src/views/cruiseTrip.js and works for any year.
 *
 * How the app treats this data, by itself, with no code change:
 *   - A sailing whose date has passed is hidden.
 *   - A fare older than FARE_MAX_AGE_DAYS (from `checked`) is NOT shown as a price: the page says
 *     "Fare may have changed: check the live price" with the official link, and leaves it out of
 *     the total.
 *   - When no sailing matches the customer's month and nights, the page says so plainly and shows
 *     official search links. It never shows other months or other lengths instead.
 *
 * To refresh (about 10 minutes, see docs/FUTURE_IMPROVEMENTS.md "Cruise sailings"):
 *   1. Run `npm run data:cruise-check` to see which sailings are past or stale.
 *   2. For each sailing, open `source.url`, copy the lowest inside / ocean view / balcony fare per
 *      person and set `checked` to today's date. Remove past sailings; add new ones in the same shape.
 *   3. Set DATA_CHECKED to today and run `npm test`.
 *
 * Fares: "Advertised" lowest fare per person, double occupancy, as listed on the source page on the
 * `checked` date. Taxes and port fees are NOT included (the source does not say), so the budget
 * table shows them as Missing. Nothing here is a live or verified price.
 */

const DATA_CHECKED = '2026-12-07';
/** A fare older than this is shown as "may have changed", not as a price. */
const FARE_MAX_AGE_DAYS = 14;
/** The whole file should be looked at again after this many days (test and script warn). */
const REFRESH_EVERY_DAYS = 45;

/**
 * Departure ports. `airports`: where to fly. `transferPerRide`: app planning figure for one ride
 * airport <-> port for two people (Estimate), null when we have no figure (shown as Missing).
 */
const PORTS = {
  galveston: {
    name: 'Galveston, Texas', short: 'Galveston', airports: ['HOU', 'IAH'], flyTo: 'Houston (HOU or IAH)',
    transferPerRide: 150, transferNote: 'Galveston is about 1 hour from Houston Hobby (HOU) and about 1 hour 15 minutes from Houston Bush (IAH). Planning figure for a shuttle or car ride for two, each way.',
    note: 'Often the cheapest fares, but the longest trip from Minneapolis: a flight to Houston plus about an hour by road.',
  },
  miami: {
    name: 'Miami, Florida', short: 'Miami', airports: ['MIA'], flyTo: 'Miami (MIA)',
    transferPerRide: 45, transferNote: 'PortMiami is about 20 to 30 minutes from Miami airport. Planning figure for one taxi or rideshare, each way.',
    note: 'Nonstop flights from Minneapolis are common, and the port is close to the airport.',
  },
  'port-canaveral': {
    name: 'Port Canaveral (Orlando), Florida', short: 'Port Canaveral', airports: ['MCO'], flyTo: 'Orlando (MCO)',
    transferPerRide: 65, transferSource: 'https://www.royalcaribbeanblog.com/2026/04/29/airport-canaveral-orlando-cruise-shuttle-review',
    transferNote: 'Port Canaveral is about 45 minutes to 1 hour from Orlando airport. A shared shuttle was reported at $64.90 per person round trip (2026); rideshare about $70 to $100 each way. Planning figure for two people, each way.',
    note: 'Fly to Orlando, then about 45 minutes to 1 hour by road to the port.',
  },
};

/**
 * Round-trip flight planning figures per person from a home airport to the port's airport.
 * Kayak route pages (typical round-trip range and the March median), read on DATA_CHECKED from
 * the stored copies dated in `seen`. Always an Estimate, never a price for the customer's dates.
 */
const FLIGHT_ESTIMATES = {
  'MSP-MIA': { low: 279, high: 469, peakMonth: 'March', peakMedian: 427, source: 'https://www.kayak.com/flight-routes/Minneapolis-St-Paul-MSP/Miami-MIA', seen: '2026-10-22' },
  'MSP-MCO': { low: 225, high: 411, peakMonth: 'March', peakMedian: 378, source: 'https://www.kayak.com/flight-routes/Minneapolis-St-Paul-MSP/Orlando-MCO', seen: '2026-10-16' },
  'MSP-HOU': { low: 274, high: 428, peakMonth: 'March', peakMedian: 386, source: 'https://www.kayak.com/flight-routes/Minneapolis-St-Paul-MSP/Houston-HO1', seen: '2026-10-21' },
};

/** Daily gratuities per person (Estimate, sourced; same figures as the Advisor catalog). */
const GRATUITY = {
  'MSC Cruises': { perPersonPerDay: 17, source: 'https://www.cruisedirect.com/faq/gratuities-tipping/how-much-are-gratuities/msc-cruises', note: 'MSC calls it a hotel service charge, added to your onboard account each day.' },
  'Carnival Cruise Line': { perPersonPerDay: 17, source: 'https://www.cruisehive.com/carnival-increasing-gratuities-and-drink-package-cost-in-april-2026/198818', note: 'Added to your onboard account each day.' },
  'Royal Caribbean': { perPersonPerDay: 18.5, source: 'https://cruiseindustrynews.com/cruise-news/2024/10/royal-caribbean-to-raise-daily-gratuities/', note: 'Standard cabins; added to your onboard account each day.' },
};

/** Official cruise line pages (search and ship pages). */
const LINES = {
  'MSC Cruises': { search: 'https://www.msccruisesusa.com/cruise/destinations/caribbean' },
  'Carnival Cruise Line': { search: 'https://www.carnival.com/cruise-search' },
  'Royal Caribbean': { search: 'https://www.royalcaribbean.com/cruises' },
};

const SOURCE_NAME = 'Gangwaze (fare listing)';
const shipPage = {
  'MSC Seascape': 'https://www.msccruisesusa.com/cruise/ships/msc-seascape/itineraries',
  'MSC World America': 'https://www.msccruisesusa.com/cruise/ships/msc-world-america/itineraries',
  'Symphony of the Seas': 'https://www.royalcaribbean.com/cruise-ships/symphony-of-the-seas',
  'Harmony of the Seas': 'https://www.royalcaribbean.com/cruise-ships/harmony-of-the-seas',
  'Carnival Venezia': 'https://www.carnival.com/cruise-ships/carnival-venezia',
  'Carnival Dream': 'https://www.carnival.com/cruise-ships/carnival-dream',
};

function sailing(o) {
  return { region: 'caribbean', ...o, official: shipPage[o.ship], source: { name: SOURCE_NAME, url: o.sourceUrl } };
}

/**
 * Sailings. fares: lowest advertised per person (USD) by cabin, as listed on `sourceUrl` on `checked`.
 * `checked` is the date the listing was read (the stored copy's date when the page came from one).
 */
const SAILINGS = [
  sailing({ id: 'msc-seascape-2027-03-07', line: 'MSC Cruises', ship: 'MSC Seascape', depart: '2027-03-07', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Costa Maya, Mexico', 'Roatán (Coxen Hole), Honduras', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 544, oceanview: 730, balcony: 741 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-seascape/2027-03-07/7-nights' }),
  sailing({ id: 'symphony-2027-03-07', line: 'Royal Caribbean', ship: 'Symphony of the Seas', depart: '2027-03-07', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Roatán (Coxen Hole), Honduras', 'Costa Maya, Mexico', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 791, oceanview: 1314, balcony: 1046 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/royal-caribbean/symphony-of-the-seas/2027-03-07/7-nights' }),
  sailing({ id: 'msc-world-america-2027-03-06', line: 'MSC Cruises', ship: 'MSC World America', depart: '2027-03-06', nights: 7, port: 'miami', route: 'Eastern Caribbean', stops: ['Puerto Plata, Dominican Republic', 'San Juan, Puerto Rico', 'Ocean Cay (MSC private island), Bahamas'], seaDays: 3, fares: { inside: 644, oceanview: 1074, balcony: 1065 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-world-america/2027-03-06/7-nights' }),
  sailing({ id: 'carnival-venezia-2027-03-14', line: 'Carnival Cruise Line', ship: 'Carnival Venezia', depart: '2027-03-14', nights: 7, port: 'port-canaveral', route: 'Western Caribbean', stops: ['Celebration Key (Carnival private destination), Bahamas', 'Cozumel, Mexico', 'Mahogany Bay (Roatán), Honduras'], seaDays: 3, fares: { inside: 420, oceanview: 610, balcony: 735 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/carnival-cruise-lines/carnival-venezia/2027-03-14/7-nights' }),
  sailing({ id: 'msc-seascape-2027-03-14', line: 'MSC Cruises', ship: 'MSC Seascape', depart: '2027-03-14', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Costa Maya, Mexico', 'Roatán (Coxen Hole), Honduras', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 656, oceanview: 786, balcony: 876 }, checked: '2026-12-02', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-seascape/2027-03-14/7-nights' }),
  sailing({ id: 'carnival-dream-2027-03-20', line: 'Carnival Cruise Line', ship: 'Carnival Dream', depart: '2027-03-20', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Montego Bay, Jamaica', 'George Town, Grand Cayman', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 768, oceanview: 1033, balcony: 1293 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/carnival-cruise-lines/carnival-dream/2027-03-20/7-nights' }),
  sailing({ id: 'msc-seascape-2027-03-21', line: 'MSC Cruises', ship: 'MSC Seascape', depart: '2027-03-21', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Costa Maya, Mexico', 'Roatán (Coxen Hole), Honduras', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 446, oceanview: 622, balcony: 661 }, checked: '2026-11-22', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-seascape/2027-03-21/7-nights' }),
  sailing({ id: 'harmony-2027-03-27', line: 'Royal Caribbean', ship: 'Harmony of the Seas', depart: '2027-03-27', nights: 7, port: 'port-canaveral', route: 'Eastern Caribbean', stops: ['Philipsburg, St. Maarten', 'San Juan, Puerto Rico', 'Perfect Day at CocoCay (Royal Caribbean private island), Bahamas'], seaDays: 3, fares: { inside: 922, oceanview: 1319, balcony: 1240 }, checked: '2026-11-29', sourceUrl: 'https://gangwaze.com/cruise-lines/royal-caribbean/harmony-of-the-seas/2027-03-27/7-nights' }),
  sailing({ id: 'msc-world-america-2027-03-27', line: 'MSC Cruises', ship: 'MSC World America', depart: '2027-03-27', nights: 7, port: 'miami', route: 'Western Caribbean', stops: ['Roatán (Coxen Hole), Honduras', 'Costa Maya, Mexico', 'Cozumel, Mexico', 'Ocean Cay (MSC private island), Bahamas'], seaDays: 2, fares: { inside: 765, oceanview: 1029, balcony: 1166 }, checked: '2026-12-02', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-world-america/2027-03-27/7-nights' }),
  sailing({ id: 'msc-seascape-2027-03-28', line: 'MSC Cruises', ship: 'MSC Seascape', depart: '2027-03-28', nights: 7, port: 'galveston', route: 'Western Caribbean', stops: ['Costa Maya, Mexico', 'Roatán (Coxen Hole), Honduras', 'Cozumel, Mexico'], seaDays: 3, fares: { inside: 450, oceanview: 695, balcony: 695 }, checked: '2026-12-07', sourceUrl: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-seascape/2027-03-28/7-nights' }),
];

/**
 * Extras that catch people out (planning figures, not quotes). Amounts are per person unless said.
 * excursion, drinks by the glass, Wi-Fi and the pre-cruise hotel night are the Advisor's planning
 * figures (src/data/advisorCatalog.js PLANNING_ALLOWANCES). The drink package figure is the
 * advertised price per person per day of the main alcohol package, plus the line's service charge,
 * from the source below (Carnival CHEERS $69.95 + 20%, Royal Caribbean Deluxe $55-120 + 18%,
 * MSC Premium Extra about $85 with service included); per day x nights gives the range shown.
 */
const EXTRAS = {
  excursionPerPerson: 90,
  drinksPerPersonPerDay: 30,
  wifiPerPersonPerDay: 20,
  preCruiseHotelPerRoom: 190,
  drinkPackagePerDay: { low: 65, high: 140, source: 'https://cruisefever.net/cruise-drink-packages-prices-of-7-cruise-lines-compared/', seen: '2026-12-07' },
};

module.exports = { DATA_CHECKED, FARE_MAX_AGE_DAYS, REFRESH_EVERY_DAYS, PORTS, FLIGHT_ESTIMATES, GRATUITY, LINES, SAILINGS, EXTRAS };
