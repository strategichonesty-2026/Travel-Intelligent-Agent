/**
 * Colorado mountain towns for a WINTER trip (owner request 2026-12-07: the Colorado page showed one
 * vague "Colorado (Rocky Mountain region)" card with no towns, no prices and summer sights).
 *
 * Stored research, checked 2026-12-07. Nothing here is a live price:
 *   - hotelPerNight: our rough estimate of advertised nightly rates seen in December 2026 searches.
 *     Always shown as "Estimate", never "Verified".
 *   - liftTicketPeak: the highest advertised single-day walk-up price for 2026-27 (peak dates, no
 *     discounts), from the Denver Gazette list of 2026-11-11. Buying ahead online is usually cheaper.
 *   - driveFromDen: typical driving time from Denver International Airport in good weather.
 * Winter-only list: no summer-only sights (Trail Ridge Road is closed to through travel in winter).
 */

const LIFT_SOURCE = 'https://www.denvergazette.com/2026/11/11/lift-ticket-hits-392-at-colorado-resort-above-300-at-six-others/';

const TOWNS = [
  {
    id: 'estes-park',
    name: 'Estes Park',
    tier: 'main',
    style: ['scenery'],
    pitch: 'Quiet mountain town at the edge of Rocky Mountain National Park. Best for snowy scenery, wildlife and easy snowshoe walks.',
    driveFromDen: { text: 'about 1 hour 30 minutes', minutes: 90 },
    hotelPerNight: { low: 160, high: 180, note: 'Resort and lodge rooms, our rough estimate from advertised rates.' },
    hotelSearch: 'Estes Park, Colorado',
    ski: { text: 'No ski area in town. For skiing, choose Winter Park or Breckenridge.' },
    things: [
      { name: 'Snowshoe walk near Bear Lake', detail: 'Easy snowshoe trails in Rocky Mountain National Park. Ranger-led snowshoe walks run mid-January to mid-March when there is enough snow.', url: 'https://www.nps.gov/romo/planyourvisit/winter-recreation.htm', style: 'scenery' },
      { name: 'Sledding at Hidden Valley', detail: 'The only sledding area in the national park. Bring your own sled.', url: 'https://www.nps.gov/romo/planyourvisit/winter-recreation.htm', style: 'scenery' },
      { name: 'Winter drive to Bear Lake and Moraine Park', detail: 'Snowy peaks and elk. Trail Ridge Road over the top is closed in winter, so stay on the lower roads.', url: 'https://www.nps.gov/romo/planyourvisit/road_status.htm', style: 'scenery' },
      { name: 'Downtown Estes Park and the Riverwalk', detail: 'Shops, cafés and an easy walk on a cold or snowy day.', url: 'https://www.visitestespark.com/rocky-mountain-national-park/winter-and-spring/snowshoeing/', style: 'scenery' },
    ],
  },
  {
    id: 'winter-park',
    name: 'Winter Park',
    tier: 'main',
    style: ['ski', 'scenery'],
    pitch: 'Ski town closest to Denver, with snowshoe and tubing for non-skiers. A ski train runs from downtown Denver on some days.',
    driveFromDen: { text: 'about 1 hour 50 minutes', minutes: 110 },
    hotelPerNight: { low: 150, high: 250, note: 'Ski-town lodging, our rough estimate from advertised rates.' },
    hotelSearch: 'Winter Park, Colorado',
    ski: { text: 'Winter Park Resort.', liftTicketPeak: 267, liftSource: LIFT_SOURCE },
    things: [
      { name: 'Ski or snowboard at Winter Park Resort', detail: 'Optional. Lift tickets are extra (see below the table).', url: 'https://winterparkresort.com/plan-your-trip/getting-here/winter-park-express', style: 'ski' },
      { name: 'Snowshoe or cross-country ski', detail: 'Groomed Nordic trails and snowshoe routes around Winter Park and Fraser.', url: 'https://www.playwinterpark.com/winter-park-non-skiers', style: 'scenery' },
      { name: 'Snow tubing', detail: 'Easy fun for non-skiers.', url: 'https://www.playwinterpark.com/winter-park-non-skiers', style: 'scenery' },
      { name: 'Winter Park Express ski train', detail: 'Amtrak train from Denver Union Station, Thursday to Sunday, December 10, 2026 to April 4, 2027, from $9 one way (advertised). Not on Monday to Wednesday.', url: 'https://www.amtrak.com/winter-park-express', style: 'ski' },
    ],
  },
  {
    id: 'glenwood-springs',
    name: 'Glenwood Springs',
    tier: 'main',
    style: ['scenery', 'ski'],
    pitch: 'Hot springs town in a red-rock canyon. The lowest hotel prices of the three, but the longest drive.',
    driveFromDen: { text: 'about 3 hours', minutes: 180 },
    hotelPerNight: { low: 80, high: null, note: 'From about $80 a night, our rough estimate from advertised rates.' },
    hotelSearch: 'Glenwood Springs, Colorado',
    ski: { text: 'Small ski area nearby: Sunlight Mountain.', liftTicketPeak: 109, liftSource: LIFT_SOURCE },
    things: [
      { name: 'Glenwood Hot Springs Pool', detail: 'Big outdoor hot springs pool, open daily 9 am to 9 pm (closed for maintenance on January 12, 2027).', url: 'https://hotspringspool.com/home-page/hours-of-operation/', style: 'scenery' },
      { name: 'Iron Mountain Hot Springs', detail: 'Small hot springs pools by the river.', url: 'https://visitglenwood.com/blog/2024/12/its-open-season-for-winter-fun-in-glenwood-springs/', style: 'scenery' },
      { name: 'Glenwood Caverns cave tour', detail: 'Underground cave tours. Winter opening days vary, so check before you go.', url: 'https://visitglenwood.com/blog/2024/12/its-open-season-for-winter-fun-in-glenwood-springs/', style: 'scenery' },
      { name: 'Ski at Sunlight Mountain', detail: 'Optional. A small, cheaper ski area a short drive from town.', url: 'https://visitglenwood.com/blog/2024/12/its-open-season-for-winter-fun-in-glenwood-springs/', style: 'ski' },
    ],
  },
  {
    id: 'breckenridge',
    name: 'Breckenridge',
    tier: 'pricier',
    style: ['ski', 'scenery'],
    pitch: 'Famous ski town with a historic Main Street. More to do, but hotels and lift tickets cost more.',
    driveFromDen: { text: 'about 1 hour 50 minutes', minutes: 110 },
    hotelPerNight: { low: 210, high: 250, note: 'Our rough estimate from advertised rates.' },
    hotelSearch: 'Breckenridge, Colorado',
    ski: { text: 'Breckenridge Ski Resort.', liftTicketPeak: 332, liftSource: LIFT_SOURCE },
    things: [
      { name: 'Ski or snowboard at Breckenridge', detail: 'Optional. Lift tickets are extra (see below the table).', url: 'https://gobreck.com/seasons/winter-spring/winter-activities/', style: 'ski' },
      { name: 'Snowshoe or Nordic ski', detail: 'Nordic center trails, on your own or with a guide.', url: 'https://gobreck.com/go-breck/16-snowy-things-to-do-if-you-dont-ski/', style: 'scenery' },
      { name: 'Sleigh ride or dog sledding', detail: 'Guided tours in the forest. Book ahead.', url: 'https://gobreck.com/go-breck/16-snowy-things-to-do-if-you-dont-ski/', style: 'scenery' },
      { name: 'Historic Main Street', detail: 'Shops, restaurants and an ice arena.', url: 'https://gobreck.com/go-breck/16-snowy-things-to-do-if-you-dont-ski/', style: 'scenery' },
    ],
  },
];

// Flights Minneapolis (MSP) to Denver (DEN), round trip for two: our rough estimate from fares
// advertised in December 2026 searches. Not a live price.
const FLIGHT_ESTIMATES = {
  'MSP-DEN': { perPersonLow: 188, perPersonHigh: 277, note: 'Our rough estimate from round-trip fares advertised for Minneapolis to Denver. Not a live price for your dates.' },
};

const WINTER_DRIVING = {
  text: 'From September to May, Colorado\'s traction law can require good snow tires or 4-wheel drive on mountain highways such as I-70. Ask the rental company for a car that meets it. Snow can add hours to the drive.',
  url: 'https://codot.gov/travel/winter-driving/TractionLaw',
};

module.exports = { TOWNS, FLIGHT_ESTIMATES, WINTER_DRIVING, CHECKED: '2026-12-07' };
