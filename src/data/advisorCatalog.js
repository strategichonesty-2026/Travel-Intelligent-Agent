/**
 * Advisor catalog: real vacation products, places and facts the research planner can choose
 * from. NOTHING here is live inventory. Each fact carries its source and the date it was seen,
 * and each price is a PriceObservation with an honest status (see src/advisor/evidence.js):
 *
 *   ADVERTISED  — a published price we read on a named page, for the stated dates/category only.
 *   ESTIMATED   — a published policy rate (e.g. gratuity per night) or a planning allowance.
 *   UNVERIFIED  — no trustworthy number found; the dashboard says so and links to check.
 *
 * Research date for every observation below: 2026-12-01, read from the linked pages. Prices are
 * the page's own numbers; where a page was ambiguous (per person vs per cabin) the note says so
 * and the cost engine uses the more expensive reading.
 *
 * Planning allowances (PLANNING_ALLOWANCES) are app defaults for costs no provider quotes (taxi
 * fares, spending money). They are always ESTIMATED, labeled "planning allowance — not a quote",
 * and editable here in one place.
 *
 * Coordinates are real locations; property pins are approximate (marked so on the map).
 * Image specs point at curated Wikimedia Commons categories that name the exact subject
 * (category names verified on commons.wikimedia.org on 2026-12-01).
 */

const RESEARCHED_AT = '2026-12-01';

const PLACES = {
  MSP: { name: 'Minneapolis–St. Paul International Airport (MSP)', lat: 44.8848, lon: -93.2223, kind: 'airport' },
  MIA: { name: 'Miami International Airport (MIA)', lat: 25.7959, lon: -80.287, kind: 'airport' },
  CUN: { name: 'Cancún International Airport (CUN)', lat: 21.0365, lon: -86.8771, kind: 'airport' },
  IAH: { name: 'Houston George Bush Intercontinental (IAH)', lat: 29.9902, lon: -95.3368, kind: 'airport' },
  ORD: { name: "Chicago O'Hare (ORD)", lat: 41.9742, lon: -87.9073, kind: 'airport' },
  PORTMIAMI: { name: 'PortMiami cruise terminals', lat: 25.7781, lon: -80.1794, kind: 'port' },
  NASSAU: { name: 'Nassau, Bahamas (Prince George Wharf)', lat: 25.08, lon: -77.342, kind: 'port' },
  OCEAN_CAY: { name: 'Ocean Cay MSC Marine Reserve, Bahamas', lat: 25.427, lon: -79.206, kind: 'port' },
  GALVESTON: { name: 'Port of Galveston cruise terminals', lat: 29.31, lon: -94.792, kind: 'port' },
  CANCUN_HOTEL_ZONE: { name: 'Cancún Hotel Zone', lat: 21.136, lon: -86.744, kind: 'area', approximate: true },
  PLAYA_DELFINES: { name: 'Playa Delfines, Cancún', lat: 21.0605, lon: -86.7808, kind: 'beach' },
  SOUTH_BEACH: { name: 'South Beach, Miami Beach', lat: 25.7826, lon: -80.1341, kind: 'beach' },
};

// Climate lookups (Open-Meteo) use these points.
const CLIMATE_POINTS = {
  bahamas: { name: 'Nassau, Bahamas', lat: 25.06, lon: -77.35 },
  cancun: { name: 'Cancún, Mexico', lat: 21.16, lon: -86.85 },
  galveston: { name: 'Galveston / Western Caribbean departure', lat: 29.3, lon: -94.8 },
  miami_beach: { name: 'Miami Beach, Florida', lat: 25.79, lon: -80.13 },
};

const ADVISORIES = {
  bahamas: { country: 'The Bahamas', url: 'https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/bahamas-travel-advisory.html' },
  mexico: { country: 'Mexico (check the Quintana Roo state entry)', url: 'https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/mexico-travel-advisory.html' },
  usa: null,
};

const DOCUMENTS = {
  closed_loop_cruise: {
    text: 'US citizens on a cruise that starts and ends at the same US port ("closed loop") may be able to sail with a birth certificate and government photo ID, but a passport book is strongly recommended in case you must fly home from abroad. Confirm with the cruise line.',
    url: 'https://www.cbp.gov/travel/us-citizens/western-hemisphere-travel-initiative',
  },
  mexico_flight: {
    text: 'Flying to Mexico requires a valid passport book for US citizens.',
    url: 'https://travel.state.gov/content/travel/en/international-travel/International-Travel-Country-Information-Pages/Mexico.html',
  },
  domestic: { text: 'Domestic US trip: a REAL ID–compliant license or passport is needed to fly.', url: 'https://www.tsa.gov/real-id' },
};

// Planning allowances: NOT quotes. Shown as ESTIMATED with this label. Amounts in USD.
const PLANNING_ALLOWANCES = {
  airport_transfer_per_ride: { amount: 45, basis: 'per_ride', note: 'Planning allowance for one taxi/rideshare/shuttle ride (no provider quote).' },
  pre_cruise_hotel_per_room_night: { amount: 190, basis: 'per_room_per_night', note: 'Planning allowance for one pre-cruise night near the port (no provider quote). Flying in the day before is strongly advised.' },
  resort_tips_per_person_per_night: { amount: 5, basis: 'per_person_per_night', note: 'Optional tipping allowance at an all-inclusive (app planning figure).' },
  spending_per_person_per_day: { amount: 25, basis: 'per_person_per_night', note: 'Spending money for snacks, souvenirs and extras (app planning figure).' },
  excursion_per_person: { amount: 90, basis: 'per_person', note: 'One optional excursion per person (app planning figure; prices vary widely).' },
  travel_insurance_rate: { rate: 0.06, note: 'Optional travel insurance, planned at about 6% of trip cost (typical comprehensive policies run roughly 4–10%; not a quote).' },
  // Optional extras added in Phase 1 (2026-12-03). Planning figures, never quotes.
  seat_selection_per_person: { amount: 50, basis: 'per_person', note: 'Choosing seats on basic fares, both ways (app planning figure; often $15–40 per flight). Free seats are assigned at check-in.' },
  cruise_wifi_per_person_per_day: { amount: 20, basis: 'per_person_per_night', note: 'Cruise ship internet, one device per person (app planning figure; lines sell daily or voyage packages).' },
  cruise_drinks_per_person_per_day: { amount: 30, basis: 'per_person_per_night', note: 'Drinks not included in the cruise fare, such as soda, coffee drinks, beer or cocktails (app planning figure; drink packages cost more).' },
  rental_car_per_day: { amount: 55, basis: 'per_day', note: 'Compact rental car per day including typical taxes (app planning figure, not a quote).' },
  car_fuel_and_parking_per_day: { amount: 25, basis: 'per_day', note: 'Fuel and hotel or beach parking per day (app planning figure; Miami Beach parking can be higher).' },
  contingency_rate: { rate: 0.08, note: 'Contingency buffer of 8% of the known trip cost for price changes and surprises.' },
};

// Flight references: advertised fares seen on a page for OTHER dates. Never shown as a quote for
// the customer's dates; used as ESTIMATED planning figures until a live flight search runs.
const FLIGHT_REFERENCES = {
  'MSP-MIA': {
    amount: 156, currency: 'USD', basis: 'per_person', status: 'ESTIMATED', provider: 'Expedia (advertised fare page)',
    sourceUrl: 'https://www.expedia.com/lp/flights/msp/mia/minneapolis-to-miami', observedAt: RESEARCHED_AT, maxAgeDays: 14,
    note: 'Lowest advertised round trip seen (Frontier, Nov 9–12, 2026; basic fare, bags extra). Not your dates — a planning figure only. January fares are usually higher.',
    taxesIncluded: true,
  },
  'MSP-CUN': {
    amount: 429, currency: 'USD', basis: 'per_person', status: 'ESTIMATED', provider: 'Expedia (advertised fare page)',
    sourceUrl: 'https://www.expedia.com/lp/flights/msp/cun/minneapolis-to-cancun', observedAt: RESEARCHED_AT, maxAgeDays: 14,
    note: 'Lowest advertised round trip seen (Frontier, Nov 26–Dec 3, 2026; basic fare, bags extra). Not your dates — a planning figure only.',
    taxesIncluded: true,
  },
};

const BAG_FEES = {
  basic_carrier: {
    amount: 50, currency: 'USD', basis: 'per_bag_one_way', status: 'ESTIMATED', provider: 'Thrifty Traveler (Sun Country fee guide)',
    sourceUrl: 'https://thriftytraveler.com/guides/airlines/sun-country-baggage-fees/', observedAt: RESEARCHED_AT, maxAgeDays: 120,
    note: 'Low-cost carriers charge for checked bags. Guide shows $30–45 when paid at booking and $50 later, each way (Sun Country). Planned at $50 to be safe; your airline may differ.',
  },
};

/**
 * Vacation options. `type`: cruise | all_inclusive_resort | beach_hotel.
 * accommodationOptions: categories you can pick, each with its own price observations.
 */
const OPTIONS = [
  {
    id: 'msc-seaside-bahamas-3n',
    activityDestination: 'Nassau',
    type: 'cruise',
    name: 'MSC Seaside — 3-night Bahamas cruise from Miami',
    shortName: 'MSC Seaside Bahamas',
    operator: 'MSC Cruises',
    regions: ['bahamas', 'caribbean'],
    climateKey: 'bahamas',
    advisoryKeys: ['bahamas'],
    documentsKey: 'closed_loop_cruise',
    departurePort: 'PORTMIAMI',
    arrivalAirport: 'MIA',
    flightRoute: 'MIA',
    nights: 3,
    sailings: ['2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29'],
    sailingSource: { url: 'https://gangwaze.com/cruise-lines/msc-cruises/msc-seaside/2027-01-15/3-nights', observedAt: RESEARCHED_AT, note: 'Friday 3-night sailings listed for Jan 8, 15, 22 and 29, 2027.' },
    portsOfCall: [
      { day: 1, place: 'NASSAU', label: 'Nassau, Bahamas', time: '9:00 am – 5:00 pm' },
      { day: 2, place: 'OCEAN_CAY', label: 'Ocean Cay MSC Marine Reserve (private island)', time: '9:00 am – 5:00 pm' },
    ],
    portsSource: { url: 'https://cruisesheet.com/msc-seaside-3-night-miami-roundtrip-january-15-2027', observedAt: RESEARCHED_AT, note: 'Ports and times as listed for the Jan 15, 2027 sailing; other dates may differ.' },
    included: ['Cabin', 'Main dining room and buffet meals', 'Pools and onboard entertainment', 'Port stops'],
    excluded: ['Flights to Miami', 'Hotel service charge (gratuities)', 'Drinks packages', 'Specialty restaurants', 'Shore excursions', 'Wi-Fi'],
    highlights: ['Two Bahamas stops including MSC\'s own private island, Ocean Cay', 'Short first-cruise length', 'Leaves from Miami (nonstop flights from MSP are common)'],
    limitations: ['Only 3 nights at sea; you will need a pre-cruise hotel night in Miami', 'Advertised fares were last updated by the listing in June 2026'],
    accommodationOptions: [
      { id: 'inside', label: 'Inside cabin', tags: [], price: { amount: 269 } },
      { id: 'ocean_view', label: 'Ocean-view cabin', tags: ['ocean_view'], price: { amount: 319 } },
      { id: 'balcony', label: 'Balcony cabin', tags: ['ocean_view', 'balcony'], price: { amount: 379 } },
    ].map((a) => ({
      ...a,
      price: {
        ...a.price, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'Cruisesheet (fare listing)',
        sourceUrl: 'https://cruisesheet.com/msc-seaside-3-night-miami-roundtrip-january-15-2027', observedAt: RESEARCHED_AT, maxAgeDays: 7,
        sourceUpdatedAt: '2026-06-03', taxesIncluded: 'unclear', appliesTo: { date: '2027-01-15' },
        note: 'Page lists this as the fare "for a stateroom" without saying per person or per cabin; planned per person (the safer, higher reading). Page also says taxes and port fees are included, which we could not confirm. Listing last updated June 3, 2026.',
      },
    })),
    feeObservations: [
      {
        key: 'service_charge', label: 'Daily gratuities (MSC calls this a hotel service charge)', amount: 17, currency: 'USD', basis: 'per_person_per_night', status: 'ESTIMATED',
        provider: 'CruiseDirect (MSC gratuity FAQ)', sourceUrl: 'https://www.cruisedirect.com/faq/gratuities-tipping/how-much-are-gratuities/msc-cruises',
        observedAt: RESEARCHED_AT, maxAgeDays: 120, mandatory: true,
        note: 'Published MSC rate for Caribbean sailings booked from May 11, 2026: $17 per person per night, age 2 and over.',
      },
    ],
    bookingLinks: [
      { label: 'MSC Seaside itineraries (official)', url: 'https://www.msccruisesusa.com/cruise/ships/msc-seaside/itineraries', official: true },
    ],
    images: [
      { source: 'commons', commonsCategory: 'MSC Seaside (ship, 2017)', category: 'ship_exterior', match: 'EXACT_SUBJECT', caption: 'MSC Seaside', limit: 3 },
      { source: 'commons', commonsCategory: 'Ocean Cay', category: 'private_island', match: 'EXACT_SUBJECT', caption: 'Ocean Cay MSC Marine Reserve', limit: 2 },
      { source: 'commons', commonsCategory: 'Ship cabins', category: 'cabin', match: 'ILLUSTRATIVE', caption: 'A ship cabin (not MSC Seaside)', limit: 1 },
    ],
    food: [
      { claim: 'Asian Market Kitchen by Roy Yamaguchi: Asian à la carte, sushi bar and teppanyaki (specialty, extra charge; reported at $28–35 per person in 2017).', tags: ['asian', 'spicy_possible'], status: 'REPORTED', sourceUrl: 'https://www.travelmarketreport.com/cruises/articles/msc-cruises-and-roy-yamaguchi-showcase-dining-on-new-msc-seaside', observedAt: RESEARCHED_AT },
      { claim: 'Main dining room and buffet are included in the fare.', tags: ['included'], status: 'REPORTED', sourceUrl: 'https://www.cruisecritic.com/cruise/msc/msc-seaside/dining', observedAt: RESEARCHED_AT },
      { claim: 'No evidence found of a dedicated Indian or Nepali restaurant. Ask the cruise line about spicy or Indian dishes before booking.', tags: ['indian', 'nepali'], status: 'NO_EVIDENCE' },
    ],
    beach: { summary: 'Ocean Cay has calm, shallow lagoon-style beaches built for swimming; Nassau beaches (e.g. Junkanoo Beach) are a short walk or taxi from the pier.', status: 'REPORTED' },
    experienceScore: 0.75,
    firstTimerFriendly: true,
  },
  {
    id: 'carnival-breeze-galveston-5n',
    // Phase 1: Houston airports are far from the Galveston pier, so the generic $45 ride is too low.
    transferCosts: {
      transfer_airport_hotel: { amount: 150, currency: 'USD', basis: 'per_ride', status: 'ESTIMATED', provider: 'App planning figure (not a quote)', sourceUrl: null, observedAt: null, maxAgeDays: 100000, planningAllowance: true, note: 'Houston airport to a Galveston hotel is roughly 50 to 75 miles. Planned as one private car for the group; shared shuttles can be cheaper.' },
      transfer_hotel_port: { amount: 20, currency: 'USD', basis: 'per_ride', status: 'ESTIMATED', provider: 'App planning figure (not a quote)', sourceUrl: null, observedAt: null, maxAgeDays: 100000, planningAllowance: true, note: 'Short ride from a Galveston hotel to the pier (many hotels run a shuttle).' },
      transfer_port_airport: { amount: 150, currency: 'USD', basis: 'per_ride', status: 'ESTIMATED', provider: 'App planning figure (not a quote)', sourceUrl: null, observedAt: null, maxAgeDays: 100000, planningAllowance: true, note: 'Galveston pier back to a Houston airport, roughly 50 to 75 miles. Planned as one private car for the group.' },
    },
    activityDestination: 'Cozumel',
    type: 'cruise',
    name: 'Carnival Breeze — 5-night Western Caribbean cruise from Galveston',
    shortName: 'Carnival Breeze Western Caribbean',
    operator: 'Carnival Cruise Line',
    regions: ['caribbean', 'mexico'],
    climateKey: 'cancun',
    advisoryKeys: ['mexico'],
    documentsKey: 'closed_loop_cruise',
    departurePort: 'GALVESTON',
    arrivalAirport: 'IAH',
    flightRoute: 'IAH',
    nights: 5,
    sailings: ['2027-01-11'],
    sailingSource: { url: null, observedAt: '2026-11-30', note: 'Jan 11, 2027 sailing noted in earlier research; confirm on Carnival\'s site.' },
    portsOfCall: [],
    portsSource: { url: null, note: 'Ports for this sailing not verified by the app; Western Caribbean sailings from Galveston usually call in Mexico, Belize or Honduras. Check the booking page.' },
    included: ['Cabin', 'Main dining and buffet meals', 'Onboard entertainment'],
    excluded: ['Flights to Houston', 'Daily gratuities', 'Drinks', 'Specialty dining', 'Excursions'],
    highlights: ['Five nights gives more sea and port time', 'Western Caribbean ports'],
    limitations: ['Fare not verified by the app', 'Galveston is about an hour from Houston airports; transfer needed', 'Ports not verified'],
    accommodationOptions: [
      { id: 'inside', label: 'Inside cabin', tags: [] },
      { id: 'ocean_view', label: 'Ocean-view cabin', tags: ['ocean_view'] },
      { id: 'balcony', label: 'Balcony cabin', tags: ['ocean_view', 'balcony'] },
    ].map((a) => ({ ...a, price: { amount: null, currency: 'USD', basis: 'per_person', status: 'UNVERIFIED', provider: 'Carnival Cruise Line', sourceUrl: 'https://www.carnival.com/cruise-search', observedAt: RESEARCHED_AT, note: 'No fare verified for this sailing and cabin. Check the live fare on Carnival\'s site.' } })),
    feeObservations: [
      {
        key: 'service_charge', label: 'Daily gratuities', amount: 17, currency: 'USD', basis: 'per_person_per_night', status: 'ESTIMATED',
        provider: 'Cruise Hive (Carnival gratuity change report)', sourceUrl: 'https://www.cruisehive.com/carnival-increasing-gratuities-and-drink-package-cost-in-april-2026/198818',
        observedAt: RESEARCHED_AT, maxAgeDays: 120, mandatory: true,
        note: 'Reported Carnival rate from April 2, 2026: $17 per person per day for standard cabins (report dated Feb 3, 2026).',
      },
    ],
    bookingLinks: [{ label: 'Search Carnival cruises (official)', url: 'https://www.carnival.com/cruise-search', official: true }],
    images: [
      { source: 'commons', commonsCategory: 'Carnival Breeze (ship, 2012)', category: 'ship_exterior', match: 'EXACT_SUBJECT', caption: 'Carnival Breeze', limit: 3 },
      { source: 'commons', commonsCategory: 'Beaches of Galveston, Texas', category: 'departure_city', match: 'DESTINATION', caption: 'Galveston (departure port)', limit: 1 },
      { source: 'commons', commonsCategory: 'Ship cabins', category: 'cabin', match: 'ILLUSTRATIVE', caption: 'A ship cabin (not Carnival Breeze)', limit: 1 },
    ],
    food: [
      { claim: 'Main dining and buffet are included in the fare.', tags: ['included'], status: 'REPORTED' },
      { claim: 'No evidence collected yet on Indian, Nepali or spicy options on this ship.', tags: ['indian', 'nepali', 'spicy'], status: 'NO_EVIDENCE' },
    ],
    beach: { summary: 'Beach quality depends on the ports, which the app has not verified for this sailing.', status: 'UNKNOWN' },
    experienceScore: 0.65,
    firstTimerFriendly: true,
  },
  {
    id: 'independence-western-caribbean-7n',
    activityDestination: 'Cozumel',
    type: 'cruise',
    name: 'Independence of the Seas — 7-night Western Caribbean cruise from Miami',
    shortName: 'Independence of the Seas Western Caribbean',
    operator: 'Royal Caribbean International',
    regions: ['caribbean', 'mexico', 'bahamas'],
    climateKey: 'cancun',
    advisoryKeys: ['mexico', 'bahamas'],
    documentsKey: 'closed_loop_cruise',
    departurePort: 'PORTMIAMI',
    arrivalAirport: 'MIA',
    flightRoute: 'MIA',
    nights: 7,
    sailings: ['2027-01-17'],
    sailingSource: { url: 'https://www.icruise.com/itineraries/7-night-western-caribbean-cruise_independence-of-the-seas_1-17-2027.html', observedAt: '2026-12-02', note: 'Sunday Jan 17, 2027 sailing, returning to Miami Jan 24, as listed by iCruise (cruise #14086610).' },
    portsOfCall: [
      { day: 2, place: 'BIMINI', label: 'Bimini, Bahamas', time: '8:00 am – 5:00 pm' },
      { day: 4, place: 'COZUMEL', label: 'Cozumel, Mexico', time: '7:00 am – 4:00 pm' },
      { day: 5, place: 'GEORGE_TOWN', label: 'George Town, Grand Cayman', time: '10:00 am – 6:00 pm' },
      { day: 6, place: 'FALMOUTH', label: 'Falmouth, Jamaica', time: '7:00 am – 3:00 pm' },
    ],
    portsSource: { url: 'https://www.icruise.com/itineraries/7-night-western-caribbean-cruise_independence-of-the-seas_1-17-2027.html', observedAt: '2026-12-02', note: 'Ports as listed by iCruise for Jan 17, 2027. Royal Caribbean\'s own page for this itinerary lists Nassau, Perfect Day at CocoCay, George Town and Cozumel instead and says ports can change, so confirm the ports when booking.' },
    included: ['Cabin', 'Main dining room and buffet meals', 'Pools and onboard entertainment', 'Port stops'],
    excluded: ['Flights to Miami', 'Daily gratuities', 'Drinks packages', 'Specialty restaurants', 'Shore excursions', 'Wi-Fi'],
    highlights: ['Seven nights with four Caribbean stops (Mexico, Cayman Islands, Jamaica and the Bahamas, as listed)', 'Leaves from Miami (nonstop flights from MSP are common)'],
    limitations: ['Two sources list different ports for this week; confirm on Royal Caribbean before booking', 'Fares come from a travel agency listing with no last-updated date, and promotions change often'],
    accommodationOptions: [
      { id: 'inside', label: 'Interior cabin', tags: [], price: { amount: 740 } },
      { id: 'ocean_view', label: 'Ocean-view cabin', tags: ['ocean_view'], price: { amount: 1020 } },
      { id: 'balcony', label: 'Balcony cabin', tags: ['ocean_view', 'balcony'], price: { amount: 1281 } },
    ].map((a) => ({
      ...a,
      price: {
        ...a.price, currency: 'USD', basis: 'per_person', status: 'ADVERTISED', provider: 'iCruise (fare listing)',
        sourceUrl: 'https://www.icruise.com/itineraries/7-night-western-caribbean-cruise_independence-of-the-seas_1-17-2027.html', observedAt: '2026-12-02', maxAgeDays: 7,
        taxesIncluded: 'unclear', appliesTo: { date: '2027-01-17' },
        note: 'Listed per person, double occupancy, with "Includes taxes & fees"; the same page\'s terms say taxes and port expenses are disclosed at booking, so we could not confirm them. No last-updated date on the listing.',
      },
    })),
    feeObservations: [
      {
        key: 'service_charge', label: 'Daily gratuities', amount: 18.5, currency: 'USD', basis: 'per_person_per_night', status: 'ESTIMATED',
        provider: 'Cruise Industry News (Royal Caribbean gratuity change report)', sourceUrl: 'https://cruiseindustrynews.com/cruise-news/2024/10/royal-caribbean-to-raise-daily-gratuities/',
        observedAt: '2026-12-02', maxAgeDays: 120, mandatory: true,
        note: 'Reported Royal Caribbean rate for standard cabins after the late-2024 increase: $18.50 per person per day. The line may have changed it since; check before booking.',
      },
    ],
    bookingLinks: [
      { label: 'Royal Caribbean 7-night Western Caribbean from Miami (official)', url: 'https://www.royalcaribbean.com/itinerary/7-night-western-caribbean-cruise-from-miami-on-independence-ID07W759', official: true },
      { label: 'iCruise listing for Jan 17, 2027', url: 'https://www.icruise.com/itineraries/7-night-western-caribbean-cruise_independence-of-the-seas_1-17-2027.html', official: false },
    ],
    images: [
      { source: 'commons', commonsCategory: 'Independence of the Seas (ship, 2008)', category: 'ship_exterior', match: 'EXACT_SUBJECT', caption: 'Independence of the Seas', limit: 3 },
      { source: 'commons', commonsCategory: 'Ship cabins', category: 'cabin', match: 'ILLUSTRATIVE', caption: 'A ship cabin (not Independence of the Seas)', limit: 1 },
    ],
    food: [
      { claim: 'Main dining room and buffet are included in the fare.', tags: ['included'], status: 'REPORTED' },
      { claim: 'No evidence collected yet on Indian, Nepali or spicy options on this ship.', tags: ['indian', 'nepali', 'spicy'], status: 'NO_EVIDENCE' },
    ],
    beach: { summary: 'Cozumel, Grand Cayman (Seven Mile Beach) and Bimini all have beaches reachable from the pier by taxi or excursion; check the ports for your sailing.', status: 'REPORTED' },
    experienceScore: 0.75,
    firstTimerFriendly: true,
  },
  {
    id: 'riu-cancun-ai',
    activityDestination: 'Cancun',
    hotelSearch: { name: 'Riu Cancun', city: 'Cancun', countryCode: 'MX' },
    type: 'all_inclusive_resort',
    name: 'Hotel Riu Cancún — adults-only all-inclusive, Hotel Zone',
    shortName: 'Hotel Riu Cancún',
    operator: 'RIU Hotels & Resorts',
    regions: ['mexico', 'cancun', 'caribbean'],
    climateKey: 'cancun',
    advisoryKeys: ['mexico'],
    documentsKey: 'mexico_flight',
    location: 'CANCUN_HOTEL_ZONE',
    arrivalAirport: 'CUN',
    flightRoute: 'CUN',
    defaultNights: 5,
    included: ['Room', 'All meals and drinks at the resort', 'Pools and beach'],
    excluded: ['Flights', 'Airport transfers', 'Tips (optional)', 'Excursions', 'Mexico tourist fees (if charged)'],
    highlights: ['Adults-only', 'Beachfront in the Cancún Hotel Zone', 'Sea-view double rooms advertised'],
    limitations: ['Advertised rate was for Feb 1–7, 2026, not January 2027', 'No verified photo of this exact resort available — destination photos shown'],
    accommodationOptions: [
      {
        id: 'ocean_view', label: 'Sea-view double room', tags: ['ocean_view'],
        price: {
          amount: 317, currency: 'USD', basis: 'per_room_per_night', status: 'ADVERTISED', provider: 'Caribbean Journal hotel tracker',
          sourceUrl: 'https://www.caribjournal.com/2026/01/18/riu-cancun-all-inclusive-hotel-tracker/', observedAt: RESEARCHED_AT, maxAgeDays: 7,
          sourceUpdatedAt: '2026-01-18', taxesIncluded: 'unclear', appliesTo: { dates: '2026-02-01 to 2026-02-07' },
          note: 'Advertised $317 per night for a sea-view double (two guests), Feb 1–7, 2026. Taxes not stated. January 2027 rates will differ.',
        },
      },
      { id: 'balcony', label: 'Room with balcony', tags: ['balcony'], price: { amount: null, currency: 'USD', basis: 'per_room_per_night', status: 'UNVERIFIED', provider: 'RIU', sourceUrl: 'https://www.riu.com/en/hotel/mexico/cancun/', observedAt: RESEARCHED_AT, note: 'Balcony rooms not verified for this property.' } },
    ],
    feeObservations: [
      { key: 'tourist_fee', label: 'Quintana Roo visitor fee (Visitax)', amount: null, currency: 'USD', basis: 'per_person', status: 'UNVERIFIED', provider: 'Government of Quintana Roo', sourceUrl: 'https://www.visitax.gob.mx/', observedAt: RESEARCHED_AT, mandatory: true, note: 'Visitors to Quintana Roo are asked to pay the Visitax; amount not verified by the app.' },
    ],
    bookingLinks: [{ label: 'RIU Cancún hotels (official)', url: 'https://www.riu.com/en/hotel/mexico/cancun/', official: true }],
    images: [
      { source: 'commons', commonsCategory: 'Beaches of Cancún', category: 'beach', match: 'DESTINATION', caption: 'Cancún beaches', limit: 3 },
      { source: 'commons', commonsCategory: 'Hotel zone in Cancún', category: 'destination', match: 'DESTINATION', caption: 'Cancún Hotel Zone', limit: 2 },
      { source: 'stock', query: 'Cancun beach resort', category: 'destination', caption: 'Cancún', limit: 1 },
    ],
    food: [
      { claim: 'Yucatán cooking (cochinita pibil, habanero salsas) is a local specialty — good for spicy-food lovers when eating out.', tags: ['spicy', 'mexican', 'local'], status: 'GENERAL_KNOWLEDGE' },
      { claim: 'Restaurant list for this resort not verified by the app.', tags: [], status: 'NO_EVIDENCE' },
      { claim: 'No evidence found of Indian or Nepali cuisine at this resort.', tags: ['indian', 'nepali'], status: 'NO_EVIDENCE' },
    ],
    beach: { summary: 'The Hotel Zone faces the open Caribbean; some stretches have strong waves and red-flag days in winter. Check the resort\'s beach section and daily flags.', status: 'GENERAL_KNOWLEDGE' },
    experienceScore: 0.75,
    adultsOnly: true,
  },
  {
    id: 'riu-palace-las-americas-ai',
    activityDestination: 'Cancun',
    hotelSearch: { name: 'Riu Palace Las Americas', city: 'Cancun', countryCode: 'MX' },
    type: 'all_inclusive_resort',
    name: 'Hotel Riu Palace Las Americas — adults-only all-inclusive, Cancún',
    shortName: 'Riu Palace Las Americas',
    operator: 'RIU Hotels & Resorts',
    regions: ['mexico', 'cancun', 'caribbean'],
    climateKey: 'cancun',
    advisoryKeys: ['mexico'],
    documentsKey: 'mexico_flight',
    location: 'CANCUN_HOTEL_ZONE',
    arrivalAirport: 'CUN',
    flightRoute: 'CUN',
    defaultNights: 5,
    included: ['Room', '24-hour all-inclusive food and drinks', 'Beach loungers', 'Six bars'],
    excluded: ['Flights', 'Airport transfers', 'Tips (optional)', 'Excursions', 'Mexico tourist fees (if charged)'],
    highlights: ['Adults-only', 'Beachfront with calm water reported by guests', 'Junior suites with sea view'],
    limitations: ['Nightly rate not verified by the app', 'Official page does not mention balconies'],
    accommodationOptions: [
      { id: 'ocean_view', label: 'Junior suite, sea view', tags: ['ocean_view', 'suite'] },
      { id: 'standard', label: 'Junior suite', tags: ['suite'] },
    ].map((a) => ({ ...a, price: { amount: null, currency: 'USD', basis: 'per_room_per_night', status: 'UNVERIFIED', provider: 'RIU (official site)', sourceUrl: 'https://www.riu.com/en/hotel/mexico/cancun/hotel-riu-palace-las-americas/index.jsp', observedAt: RESEARCHED_AT, note: 'No rate verified. Check live prices on RIU\'s site.' } })),
    feeObservations: [
      { key: 'tourist_fee', label: 'Quintana Roo visitor fee (Visitax)', amount: null, currency: 'USD', basis: 'per_person', status: 'UNVERIFIED', provider: 'Government of Quintana Roo', sourceUrl: 'https://www.visitax.gob.mx/', observedAt: RESEARCHED_AT, mandatory: true, note: 'Amount not verified by the app.' },
    ],
    bookingLinks: [{ label: 'Riu Palace Las Americas (official)', url: 'https://www.riu.com/en/hotel/mexico/cancun/hotel-riu-palace-las-americas/index.jsp', official: true }],
    images: [
      { source: 'commons', commonsCategory: 'Hotel Riu Palace Las Americas', category: 'resort_exterior', match: 'EXACT_SUBJECT', caption: 'Riu Palace Las Americas', limit: 3 },
      { source: 'commons', commonsCategory: 'Beaches of Cancún', category: 'beach', match: 'DESTINATION', caption: 'Cancún beaches', limit: 2 },
    ],
    food: [
      { claim: 'Official page: buffet and à la carte restaurants with "international flavours"; cuisines not listed.', tags: ['included'], status: 'REPORTED', sourceUrl: 'https://www.riu.com/en/hotel/mexico/cancun/hotel-riu-palace-las-americas/index.jsp', observedAt: RESEARCHED_AT },
      { claim: 'Yucatán cooking (habanero salsas, cochinita pibil) is easy to find in Cancún for spicy food.', tags: ['spicy', 'mexican', 'local'], status: 'GENERAL_KNOWLEDGE' },
      { claim: 'No evidence found of Indian or Nepali cuisine at this resort.', tags: ['indian', 'nepali'], status: 'NO_EVIDENCE' },
    ],
    beach: { summary: 'Guests report calm water in front of the resort; the beach walk is cut off about half a mile each way.', status: 'REPORTED' },
    experienceScore: 0.8,
    adultsOnly: true,
  },
  {
    id: 'miami-beach-flight-hotel',
    activityDestination: 'Miami',
    hotelSearch: { name: null, city: 'Miami Beach', countryCode: 'US' },
    type: 'beach_hotel',
    name: 'Miami Beach — flight + beach hotel (your choice of hotel)',
    shortName: 'Miami Beach hotel stay',
    operator: 'Independent booking',
    regions: ['florida'],
    climateKey: 'miami_beach',
    advisoryKeys: [],
    documentsKey: 'domestic',
    location: 'SOUTH_BEACH',
    arrivalAirport: 'MIA',
    flightRoute: 'MIA',
    defaultNights: 4,
    included: ['Room only (typical)'],
    excluded: ['Meals and drinks', 'Resort fees (common in Miami Beach)', 'Parking', 'Transfers'],
    highlights: ['No passport needed', 'Huge choice of restaurants, including Indian and Asian', 'Easy nonstop flights from MSP'],
    limitations: ['January water is cool for some swimmers', 'Meals are not included, so food costs add up', 'No hotel price verified'],
    accommodationOptions: [
      { id: 'ocean_view', label: 'Ocean-view room', tags: ['ocean_view'] },
      { id: 'balcony', label: 'Room with balcony', tags: ['balcony', 'ocean_view'] },
    ].map((a) => ({ ...a, price: { amount: null, currency: 'USD', basis: 'per_room_per_night', status: 'UNVERIFIED', provider: 'Not checked', sourceUrl: 'https://www.google.com/travel/hotels/Miami%20Beach', observedAt: RESEARCHED_AT, note: 'No hotel rate verified. Compare live prices on a hotel search site.' } })),
    feeObservations: [
      { key: 'meals', label: 'Meals (not included)', amount: 60, currency: 'USD', basis: 'per_person_per_night', status: 'ESTIMATED', provider: 'App planning allowance', sourceUrl: null, observedAt: RESEARCHED_AT, mandatory: true, planningAllowance: true, note: 'Planning allowance for meals per person per day (not a quote).' },
    ],
    bookingLinks: [{ label: 'Compare Miami Beach hotels', url: 'https://www.google.com/travel/hotels/Miami%20Beach', official: false }],
    images: [
      { source: 'commons', commonsCategory: 'Beaches of Miami Beach', category: 'beach', match: 'DESTINATION', caption: 'Miami Beach', limit: 3 },
      { source: 'commons', commonsCategory: 'South Beach', category: 'destination', match: 'DESTINATION', caption: 'South Beach', limit: 2 },
    ],
    food: [
      { claim: 'Miami has a wide choice of restaurants including Indian, Thai and Latin food with real heat — you pick each meal.', tags: ['indian', 'asian', 'spicy', 'thai'], status: 'GENERAL_KNOWLEDGE' },
    ],
    beach: { summary: 'Wide sandy Atlantic beach with lifeguard towers; in January the water is cooler than in the Caribbean (see the water temperature in Weather & beaches).', status: 'GENERAL_KNOWLEDGE' },
    experienceScore: 0.6,
  },
];

module.exports = { OPTIONS, PLACES, CLIMATE_POINTS, ADVISORIES, DOCUMENTS, PLANNING_ALLOWANCES, FLIGHT_REFERENCES, BAG_FEES, RESEARCHED_AT };
