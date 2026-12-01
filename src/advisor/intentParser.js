/**
 * Turns one plain-English travel request into a structured trip profile.
 *
 * Two layers:
 * 1. Deterministic rules (always run, free, fully tested). They cover the common ways people
 *    write origin, party size, budget, month/weeks, trip length, trip types and preferences.
 * 2. Optional AI extraction (aiClient.js) when ANTHROPIC_API_KEY is set and the monthly AI spend
 *    cap allows it. The AI result is validated; rules fill anything it missed. If AI is off, over
 *    cap or fails, the rules result is used and the profile says so (extractedBy).
 *
 * The parser never invents facts: anything not in the request is either left empty (and the
 * dashboard asks) or filled with a stated default listed in profile.assumptions.
 */

const { emptyProfile, validateProfile, clarificationQuestions, VACATION_TYPES, ACCOMMODATION_PREFS } = require('./tripProfile');
const aiClient = require('./aiClient');

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1, single: 1 };

// City or region words -> main departure airport. Extend as needed; a bare 3-letter code also works.
const ORIGINS = [
  { re: /\b(minneapolis|st\.? paul|saint paul|twin cities|minnesota|msp)\b/i, airport: 'MSP', city: 'Minneapolis–St. Paul' },
  { re: /\b(chicago|o'?hare|ord)\b/i, airport: 'ORD', city: 'Chicago' },
  { re: /\b(milwaukee|mke)\b/i, airport: 'MKE', city: 'Milwaukee' },
  { re: /\b(madison|msn)\b/i, airport: 'MSN', city: 'Madison' },
  { re: /\b(des moines|dsm)\b/i, airport: 'DSM', city: 'Des Moines' },
  { re: /\b(fargo|far)\b/i, airport: 'FAR', city: 'Fargo' },
  { re: /\b(sioux falls|fsd)\b/i, airport: 'FSD', city: 'Sioux Falls' },
  { re: /\b(denver|den)\b/i, airport: 'DEN', city: 'Denver' },
  { re: /\b(dallas|dfw)\b/i, airport: 'DFW', city: 'Dallas–Fort Worth' },
  { re: /\b(new york|nyc|jfk)\b/i, airport: 'JFK', city: 'New York' },
  { re: /\b(boston|bos)\b/i, airport: 'BOS', city: 'Boston' },
  { re: /\b(seattle|sea-?tac)\b/i, airport: 'SEA', city: 'Seattle' },
  { re: /\b(atlanta|atl)\b/i, airport: 'ATL', city: 'Atlanta' },
  { re: /\b(detroit|dtw)\b/i, airport: 'DTW', city: 'Detroit' },
  { re: /\b(toronto|yyz)\b/i, airport: 'YYZ', city: 'Toronto' },
  { re: /\b(los angeles|lax)\b/i, airport: 'LAX', city: 'Los Angeles' },
];

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = new RegExp(`\\b(${MONTHS.join('|')}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?\\b(?:\\s+(\\d{4}))?`, 'i');

const DESTINATIONS = [
  ['cancun', /\bcanc[uú]n\b/i], ['riviera_maya', /\briviera maya|playa del carmen|tulum\b/i], ['mexico', /\bmexic(o|an)\b/i],
  ['bahamas', /\bbahamas|nassau\b/i], ['caribbean', /\bcaribbean\b/i], ['jamaica', /\bjamaica|montego\b/i],
  ['punta_cana', /\bpunta cana|dominican\b/i], ['puerto_rico', /\bpuerto rico|san juan\b/i], ['florida', /\bflorida|miami|key west|fort lauderdale\b/i],
  ['hawaii', /\bhawai/i], ['aruba', /\baruba\b/i], ['puerto_vallarta', /\bpuerto vallarta|vallarta\b/i], ['cozumel', /\bcozumel\b/i],
];

const FOOD = [
  ['spicy', /\bspic(y|e)|hot food|heat\b/i], ['indian', /\bindian\b/i], ['nepali', /\bnepal/i], ['asian', /\basian\b/i],
  ['thai', /\bthai\b/i], ['mexican', /\bmexican food|tacos|yucatec/i], ['vegetarian', /\bvegetarian|veggie\b/i], ['vegan', /\bvegan\b/i],
  ['gluten_free', /\bgluten/i], ['halal', /\bhalal\b/i], ['kosher', /\bkosher\b/i], ['seafood', /\bseafood|fish tacos\b/i],
];

const ACTIVITIES = [
  ['beach', /\bbeach(es)?\b/i], ['relaxation', /\brelax|unwind|chill|rest\b/i], ['snorkeling', /\bsnorkel/i], ['diving', /\bdiv(e|ing)\b/i],
  ['nightlife', /\bnightlife|party|clubs?\b/i], ['culture', /\bculture|cultural|ruins|museums?|history|historic\b/i], ['spa', /\bspa\b/i],
  ['swimming', /\bswim/i], ['shopping', /\bshopping\b/i], ['adventure', /\badventure|zip ?line|excursions?\b/i], ['family', /\bkids? club|family\b/i],
];

function toNumber(word) {
  if (word == null) return null;
  const w = String(word).toLowerCase();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}

function monthIndex(token) {
  const t = token.toLowerCase().replace('.', '');
  return MONTHS.findIndex((m) => m.startsWith(t.slice(0, 3)));
}

function iso(y, m, d) {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}

function lastDayOfMonth(y, m) {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

function parseOrigin(text, profile) {
  const from = /\b(?:from|leaving|departing|out of|fly(?:ing)? out of|based in|live in|we're in|we are in)\s+([A-Za-z .'-]{2,40})/i.exec(text);
  const candidates = from ? [from[1], text] : [text];
  for (const chunk of candidates) {
    const hit = ORIGINS.find((o) => o.re.test(chunk));
    if (hit) {
      profile.origin = { airport: hit.airport, city: hit.city, source: 'request' };
      return;
    }
  }
  const code = /\bfrom\s+([A-Z]{3})\b/.exec(text);
  if (code) profile.origin = { airport: code[1], city: null, source: 'request' };
}

function parseTravelers(text, profile) {
  const t = text.toLowerCase();
  let adults = null;
  let children = 0;
  const adultsM = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+adults?\b/.exec(t);
  if (adultsM) adults = toNumber(adultsM[1]);
  const kidsM = /\b(\d+|one|two|three|four|five|six)\s+(?:kids?|children|child)\b/.exec(t);
  if (kidsM) children = toNumber(kidsM[1]) || 0;
  if (adults == null) {
    if (/\b(couple|my (wife|husband|partner|spouse)|me and my (wife|husband|partner)|honeymoon|anniversary|two of us|both of us)\b/.test(t)) adults = 2;
    const weAre = /\bwe(?:'re| are)\s+(\d+|two|three|four|five|six)\b/.exec(t);
    if (weAre) adults = toNumber(weAre[1]);
    const people = /\b(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:people|persons|travell?ers|guests|of us)\b/.exec(t);
    if (people && adults == null) adults = toNumber(people[1]);
    const group = /\b(?:party|group) of\s+(\d+|two|three|four|five|six|seven|eight|nine|ten)\b/.exec(t);
    if (group) adults = toNumber(group[1]);
    const family = /\bfamily of\s+(\d+|three|four|five|six)\b/.exec(t);
    if (family && adults == null) {
      const total = toNumber(family[1]);
      adults = 2;
      children = Math.max(0, total - 2);
      profile.assumptions.push(`"Family of ${total}" read as 2 adults and ${children} children.`);
    }
    if (adults == null && /\b(solo|just me|by myself|alone)\b/.test(t)) adults = 1;
  }
  profile.travelers = { adults, children, childAges: [] };
}

function parseBudget(text, profile) {
  const m = /(?:(us\$|c\$|ca\$|\$|€|£|usd|cad|eur|gbp)\s?)(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?k\b)?|(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?k\b)?\s?(dollars|usd|cad|euros?|eur|pounds|gbp)\b/i.exec(text);
  if (!m) return;
  const symbol = (m[1] || m[6] || '').toLowerCase();
  let amount = Number((m[2] || m[4]).replace(/,/g, ''));
  if (m[3] || m[5]) amount *= 1000;
  let currency = 'USD';
  if (/c\$|ca\$|cad/.test(symbol)) currency = 'CAD';
  else if (/€|eur/.test(symbol)) currency = 'EUR';
  else if (/£|gbp|pound/.test(symbol)) currency = 'GBP';
  const after = text.slice(m.index, m.index + m[0].length + 40).toLowerCase();
  const perPerson = /\b(per person|each|pp|per traveler|a head|per head|apiece)\b/.test(after);
  profile.budget = { amount, currency, scope: perPerson ? 'per_person' : 'total_for_all_travelers' };
  if (!perPerson && !/\b(total|for (both|all|the two|us)|altogether|combined|in all|maximum|max)\b/i.test(text)) {
    profile.assumptions.push('Budget read as the total for everyone travelling (say "per person" if you meant each).');
  }
}

function parseDates(text, profile, today) {
  const m = MONTH_RE.exec(text);
  if (!m) return;
  const month = monthIndex(m[1]);
  const todayY = today.getUTCFullYear();
  let year = m[2] ? Number(m[2]) : todayY;
  if (!m[2]) {
    // Next occurrence of that month (if it's already past this month, it means next year).
    if (month < today.getUTCMonth()) year += 1;
    profile.assumptions.push(`No year given, so ${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)} ${year} was assumed.`);
  }
  let startDay = 1;
  let endDay = lastDayOfMonth(year, month);
  const t = text.toLowerCase();
  const weeks = /\b(?:weeks?\s+(\d)(?:\s*(?:or|to|-|–|and)\s*(\d))?|(first|second|third|fourth|last|1st|2nd|3rd|4th)\s+(?:or\s+(first|second|third|fourth|last|1st|2nd|3rd|4th)\s+)?week)/.exec(t);
  const ord = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: 4 };
  if (weeks) {
    const w1 = weeks[1] ? Number(weeks[1]) : ord[weeks[3]];
    const w2 = weeks[2] ? Number(weeks[2]) : weeks[4] ? ord[weeks[4]] : w1;
    startDay = Math.min(28, (w1 - 1) * 7 + 1);
    endDay = Math.min(lastDayOfMonth(year, month), w2 * 7 + 7); // allow the trip to finish after the chosen week
  } else if (/\b(early)\b/.test(t)) {
    endDay = 15;
  } else if (/\b(mid|middle of)\b/.test(t)) {
    startDay = 8;
    endDay = 25;
  } else if (/\b(late|end of)\b/.test(t)) {
    startDay = 15;
  }
  const range = /\b(\d{1,2})\s*(?:-|–|to|through)\s*(\d{1,2})\b/.exec(text.slice(m.index, m.index + m[0].length + 12)) ||
    new RegExp(`\\b(\\d{1,2})\\s*(?:-|–|to)\\s*(\\d{1,2})\\s+${m[1]}`, 'i').exec(text);
  let flexible = true;
  if (range && Number(range[1]) >= 1 && Number(range[2]) <= 31 && Number(range[2]) > Number(range[1])) {
    startDay = Number(range[1]);
    endDay = Number(range[2]);
    flexible = false;
    if (!profile.dates.nights) profile.dates.nights = endDay - startDay;
  }
  // Never plan a departure in the past.
  let earliest = iso(year, month, startDay);
  const todayIso = today.toISOString().slice(0, 10);
  if (earliest < todayIso) earliest = todayIso;
  const monthName = `${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)}`;
  profile.dates = {
    ...profile.dates,
    month: monthName,
    year,
    earliestDeparture: earliest,
    latestReturn: iso(year, month, endDay),
    flexible,
    label: weeks ? `${monthName} ${year}, weeks ${weeks[1] || ord[weeks[3]]}${(weeks[2] || weeks[4]) ? `–${weeks[2] || ord[weeks[4]]}` : ''}` : flexible ? `${monthName} ${year} (flexible)` : `${monthName} ${startDay}–${endDay}, ${year}`,
  };
}

function parseNights(text, profile) {
  const n = /\b(\d+|three|four|five|six|seven|eight|nine|ten)\s*(?:-|\s)?nights?\b/i.exec(text);
  if (n) {
    profile.dates.nights = toNumber(n[1]);
    return;
  }
  const d = /\b(\d+|three|four|five|six|seven|eight|nine|ten)\s*(?:-|\s)?days?\b/i.exec(text);
  if (d) profile.dates.nights = Math.max(1, toNumber(d[1]) - 1);
  else if (/\b(a|one) week\b/i.test(text)) profile.dates.nights = 7;
  else if (/\blong weekend\b/i.test(text)) profile.dates.nights = 3;
}

function parsePreferences(text, profile) {
  const p = profile.preferences;
  if (/\b(warm|hot|sun(ny|shine)?|tropical|beach|escape the (cold|winter)|get out of the cold)\b/i.test(text)) p.weather = 'warm';
  const types = new Set();
  if (/\bcruis(e|es|ing|ers?)\b/i.test(text)) types.add('cruise');
  if (/\ball[- ]inclusive|\bresorts?\b/i.test(text)) types.add('all_inclusive_resort');
  if (/\bpackage|flight (and|\+|&) hotel|hotel (and|\+|&) flight\b/i.test(text)) types.add('flight_hotel');
  if (/\bhotels?\b/i.test(text) && !types.has('flight_hotel')) types.add('beach_hotel');
  p.vacationTypes = [...types].filter((t) => VACATION_TYPES.includes(t));
  const acc = new Set();
  if (/\bocean[- ]?view|sea[- ]?view|ocean ?side|outside cabin|oceanview\b/i.test(text)) acc.add('ocean_view');
  if (/\bbalcon(y|ies)\b/i.test(text)) acc.add('balcony');
  if (/\bsuite\b/i.test(text)) acc.add('suite');
  if (/\boceanfront|beachfront\b/i.test(text)) acc.add('oceanfront');
  if (/\badults[- ]only\b/i.test(text)) acc.add('adults_only');
  p.accommodation = [...acc].filter((a) => ACCOMMODATION_PREFS.includes(a));
  p.destinations = DESTINATIONS.filter(([, re]) => re.test(text)).map(([id]) => id);
  p.food = FOOD.filter(([, re]) => re.test(text)).map(([id]) => id);
  p.activities = ACTIVITIES.filter(([, re]) => re.test(text)).map(([id]) => id);
}

function parseConstraints(text, profile) {
  const c = profile.constraints;
  c.firstTimeCruiser = /\bfirst[- ]time cruis|never (been on a |)cruise|first cruise\b/i.test(text);
  if (/\bno passport|don'?t have (a )?passports?|without (a )?passport\b/i.test(text)) c.passport = 'none';
  else if (/\b(have|has|got) (our |my )?passports?\b/i.test(text)) c.passport = 'valid';
  c.mobility = /\bwheelchair|mobility|accessible|can'?t walk far|limited walking\b/i.test(text);
  c.seasickness = /\bseasick|motion sick\b/i.test(text);
  c.adultsOnly = /\badults[- ]only\b/i.test(text);
}

/** Deterministic extraction. `today` is injectable for tests. */
function parseWithRules(text, { today = new Date() } = {}) {
  const profile = emptyProfile();
  const clean = String(text || '').slice(0, 2000);
  profile.rawRequest = clean;
  parseOrigin(clean, profile);
  parseTravelers(clean, profile);
  parseBudget(clean, profile);
  parseNights(clean, profile);
  parseDates(clean, profile, today);
  parsePreferences(clean, profile);
  parseConstraints(clean, profile);
  const LAND = ['cancun', 'riviera_maya', 'mexico', 'jamaica', 'punta_cana', 'puerto_rico', 'florida', 'hawaii', 'aruba', 'puerto_vallarta'];
  const types = profile.preferences.vacationTypes;
  if (types.length > 0 && !types.some((t) => t !== 'cruise') && profile.preferences.destinations.some((d) => LAND.includes(d))) {
    types.push('all_inclusive_resort');
    profile.assumptions.push('You named a land destination as well as cruises, so resorts there are compared too.');
  }
  if (profile.preferences.vacationTypes.length === 0 && profile.preferences.weather === 'warm') {
    profile.preferences.vacationTypes = ['all_inclusive_resort', 'cruise', 'beach_hotel'];
    profile.assumptions.push('No trip type named, so cruises, all-inclusive resorts and beach hotels are all compared.');
  }
  return profile;
}

/** Fills gaps in `primary` with values from `fallback` (field by field). */
function mergeProfiles(primary, fallback) {
  const out = JSON.parse(JSON.stringify(primary));
  if (!out.origin) out.origin = fallback.origin;
  if (!out.travelers?.adults) out.travelers = fallback.travelers;
  if (out.budget?.amount == null) out.budget = fallback.budget;
  if (!out.dates?.month && !out.dates?.earliestDeparture) out.dates = fallback.dates;
  // Field by field: the primary's values win, the fallback fills anything left empty.
  out.dates = { ...(fallback.dates || {}), ...Object.fromEntries(Object.entries(out.dates || {}).filter(([, v]) => v != null && v !== '')) };
  for (const k of ['vacationTypes', 'destinations', 'accommodation', 'food', 'activities']) {
    out.preferences[k] = [...new Set([...(out.preferences[k] || []), ...(fallback.preferences[k] || [])])];
  }
  if (!out.preferences.weather) out.preferences.weather = fallback.preferences.weather;
  out.constraints = { ...fallback.constraints, ...Object.fromEntries(Object.entries(out.constraints || {}).filter(([, v]) => v && v !== 'unknown')) };
  out.assumptions = [...new Set([...(out.assumptions || []), ...(fallback.assumptions || [])])];
  return out;
}

/**
 * Main entry. Returns { profile, questions, errors, ai: { used, reason } }.
 */
async function parseTravelRequest(text, { today = new Date(), allowAi = true } = {}) {
  const rules = parseWithRules(text, { today });
  let profile = rules;
  let ai = { used: false, reason: 'AI extraction not attempted' };
  if (allowAi) {
    const result = await aiClient.extractTripProfile(text, { today });
    if (result.ok) {
      const candidate = mergeProfiles({ ...rules, ...result.profile, rawRequest: rules.rawRequest, extractedBy: 'ai+rules' }, rules);
      if (validateProfile(candidate).length === 0) {
        profile = candidate;
        ai = { used: true, reason: 'AI extraction validated', costUsd: result.costUsd };
      } else {
        ai = { used: false, reason: 'AI result failed validation; rule-based result used' };
      }
    } else {
      ai = { used: false, reason: result.reason };
    }
  }
  const errors = validateProfile(profile);
  return { profile, questions: clarificationQuestions(profile), errors, ai };
}

module.exports = { parseTravelRequest, parseWithRules, mergeProfiles, ORIGINS };
