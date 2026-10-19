/**
 * The traveler's persistent Favorite Campground List (spec section 10), backed by the sourced
 * research pass in data/campground-research.md (verified 2026-08-23). Every fact below traces
 * to an official or aggregator source cited in that file — nothing here is invented.
 *
 * Some of the traveler's originally-supplied names are ambiguous (multiple real properties
 * share the name) or only loosely identifiable. Per spec section 4/15 ("never fabricate URLs"
 * / "do not guess"), those are represented as multiple candidate records sharing the same
 * `requestedName`, each flagged `ambiguous: true` with an `ambiguityNote` — resolve with the
 * traveler before treating any single one as "the" match.
 *
 * Driving distances are estimates based on general highway geography, not a routing API — see
 * campground-research.md's "Research metadata" section. Re-verify pricing/availability before
 * treating any BOOKING_READY-adjacent field as current.
 */

const { WATERFRONT_STATUS, HOOKUP, AMPERAGE, EVIDENCE_CONFIDENCE } = require('../domain/campingQualification');

const VERIFIED_AT = '2026-08-23T00:00:00.000Z';

// Weekly re-verification pass — see the "2026-08-31 weekly re-verification pass" note below
// the FAVORITE_CAMPGROUNDS array for why this exists as a distinct constant instead of just
// bumping VERIFIED_AT for the whole file.
const RESEARCH_PASS_2026_08_31 = '2026-08-31T00:00:00.000Z';

// Same reasoning, one week later — see the "2026-09-07 weekly re-verification pass" note below.
const RESEARCH_PASS_2026_09_07 = '2026-09-07T00:00:00.000Z';

// Same reasoning, one week later still — see the "2026-09-14 weekly re-verification pass" note below.
const RESEARCH_PASS_2026_09_14 = '2026-09-14T00:00:00.000Z';

// Same reasoning, one week later still — see the "2026-09-21 weekly re-verification pass" note below.
const RESEARCH_PASS_2026_09_21 = '2026-09-21T00:00:00.000Z';

// Same reasoning, one week later still — see the "2026-09-28 weekly re-verification pass" note below.
const RESEARCH_PASS_2026_09_28 = '2026-09-28T00:00:00.000Z';

// Same reasoning, two weeks later (no pass ran 2026-10-05) — see the "2026-10-12 weekly
// re-verification pass" note below.
const RESEARCH_PASS_2026_10_12 = '2026-10-12T00:00:00.000Z';

// Same reasoning, one week later still — see the "2026-10-19 weekly re-verification pass" note below.
const RESEARCH_PASS_2026_10_19 = '2026-10-19T00:00:00.000Z';

function id(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function record({
  requestedName,
  resolvedName,
  ambiguous = false,
  ambiguityNote = null,
  location = null,
  drivingHoursFrom55449 = null,
  officialWebsiteUrl = null,
  officialReservationUrl = null,
  hasOnlineReservation = Boolean(officialReservationUrl),
  noReservationReason = null,
  seasonOfOperation = null,
  siteTypes = [],
  waterfrontStatus = WATERFRONT_STATUS.UNKNOWN,
  waterHookup = HOOKUP.UNKNOWN,
  electricHookup = HOOKUP.UNKNOWN,
  electricAmperage = AMPERAGE.UNKNOWN,
  sewerHookup = HOOKUP.UNKNOWN,
  bathhouse = { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
  nightlyRate = null,
  cancellationPolicy = null,
  confidence,
  sources,
  notes,
  verifiedAt = VERIFIED_AT,
}) {
  return {
    id: id(resolvedName),
    requestedName,
    resolvedName,
    ambiguous,
    ambiguityNote,
    location,
    drivingHoursFrom55449,
    officialWebsiteUrl,
    officialReservationUrl,
    hasOnlineReservation,
    noReservationReason,
    seasonOfOperation,
    siteTypes,
    waterfrontStatus,
    waterHookup,
    electricHookup,
    electricAmperage,
    sewerHookup,
    bathhouse,
    nightlyRate,
    cancellationPolicy,
    verification: { confidence, sources, verifiedAt, notes },
  };
}

const FAVORITE_CAMPGROUNDS = [
  record({
    requestedName: 'DOVR',
    resolvedName: 'DOVR (Dairyland Outdoor Veterans Retreat)',
    ambiguous: true,
    ambiguityNote: 'Only candidate found matching "DOVR" by name — high name-match confidence, but not independently confirmed as the traveler\'s intended property.',
    location: 'Dairyland, WI (Douglas County)',
    drivingHoursFrom55449: 2.25,
    officialWebsiteUrl: 'https://dovr.org/',
    officialReservationUrl: 'https://dovr.org/reservations/',
    seasonOfOperation: null,
    siteTypes: ['RV (14 sites)', 'cabins', 'primitive/tent'],
    waterfrontStatus: WATERFRONT_STATUS.UNKNOWN,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://dovr.org/', 'https://dovr.org/reservations/', 'https://www.campspot.com/park/dovr'],
    notes: 'Water+electric hookup claim is official-site-level (MEDIUM), but waterfront, amperage, and flush-toilet status are unconfirmed at the individual-site level (LOW) — overall confidence held to the weakest link.',
  }),

  record({
    requestedName: 'Champions Riverside Resort',
    resolvedName: 'Champions Riverside Resort',
    location: 'Galesville, WI (Trempealeau County)',
    drivingHoursFrom55449: 3.75,
    officialWebsiteUrl: 'https://championsriversideresort.com/',
    officialReservationUrl: 'https://www.campspot.com/book/championsriversideresort',
    seasonOfOperation: 'April–October',
    siteTypes: ['RV up to 50ft', 'cabins', '286 total sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://championsriversideresort.com/', 'https://championsriversideresort.com/faqs/', 'https://www.campspot.com/book/championsriversideresort'],
    notes: 'Resort is "along the Black River" but no specific site is confirmed directly waterfront — campground-level access only. 30/50A service confirmed generally, not tied to specific sites.',
  }),

  record({
    requestedName: 'Highland Ridge Campground',
    resolvedName: 'Highland Ridge Campground (Eau Galle Recreation Area, USACE)',
    location: 'Spring Valley, WI (Pierce County)',
    drivingHoursFrom55449: 1,
    officialWebsiteUrl: 'https://www.mvp.usace.army.mil',
    officialReservationUrl: 'https://www.recreation.gov/camping/campsites/9093',
    seasonOfOperation: 'April–November (third-party, not independently confirmed)',
    siteTypes: ['RV and tent, ~38 sites (Forest Loop)'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://www.recreation.gov/camping/campsites/9093', 'https://www.recreation.gov/camping/campsites/9346', 'https://www.recreation.gov/camping/campsites/9101'],
    notes: 'Matches the spec\'s own "CONDITIONAL / FAILED STRICT WATER-HOOKUP REQUIREMENT" example: electric hookups confirmed via Recreation.gov, but water/sewer are centralized (dump station + fill point), not at individual sites. Site 30 fetched directly is wooded/sloped, not lake-facing.',
  }),

  // "Two Rivers Campground" is ambiguous — four distinct MN/WI properties share the name.
  // None was independently verified in depth; listing all rather than guessing.
  record({
    requestedName: 'Two Rivers Campground',
    resolvedName: 'Two Rivers Campground & Tubing (Royalton, MN)',
    ambiguous: true,
    ambiguityNote: 'One of 4 candidates found for "Two Rivers Campground" — confirm which the traveler means before treating any as qualified/disqualified.',
    location: 'Royalton, MN (Morrison County)',
    drivingHoursFrom55449: 1.5,
    officialWebsiteUrl: 'https://www.tworiverscampground.net/',
    officialReservationUrl: null,
    noReservationReason: 'Phone-based booking only ((320) 584-5125) — no online reservation URL found.',
    siteTypes: ['221 total sites (136 full hookup, 81 water/electric)', 'tent', 'cabins'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://www.tworiverscampground.net/', 'https://gocampingamerica.com/campgrounds-rv-parks/minnesota/royalton/two-rivers-campground-tubing'],
    notes: 'Sourced from aggregator/business-directory summaries, not a direct fetch of the official site itself.',
  }),
  record({
    requestedName: 'Two Rivers Campground',
    resolvedName: 'Two Rivers RV & Campground (Grand Rapids, MN)',
    ambiguous: true,
    ambiguityNote: 'One of 4 candidates found for "Two Rivers Campground".',
    location: 'Grand Rapids, MN (Itasca County)',
    drivingHoursFrom55449: 3,
    officialWebsiteUrl: 'https://tworiversrvandcampground.com/',
    officialReservationUrl: null,
    noReservationReason: 'Not found in this research pass.',
    siteTypes: ['49 electric back-in sites'],
    waterfrontStatus: WATERFRONT_STATUS.UNKNOWN,
    waterHookup: HOOKUP.UNKNOWN,
    electricHookup: HOOKUP.YES,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.NO, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['search summary citing https://tworiversrvandcampground.com/'],
    notes: 'Search summary describes "vaulted toilets, showerhouse" — likely vault (not flush) toilets, which would hard-fail the bathhouse requirement if confirmed. Not independently fetched.',
  }),
  record({
    requestedName: 'Two Rivers Campground',
    resolvedName: 'Two Rivers Campground (Lake Bronson State Park, MN)',
    ambiguous: true,
    ambiguityNote: 'One of 4 candidates found for "Two Rivers Campground" — name-match only, and notably ~5 hours away vs. the traveler\'s other nearby favorites.',
    location: 'Lake Bronson, MN (Kittson County)',
    drivingHoursFrom55449: 5,
    officialReservationUrl: 'https://reservemn.usedirect.com/MinnesotaWeb/',
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['search summary referencing MN DNR camping reservation system'],
    notes: 'No site-level detail fetched; flagged only because of an exact name match on a MN DNR property.',
  }),
  record({
    requestedName: 'Two Rivers Campground',
    resolvedName: 'West Two Rivers Campground (Mountain Iron, MN)',
    ambiguous: true,
    ambiguityNote: 'One of 4 candidates found for "Two Rivers Campground".',
    location: 'Mountain Iron, MN (St. Louis County)',
    drivingHoursFrom55449: 3.75,
    officialWebsiteUrl: 'https://mtniron.com/parks-rec/west-two-rivers-campground/',
    officialReservationUrl: null,
    noReservationReason: 'Not found in this research pass.',
    siteTypes: ['45 wooded, electric-only sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://mtniron.com/parks-rec/west-two-rivers-campground/'],
    notes: 'City site referenced but not directly fetched; "electric only" (no water hookup) explicitly noted in search summary.',
  }),

  record({
    requestedName: 'Jay Cooke State Park',
    resolvedName: 'Jay Cooke State Park',
    location: 'Carlton, MN (Carlton County)',
    drivingHoursFrom55449: 2,
    officialWebsiteUrl: 'https://www.dnr.state.mn.us/state_parks/park.html?id=spk00194',
    officialReservationUrl: 'https://reservemn.usedirect.com/MinnesotaWeb/',
    seasonOfOperation: 'Year-round (12 of 83 sites open in winter)',
    siteTypes: ['83 drive-in sites (21 electric, 20/30/50A)', '5 year-round camper cabins'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: null, currency: 'USD', notes: 'Third-party-cited range $23-$90/night — not independently confirmed on an official DNR fee page; treat as unverified.' },
    cancellationPolicy: 'MN DNR statewide policy applies (full text not retrieved).',
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://www.dnr.state.mn.us/state_parks/park.html?id=spk00194', 'https://reservemn.usedirect.com/MinnesotaWeb/', 'https://www.dnr.state.mn.us/state_parks/camping/standard.html'],
    notes: 'MN DNR\'s general drive-in camping standard confirms individual sites do not have water hookups statewide; gorge terrain makes individual-site waterfront unlikely but is not independently confirmed either way.',
  }),

  record({
    requestedName: 'Travel Resorts / St. Croix River',
    resolvedName: 'St. Croix River Resort (TravelResorts of America, Danbury WI)',
    location: 'Danbury, WI (Burnett County)',
    drivingHoursFrom55449: 1.5,
    officialWebsiteUrl: 'https://www.travelresorts.com/locations/st-croix-river-resort',
    officialReservationUrl: null,
    noReservationReason: 'Membership-model resort (TravelResorts/Coast to Coast "Adventure Pass") — no direct public nightly-reservation URL found.',
    siteTypes: ['128-186 RV sites (source figures inconsistent)', 'cabins', 'tent'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.UNKNOWN,
    electricHookup: HOOKUP.UNKNOWN,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://www.travelresorts.com/locations/st-croix-river-resort', 'https://www.travelresorts.com/adventure-pass/st-croix-river'],
    notes: 'Explicitly described elsewhere as "about a mile from the St. Croix River" — not on the river itself, which fails the waterfront requirement outright regardless of hookup facts.',
  }),

  record({
    requestedName: 'Wild River State Park',
    resolvedName: 'Wild River State Park',
    location: 'Center City, MN (Chisago County)',
    drivingHoursFrom55449: 1,
    officialWebsiteUrl: 'https://www.dnr.state.mn.us/state_parks/park.html?id=spk00254',
    officialReservationUrl: 'https://reservemn.usedirect.com/MinnesotaWeb/',
    siteTypes: ['94-96 drive-in sites (34 electric, 20/30/50A)', '4 canoe', '7 backpack', '20 equestrian', '9 group', '6 cabins'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    cancellationPolicy: 'MN DNR statewide policy (not itemized).',
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://www.dnr.state.mn.us/state_parks/park.html?id=spk00254', 'https://reservemn.usedirect.com/MinnesotaWeb/', 'https://www.dnr.state.mn.us/state_parks/camping/standard.html'],
    notes: 'Official DNR note found: "some campsites have electric but no water at the site... with drinking water stations located throughout each loop."',
  }),

  record({
    requestedName: "William O'Brien State Park",
    resolvedName: "William O'Brien State Park",
    location: 'Marine on St. Croix, MN (Washington County)',
    drivingHoursFrom55449: 0.8,
    officialWebsiteUrl: 'https://www.dnr.state.mn.us/state_parks/park.html?id=spk00283',
    officialReservationUrl: 'https://reservemn.usedirect.com/MinnesotaWeb/',
    seasonOfOperation: 'Riverway: mid-April–mid-October; Savanna: year-round',
    siteTypes: ['124-125 sites across Riverway + Savanna campgrounds (71 electric)', '4 camper cabins'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    cancellationPolicy: '$10 phone / $8 online non-refundable reservation fee (per search summary, not independently confirmed via direct fetch of the current policy page).',
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://www.dnr.state.mn.us/state_parks/park.html?id=spk00283', 'https://reservemn.usedirect.com/MinnesotaWeb/', 'https://www.dnr.state.mn.us/state_parks/camping/standard.html'],
    notes: 'Riverway Campground "hugs the riverbank below the bluffs" — suggestive but not a confirmed individual-site waterfront designation. A 2025 DNR release notes shower-building renovations; bathhouse type may vary seasonally/by campground.',
  }),

  record({
    requestedName: 'Baker Campground / Three Rivers Parks',
    resolvedName: 'Baker Campground (Three Rivers Park District, Baker Park Reserve)',
    location: 'Maple Plain, MN (Hennepin County)',
    drivingHoursFrom55449: 0.75,
    officialWebsiteUrl: 'https://www.threeriversparks.org/location/baker-campground',
    officialReservationUrl: 'https://mnthreeriversweb.myvscloud.com/webtrac/web/',
    seasonOfOperation: 'April–October',
    siteTypes: ['203 total sites (103 electric, ~30A/50A split)', 'camper cabins', 'group sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.NO,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 33, currency: 'USD', unit: 'night (30A)', notes: '$25 non-electric, $33 30A, $37 50/30A, $93 camper cabin, per official 2026 reservation content.' },
    cancellationPolicy: '$8.25 (tax incl.) modification fee; changes allowed up to 3 days prior to arrival.',
    confidence: EVIDENCE_CONFIDENCE.HIGH,
    sources: ['https://www.threeriversparks.org/location/baker-campground', 'https://www.threeriversparks.org/location/baker-park-reserve'],
    notes: 'Cleanest disqualification found: official Three Rivers page explicitly states loops sit above the lake with "no view of the lake due to trees," and confirms no site has water or sewer hookup — both mandatory requirements fail on official-source, site-level evidence.',
  }),

  record({
    requestedName: 'Shell Lake Municipal Campground',
    resolvedName: 'Shell Lake Municipal Campground — Lakefront sites #1-12',
    location: 'Shell Lake, WI (Washburn County)',
    drivingHoursFrom55449: 1.75,
    officialWebsiteUrl: 'http://www.shelllake.org/business/shell-lake-municipal-campground-2/',
    officialReservationUrl: 'https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/',
    seasonOfOperation: 'Seasonal — water service suspended in colder weather to prevent freeze-ups (exact dates unconfirmed).',
    siteTypes: ['47 total sites; sites #1-12 lakefront'],
    waterfrontStatus: WATERFRONT_STATUS.DIRECT_WATERFRONT,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.YES, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 65, currency: 'USD', unit: 'night', notes: '$455/week. Pulled directly from live official per-site booking pages, verified 2026-08-23; one page referenced 2027 rate applicability — confirm exact-season pricing before booking.' },
    cancellationPolicy: '30+ days: 100% refund via promo code. 14-29 days: 50% refund. <14 days: no refund.',
    confidence: EVIDENCE_CONFIDENCE.HIGH,
    sources: [
      'https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/',
      'https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/site_5/book_now/',
      'http://www.shelllake.org/business/shell-lake-municipal-campground-2/',
    ],
    notes: 'The spec\'s own model example for HIGH-confidence, site-level evidence. Site 5 (lakefront, $65) confirmed directly via per-site booking page. Electric amperage and verbatim "flush toilet" wording were not itemized on the fetched pages (strongly implied, not verbatim) — confirm both before final BOOKING_READY sign-off.',
  }),
  record({
    requestedName: 'Shell Lake Municipal Campground',
    resolvedName: 'Shell Lake Municipal Campground — Center row sites #13-47',
    location: 'Shell Lake, WI (Washburn County)',
    drivingHoursFrom55449: 1.75,
    officialWebsiteUrl: 'http://www.shelllake.org/business/shell-lake-municipal-campground-2/',
    officialReservationUrl: 'https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/',
    siteTypes: ['47 total sites; #13-37 center row (sewer), #39-47 no sewer', '12 pull-thru sites #13-24'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.YES, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 50, currency: 'USD', unit: 'night', notes: '$350/week. Verified 2026-08-23 via official per-site booking page (site 15).' },
    cancellationPolicy: '30+ days: 100% refund via promo code. 14-29 days: 50% refund. <14 days: no refund.',
    confidence: EVIDENCE_CONFIDENCE.HIGH,
    sources: ['https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/', 'https://www.washburncountyparks.us/parks/camping/shell_lake_municipal_campground/site_15/book_now/'],
    notes: 'Same campground, non-lakefront tier — confirmed via site 15\'s official booking page as "center row," not lakefront. Fails the waterfront requirement on the same HIGH-confidence official source that qualifies sites #1-12.',
  }),

  record({
    requestedName: 'Country Camping',
    resolvedName: 'Country Campground (Detroit Lakes, MN)',
    ambiguous: true,
    ambiguityNote: 'No campground branded exactly "Country Camping" was found — this is the closest name match, not a confirmed identification.',
    location: 'Detroit Lakes, MN (Becker County)',
    drivingHoursFrom55449: 3.25,
    officialWebsiteUrl: 'https://countrycampground.org/',
    officialReservationUrl: null,
    noReservationReason: 'Phone-only booking ((218) 847-9621) — no online reservation URL found.',
    seasonOfOperation: 'May 1 - September 30',
    siteTypes: ['30 full-hookup sites (16 pull-through), up to 60ft'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://countrycampground.org/', 'https://countrycampground.org/the-sites'],
    notes: 'Official site\'s own marketing describes the property as "5 minutes from beautiful Detroit Lakes" — i.e. explicitly not on the lake, failing the waterfront requirement by the property\'s own description.',
  }),

  record({
    requestedName: 'Pettibone Resort',
    resolvedName: 'Pettibone Resort (West Channel / Bay waterfront sites)',
    location: 'La Crosse, WI (La Crosse County)',
    drivingHoursFrom55449: 3.5,
    officialWebsiteUrl: 'https://pettiboneresort.com/',
    officialReservationUrl: null,
    noReservationReason: 'No online reservation system — official site states all bookings must be made by phone or in person ((608) 782-5858).',
    seasonOfOperation: 'Early spring - October',
    siteTypes: ['~300 total sites; "West Channel" and "Bay" are the waterfront categories (over half of all sites)'],
    waterfrontStatus: WATERFRONT_STATUS.DIRECT_WATERFRONT,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.A30,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    nightlyRate: { amount: 69, currency: 'USD', unit: 'night', notes: '7th night free, plus WI sales tax. Confirmed directly on the official Rates & Reservations page, verified 2026-08-23.' },
    cancellationPolicy: 'At least 2 weeks\' notice required, or the card on file is automatically billed (no exceptions).',
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://pettiboneresort.com/rv-park-campground/rv-sites/', 'https://pettiboneresort.com/rv-park-campground/rates-reservations/'],
    notes: 'Waterfront (West Channel/Bay) and water+electric hookups are confirmed at the site-CATEGORY level via the official site (majority 30A, some 50A) — stronger than most entries, but exact individual site numbers and bathhouse facts (flush vs. vault, hot water) are unconfirmed. Corrected from an initial "Nelson, WI" hypothesis to the actual La Crosse, WI location. No online booking exists at all, which independently blocks BOOKING_READY regardless of amenity facts.',
  }),

  record({
    requestedName: 'Herbster Wisconsin campgrounds',
    resolvedName: 'Herbster Campground (Herbster, WI, on Lake Superior)',
    location: 'Herbster, WI (Bayfield County)',
    drivingHoursFrom55449: 3.5,
    officialWebsiteUrl: 'https://herbsterwisconsin.com/',
    officialReservationUrl: null,
    noReservationReason: 'First-come, first-served only — explicitly confirmed "no reservations accepted."',
    siteTypes: ['Tent sites directly on the Lake Superior shore', 'electric-only sites', '~13 RV sites with water + 50A electric'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_VIEW,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.A50,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://herbsterwisconsin.com/', 'https://thedyrt.com/camping/wisconsin/herbster-campground', 'https://lakesuperiorcircletour.info/location/herbster-campground/'],
    notes: 'Official campground subpage returned HTTP 403 on direct fetch — amenity facts rely on third-party summaries, though the no-reservations fact is well-corroborated across multiple sources. Even if amenities check out, the complete absence of a reservation system is a hard disqualifier for this product\'s booking-link requirement (spec section 15).',
  }),
];

/**
 * 2026-08-31 weekly re-verification pass: this session's network egress policy blocked direct
 * fetch/navigation to every campground, park, and reservation-system domain in this file
 * (dovr.org, recreation.gov, dnr.state.mn.us, threeriversparks.org, washburncountyparks.us,
 * countrycampground.org, pettiboneresort.com, herbsterwisconsin.com, championsriversideresort.com,
 * washingtoncountymn.gov, campspot.com, reserveamerica.com — all returned a proxy-level 403).
 * Only WebSearch's aggregated summaries were reachable, which does not meet this file's evidence
 * bar for updating an existing HIGH/MEDIUM-confidence fact or bumping verifiedAt — so no field on
 * any of the 17 favorites or 4 existing discoveries above/below was changed this pass, despite
 * several promising unconfirmed leads (a possible online-reservation system now live at Herbster,
 * a possible $42/night rate at Country Campground, a possible sewer hookup at Champions Riverside).
 * Re-run this pass once outbound access to these domains is restored.
 */

/**
 * 2026-09-07 weekly re-verification pass: the same organization egress policy blocked this
 * session too, and this pass confirmed the block is total rather than a per-domain denylist —
 * direct fetch attempts against dovr.org, www.dnr.state.mn.us, www.campspot.com,
 * www.recreation.gov, en.wikipedia.org, and even www.anthropic.com were all rejected by the
 * proxy (`connect_rejected`, gateway 403), and the proxy status endpoint confirms outbound is
 * non-selective (`"selective": false`) with no per-tool exception for these domains. Only
 * WebSearch's aggregated summaries were reachable — again not enough to honestly upgrade or
 * bump verifiedAt on any of the 17 favorites or 5 prior discoveries, so none of their fields
 * were touched this pass either. One new discovery was added below (Rice Creek Chain of Lakes
 * Regional Park, Anoka County) at LOW confidence on the same search-summary-only basis as last
 * week's Northern Skys entry. Re-run this pass once outbound access is restored — ideally
 * confirming that restoration with a plain fetch of a known-reachable page (not a campground
 * domain) before trusting any "still blocked" finding.
 */

/**
 * 2026-09-14 weekly re-verification pass: outbound access is still totally blocked, for a third
 * consecutive week. This pass followed the standing recommendation above and tested restoration
 * against a plain, non-campground page first — a direct fetch of https://example.com/ — before
 * touching any campground domain; it failed with the same `EGRESS_BLOCKED` / proxy CONNECT 403 as
 * every campground/park/reservation domain tried afterward (washburncountyparks.us,
 * dnr.state.mn.us), and the proxy status endpoint again reports non-selective, organization-wide
 * blocking with no exception for these domains. Only WebSearch's aggregated summaries were
 * reachable — still not enough to honestly upgrade or bump verifiedAt on any of the 17 favorites
 * or 6 prior discoveries, so (as in the prior two passes) none of their fields were touched.
 * One new discovery was added below (Baylor Regional Park, Carver County, MN) at LOW confidence
 * on the same search-summary-only basis as the two prior weeks' additions.
 * Re-run this pass once outbound access is restored — confirm restoration against a plain
 * non-campground page first, exactly as this pass did, before trusting any "still blocked" result.
 */

/**
 * 2026-09-21 weekly re-verification pass: outbound access is still totally blocked, for a fourth
 * consecutive week. This pass again tested restoration against a plain, non-campground page first —
 * a direct fetch of https://example.com/ — before touching any campground domain; it failed with
 * the same EGRESS_BLOCKED / proxy-rejected result, and the proxy status endpoint again reports
 * non-selective, organization-wide blocking ("selective": false) with no exception for these
 * domains. Only WebSearch's aggregated summaries were reachable — still not enough to honestly
 * upgrade or bump verifiedAt on any of the 17 favorites or 7 prior discoveries, so (as in the prior
 * three passes) none of their fields were touched.
 * Three new discoveries were added below at LOW confidence on the same search-summary-only basis
 * as the prior three weeks' additions: St. Croix Bluffs Regional Park (Washington County — the
 * traveler's existing Lake Elmo discovery's sister park), Fish Lake Resort and Campground (Mora,
 * MN — a private resort with a named, numbered "Lakeshore" site tier), and Schroeder County Park
 * (Wright County, on Cedar Lake).
 * Re-run this pass once outbound access is restored — confirm restoration against a plain
 * non-campground page first, exactly as this pass did, before trusting any "still blocked" result.
 */

/**
 * 2026-09-28 weekly re-verification pass: outbound access is still totally blocked, for a fifth
 * consecutive week. This pass again tested restoration against a plain, non-campground page first —
 * a direct fetch of https://example.com/ via both curl and WebFetch — before touching any campground
 * domain; both failed with the same EGRESS_BLOCKED / proxy CONNECT 403 result as every prior week,
 * and the proxy status endpoint again reports non-selective, organization-wide blocking
 * ("selective": false) with no exception for these domains. Only WebSearch's aggregated summaries
 * were reachable — still not enough to honestly upgrade or bump verifiedAt on any of the 17
 * favorites or 10 prior discoveries, so (as in the prior four passes) none of their fields were
 * touched this pass.
 * Two new discoveries were added below at LOW confidence on the same search-summary-only basis as
 * the prior four weeks' additions: Floodwood Municipal Campground (St. Louis County, MN — every
 * site has water + electric per the city's own page, though river-frontage is campground-level, not
 * confirmed per-site) and Lake Ahquabi State Park (Warren County, IA — 52 of ~96 lakeshore sites
 * reported as full hookup, at the edge of the traveler's 5-hour radius).
 * Re-run this pass once outbound access is restored — confirm restoration against a plain
 * non-campground page first, exactly as this pass did, before trusting any "still blocked" result.
 */

/**
 * 2026-10-12 weekly re-verification pass (no pass ran 2026-10-05 — this one covers both weeks):
 * outbound access is still totally blocked, for a sixth consecutive pass. This time the failure
 * signature changed from the prior five passes' proxy CONNECT 403 to a DNS-level `getaddrinfo
 * ENOTFOUND` on every tested domain — dnr.state.mn.us, washburncountyparks.us, campspot.com,
 * google.com, en.wikipedia.org, and even example.com all failed to resolve — while
 * www.anthropic.com resolved and fetched successfully. That confirms this is still a
 * destination-scoped network policy (an allowlist, not an open-then-blocked proxy), not a
 * transient outage, and it still has no exception for any campground/park/reservation domain. Only
 * WebSearch's aggregated summaries were reachable — still not enough to honestly upgrade or bump
 * verifiedAt on any of the 17 favorites or 12 prior discoveries, so none of their fields were
 * touched this pass either.
 * One new discovery was added below: Lakeshore RV Park (Ortonville, MN, on Big Stone Lake), at LOW
 * confidence on the same search-summary-only basis as all prior discoveries added while this
 * block has been in effect.
 * Recommendation (unchanged, now six passes running): the traveler should widen this environment's
 * network access policy (Allowed domains, or a broader access level) to let this session reach
 * official park/campground/reservation-system domains directly — see the environment's network
 * settings. Re-run this pass once that access is restored; confirm restoration against a plain
 * non-campground page first, exactly as this pass did, before trusting any "still blocked" result.
 */

/**
 * 2026-10-19 weekly re-verification pass: outbound access is still totally blocked, for a seventh
 * consecutive pass. This pass again confirmed the block against a plain, non-campground page first —
 * a direct curl fetch of https://example.com/ — before touching any campground domain; it failed
 * with "CONNECT tunnel failed, response 403" (connect_rejected), identically to direct curl attempts
 * against www.dnr.state.mn.us and www.recreation.gov, and a WebFetch call against an official DNR
 * page (dnr.state.mn.us) failed with "getaddrinfo ENOTFOUND". Two domains on this session's
 * pre-configured allowlist (www.anthropic.com, registry.npmjs.org) resolved and fetched
 * successfully, confirming this is still the same destination-scoped allowlist policy, not a
 * transient outage, with no exception for any campground/park/reservation domain. Only WebSearch's
 * aggregated summaries were reachable — still not enough to honestly upgrade or bump verifiedAt on
 * any of the 17 favorites or 13 prior discoveries, so none of their fields were touched this pass
 * either (same standard applied in all six prior blocked passes above).
 * Two new discoveries were added below, both Iowa DNR state parks with official-page-level language
 * confirming full-hookup (water+sewer+electric) campsites rather than the electric-only pattern that
 * recurs across this file's existing MN/WI DNR state-park entries: Lake Darling State Park (Brighton,
 * IA) and Brushy Creek State Recreation Area (Lehigh, IA, Beach Campground). Both are LOW confidence
 * on the same search-summary-only basis as every discovery added during this seven-week block.
 * Recommendation (unchanged, now seven passes running): the traveler should widen this environment's
 * network access policy (Allowed domains, or a broader access level) to let this session reach
 * official park/campground/reservation-system domains directly. Re-run this pass once that access is
 * restored; confirm restoration against a plain non-campground page first, exactly as this pass did,
 * before trusting any "still blocked" result.
 */

/**
 * Not a campground — the official Wisconsin DNR reservation PLATFORM used across the entire WI
 * state park system (spec section 10's "Wisconsin GoingToCamp system" entry). Kept separate from
 * FAVORITE_CAMPGROUNDS since it has no qualification verdict of its own; individual WI state
 * parks booked through it should be researched and added as their own records.
 */
const WISCONSIN_GOING_TO_CAMP_PLATFORM = {
  name: 'Wisconsin GoingToCamp (WI DNR reservation platform)',
  url: 'https://wisconsin.goingtocamp.com/',
  officialInfoUrl: 'https://dnr.wisconsin.gov/topic/parks/camping',
  description: 'Official online reservation platform for the entire Wisconsin State Park System (6,000+ sites). Replaced the old Reserve America system. Amenity policy varies by individual park.',
  verification: { confidence: EVIDENCE_CONFIDENCE.HIGH, sources: ['https://dnr.wisconsin.gov/topic/parks/camping', 'https://wisconsin.goingtocamp.com/'], verifiedAt: VERIFIED_AT },
};

/**
 * Spec section 11/22: campgrounds discovered as similar to the traveler's stated preferences,
 * beyond the originally-supplied list. None are pre-qualified — same strict evaluation applies.
 */
const SIMILAR_CAMPGROUND_DISCOVERY = [
  record({
    requestedName: null,
    resolvedName: 'Lake Elmo Park Reserve Campground (Washington County Parks)',
    location: 'Lake Elmo, MN (Washington County)',
    drivingHoursFrom55449: 0.67,
    officialWebsiteUrl: 'https://www.washingtoncountymn.gov/facilities/facility/details/lake-elmo-park-reserve-15',
    officialReservationUrl: 'https://washcoparks.usedirect.com/WashCoWeb/Default.aspx',
    seasonOfOperation: 'April 24 - October 17, 2026',
    siteTypes: ['108 total sites (80 modern electric, most with water; 20 rustic non-electric; 5 hike-in; 3 group)'],
    waterfrontStatus: WATERFRONT_STATUS.UNKNOWN,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 35, currency: 'USD', unit: 'night (modern, low end)', notes: '$35-$50 modern sites depending on hookup tier; $30 rustic/hike-in. Verified 2026-08-23.' },
    cancellationPolicy: '3 days\' advance notice required for refund; $8 reservation fee non-refundable.',
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://www.washingtoncountymn.gov/1820/Camping', 'https://www.washingtoncountymn.gov/facilities/facility/details/lake-elmo-park-reserve-15'],
    notes: 'Hookups/bathhouse/rates are HIGH-confidence official-source facts, but waterfront/lake-view status at the individual-site level is unconfirmed — needs a follow-up check of the county site map before a QUALIFIED call.',
  }),
  record({
    requestedName: null,
    resolvedName: 'Cross Lake Recreation Area (U.S. Army Corps of Engineers)',
    location: 'Crosslake, MN (Crow Wing County)',
    drivingHoursFrom55449: 2.25,
    officialWebsiteUrl: 'https://www.mvp.usace.army.mil',
    officialReservationUrl: 'https://www.recreation.gov/camping/campgrounds/233472',
    seasonOfOperation: 'Roughly spring-mid-October (water/dump station close after Oct 15)',
    siteTypes: ['122 total sites; 97 electric (30/50A), some also with water'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.UNKNOWN,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    cancellationPolicy: '$10 non-refundable modification fee; must check in within 24 hours of scheduled arrival.',
    confidence: EVIDENCE_CONFIDENCE.MEDIUM,
    sources: ['https://www.recreation.gov/camping/campgrounds/233472', 'https://whitefishchain.com/crosslake/u-s-army-corps-of-engineers-campground-crosslake/'],
    notes: 'Official Recreation.gov listing confirms electric hookups and "two accessible hot shower facilities," but which specific sites (of 97 electric) also have water was not itemized in content fetched — needs the individual campsite grid pulled.',
  }),
  record({
    requestedName: null,
    resolvedName: 'Elk Rock State Park (Lake Red Rock, IA) — equestrian sites',
    location: 'near Pella/Knoxville, IA (Marion County)',
    drivingHoursFrom55449: 3.75,
    officialReservationUrl: 'https://iowastateparks.reserveamerica.com/camping/elk-rock-state-park/r/campgroundDetails.do?contractCode=IA&parkId=610155',
    seasonOfOperation: 'Reservations accepted April 1 - October 31',
    siteTypes: ['74 total sites; equestrian "buddy" sites have individual water hookups'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 26, currency: 'USD', unit: 'night (equestrian electric)', notes: 'Standard non-electric $16, standard electric $24, equestrian non-electric $18, equestrian electric $26, equestrian buddy $52-78 peak. Verified 2026-08-23; off-season rates lower.' },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://iowastateparks.reserveamerica.com/camping/elk-rock-state-park/r/campgroundDetails.do?contractCode=IA&parkId=610155'],
    notes: 'Equestrian "buddy" sites are the only ones confirmed with individual water hookup, but were not confirmed waterfront either — standard (non-equestrian) sites have no individual water hookup at all. Sewer is centralized park-wide, no individual hookups anywhere.',
  }),
  record({
    requestedName: null,
    resolvedName: 'Balsam Lake Pine Park (City of Balsam Lake, WI)',
    location: 'Balsam Lake, WI (Polk County)',
    drivingHoursFrom55449: 1.25,
    officialWebsiteUrl: 'https://balsamlakevillage.com/park-recreation/',
    officialReservationUrl: null,
    noReservationReason: 'First-come, first-served — "no reservations required."',
    siteTypes: ['City-operated campground, electric/water/sewer RV connections'],
    waterfrontStatus: WATERFRONT_STATUS.UNKNOWN,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['search summary referencing https://balsamlakevillage.com/park-recreation/'],
    notes: 'Findings drawn from a search-engine summary, not a directly fetched official page. No reservation system exists, which independently fails this product\'s bookable-reservation premise regardless of amenity facts.',
  }),
  record({
    requestedName: null,
    resolvedName: 'Northern Skys RV Resorts Mille Lacs',
    location: 'Isle, MN (Mille Lacs County), on Lake Mille Lacs',
    drivingHoursFrom55449: 1.5,
    officialWebsiteUrl: 'https://northernskys.com/mille-lacs/',
    officialReservationUrl: 'https://www.campspot.com/park/northern-skys-rv-resorts-mille-lacs',
    seasonOfOperation: null,
    siteTypes: ['184 total RV sites across 4 tiers: Full Hookup, Wharf Standard, Park, and Refuge'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 65, currency: 'USD', unit: 'night (Full Hookup / Wharf Standard tier)', notes: 'Full Hookup and Wharf Standard tiers $65/night ($850/month, $3000/season); Park/Refuge tier $35/night ($575/month, $1850/season). Seen via WebSearch snippets of the resort\'s own pricing content and its Campspot listing — not independently fetched this pass.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: ['https://www.campspot.com/park/northern-skys-rv-resorts-mille-lacs', 'https://northernskys.com/mille-lacs/', 'https://northernskys.com/about/'],
    notes: 'New discovery, 2026-08-31 pass. This session\'s network policy blocked direct fetch of every candidate site (see note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact below is from a WebSearch summary, not a direct page load; treat as a lead, not a confirmed fact. Most promising signal: a real, live Campspot online-booking URL and itemized per-tier pricing, closer to this traveler\'s booking-ready pattern than most existing discovery entries. Biggest gaps: waterfront status is only confirmed at the campground level (1,300ft of Lake Mille Lacs shoreline) — which tier, if any, is actually beachfront vs. set back is unconfirmed; sewerHookup is inferred from the "Full Hookup" tier name rather than itemized directly; electric amperage and flush-toilet status are unconfirmed.',
    verifiedAt: RESEARCH_PASS_2026_08_31,
  }),
  record({
    requestedName: null,
    resolvedName: 'Rice Creek Chain of Lakes Regional Park Campground (Anoka County Parks)',
    location: 'Centerville / Lino Lakes, MN (Anoka County)',
    drivingHoursFrom55449: 0.4,
    officialWebsiteUrl: 'https://www.anokacountyparks.com/parks/rice-creek-chain-of-lakes',
    officialReservationUrl: 'https://www.anokacountyparks.com/camping',
    seasonOfOperation: '2026 season: May 8 - September 27 (per WebSearch summary of the official Anoka County Parks camping page; 2026 reservations reported to open March 2).',
    siteTypes: ['57 total sites across 5 loops + 1 group site (60-person capacity)', 'Loops A, B, D: 50A electric + water, back-in and pull-through', 'Loops E, F: no hookups (rustic)', '2 camper cabins'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.A50,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 32, currency: 'USD', unit: 'night (50A electric + water, Loops A/B/D)', notes: '$20/night rustic (Loops E/F); $32/night 50A electric+water; +$8 non-refundable reservation fee; separate vehicle entry permit required ($5/day or $25/year). Per WebSearch summaries of the official Anoka County Parks camping page, not independently fetched this pass.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.anokacountyparks.com/parks/rice-creek-chain-of-lakes',
      'https://www.anokacountyparks.com/camping',
      'https://www.anokacountymn.gov/DocumentCenter/View/1078/Chain-of-Lakes-Campground-Map',
    ],
    notes: 'New discovery, 2026-09-07 pass — closest candidate found to the traveler\'s home ZIP (est. ~25 min). This session\'s network egress policy blocked direct fetch of every candidate site this pass too (see the "2026-09-07 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from a WebSearch summary, treat as a lead, not a confirmed fact. Most important caveat: one summary explicitly states the park\'s lakefront views (on Centerville Lake) "aren\'t at the campground" and are "primarily available along park trails rather than directly from camping sites" — i.e. likely CONDITIONAL/FAILED on the waterfront requirement despite solid individual water+50A-electric hookups on Loops A/B/D, which is why waterfrontStatus is set to LAKE_ACCESS (non-qualifying) rather than a qualifying status. Bathhouse is a central shower/restroom building between Loops B and D plus porta-potties at other loops per reviews — flush-toilet status at the central building was not itemized as verbatim "flush" in anything fetched, so left UNKNOWN. Sewer hookup was not mentioned in any source surfaced and is left UNKNOWN rather than assumed NO.',
    verifiedAt: RESEARCH_PASS_2026_09_07,
  }),
  record({
    requestedName: null,
    resolvedName: 'Baylor Regional Park Campground (Carver County Parks)',
    location: 'Norwood Young America, MN (Carver County), on Eagle Lake',
    drivingHoursFrom55449: 1.25,
    officialWebsiteUrl: 'https://www.carvercountymn.gov/departments/public-works/parks-recreation/parks-trails/baylor-regional-park',
    officialReservationUrl: 'https://www.carvercountymn.gov/departments/public-works/parks-recreation/reservations/camping-at-baylor',
    seasonOfOperation: 'May 8 - October 10, 2026',
    siteTypes: ['50 total sites (35 utility sites with water + 30A electric, back-in)', '15 primitive sites', 'group camping area'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.A30,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: null, currency: 'USD', notes: 'County site references a "Fee Schedule for 2026" and a stay-3-nights/4th-night-free promotion, but no dollar figure was surfaced in WebSearch summaries this pass — not independently confirmed.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.carvercountymn.gov/departments/public-works/parks-recreation/parks-trails/baylor-regional-park',
      'https://www.carvercountymn.gov/departments/public-works/parks-recreation/reservations/camping-at-baylor',
      'https://www.carvercountymn.gov/Home/Components/FacilityDirectory/FacilityDirectory/17/3625',
    ],
    notes: 'New discovery, 2026-09-14 pass. Outbound access was blocked for this candidate too (see the "2026-09-14 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries of official-looking Carver County pages, treat as a lead, not a confirmed fact. Promising signal: 35 of 50 sites confirmed (via summary) with individual water + 30A electric hookups, a real county reservation system, flush-toilet/shower buildings, and closer to the traveler\'s home ZIP than most existing discoveries (~1.25h). Biggest gap: waterfront status is only "adjacent to a lake" / campground-level per the summaries fetched — no individual site was confirmed lake-view or direct-waterfront, so waterfrontStatus is set to LAKE_ACCESS (non-qualifying) rather than a qualifying status; sewer hookup and nightly rate were not surfaced and are left UNKNOWN rather than assumed.',
    verifiedAt: RESEARCH_PASS_2026_09_14,
  }),
  record({
    requestedName: null,
    resolvedName: 'St. Croix Bluffs Regional Park Campground (Washington County Parks)',
    location: 'Denmark Township, MN (Washington County), on the St. Croix River',
    drivingHoursFrom55449: 1,
    officialWebsiteUrl: 'https://www.washingtoncountymn.gov/facilities/facility/details/St-Croix-Bluffs-Regional-Park-19',
    officialReservationUrl: 'https://www.washingtoncountymn.gov/1820/Camping-Reservations',
    seasonOfOperation: '2026 season reported as April 24 - October 17 per one Washington County Parks page (matching sibling park Lake Elmo\'s dates), but another summary instead states "early May to mid-October" — exact open/close dates not reconciled this pass.',
    siteTypes: ['73 total sites', '26 pull-through sites with water + 20/30/50A electric', '36 back-in sites with 20/30A electric only (no water)'],
    waterfrontStatus: WATERFRONT_STATUS.UNKNOWN,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.YES, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.washingtoncountymn.gov/facilities/facility/details/St-Croix-Bluffs-Regional-Park-19',
      'https://www.washingtoncountymn.gov/1820/Camping-Reservations',
      'https://thedyrt.com/camping/minnesota/minnesota-st-croix-bluffs-regional-park',
    ],
    notes: 'New discovery, 2026-09-21 pass — the closest-in-driving-time sister property to the traveler\'s existing Lake Elmo Park Reserve discovery, run by the same Washington County Parks department (likely the same washcoparks.usedirect.com booking platform used at Lake Elmo, but not independently confirmed this pass). Outbound access was blocked for this candidate too (see the "2026-09-21 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries, treat as a lead, not a confirmed fact. Only 26 of 73 sites (the pull-through tier) have an individual water hookup; the other 36 (back-in tier) are electric-only, so waterHookup=YES applies only to that pull-through subset and any specific site must be checked before booking. Waterfront status is only described at the park level ("579-acre park... on the St. Croix River," "direct water access") with no individual site confirmed lake-view/waterfront, so left UNKNOWN rather than assumed either way — needs a site-map-level check.',
    verifiedAt: RESEARCH_PASS_2026_09_21,
  }),
  record({
    requestedName: null,
    resolvedName: 'Fish Lake Resort and Campground',
    location: 'Mora, MN (Kanabec County), on Fish Lake',
    drivingHoursFrom55449: 1.25,
    officialWebsiteUrl: 'https://www.fishlakeresort.co/',
    officialReservationUrl: 'https://www.fishlakeresort.co/reservations',
    siteTypes: ['Lakeshore water/electric RV sites #101-108 (some with reserved boat docks)', 'standard water/electric RV sites up to 42ft', 'hillside/lagoon sites', 'rustic cabins'],
    waterfrontStatus: WATERFRONT_STATUS.DIRECT_WATERFRONT,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.fishlakeresort.co/',
      'https://www.fishlakeresort.co/reservations',
      'https://www.campspot.com/park/fish-lake-resort-and-campground',
      'https://www.rvezy.com/rv-rentals/campground/fish-lake-resort-and-campground',
    ],
    notes: 'New discovery, 2026-09-21 pass — the strongest waterfront signal of this week\'s three finds: a named, individually-numbered "Lakeshore" site tier (#101-108, some with reserved boat docks), similar in specificity to Shell Lake\'s numbered lakefront tier, plus both a direct official reservation page and a live Campspot listing (a real booking-ready pattern). Outbound access was blocked this pass too (see the "2026-09-21 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch/aggregator summaries, treat as a lead, not a confirmed fact. Sources conflict on amperage (one review states all sites are 30A+water, another describes standard sites up to 50A) and on sewer (one generic listing claims full hookups including sewer, one review states "no septic hookups but a dump available") — both left UNKNOWN pending a direct fetch to resolve the conflict rather than guessing which source is current.',
    verifiedAt: RESEARCH_PASS_2026_09_21,
  }),
  record({
    requestedName: null,
    resolvedName: 'Schroeder County Park & Campground (Wright County Parks)',
    location: 'Annandale, MN (Wright County), on Cedar Lake',
    drivingHoursFrom55449: 1.75,
    officialWebsiteUrl: 'https://www.wrightcountymn.gov/facilities/facility/details/Schroeder-County-Park-Campground-11',
    officialReservationUrl: 'https://mnwrightcountyweb.myvscloud.com/webtrac/web/siterentals.html?Location=Schroeder+County+Park',
    seasonOfOperation: null,
    siteTypes: ['50 total sites', 'sites with electric + water hookup', 'sites with electric-only hookup'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.UNKNOWN,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 27.5, currency: 'USD', unit: 'night (electric site, Wright County resident rate)', notes: '$27.50/night resident / $30/night non-resident (electric); $18.50/$20 non-electric; +$6 non-refundable reservation fee. Per WebSearch summary of the official Wright County Parks page, not independently fetched this pass.' },
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.wrightcountymn.gov/facilities/facility/details/Schroeder-County-Park-Campground-11',
      'https://mnwrightcountyweb.myvscloud.com/webtrac/web/siterentals.html?Location=Schroeder+County+Park',
      'https://www.wrightcountymn.gov/m/newsflash/home/detail/5058',
    ],
    notes: 'New discovery, 2026-09-21 pass. Outbound access was blocked this pass too (see the "2026-09-21 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries, treat as a lead, not a confirmed fact. One search result referenced a "CampLinq"-branded booking page (camplinq.com/camps/schroeder-county-park/) while another pointed to a Wright County myvscloud/WebTrac page for the same campground — both may be real (a listing aggregator plus the actual county system) but this was not reconciled, so confirm the correct live URL before surfacing it as bookable. Sandy-beach frontage and near-water siting are described at the campground level ("sites sit close to the water," direct access to a fishing pier), but no specific site number was confirmed lake-view or direct-waterfront, so waterfrontStatus is set to LAKE_ACCESS (non-qualifying) pending a site-map check. Roughly half the campground appears to be electric-only (not water+electric); waterHookup=YES applies only to the water-equipped subset, not confirmed which site numbers.',
    verifiedAt: RESEARCH_PASS_2026_09_21,
  }),
  record({
    requestedName: null,
    resolvedName: 'Floodwood Municipal Campground (City of Floodwood, MN)',
    location: 'Floodwood, MN (St. Louis County), on the St. Louis River',
    drivingHoursFrom55449: 2.75,
    officialWebsiteUrl: 'https://floodwoodmn.gov/municipal-campground',
    officialReservationUrl: 'https://camplinq.com/camps/floodwood-campground/',
    seasonOfOperation: 'Early May - late September',
    siteTypes: ['RV and tent sites, all with water + electric hookup'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.NO,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.YES },
    nightlyRate: { amount: 20, currency: 'USD', unit: 'night (tent, per one summary)', notes: '$20/night cited for tent camping in one summary; RV/hookup-site rate not itemized separately in anything surfaced this pass — not independently confirmed.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://floodwoodmn.gov/municipal-campground',
      'https://camplinq.com/camps/floodwood-campground/',
      'https://thedyrt.com/camping/minnesota/minnesota-floodwood-municipal-campground',
    ],
    notes: 'New discovery, 2026-09-28 pass. Outbound access was blocked this pass too (see the "2026-09-28 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries, treat as a lead, not a confirmed fact. Strongest signal: multiple independent summaries agree every site has both water and electric hookup (recently renovated pads/pedestals) and a real CampLinq online-booking platform exists, closer to this traveler\'s booking-ready pattern than most existing discovery entries. Biggest gap: the campground "sits on the banks of the St. Louis River" with a shared dock for river access, but no individual site was confirmed riverfront/river-view, so waterfrontStatus is set to LAKE_ACCESS (non-qualifying) rather than assumed DIRECT_WATERFRONT. Sewer is a shared dump station, not per-site, per the same summaries. Electric amperage, bathhouse flush-toilet status, and an itemized hookup-site nightly rate were not surfaced and are left UNKNOWN/unconfirmed rather than assumed.',
    verifiedAt: RESEARCH_PASS_2026_09_28,
  }),
  record({
    requestedName: null,
    resolvedName: 'Lake Ahquabi State Park Campground (Iowa DNR)',
    location: 'Indianola, IA (Warren County), on Lake Ahquabi',
    drivingHoursFrom55449: 4.5,
    officialWebsiteUrl: 'https://www.iowadnr.gov/places-go/state-parks/all-parks/lake-ahquabi-state-park',
    officialReservationUrl: 'https://iowastateparks.reserveamerica.com/camping/lake-ahquabi-state-park/r/campgroundDetails.do?parkId=610149&contractCode=IA',
    seasonOfOperation: 'Reservations accepted March - November (per WebSearch summary of the official reservation system; not independently confirmed via direct fetch).',
    siteTypes: ['~96 lakeshore sites: 52 full hookup (water/sewer/20-30-50A electric), 41 electric-only'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    nightlyRate: { amount: null, currency: 'USD', notes: 'No dollar figure surfaced in WebSearch summaries this pass — not independently confirmed.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.iowadnr.gov/places-go/state-parks/all-parks/lake-ahquabi-state-park',
      'https://iowastateparks.reserveamerica.com/camping/lake-ahquabi-state-park/r/campgroundDetails.do?parkId=610149&contractCode=IA',
      'https://thedyrt.com/camping/iowa/iowa-lake-ahquabi-state-park',
    ],
    notes: 'New discovery, 2026-09-28 pass — at the edge of the traveler\'s stated 0-5 hour driving radius (~4.5h estimate; unlike the rest of this file, not pulled from a routing API). Outbound access was blocked this pass too (see the "2026-09-28 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries, treat as a lead, not a confirmed fact. Strongest signal of this pass\'s two finds: 52 of ~96 sites reported as true full-hookup (water + sewer + electric) on a reservable, 100%-online-booking official ReserveAmerica system, similar in strength to Elk Rock\'s equestrian sites already in this list. Biggest gap: sites are described only as "along the lakeshore" / "on or near the water" at the campground level — no individual site number was confirmed directly waterfront or lake-view, so waterfrontStatus is set to LAKE_ACCESS (non-qualifying) pending a site-map check, consistent with how this file treats every other "near the water" claim that stops short of a numbered lakefront tier (e.g. Shell Lake\'s confirmed #1-12). Electric amperage, bathhouse type, and nightly rate were not surfaced and are left UNKNOWN/unconfirmed rather than assumed.',
    verifiedAt: RESEARCH_PASS_2026_09_28,
  }),
  record({
    requestedName: null,
    resolvedName: 'Lakeshore RV Park (Ortonville, MN, on Big Stone Lake)',
    location: 'Ortonville, MN (Big Stone County), on Big Stone Lake',
    drivingHoursFrom55449: 3,
    officialWebsiteUrl: null,
    officialReservationUrl: null,
    noReservationReason: 'Aggregator listings (RoverPass via AAA Trip Canvas) describe instant online booking from $60/night, but no direct reservation URL for this specific property was surfaced in search results this pass — only phone numbers ((320) 839-3701 / (800) 936-7386) and third-party aggregator pages were found.',
    seasonOfOperation: 'Conflicting: one aggregator gives closed dates Sept 11 - April 14 (i.e. open mid-April - early September), another gives April 1 - October 31 — not independently confirmed.',
    siteTypes: ['6 full-hookup RV sites (per one aggregator) or ~94 total sites (per another, inconsistent counts)', '2 cabins', '4 tent sites'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    nightlyRate: { amount: 60, currency: 'USD', unit: 'night (starting rate, per aggregator)', notes: '"From $60 USD/night" per RoverPass-sourced aggregator content (AAA Trip Canvas); taxes/fees calculated at checkout per that source. Not independently confirmed via the property\'s own site.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.campendium.com/lakeshore-rv-park-ortonville-mn',
      'https://exploreminnesota.com/profile/lakeshore-rv-park-inc/437',
      'https://www.outdoorsy.com/campground-rental/ortonville_mn/lakeshore-rv-park-ortonville_425-listing',
      'https://ww1.aaa.com/tripcanvas/campground/lakeshore-rv-park-38081',
    ],
    notes: 'New discovery, 2026-10-12 pass. Outbound access to non-allowlisted domains was blocked this pass too (see the "2026-10-12 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries, treat as a lead, not a confirmed fact. Full hookup (water/electric/sewer, 20/30/50A per site type) on Big Stone Lake is the strongest signal, but sources disagree sharply on total site count (6 full-hookup sites vs. ~94 total sites) and season dates, and no site-level waterfront confirmation exists (hence LAKE_ACCESS, non-qualifying, pending confirmation) despite the "on Big Stone Lake" framing. No official-site URL or direct reservation URL was found in search results this pass (only aggregator/booking-platform pages) — the property\'s own domain and booking page need to be confirmed with a direct fetch once outbound access allows it.',
    verifiedAt: RESEARCH_PASS_2026_10_12,
  }),
  record({
    requestedName: null,
    resolvedName: 'Lake Darling State Park Campground (Iowa DNR)',
    location: 'Brighton, IA (Washington County), on Lake Darling',
    drivingHoursFrom55449: 4.75,
    officialWebsiteUrl: 'https://www.iowadnr.gov/lakedarling',
    officialReservationUrl: 'https://iowastateparks.reserveamerica.com/camping/lake-darling-state-park/r/campgroundDetails.do?parkId=610109&contractCode=IA',
    seasonOfOperation: 'One source states April 1 - October 31; a booking aggregator instead lists the campground as reservable year-round — not reconciled this pass.',
    siteTypes: ['~80 total sites (source-dependent): ~15 full-hookup (water/sewer/electric), ~50 electric-only (20/30/50A), ~15 non-electric tent'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    nightlyRate: { amount: null, currency: 'USD', notes: 'Figures found conflict sharply and are undated/outdated ($16, $19, $28, and a $2-$80 aggregator range were all cited by different third-party sources) — no reliable current rate surfaced; check the Iowa DNR 2026 camping rate sheet directly.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://www.iowadnr.gov/lakedarling',
      'https://iowastateparks.reserveamerica.com/camping/lake-darling-state-park/r/campgroundDetails.do?parkId=610109&contractCode=IA',
      'https://campflare.com/campground/lake-darling-state-park-109',
    ],
    notes: 'New discovery, 2026-10-19 pass — at the edge of the traveler\'s stated 0-5 hour driving radius (~4.75h estimate, not a routing API). Outbound access was blocked this pass too (see the "2026-10-19 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries of official-looking Iowa DNR/ReserveAmerica pages, treat as a lead, not a confirmed fact. Strongest signal: the official iowadnr.gov/lakedarling page itself is summarized as describing "full-hookup, electric and non-electric sites with modern shower and restroom facilities," and the campground sits directly along the lakeshore with both sections reported to have waterfront sites — a stronger official-source water-hookup claim than most MN/WI DNR state-park entries already in this file, which consistently describe electric-only sites with centralized water. Biggest gaps: no individual site number was confirmed lake-view/waterfront (hence LAKE_ACCESS, non-qualifying, pending a site-map check), electric amperage and bathhouse flush/hot-water facts were not itemized, and the nightly rate and season dates conflict across sources and need a direct fetch to resolve.',
    verifiedAt: RESEARCH_PASS_2026_10_19,
  }),
  record({
    requestedName: null,
    resolvedName: 'Brushy Creek State Recreation Area — Beach Campground (Iowa DNR)',
    location: 'Lehigh, IA (Webster County), on Brushy Creek Lake',
    drivingHoursFrom55449: 3,
    officialWebsiteUrl: 'https://iowadnr.gov/Places-to-Go/State-Parks/Iowa-State-Parks/Brushy-Creek-State-Rec-Area',
    officialReservationUrl: 'https://iowastateparks.reserveamerica.com/camping/brushy-creek-state-recreation-area/r/campgroundDetails.do?parkId=610108&contractCode=IA',
    seasonOfOperation: null,
    siteTypes: ['Beach Campground: electric, non-electric, and full-hookup (water + sewer) sites', 'separate North/South Equestrian campgrounds (electric and non-electric only, per one source; a second source states the South Equestrian campground also has some full-hookup sites)'],
    waterfrontStatus: WATERFRONT_STATUS.LAKE_ACCESS,
    waterHookup: HOOKUP.YES,
    electricHookup: HOOKUP.YES,
    electricAmperage: AMPERAGE.UNKNOWN,
    sewerHookup: HOOKUP.YES,
    bathhouse: { flushToilets: HOOKUP.UNKNOWN, hotColdWater: HOOKUP.UNKNOWN, hotShowers: HOOKUP.UNKNOWN },
    nightlyRate: { amount: null, currency: 'USD', notes: 'One third-party listing cites $25-$35/night for the full-hookup beach-campground sites; not independently confirmed via an official rate page.' },
    cancellationPolicy: null,
    confidence: EVIDENCE_CONFIDENCE.LOW,
    sources: [
      'https://iowadnr.gov/Places-to-Go/State-Parks/Iowa-State-Parks/Brushy-Creek-State-Rec-Area',
      'https://iowastateparks.reserveamerica.com/camping/brushy-creek-state-recreation-area/r/campgroundDetails.do?parkId=610108&contractCode=IA',
      'https://iowadnr.gov/idnr/About-DNR/DNR-News-Releases/ArticleID/4912/Public-invited-to-meeting-discussing-campground-renovations-at-Brushy-Creek',
    ],
    notes: 'New discovery, 2026-10-19 pass. Outbound access was blocked this pass too (see the "2026-10-19 weekly re-verification pass" note above the FAVORITE_CAMPGROUNDS/SIMILAR_CAMPGROUND_DISCOVERY boundary), so nothing here was independently navigated to — every fact is from WebSearch summaries of official-looking Iowa DNR pages, treat as a lead, not a confirmed fact. Strongest signal: the official Iowa DNR page is summarized as stating the "non-equestrian campground contains electric and full hookup sites with water and a sewer," on a 690-acre lake with a designated swimming beach. Important caveat: a 2024 DNR news release describes planned campground renovations (adding 50A electric, new water lines, and full-hookup sites) at the Beach and Equestrian campgrounds — current on-the-ground status of that work was not confirmed this pass, so which specific sites currently have water hookups may have changed since. No individual site was confirmed lake-view/waterfront (hence LAKE_ACCESS, non-qualifying), and electric amperage, bathhouse type, and nightly rate are all unconfirmed/conflicting.',
    verifiedAt: RESEARCH_PASS_2026_10_19,
  }),
];

module.exports = { FAVORITE_CAMPGROUNDS, SIMILAR_CAMPGROUND_DISCOVERY, WISCONSIN_GOING_TO_CAMP_PLATFORM };
