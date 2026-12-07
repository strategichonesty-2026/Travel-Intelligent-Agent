/**
 * North Shore of Lake Superior (Minnesota) campgrounds, added 2026-12-07 after a beta tester asked
 * for "camping in North Shore, Minnesota in July 2027" and the app had none to offer.
 *
 * Same record shape as favoriteCampgrounds.js. These are NOT the traveler's favorites; they are
 * researched regional options. Every fact below comes from the sources listed on the record
 * (fetched 2026-12-07). Anything a source does not state is UNKNOWN, and UNKNOWN never counts as
 * a pass. Drive hours from 55449 are planning estimates from highway geography (as in
 * favoriteCampgrounds.js), not a routing API.
 *
 * Minnesota state park fees (DNR drive-in camping page): base $20-$35 per site per night by park
 * (Split Rock Lighthouse is the $35 park), +$10 per night for electric, taxes extra. Only Split Rock
 * has a park-specific base rate on that page, so the other parks carry no nightly rate.
 */

const { WATERFRONT_STATUS, HOOKUP, AMPERAGE, EVIDENCE_CONFIDENCE } = require('../domain/campingQualification');

const VERIFIED_AT = '2026-12-07T00:00:00.000Z';
const DNR_FEES = 'https://dnr.state.mn.us/state_parks/standard_camping.html';
const EXPLORE_LIST = 'https://www.exploreminnesota.com/list/best-north-shore-camping-state-parks';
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

const NORTH_SHORE_CAMPGROUNDS = [
  record({
    resolvedName: 'Gooseberry Falls State Park',
    location: 'Two Harbors, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3,
    siteTypes: ['69 drive-in sites', 'three tent-only group camps'],
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/gooseberry-falls-state-park/8224', DNR_FEES],
    notes: 'Explore Minnesota lists 69 drive-in sites. Electric sites, showers and the camping season are not stated in the sources used, so they stay unknown.',
  }),
  record({
    resolvedName: 'Split Rock Lighthouse State Park (Shipwreck Creek Campground)',
    location: 'Near Two Harbors / Beaver Bay, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3.25,
    seasonOfOperation: 'Shipwreck Creek Campground: mid-May to mid-October',
    siteTypes: ['Shipwreck Creek: 45 drive-in electric sites', '20 cart-in sites', '4 backpack sites (2 reached directly from Lake Superior)'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    electricHookup: HOOKUP.YES,
    nightlyRate: { amount: 45, currency: 'USD', unit: 'night', notes: 'DNR: $35 base for Split Rock Lighthouse + $10 electric; taxes extra.' },
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/split-rock-lighthouse-state-park/8337', DNR_FEES],
    notes: 'Shipwreck Creek has 45 drive-in electric sites, open mid-May to mid-October (Explore Minnesota). Water hookups and showers not stated. Lake Superior is reached from two backpack sites, not the drive-in sites.',
  }),
  record({
    resolvedName: 'Tettegouche State Park',
    location: 'Near Silver Bay, MN (Lake County), North Shore of Lake Superior',
    drivingHoursFrom55449: 3.5,
    siteTypes: ['28 drive-in sites (all but 6 with electricity)', '13 cart-in sites', '5 backpack sites on the Superior Hiking Trail'],
    electricHookup: HOOKUP.YES,
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/tettegouche-state-park/8222', DNR_FEES],
    notes: '22 of 28 drive-in sites have electricity (Explore Minnesota). Water hookups, showers and season not stated.',
  }),
  record({
    resolvedName: 'Temperance River State Park',
    location: 'Schroeder, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4,
    siteTypes: ['Upper drive-in campground (electric)', 'Lower drive-in campground (some lake views)', '6 cart-in sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    electricHookup: HOOKUP.YES,
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/temperance-river-state-park/8296', DNR_FEES],
    notes: 'Electric is at the upper campground; some lower-campground sites have lake views (not confirmed site by site). Showers and season not stated.',
  }),
  record({
    resolvedName: 'Cascade River State Park',
    location: 'Near Lutsen / Grand Marais, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4.5,
    siteTypes: ['40 drive-in sites (electric and non-electric)', '5 backpack sites', '2 group sites'],
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/cascade-river-state-park/8305', DNR_FEES],
    notes: 'Electric and non-electric sites; showers in summer (Explore Minnesota). Campground season not stated.',
  }),
  record({
    resolvedName: 'Judge C. R. Magney State Park',
    location: 'Near Grand Marais, MN (Cook County), North Shore of Lake Superior',
    drivingHoursFrom55449: 4.75,
    siteTypes: ['27 wooded drive-in sites'],
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    sources: [EXPLORE_LIST, 'https://www.exploreminnesota.com/profile/judge-c-r-magney-state-park/1837', DNR_FEES],
    notes: 'Registered campers can shower (Explore Minnesota). Electric and season not stated.',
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
