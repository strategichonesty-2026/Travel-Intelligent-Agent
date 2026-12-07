/**
 * Named travel regions that are smaller than a state (beta test 2026-12-07: "camping in North
 * Shore, Minnesota" was read only as "Minnesota", so campgrounds hours away from Lake Superior
 * were called matches). A region is recognised from the request text and from a place's own
 * location text (not its name), so a campground only matches when it really is in that region.
 *
 *   id         stable id stored on the trip profile (profile.preferences.regions)
 *   label      what the traveler sees
 *   state      the region lies in this state only (Herbster, WI is on Lake Superior but is not
 *              the Minnesota North Shore)
 *   request    words in a request that name the region
 *   places     towns and parks inside the region, checked against a place's location text
 *   nearby     places just outside it: shown as "possible alternatives", never as matches
 */

const REGIONS = [
  {
    id: 'north_shore',
    label: 'North Shore of Lake Superior, Minnesota',
    shortLabel: 'the North Shore',
    state: /\b(MN|Minnesota)\b/,
    request: /\b(north ?shore|lake superior'?s? north shore|two harbors|silver bay|beaver bay|tofte|lutsen|grand marais|schroeder|castle danger|little marais|finland,? (mn|minnesota)|grand portage|hovland|gooseberry falls|split rock|tettegouche|temperance river|cascade river|judge c\.? ?r\.? magney)\b/i,
    places: /\b(north shore|two harbors|silver bay|beaver bay|tofte|lutsen|grand marais|schroeder|castle danger|little marais|finland|grand portage|hovland|knife river|gooseberry falls|split rock lighthouse|tettegouche|temperance river|cascade river|magney)\b/i,
    nearby: /\b(duluth|carlton|jay cooke)\b/i,
  },
];

function getRegion(id) {
  return REGIONS.find((r) => r.id === id) || null;
}

/** Region ids named in a request, in list order. */
function regionsInText(text) {
  const t = String(text || '');
  return REGIONS.filter((r) => r.request.test(t)).map((r) => r.id);
}

/**
 * Where a place stands against a region: 'in' (inside it), 'nearby' (just outside, an
 * alternative at most) or 'out'. Uses the place's location text only.
 */
function placeInRegion(region, { name = '', location = '' } = {}) {
  // The location decides, not the name: "Schroeder County Park" is in Wright County, not in
  // Schroeder on the North Shore.
  void name;
  if (!region.state.test(location || '')) return 'out';
  if (region.places.test(location)) return 'in';
  if (region.nearby && region.nearby.test(location)) return 'nearby';
  return 'out';
}

module.exports = { REGIONS, getRegion, regionsInText, placeInRegion };
