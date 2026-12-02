/**
 * Destination photos for the redesigned pages (2026-12). Presentation support only.
 *
 * Source: Wikimedia Commons, through the app's existing image service (src/advisor/imageService.js)
 * which already checks the host, the license (commercial reuse allowed: CC0, public domain, CC BY,
 * CC BY-SA) and stores author, license and source page for every photo. Free, no key.
 *
 * Honesty rules:
 * - Every subject here is a PLACE (a region, a park, a beach area, a city), tied to a named Commons
 *   category for that place. Photos are labeled "Destination photo: <place>". None of them is ever
 *   shown as a specific hotel, resort, ship or campground.
 * - Pages never wait for a photo. They show what is already in the app's photo cache, or a designed
 *   color panel. warmPagePhotos() fills the cache in the background after the server starts
 *   (src/index.js); PAGE_PHOTOS=off turns that off. The cache keeps photos 30 days and retries a
 *   failed lookup after 6 hours, so this is a few dozen free requests a month at most.
 */

const store = require('../advisor/store');
const imageService = require('../advisor/imageService');

const commons = (commonsCategory, caption, limit = 2) => ({ source: 'commons', commonsCategory, category: 'destination', match: 'DESTINATION', caption, limit });

/** Page heroes, one per page. Several categories per page: the first that has photos wins. */
const PAGE_SUBJECTS = {
  discover: { name: 'Discover', theme: 'theme-mountain', icon: 'compass', specs: [commons('Maroon Bells', 'Maroon Bells, Colorado'), commons('Rocky Mountain National Park', 'Rocky Mountain National Park, Colorado')] },
  camping: { name: 'Camping', theme: 'theme-forest', icon: 'tent', specs: [commons('Itasca State Park', 'Itasca State Park, Minnesota'), commons('Lake Itasca', 'Lake Itasca, Minnesota'), commons('Gooseberry Falls State Park', 'Gooseberry Falls State Park, Minnesota')] },
  getaways: { name: 'Getaways', theme: 'theme-lake', icon: 'cabin', specs: [commons('Boundary Waters Canoe Area Wilderness', 'Boundary Waters, Minnesota'), commons('Lake Superior', 'Lake Superior')] },
  colorado: { name: 'Colorado', theme: 'theme-mountain', icon: 'mountain', specs: [commons('Maroon Bells', 'Maroon Bells, Colorado'), commons('Rocky Mountain National Park', 'Rocky Mountain National Park, Colorado'), commons('Trail Ridge Road', 'Trail Ridge Road, Colorado')] },
  niagara: { name: 'Niagara Falls & Great Lakes', theme: 'theme-falls', icon: 'falls', specs: [commons('Horseshoe Falls', 'Horseshoe Falls, Niagara'), commons('Niagara Falls', 'Niagara Falls'), commons('American Falls', 'American Falls, Niagara')] },
  mexico: { name: 'Mexico', theme: 'theme-beach', icon: 'palm', specs: [commons('Beaches of Cancún', 'Cancún beaches'), commons('Hotel zone in Cancún', 'Cancún Hotel Zone'), commons('Playa del Carmen', 'Playa del Carmen, Riviera Maya')] },
  socal: { name: 'Southern California', theme: 'theme-sunset', icon: 'sun', specs: [commons('La Jolla Cove', 'La Jolla Cove, San Diego'), commons('Beaches of San Diego', 'San Diego beaches'), commons('Coronado Beach', 'Coronado Beach, San Diego')] },
  florida: { name: 'Florida', theme: 'theme-beach', icon: 'umbrella', specs: [commons('Beaches of Miami Beach', 'Miami Beach'), commons('South Beach', 'South Beach, Miami')] },
  southwest: { name: 'Arizona & Nevada', theme: 'theme-desert', icon: 'cactus', specs: [commons('Camelback Mountain', 'Camelback Mountain, Phoenix'), commons('Sonoran Desert', 'Sonoran Desert, Arizona'), commons('Las Vegas Strip', 'Las Vegas Strip')] },
  cruise: { name: 'Cruise', theme: 'theme-sea', icon: 'ship', specs: [commons('Port of Miami', 'Port of Miami (cruise port)'), commons('PortMiami', 'PortMiami (cruise port)')] },
  trips: { name: 'My Trips', theme: 'theme-ocean', icon: 'heart', specs: [] },
  profile: { name: 'Profile', theme: 'theme-ocean', icon: 'user', specs: [] },
};

/** Destination cards (catalog ids in src/data/seasonalDestinations.js). */
const DESTINATION_SUBJECTS = {
  'wi-shell-lake': { name: 'Shell Lake, Wisconsin', specs: [commons('Shell Lake, Wisconsin', 'Shell Lake, Wisconsin')] },
  'wi-st-croix-river': { name: 'St. Croix River', specs: [commons('St. Croix River (Wisconsin-Minnesota)', 'St. Croix River'), commons('Interstate State Park (Minnesota)', 'Interstate State Park, St. Croix River')] },
  'mn-state-parks': { name: 'Minnesota State Parks', specs: [commons('Itasca State Park', 'Itasca State Park, Minnesota')] },
  'wi-lakes': { name: 'Wisconsin lakes', specs: [commons('Lakes of Wisconsin', 'A Wisconsin lake')] },
  'ia-lakes': { name: 'Iowa Great Lakes', specs: [commons('West Okoboji Lake', 'West Okoboji Lake, Iowa'), commons('Iowa Great Lakes', 'Iowa Great Lakes')] },
  'co-rockies': { name: 'Colorado Rockies', specs: [commons('Rocky Mountain National Park', 'Rocky Mountain National Park, Colorado'), commons('Maroon Bells', 'Maroon Bells, Colorado')] },
  'ny-niagara-falls': { name: 'Niagara Falls', specs: [commons('Horseshoe Falls', 'Horseshoe Falls, Niagara'), commons('American Falls', 'American Falls, Niagara')] },
  'great-lakes-region': { name: 'Great Lakes', specs: [commons('Lake Superior', 'Lake Superior'), commons('Mackinac Bridge', 'Mackinac Bridge, Michigan')] },
  'mx-cancun-riviera-maya': { name: 'Cancún and Riviera Maya', specs: [commons('Beaches of Cancún', 'Cancún beaches'), commons('Playa del Carmen', 'Playa del Carmen, Riviera Maya')] },
  'mx-puerto-vallarta': { name: 'Puerto Vallarta', specs: [commons('Puerto Vallarta', 'Puerto Vallarta'), commons('Malecón (Puerto Vallarta)', 'Malecón, Puerto Vallarta')] },
  'ca-san-diego': { name: 'San Diego', specs: [commons('La Jolla Cove', 'La Jolla Cove, San Diego'), commons('Beaches of San Diego', 'San Diego beaches')] },
  'ca-palm-springs': { name: 'Palm Springs', specs: [commons('Palm Springs, California', 'Palm Springs, California'), commons('Palm Springs Aerial Tramway', 'Palm Springs Aerial Tramway')] },
  'fl-orlando': { name: 'Orlando', specs: [commons('Lake Eola Park', 'Lake Eola Park, Orlando'), commons('Orlando, Florida', 'Orlando, Florida')] },
  'fl-gulf-coast': { name: 'Florida Gulf Coast', specs: [commons('Clearwater Beach', 'Clearwater Beach, Florida'), commons('Siesta Key', 'Siesta Key, Florida')] },
  'az-phoenix-scottsdale': { name: 'Phoenix and Scottsdale', specs: [commons('Camelback Mountain', 'Camelback Mountain, Phoenix'), commons('Sonoran Desert', 'Sonoran Desert, Arizona')] },
  'nv-las-vegas': { name: 'Las Vegas', specs: [commons('Las Vegas Strip', 'Las Vegas Strip'), commons('Red Rock Canyon National Conservation Area', 'Red Rock Canyon, near Las Vegas')] },
};

const CATEGORY_THEME = {
  camping: 'theme-forest', colorado: 'theme-mountain', niagara: 'theme-falls', mexico: 'theme-beach', socal: 'theme-sunset',
  florida: 'theme-beach', southwest: 'theme-desert', cruise: 'theme-sea', getaways: 'theme-lake', discover: 'theme-mountain',
};
const CATEGORY_ICON = {
  camping: 'tent', colorado: 'mountain', niagara: 'falls', mexico: 'palm', socal: 'sun', florida: 'umbrella', southwest: 'cactus', cruise: 'ship', getaways: 'cabin', discover: 'compass',
};

function subjectFor(kind, id) {
  const def = kind === 'page' ? PAGE_SUBJECTS[id] : DESTINATION_SUBJECTS[id];
  if (!def) return null;
  return { type: kind === 'page' ? 'page' : 'dest', id, name: def.name, imageSpecs: def.specs };
}

function cachedImages(kind, id) {
  const subject = subjectFor(kind, id);
  if (!subject) return [];
  try {
    const entry = store.read((doc) => doc.images[imageService.cacheKey(subject)]);
    return (entry?.images || []).filter((i) => i.validity === imageService.VALIDITY.VALID && i.match !== imageService.MATCH.EXACT_SUBJECT);
  } catch {
    return [];
  }
}

/** The cached hero photo for a page, or null (the page then shows its designed color panel). */
function pagePhoto(pageId) {
  return cachedImages('page', pageId)[0] || null;
}

/** The cached photo for a destination card, falling back to its page photo. */
function destinationPhoto(destinationId, categoryId) {
  return cachedImages('dest', destinationId)[0] || (categoryId ? pagePhoto(categoryId) : null);
}

function themeFor(id) {
  return PAGE_SUBJECTS[id]?.theme || CATEGORY_THEME[id] || 'theme-ocean';
}

function iconFor(id) {
  return PAGE_SUBJECTS[id]?.icon || CATEGORY_ICON[id] || 'compass';
}

/**
 * Exact-subject photos the Advisor already verified for a catalog option (e.g. a cruise ship),
 * read from the cache only. Used on the Cruise, Mexico and Florida pages.
 */
function optionPhotos(option) {
  try {
    const entry = store.read((doc) => doc.images[`${option.type}:${option.id}`]);
    return (entry?.images || []).filter((i) => i.validity === imageService.VALIDITY.VALID);
  } catch {
    return [];
  }
}

/**
 * Fills the photo cache for every page and destination, one at a time, in the background.
 * Returns a summary (used by tests and the server log). Never throws.
 */
async function warmPagePhotos({ fetchImpl = fetch, now = Date.now(), pauseMs = 400 } = {}) {
  const subjects = [
    ...Object.keys(PAGE_SUBJECTS).map((id) => subjectFor('page', id)),
    ...Object.keys(DESTINATION_SUBJECTS).map((id) => subjectFor('dest', id)),
  ].filter((s) => s.imageSpecs.length);
  const out = { subjects: subjects.length, found: 0, none: 0, error: 0, fromCache: 0 };
  for (const subject of subjects) {
    try {
      const r = await imageService.getImagesForSubject(subject, { fetchImpl, maxImages: 3, now });
      if (r.fromCache) out.fromCache += 1;
      if (r.status === 'FOUND') out.found += 1;
      else if (r.status === 'ERROR') out.error += 1;
      else out.none += 1;
      if (!r.fromCache && pauseMs) await new Promise((res) => setTimeout(res, pauseMs));
    } catch {
      out.error += 1;
    }
  }
  return out;
}

module.exports = {
  PAGE_SUBJECTS, DESTINATION_SUBJECTS, pagePhoto, destinationPhoto, optionPhotos, themeFor, iconFor, warmPagePhotos, subjectFor,
};
