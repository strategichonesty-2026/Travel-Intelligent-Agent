/**
 * The nine travel categories of the app, in one place. The homepage cards, the routing rules and
 * the category tabs all read this list, so a category is never described twice.
 *
 *   id        the existing dashboard tab id (/?tab=<id>); never rename, old links depend on it
 *   signals   words in a request that point to this category (checked on the request with
 *             "from <place>" phrases removed, so a departure city is never read as a destination)
 *   advisorTypes  which Advisor research types cover this category (cruise, resort, beach hotel);
 *             empty when the Advisor catalog has nothing for it
 *   service   which existing service researches it (shown in test evidence)
 *   climate   'warm' (warm in the Minnesota winter), 'cool' (mountains, Great Lakes) or 'near_home'
 *             (camping and drive-to stays). Used to keep discovery results relevant
 *             (Customer Test 1, 2026-12-03): a warm request never gets cool or near-home stays.
 */

const CATEGORIES = [
  {
    id: 'camping',
    climate: 'near_home',
    label: 'Camping',
    blurb: 'Researched campgrounds near home, checked site by site.',
    signals: [/\bcamp(ing|ground|grounds|site|sites|er|ers)?\b/i, /\btent\b/i, /\brv (site|park)s?\b/i],
    advisorTypes: [],
    service: 'campgroundService (researched favorites, strict qualification, seasons)',
  },
  {
    id: 'getaways',
    climate: 'near_home',
    label: 'Getaways',
    blurb: 'Cabins, lake homes, RVs and farm stays within driving distance.',
    signals: [/\b(cabins?|cottages?|lake ?houses?|lake ?homes?|farm ?stays?|vacation rentals?|getaway)\b/i, /\bwithin \d+(\.\d+)? ?(minutes?|mins?|hours?|hrs?)\b/i],
    advisorTypes: [],
    service: 'getawayService (Airbnb, Vrbo, Hipcamp, KOA and other sources; Recreation.gov when connected)',
  },
  {
    id: 'colorado',
    climate: 'cool',
    label: 'Colorado',
    blurb: 'Rocky Mountain road trips, scenic drives and hiking.',
    signals: [/\b(colorado|denver|rocky mountains?|rockies|estes park|aspen|vail|boulder|breckenridge|keystone|steamboat springs|winter park|telluride|copper mountain|crested butte|beaver creek|glenwood springs|durango)\b/i],
    advisorTypes: [],
    service: 'destinationDiscovery (curated catalog with seasonal fit)',
  },
  {
    id: 'niagara',
    climate: 'cool',
    label: 'Niagara Falls & Great Lakes',
    blurb: 'Niagara Falls and Great Lakes trips.',
    signals: [/\b(niagara|great lakes|lake superior|lake michigan|mackinac)\b/i],
    advisorTypes: [],
    service: 'destinationDiscovery (curated catalog with seasonal fit)',
  },
  {
    id: 'mexico',
    climate: 'warm',
    label: 'Mexico',
    blurb: 'Cancún and Riviera Maya beaches and all-inclusive resorts.',
    signals: [/\b(mexic(o|an)|canc[uú]n|riviera maya|playa del carmen|tulum|cabo|puerto vallarta)\b/i],
    advisorTypes: ['all_inclusive_resort'],
    service: 'Advisor research planner (researched resorts with full costs) + destinationDiscovery',
  },
  {
    id: 'socal',
    climate: 'warm',
    label: 'Southern California',
    blurb: 'San Diego and Southern California beaches.',
    signals: [/\b(san diego|southern california|socal|los angeles|la jolla|palm springs|orange county|santa monica|anaheim|disneyland)\b/i],
    advisorTypes: [],
    service: 'destinationDiscovery (curated catalog with seasonal fit)',
  },
  {
    id: 'florida',
    climate: 'warm',
    label: 'Florida',
    blurb: 'Florida beaches and family trips.',
    signals: [/\b(florida|miami|orlando|key west|florida keys|tampa|clearwater|naples|fort myers|destin|st\.? pete(rsburg)?)\b/i],
    advisorTypes: ['beach_hotel'],
    service: 'Advisor research planner (flight + beach hotel with full costs) + destinationDiscovery',
  },
  {
    id: 'southwest',
    climate: 'warm',
    label: 'Arizona & Nevada',
    blurb: 'Desert scenery, canyons and Las Vegas.',
    signals: [/\b(arizona|nevada|las vegas|vegas|phoenix|scottsdale|sedona|grand canyon|tucson|desert)\b/i],
    advisorTypes: [],
    service: 'destinationDiscovery (curated catalog with seasonal fit)',
  },
  {
    id: 'cruise',
    climate: 'warm',
    label: 'Cruise',
    blurb: 'Researched cruises with fares, fees and gratuities.',
    signals: [/\bcruis(e|es|ing|er|ers)\b/i],
    advisorTypes: ['cruise'],
    service: 'Advisor research planner (researched sailings, cabin categories, fees)',
  },
];

const BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

function getCategory(id) {
  return BY_ID[id] || null;
}

function categoryUrl(id) {
  return `/?tab=${encodeURIComponent(id)}`;
}

module.exports = { CATEGORIES, getCategory, categoryUrl };
