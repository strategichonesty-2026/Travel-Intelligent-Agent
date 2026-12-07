/**
 * Sightseeing highlights for curated destinations (seasonalDestinations.js ids). Each entry is a
 * real place with its official page, found by web search on the date shown. Used by the category
 * research to suggest what to see and to fill the "Suggested outline" itinerary. Never invented:
 * a destination without researched highlights simply has none. Notes stick to facts stated on or
 * implied by the official page titles; opening times, fees and reservations must be checked there.
 */

const R = '2026-12-02';

const HIGHLIGHTS = {
  'co-rockies': [
    { name: 'Trail Ridge Road (Rocky Mountain National Park)', note: 'High mountain scenic drive across the park. It closes to through travel in winter and needs a timed-entry reservation for part of the day in season.', url: 'https://www.nps.gov/romo/planyourvisit/trail_ridge_road.htm', researchedAt: R },
    { name: 'Rocky Mountain National Park scenic drives', note: 'The park service list of scenic drives in the park.', url: 'https://www.nps.gov/romo/planyourvisit/scenic-drives.htm', researchedAt: R },
    // Added 2026-12-07 (beta reports): winter and spring trips had no outdoor activity left once
    // Trail Ridge Road (closed in winter) was taken out. Only shown for November to April.
    { name: 'Snowshoeing and sledding in Rocky Mountain National Park', note: 'The park service lists snowshoeing, cross-country skiing and sledding at Hidden Valley (the only sledding area in the park); ranger-led snowshoe programs run mid-January to mid-March as conditions allow. Winter only.', url: 'https://www.nps.gov/romo/planyourvisit/winter-recreation.htm', researchedAt: '2026-12-07', season: 'winter' },
  ],
  'ny-niagara-falls': [
    { name: 'Niagara Falls State Park', note: 'The New York state park around the American and Bridal Veil Falls.', url: 'https://niagarafallsstatepark.com/', researchedAt: R },
    { name: 'Maid of the Mist', note: 'Boat ride to the base of the falls, run from the state park.', url: 'https://www.niagarafallsstatepark.com/attractions/maid-of-the-mist/', researchedAt: R },
    { name: 'Cave of the Winds', note: 'Walkways next to the Bridal Veil Falls, in the state park.', url: 'https://www.niagarafallsstatepark.com/attractions/cave-of-the-winds/', researchedAt: R },
  ],
  'ca-san-diego': [
    { name: 'Balboa Park', note: 'Large city park with museums and gardens, run by the City of San Diego.', url: 'https://www.sandiego.gov/park-and-recreation/parks/regional/balboa/index', researchedAt: R },
  ],
  'az-phoenix-scottsdale': [
    { name: 'Camelback Mountain', note: 'City of Phoenix desert hiking trails (Echo Canyon and Cholla trailheads). Steep; check the city page for heat warnings.', url: 'https://www.phoenix.gov/parks/trails/locations/camelback-mountain', researchedAt: R },
  ],
  'nv-las-vegas': [
    { name: 'Red Rock Canyon National Conservation Area', note: 'Desert scenic loop drive and hiking west of Las Vegas (Bureau of Land Management).', url: 'https://www.blm.gov/visit/red-rock-canyon-national-conservation-area', researchedAt: R },
    { name: 'Valley of Fire State Park', note: 'Nevada state park with red sandstone desert scenery northeast of Las Vegas.', url: 'https://parks.nv.gov/vof', researchedAt: R },
  ],
  'fl-orlando': [
    { name: 'Kennedy Space Center Visitor Complex', note: 'Space center visitor complex on Florida\'s east coast, a day trip from Orlando.', url: 'https://kennedyspacecenter.com/info/travel-information', researchedAt: R },
  ],
};

module.exports = { HIGHLIGHTS };
