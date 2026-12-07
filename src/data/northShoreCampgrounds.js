/**
 * North Shore of Lake Superior (Minnesota) campgrounds, added 2026-12-07 after a beta tester asked
 * for "camping in North Shore, Minnesota in July 2027" and the app had none to offer.
 *
 * Same record shape as favoriteCampgrounds.js. These are NOT the traveler's favorites; they are
 * researched regional options. Every fact below comes from the sources listed on the record.
 * Anything a source does not state is UNKNOWN, and UNKNOWN never counts as a pass. Drive hours
 * from 55449 are planning estimates from highway geography (as in favoriteCampgrounds.js), not a
 * routing API.
 *
 * 2026-12-07 (second pass): the six state parks were re-checked on the official Minnesota DNR park
 * pages (camping, seasonal update and reservations sections, read in a browser because they load
 * with JavaScript) and the DNR drive-in fee page, replacing the earlier Explore Minnesota figures.
 * The earlier figures were wrong in places (Gooseberry Falls has no electric sites; Shipwreck Creek
 * has 46 sites). Booking links are each park's own ReserveMN page as linked by the DNR.
 *
 * Minnesota state park fees (DNR drive-in camping page): base $20-$35 per site per night by park,
 * +$10 per night for electric, taxes extra.
 */

const { WATERFRONT_STATUS, HOOKUP, AMPERAGE, EVIDENCE_CONFIDENCE } = require('../domain/campingQualification');

const VERIFIED_AT = '2026-12-07T00:00:00.000Z';
const DNR_FEES = 'https://dnr.state.mn.us/state_parks/standard_camping.html';
const MN_RESERVE = 'https://reservemn.usedirect.com/MinnesotaWeb/';

function id(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

const UNKNOWN_BATH = Object.freeze({ flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN });

function record({
  resolvedName, location, drivingHoursFrom55449, officialWebsiteUrl = null, officialReservationUrl = MN_RESERVE,
  seasonOfOperation = null, siteTypes = [], waterfrontStatus = WATERFRONT_STATUS.UNKNOWN,
  waterHookup = HOOKUP.UNKNOWN, electricHookup = HOOKUP.UNKNOWN, electricAmperage = AMPERAGE.UNKNOWN,
  sewerHookup = HOOKUP.UNKNOWN, bathhouse = UNKNOWN_BATH, nightlyRate = null, confidence = EVIDENCE_CONFIDENCE.MEDIUM,
  sources, notes,
}) {
  return {
    id: id(resolvedName),
    requestedName: resolvedName,
    resolvedName,
    ambiguous: false,
    ambiguityNote: null,
    region: 'north_shore',
    location,
    drivingHoursFrom55449,
    officialWebsiteUrl,
    officialReservationUrl,
    hasOnlineReservation: Boolean(officialReservationUrl),
    noReservationReason: officialReservationUrl ? null : 'Reservations by phone only, per the official page.',
    seasonOfOperation,
    siteTypes,
    waterfrontStatus,
    waterHookup,
    electricHookup,
    electricAmperage,
    sewerHookup,
    bathhouse,
    nightlyRate,
    cancellationPolicy: null,
    verification: { confidence, sources, verifiedAt: VERIFIED_AT, notes },
  };
}

// Minnesota DNR park pages, read 2026-12-07 ("Camping and lodging", "Seasonal update" and
// "Reservations" sections) and the DNR drive-in fee page. Booking links are the park's own
// ReserveMN pages, as linked from the DNR "Reservations" section.
const DNR_PARK = (id) => `https://www.dnr.state.mn.us/state-parks/park.html?id=${id}`;
const RESERVE = (park, facility) => `https://reservemn.usedirect.com/MinnesotaWeb/#!park/${park}${facility ? `/${facility}` : ''}`;
const rate = (amount, notes) => ({ amount, currency: 'USD', unit: 'night', notes });

const NORTH_SHORE_CAMPGROUNDS = [
  record({
    resolvedName: 'Gooseberry Falls State Park',
    location: 'Two Harbors, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3,
    officialWebsiteUrl: DNR_PARK('spk00172'),
    officialReservationUrl: RESERVE(118, 990),
    seasonOfOperation: 'Campground open all year (DNR); after snowfall only 3 sites are drive-in. Showers close in late October.',
    siteTypes: ['69 non-electric drive-in sites, many wooded (no electric sites in the park)', '3 tent-only group camps', '1 kayak site'],
    electricHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(25, 'DNR drive-in fee page: $25 base for Gooseberry Falls; taxes extra.'),
    sources: [DNR_PARK('spk00172'), DNR_FEES],
    notes: 'DNR: 69 non-electric drive-in sites, no electric sites. Showers and flush toilets seasonal in the campground (DNR alert: the lower shower building is closed for repairs; the upper one stays open).',
  }),
  record({
    resolvedName: 'Split Rock Lighthouse State Park (Shipwreck Creek Campground)',
    location: 'Near Two Harbors / Beaver Bay, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3.25,
    officialWebsiteUrl: DNR_PARK('spk00266'),
    officialReservationUrl: RESERVE(70, 1065),
    seasonOfOperation: 'Shipwreck Creek: most sites open May to October (DNR); a few electric sites all year. Cart-in sites open all year.',
    siteTypes: ['Shipwreck Creek: 46 drive-in sites, all electric', '20 cart-in sites about 2,000 feet from parking (carts provided)', '4 backpack sites, some above Lake Superior'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(45, 'DNR: $35 base for Split Rock Lighthouse + $10 electric (every Shipwreck Creek drive-in site is electric); taxes extra.'),
    sources: [DNR_PARK('spk00266'), DNR_FEES],
    notes: 'Shipwreck Creek is the drive-in campground, not cart-in: 46 electric drive-in sites. The separate cart-in campground has 20 sites about 2,000 feet from the parking lot. Showers and flush toilets seasonal (May to early October).',
  }),
  record({
    resolvedName: 'Tettegouche State Park',
    location: 'Near Silver Bay, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3.5,
    officialWebsiteUrl: DNR_PARK('spk00269'),
    officialReservationUrl: RESERVE(104, 760),
    seasonOfOperation: 'Baptism River Campground open all year (DNR: 8 electric drive-in sites in winter); showers all year.',
    siteTypes: ['Baptism River Campground: 28 drive-in sites (22 electric), 1.5 miles from Lake Superior', '6 walk-in sites', '14 cart-in sites near the Lake Superior shore', '5 backpack sites (first come, first served)'],
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(25, 'DNR: $25 base for Tettegouche (+$10 for an electric site); taxes extra.'),
    sources: [DNR_PARK('spk00269'), DNR_FEES],
    notes: 'DNR: 28 drive-in sites (22 electric) on the Baptism River, 1.5 miles from the lake; 14 cart-in sites near the shore. Showers and flush toilets all year.',
  }),
  record({
    resolvedName: 'Temperance River State Park',
    location: 'Schroeder, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4,
    officialWebsiteUrl: DNR_PARK('spk00268'),
    officialReservationUrl: RESERVE(103),
    seasonOfOperation: 'Seasonal campground (DNR: closed for the season in December); summer naturalist programs. Exact open and close dates are not on the DNR page.',
    siteTypes: ['52 drive-in sites in an upper and a lower campground (18 electric, all upper)', 'some lower-campground sites have a lake view', '6 cart-in sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(24, 'DNR: $24 base for Temperance River (+$10 for an electric site); taxes extra.'),
    sources: [DNR_PARK('spk00268'), DNR_FEES],
    notes: 'DNR: 52 drive-in sites, 18 electric in the upper campground; some lower sites have an excellent lake view. Showers and flush toilets seasonal in the upper campground.',
  }),
  record({
    resolvedName: 'Cascade River State Park',
    location: 'Near Lutsen / Grand Marais, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4.5,
    officialWebsiteUrl: DNR_PARK('spk00133'),
    officialReservationUrl: RESERVE(68, 875),
    seasonOfOperation: 'Camping all year (DNR); all but 7 plowed drive-in sites close mid-October. Showers until mid-October.',
    siteTypes: ['40 drive-in sites (21 electric, 19 rustic)', '5 backpack sites', '2 tent-only group camps'],
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(24, 'DNR: $24 base for Cascade River (+$10 for an electric site); taxes extra.'),
    sources: [DNR_PARK('spk00133'), DNR_FEES],
    notes: 'DNR: 21 electric and 19 rustic drive-in sites; no water or sewer hookups. Showers and flush toilets seasonal.',
  }),
  record({
    resolvedName: 'Judge C. R. Magney State Park',
    location: 'Near Grand Marais, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4.75,
    officialWebsiteUrl: DNR_PARK('spk00193'),
    officialReservationUrl: RESERVE(122, 840),
    seasonOfOperation: 'Seasonal campground, no winter camping (DNR). 2026: water on by late May, campground closed October 18.',
    siteTypes: ['27 rustic drive-in sites (no electric)'],
    electricHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: rate(20, 'DNR: $20 base for Judge C.R. Magney; taxes extra.'),
    sources: [DNR_PARK('spk00193'), DNR_FEES],
    notes: 'DNR: 27 rustic drive-in sites, no electric, no winter camping. Showers and flush toilets for registered campers, seasonal.',
  }),
  record({
    resolvedName: 'Burlington Bay Campground (City of Two Harbors)',
    location: 'Two Harbors, MN (Lake County), Hwy 61 and Park Road, North Shore of Lake Superior',
    drivingHoursFrom55449: 2.75,
    officialWebsiteUrl: 'https://www.twoharborsmn.gov/city_departments/burlington_bay_campground/',
    officialReservationUrl: null,
    seasonOfOperation: 'Mid-May to mid-October',
    siteTypes: ['66 water + electric sites', '36 water, electric and sewer sites', '34 water, sewer and 50 amp electric sites', '10 primitive tent sites'],
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    sewerHookup: HOOKUP.YES,
    sources: ['https://www.twoharborsmn.gov/city_departments/burlington_bay_campground/'],
    notes: 'City page: open mid-May to mid-October; reservations one season ahead by phone, credit card only. No base nightly rate published; showers and lakefront not stated on the page.',
  }),
  record({
    resolvedName: 'Grand Marais Recreation Area (city campground)',
    location: 'Grand Marais, MN (Cook County), Hwy 61 and 8th Ave W, on Lake Superior',
    drivingHoursFrom55449: 4.5,
    officialWebsiteUrl: 'http://www.GrandMaraisRecreationArea.com',
    officialReservationUrl: 'http://www.GrandMaraisRecreationArea.com',
    seasonOfOperation: 'Year round (hookups available in winter)',
    siteTypes: ['About 300 campsites', 'Electric and sewer hookups, 50 amp'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.A50,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://www.exploreminnesota.com/profile/grand-marais-recreation-area/956'],
    notes: 'Explore Minnesota: about 300 sites, over a mile of Lake Superior shoreline, hot showers, electric and sewer hookups, open year round. Which sites face the lake is not confirmed.',
  }),
];

module.exports = { NORTH_SHORE_CAMPGROUNDS };
