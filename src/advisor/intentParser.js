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
const { checkRequest } = require('./requestChecks');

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
  // Beta test 2026-12-07 (T14, T15, T26): Rochester MN, Duluth and Galveston were not understood.
  { re: /\b(rochester(?:,?\s*(?:mn|minnesota))?|rst)\b(?!,?\s*(?:ny|new york))/i, airport: 'RST', city: 'Rochester, MN' },
  { re: /\b(duluth|dlh)\b/i, airport: 'DLH', city: 'Duluth' },
  { re: /\b(st\.? cloud|saint cloud|stc)\b/i, airport: 'MSP', city: 'Minneapolis–St. Paul (nearest big airport to St. Cloud)' },
  { re: /\b(houston|galveston|iah)\b/i, airport: 'IAH', city: 'Houston–Galveston' },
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
const { regionsInText } = require('../intelligence/regions');
// "Feb 5-9 2027" and "March 10 to 15, 2025" keep their year too (beta test 2026-12-07: T05/T11 said
// "No year given" and T42 moved a 2025 trip to 2027 without saying so).
const MONTH_RE = new RegExp(`\\b(${MONTHS.join('|')}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?\\b(?:\\s*\\d{1,2}(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|through|until)\\s*\\d{1,2}(?:st|nd|rd|th)?)?(?=,?\\s+\\d{4}\\b))?(?:,?\\s+(\\d{4}))?`, 'i'); // "July, 2027" keeps its year (beta test 2026-12-07)

const DESTINATIONS = [
  ['cancun', /\bcanc[uú]n\b/i], ['riviera_maya', /\briviera maya|playa del carmen|tulum\b/i], ['mexico', /\bmexic(o|an)\b/i],
  ['bahamas', /\bbahamas|nassau\b/i], ['caribbean', /\bcaribbean\b/i], ['jamaica', /\bjamaica|montego\b/i],
  ['punta_cana', /\bpunta cana|dominican\b/i], ['puerto_rico', /\bpuerto rico|san juan\b/i], ['florida', /\bflorida|miami|key west|fort lauderdale\b/i],
  ['hawaii', /\bhawai/i], ['aruba', /\baruba\b/i], ['puerto_vallarta', /\bpuerto vallarta|vallarta\b/i], ['cozumel', /\bcozumel\b/i],
  // Driving and domestic regions used by the category tabs (unified homepage).
  ['colorado', /\b(?:colorado|rocky mountains?|rockies|estes park|breckenridge|keystone|steamboat(?: springs)?|winter park|telluride|copper mountain|crested butte|vail|aspen|beaver creek|glenwood springs|durango)\b/i], ['niagara', /\bniagara\b/i], ['great_lakes', /\bgreat lakes|lake superior|lake michigan\b/i],
  ['san_diego', /\bsan diego\b/i], ['southern_california', /\bsouthern california|socal|los angeles|palm springs\b/i],
  ['arizona', /\barizona|sedona|grand canyon|scottsdale|phoenix|tucson\b/i], ['nevada', /\bnevada|las vegas|vegas\b/i],
  ['minnesota', /\bminnesota\b/i], ['wisconsin', /\bwisconsin\b/i],
];

// "departing from Florida", "sailing out of Miami": where the trip starts, never the destination.
// "flying to Cancun" / "leaving for Mexico" name the destination, so a verb followed by to/for is not a departure (2026-12 fix).
const DEPARTURE_PHRASE = /\b(?:departing|departs|leaving|sailing|sails|flying|fly(?:ing)? out|out|from)\s+(?!(?:to|for|into|towards?|down|over)\b)(?:from\s+|of\s+)?(?:the\s+)?([A-Za-z][A-Za-z .'-]{1,30}?)(?=[,.;!?]|\s+(?:for|to|in|on|with|and|under|around|this|next|during|by|or)\b|$)/gi;
const WITHIN_PHRASE = /\bwithin\s+[\w .-]{1,25}?\s+(?:of|from)\s+[A-Za-z .'-]{2,40}?(?=[,.;!?]|\s+(?:for|to|in|on|with|and|under)\b|$)/gi;
const DEPARTURE_REGIONS = [
  ['florida', /\b(florida|miami|fort lauderdale|port canaveral|port everglades|tampa|jacksonville)\b/i],
  ['texas', /\b(texas|galveston|houston)\b/i],
];

// "I am in Minnesota", "we live in Chicago": where the traveler lives, never the destination.
const HOME_PHRASE = /\b(?:i am|i'm|im|we are|we're|i live|we live|living|based|located)\s+in\s+([A-Za-z][A-Za-z .'-]{1,30}?)(?=[,.;!?]|\s+(?:and|but|so|with|for|in|on|area)\b|$)/gi;

/** The request with "from <place>", "I am in <place>" and "within N minutes of <place>" removed. */
function withoutDeparturePhrases(text) {
  return String(text).replace(WITHIN_PHRASE, ' ').replace(HOME_PHRASE, ' ').replace(DEPARTURE_PHRASE, ' ');
}

// Common misspellings and shorthand, fixed before reading the request (rules only, no AI).
// Each entry is a whole word, so real words are never changed.
const TYPOS = [
  [/\b(crusie|cruize|crouse|curise|cruse)(s?)\b/gi, 'cruise$2'], [/\b(norwegen|norweigan|norwegain|norwegien|norvegian)\b/gi, 'Norwegian'],
  [/\b(carnaval|carnivel|carnivale)\b/gi, 'Carnival'], [/\b(carribean|carribbean|caribean|carib)\b/gi, 'Caribbean'],
  [/\b(cancoon|cancum|cancon|cancunn)\b/gi, 'Cancun'], [/\b(mexcio|mexio|mexíco|mehico)\b/gi, 'Mexico'], [/\b(jamacia|jamica)\b/gi, 'Jamaica'],
  [/\b(bahama)\b/gi, 'Bahamas'], [/\b(buget|budjet|budgit|bugdet)\b/gi, 'budget'], [/\b(vacaton|vaccation|vacation's|vacay)\b/gi, 'vacation'],
  [/\b(ppl)\b/gi, 'people'], [/\b(pax)\b/gi, 'people'], [/\b(persons)\b/gi, 'people'], [/\b(janurary|januray|janaury)\b/gi, 'January'],
  [/\b(febuary|feburary)\b/gi, 'February'], [/\b(all inclussive|all-inclussive|allinclusive|AI resort)\b/gi, 'all-inclusive'],
  [/\b(minnesotta|minesota)\b/gi, 'Minnesota'], [/\b(balcany|balconey|balcoy)\b/gi, 'balcony'], [/\b(resorst|reosrt)\b/gi, 'resort'],
];

/** Fixes known misspellings; returns { text, fixed: [[from, to]] }. */
function normalizeText(raw) {
  let text = String(raw || '');
  const fixed = [];
  for (const [re, to] of TYPOS) {
    text = text.replace(re, (m, ...g) => {
      const out = to.replace('$2', typeof g[1] === 'string' ? g[1] : '');
      if (out.toLowerCase() !== m.toLowerCase()) fixed.push([m, out]);
      return out;
    });
  }
  return { text, fixed };
}

// Cruise brands the customer can name. Each is reported as researched, not researched or
// not available, so a requested brand is never dropped silently.
const CRUISE_BRANDS = [
  ['carnival', 'Carnival Cruise Line', /\bcarnival\b/i], ['norwegian', 'Norwegian Cruise Line', /\b(norwegian|ncl)\b/i],
  ['royal_caribbean', 'Royal Caribbean International', /\broyal caribbean|\brccl\b/i], ['msc', 'MSC Cruises', /\bmsc\b/i],
  ['princess', 'Princess Cruises', /\bprincess cruises?\b/i], ['celebrity', 'Celebrity Cruises', /\bcelebrity( cruises?)?\b/i],
  ['virgin', 'Virgin Voyages', /\bvirgin voyages?\b/i], ['disney', 'Disney Cruise Line', /\bdisney cruises?\b/i],
  ['holland_america', 'Holland America Line', /\bholland america\b/i], ['costa', 'Costa Cruises', /\bcosta cruises?\b/i],
];

const STAY_TYPES = [
  ['cabin', /\b(cabins?|cottages?|lake ?house|lake ?home)\b/i], ['campground', /\b(camp(ground|grounds|site|sites|ing)|tent)\b/i],
  ['rv', /\b(rv|camper van|motorhome)\b/i], ['vacation_rental', /\b(vacation rental|airbnb|vrbo|rental home)\b/i],
  ['farm_stay', /\bfarm ?stay\b/i], ['hotel', /\b(hotels?|motels?)\b/i], ['resort', /\b(resorts?|all[- ]inclusive)\b/i],
];

const FEATURES = [
  ['quiet', /\b(quiet|peaceful|secluded|private)\b/i], ['waterfront', /\b(waterfront|lakefront|on the (lake|water)|lakeside)\b/i],
  ['near_lake', /\blakes?\b/i], ['comfortable_stay', /\bcomfortable (accommodation|stay|hotel|lodging)\b/i],
  ['reasonable_stay', /\b(reasonable|affordable) (accommodation|stay|hotel|lodging)\b/i],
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
  ['hiking', /\bhik(e|es|ing)\b/i], ['scenic_drives', /\b(scenic (drives?|routes?|byways?)|road ?trip)\b/i], ['mountain_views', /\bmountain(s| views?)\b/i],
  ['sightseeing', /\b(sightseeing|sights|attractions)\b/i], ['desert_scenery', /\bdesert\b/i], ['family_activities', /\b(family activities|kids'? activities|theme parks?)\b/i],
  ['fishing', /\bfishing\b/i],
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
  const from = /\b(?:from|leaving|departing|out of|fly(?:ing)? out of|based in|live in|we're in|we are in|i am in|i'm in|im in|located in)\s+([A-Za-z .'-]{2,40})/i.exec(text);
  const within = /\bwithin\s+[\w .-]{1,25}?\s+(?:of|from)\s+([A-Za-z .'-]{2,40})/i.exec(text);
  const candidates = [from && from[1], within && within[1], text].filter(Boolean);
  for (const [i, chunk] of candidates.entries()) {
    const isWholeText = i === candidates.length - 1 && chunk === text;
    // In the whole sentence a bare state name ("a Minnesota campground") describes the place
    // being visited, not where the traveler leaves from, so only cities and airports count there.
    const hit = ORIGINS.find((o) => {
      const m = o.re.exec(chunk);
      // In the whole sentence, "to Seattle" / "visit Denver" is where they are going, not where they
      // leave from (2026-12-07: "fly to Seattle" set Seattle as the departure city).
      const goingThere = isWholeText && m && /\b(?:to|into|visit(?:ing)?|towards?|in|at|around|near)\s+(?:the\s+)?$/i.test(chunk.slice(0, m.index));
      return m && !goingThere && !(isWholeText && /^minnesota$/i.test(m[1]));
    });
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
    // "a warm trip for 2", "beach week for two in January" (2026-12): a small number right after
    // "for" that is not a length, an amount or a date.
    if (adults == null) {
      const forN = /\bfor\s+(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:-|–)?\s*(?:nights?|days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|k\b|%|dollars|usd|cad|eur|euros?|pounds|gbp|or\s+\d|to\s+\d|st\b|nd\b|rd\b|th\b|am\b|pm\b))/.exec(t);
      if (forN) {
        const n = toNumber(forN[1]);
        if (n >= 1 && n <= 20) {
          adults = n;
          profile.assumptions.push(`"For ${forN[1]}" read as ${n} adult${n > 1 ? 's' : ''} (say "adults and children" if some are kids).`);
        }
      }
    }
  }
  profile.travelers = { adults, children, childAges: [] };
}

/**
 * How firm the budget is: 'firm' (a maximum), 'target' ("around $1,500"), 'flexible' ("can
 * stretch") or 'unknown' (just a number). Only words near the amount or the word budget count.
 */
function budgetFlex(text, at = 0) {
  const near = String(text).slice(Math.max(0, at - 45), at + 60).toLowerCase();
  const all = String(text).toLowerCase();
  if (/\b(can|could|willing to|happy to|ok to|okay to)\s+(stretch|go (a bit |a little |slightly )?(over|higher|above))|\bbudget (is )?(flexible|negotiable)|\bflexible (on|with) (the )?budget|\bgive or take\b/.test(all)) return 'flexible';
  if (/\b(max(imum)?|no more than|not more than|at most|up to|hard limit|strict(ly)?|firm|can'?not exceed|can'?t exceed|can'?t go over|cannot go over|won'?t go over|absolute|cap(ped)?|limit)\b/.test(near)) return 'firm';
  if (/\b(under|below|less than)\s*\$?\s?\d/.test(near)) return 'firm';
  if (/(\b(around|about|roughly|approx\w*|ideally|target|aim(ing)? for|somewhere around|in the range|ish)\b|~)/.test(near)) return 'target';
  return 'unknown';
}

function parseBudget(text, profile) {
  let m = /(?:(us\$|c\$|ca\$|\$|€|£|usd|cad|eur|gbp)\s?)(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?k\b)?|(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?k\b)?\s?(dollars|usd|cad|euros?|eur|pounds|gbp)\b/i.exec(text);
  if (!m) {
    // "budget 3k", "budget is around 1800": a number right after the word budget (USD assumed).
    const bare = /\bbudget\b[^.\d$]{0,25}?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?k\b)?/i.exec(text);
    const n = bare ? Number(bare[1].replace(/,/g, '')) * (bare[2] ? 1000 : 1) : 0;
    if (n >= 100) {
      const at = bare.index + bare[0].indexOf(bare[1]);
      m = Object.assign(['', '', bare[1], bare[2]], { index: at, 0: bare[0].slice(bare[0].indexOf(bare[1])) });
      profile.assumptions.push('Budget read as US dollars.');
    }
  }
  if (!m) return;
  const symbol = (m[1] || m[6] || '').toLowerCase();
  let amount = Number((m[2] || m[4]).replace(/,/g, ''));
  if (m[3] || m[5]) amount *= 1000;
  let currency = 'USD';
  if (/c\$|ca\$|cad/.test(symbol)) currency = 'CAD';
  else if (/€|eur/.test(symbol)) currency = 'EUR';
  else if (/£|gbp|pound/.test(symbol)) currency = 'GBP';
  const after = text.slice(m.index, m.index + m[0].length + 40).toLowerCase();
  if (/^[^,.;]*?(per|a|an|each|\/)\s?night\b/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 20).toLowerCase())) {
    // "$200 per night" is a nightly limit, not a trip total.
    profile.nightlyBudget = { amount, currency };
    return;
  }
  const perPerson = /\b(per person|each|pp|per traveler|a head|per head|apiece)\b/.test(after);
  profile.budget = { amount, currency, scope: perPerson ? 'per_person' : 'total_for_all_travelers', flex: budgetFlex(text, m.index) };
  if (!perPerson && !/\b(total|for (both|all|the two|us)|altogether|combined|in all|maximum|max)\b/i.test(text)) {
    profile.assumptions.push('Budget read as the total for everyone travelling (say "per person" if you meant each).');
  }
}

function parseDates(text, profile, today) {
  let m = MONTH_RE.exec(text);
  if (!m && /\bnext month\b/i.test(text)) {
    // "next month" (2026-12): the calendar month after today, stated as an assumption.
    const nm = (today.getUTCMonth() + 1) % 12;
    const ny = today.getUTCFullYear() + (nm === 0 ? 1 : 0);
    m = Object.assign([`${MONTHS[nm]} ${ny}`, MONTHS[nm], String(ny)], { index: 0 });
    profile.assumptions.push(`"Next month" read as ${MONTHS[nm][0].toUpperCase()}${MONTHS[nm].slice(1)} ${ny}.`);
  }
  if (!m) return;
  const month = monthIndex(m[1]);
  const todayY = today.getUTCFullYear();
  // One year written elsewhere in the request ("July 4th weekend 2027") is the trip's year.
  const years = [...new Set([...String(text).matchAll(/\b(20[2-4]\d)\b/g)].map((x) => x[1]))];
  const yearText = m[2] || (years.length === 1 ? years[0] : null);
  let year = yearText ? Number(yearText) : todayY;
  if (!yearText) {
    // Next occurrence of that month (if it's already past this month, it means next year).
    if (month < today.getUTCMonth()) year += 1;
    profile.assumptions.push(`No year given, so ${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)} ${year} was assumed.`);
  }
  let startDay = 1;
  let endDay = lastDayOfMonth(year, month);
  const t = text.toLowerCase();
  const weeks = /\b(?:weeks?\s+(\d)(?:\s*(?:or|to|-|–|and)\s*(\d))?|(first|second|third|fourth|last|1st|2nd|3rd|4th)\s+(?:(?:or|and|to|&|-|–)\s+(first|second|third|fourth|last|1st|2nd|3rd|4th)\s+)?weeks?\b)/.exec(t);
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
  // A day range right after the month ("February 3-4"), but not a length ("February 2027 for 3-4
  // nights", beta test 2026-12-07).
  const range = /\b(\d{1,2})\s*(?:-|–|to|through)\s*(\d{1,2})\b(?!\s*(?:-\s*)?(?:n(?:i(?:g(?:h(?:ts?)?)?)?)?\b|nights?|days?|weeks?))/.exec(text.slice(m.index, m.index + m[0].length + 12)) ||
    new RegExp(`\\b(\\d{1,2})\\s*(?:-|–|to)\\s*(\\d{1,2})\\s+${m[1]}`, 'i').exec(text);
  let flexible = true;
  // One day named ("July 4th weekend", "4th of July"): a few days either side of it (beta test
  // 2026-12-07, T21 read "July 4th weekend" as "weeks 4").
  const oneDay = !range && (new RegExp(`^${m[1]}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)\\b|^${m[1]}\\.?\\s+(\\d{1,2})\\b(?!\\s*(?:-|–|to)\\s*\\d)`, 'i').exec(text.slice(m.index)) || new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)\\s+of\\s+${m[1]}`, 'i').exec(text));
  let aroundDay = null;
  if (oneDay && !weeks) {
    const day = Number(oneDay[1] || oneDay[2]);
    if (day >= 1 && day <= lastDayOfMonth(year, month)) {
      aroundDay = day;
      const startsThatDay = profile.dates.nights && !/\bweekend\b/i.test(text);
      startDay = startsThatDay ? day : Math.max(1, day - 3);
      endDay = Math.min(lastDayOfMonth(year, month), startsThatDay ? day + profile.dates.nights : day + 3);
    }
  }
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
    label: aroundDay ? `around ${monthName} ${aroundDay}, ${year}` : weeks ? `${monthName} ${year}, weeks ${weeks[1] || ord[weeks[3]]}${(weeks[2] || weeks[4]) ? `–${weeks[2] || ord[weeks[4]]}` : ''}` : flexible ? `${monthName} ${year} (flexible)` : `${monthName} ${startDay}–${endDay}, ${year}`,
  };
}

function parseNights(text, profile) {
  const W = '(\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)';
  const range = new RegExp(`\\b${W}\\s*(?:to|-|–|or)\\s*${W}\\s*(?:-|\\s)?nights?\\b`, 'i').exec(text);
  if (range && toNumber(range[1]) && toNumber(range[2]) > toNumber(range[1])) {
    profile.dates.nights = toNumber(range[1]);
    profile.dates.nightsRange = { min: toNumber(range[1]), max: toNumber(range[2]) };
    return;
  }
  const n = /\b(\d+|three|four|five|six|seven|eight|nine|ten)\s*(?:-|\s)?nights?\b/i.exec(text);
  if (n) {
    profile.dates.nights = toNumber(n[1]);
    return;
  }
  const d = /\b(\d+|three|four|five|six|seven|eight|nine|ten)\s*(?:-|\s)?days?\b/i.exec(text);
  if (d) {
    profile.dates.nights = Math.max(1, toNumber(d[1]) - 1);
    profile.dates.days = toNumber(d[1]);
  } else if (/\b(\d|two|three|four)\s+weeks?\b/i.test(text) && !/\bweeks?\s+\d/i.test(text)) {
    // "for 2 weeks" (2026-12). "weeks 2 or 3 of January" is a date window, handled by parseDates.
    profile.dates.nights = 7 * toNumber(/\b(\d|two|three|four)\s+weeks?\b/i.exec(text)[1]);
  } else if (/\b(a|one) week\b/i.test(text)) profile.dates.nights = 7;
  else if (/\blong weekend\b/i.test(text)) profile.dates.nights = 3;
  else if (/\bweekend\b/i.test(text)) {
    profile.dates.nights = 2;
    profile.dates.weekend = true;
  }
}

// Explicit exclusions ("no cruises", "not Mexico", "don't want camping"): each negation covers the
// words after it up to the end of the clause ("no camping or cabins").
const NEG = String.raw`\b(?:no|not|never|without|avoid|except|skip|hate|dislike|exclude|rather not|don'?t (?:want|like|need)|do not (?:want|like|need)|not interested in|nothing like)\s+(?:a\s+|an\s+|any\s+|the\s+|to\s+|going to\s+|go(?:ing)? on (?:a\s+)?)?`;
const CLAUSE = String.raw`(?:(?!\b(?:but|however|though|although|yet|instead|except|want|like|love|prefer)\b)[^.;!?,])`;
const NEG_SPAN = () => new RegExp(`${NEG}(${CLAUSE}{0,40}(?:,\\s*(?:or|and|nor)\\s+${CLAUSE}{0,25})?)`, 'gi');

/** The request without its "no cruise please" / "not Mexico" phrases (routing reads what is wanted). */
function withoutNegatedPhrases(text) {
  return String(text).replace(NEG_SPAN(), ' ');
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
  const placeText = withoutDeparturePhrases(text);
  p.destinations = DESTINATIONS.filter(([, re]) => re.test(placeText)).map(([id]) => id);
  // A region smaller than a state ("North Shore, Minnesota"), so the state is not the whole destination.
  p.regions = regionsInText(placeText);
  p.stayTypes = STAY_TYPES.filter(([, re]) => re.test(text)).map(([id]) => id);
  p.features = FEATURES.filter(([, re]) => re.test(text)).map(([id]) => id);
  const departure = [...String(text).matchAll(DEPARTURE_PHRASE)].map((x) => x[1]).join(' ');
  const region = DEPARTURE_REGIONS.find(([, re]) => re.test(departure));
  if (region) profile.departureRegion = region[0];
  const drive = /\bwithin\s+(\d+(?:\.\d+)?|an?|one|two|three|four|five|ninety)\s*(minutes?|mins?|hours?|hrs?)\b/i.exec(text);
  if (drive) {
    const n = drive[1].toLowerCase() === 'ninety' ? 90 : (/^\d/.test(drive[1]) ? Number(drive[1]) : toNumber(drive[1]));
    if (n) profile.constraints.maxDriveMinutes = /^h/i.test(drive[2]) ? Math.round(n * 60) : Math.round(n);
  }

  // Explicit exclusions ("no cruises", "not Mexico", "don't want camping"). A word only counts as
  // wanted when it also appears without a negation; otherwise it is left out and remembered.
  const EXCLUDABLE = [
    ['type:cruise', /cruis(?:e|es|ing)\b/], ['type:all_inclusive_resort', /(?:all[- ]inclusive|resorts?)\b/], ['type:beach_hotel', /hotels?\b/],
    ['stay:campground', /camp(?:ing|grounds?|sites?)?\b/], ['stay:cabin', /cabins?\b/],
    ...DESTINATIONS.map(([id, re]) => [`dest:${id}`, new RegExp(re.source.replace(/^\\b/, ''), 'i')]),
  ];
  p.exclusions = [];
  // Each negation covers the words after it up to the end of the clause ("no camping or cabins").
  const negSpans = [...text.matchAll(NEG_SPAN())].map((m) => m[0]);
  const negText = negSpans.join(' | ');
  for (const [key, word] of EXCLUDABLE) {
    const all = new RegExp(`\\b(?:${word.source})`, 'gi');
    const negative = (negText.match(all) || []).length;
    if (!negative) continue;
    const positives = (text.match(all) || []).length - negative;
    if (positives > 0) continue; // asked for and ruled out: requestChecks asks which one
    const [kind, id] = key.split(':');
    p.exclusions.push(id);
    if (kind === 'type') p.vacationTypes = p.vacationTypes.filter((t) => t !== id);
    if (kind === 'dest') p.destinations = p.destinations.filter((d) => d !== id);
    if (kind === 'stay') p.stayTypes = p.stayTypes.filter((d) => d !== id);
  }
  p.cruiseLines = CRUISE_BRANDS.filter(([, , re]) => re.test(text)).map(([id]) => id);
  p.wantsRatings = /\b(best|top|highest|well|good)[- ]rated\b|\b(ratings?|reviews?|rated)\b/i.test(text);
  if (p.cruiseLines.length && !p.vacationTypes.includes('cruise')) p.vacationTypes.push('cruise');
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
  const raw = String(text || '').slice(0, 2000);
  const { text: clean, fixed } = normalizeText(raw);
  profile.rawRequest = raw;
  if (fixed.length) profile.assumptions.push(`Read ${fixed.slice(0, 4).map(([a, b]) => `"${a}" as "${b}"`).join(', ')}.`);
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
    profile.preferences.vacationTypes = ['all_inclusive_resort', 'cruise', 'beach_hotel'].filter((t) => !(profile.preferences.exclusions || []).includes(t));
    profile.assumptions.push('No trip type named, so cruises, all-inclusive resorts and beach hotels are all compared.');
  }
  checkRequest(profile, clean, { today });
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
  if (out.budget && fallback.budget && (!out.budget.flex || out.budget.flex === 'unknown') && fallback.budget.flex) out.budget.flex = fallback.budget.flex;
  if (!out.preferences.wantsRatings && fallback.preferences?.wantsRatings) out.preferences.wantsRatings = true;
  for (const k of ['vacationTypes', 'destinations', 'regions', 'accommodation', 'food', 'activities', 'cruiseLines']) {
    out.preferences[k] = [...new Set([...(out.preferences[k] || []), ...(fallback.preferences?.[k] || [])])];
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

module.exports = { parseTravelRequest, parseWithRules, mergeProfiles, withoutDeparturePhrases, withoutNegatedPhrases, normalizeText, budgetFlex, ORIGINS, CRUISE_BRANDS };
