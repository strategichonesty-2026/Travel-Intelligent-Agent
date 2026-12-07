/**
 * Structured trip profile: what the customer asked for, in a shape the planner can use.
 * Built by intentParser.js from one plain-English request (and updated by conversation.js).
 * Every value the parser *assumed* (rather than read from the request) is listed in
 * `assumptions`, so the dashboard can show "we assumed X — tell us if that's wrong".
 */

const VACATION_TYPES = ['cruise', 'all_inclusive_resort', 'flight_hotel', 'beach_hotel'];
const ACCOMMODATION_PREFS = ['ocean_view', 'balcony', 'suite', 'oceanfront', 'adults_only'];
const BUDGET_SCOPES = ['total_for_all_travelers', 'per_person'];
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'MXN'];

function emptyProfile() {
  return {
    rawRequest: '',
    origin: null, // { airport: 'MSP', city: 'Minneapolis', source: 'request' | 'assumed' }
    travelers: { adults: null, children: 0, childAges: [] },
    dates: { month: null, year: null, earliestDeparture: null, latestReturn: null, flexible: true, nights: null, label: null },
    budget: { amount: null, currency: 'USD', scope: 'total_for_all_travelers', flex: 'unknown' }, // flex: firm | target | flexible | unknown
    preferences: {
      weather: null,
      vacationTypes: [],
      destinations: [],
      accommodation: [],
      food: [],
      activities: [],
      regions: [], // named regions smaller than a state, e.g. north_shore (src/intelligence/regions.js)
      stayTypes: [], // cabin, campground, rv, vacation_rental, farm_stay, hotel, resort
      cruiseLines: [], // brands the customer named, e.g. ['carnival', 'norwegian']
      wantsRatings: false, // asked for best-rated options
      exclusions: [], // ruled out: trip types, destinations or stay types, e.g. ['cruise', 'mexico']
      features: [], // quiet, waterfront, near_lake, comfortable_stay, reasonable_stay
    },
    nightlyBudget: null, // { amount, currency } when the request gives a per-night limit
    departureRegion: null, // e.g. 'florida' for "a cruise departing from Florida"

    constraints: { firstTimeCruiser: false, passport: 'unknown', mobility: false, seasickness: false, adultsOnly: false, maxDriveMinutes: null, notes: [] },
    skipped: [], // questions the customer chose to skip (never asked again)
    assumptions: [],
    conflicts: [], // requestChecks.js findings: { code, field, severity, message }
    extractedBy: 'rules',
  };
}

function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Returns a list of human-readable problems; empty list = valid. */
function validateProfile(p) {
  const errors = [];
  if (p.origin && !/^[A-Z]{3}$/.test(p.origin.airport || '')) errors.push('origin.airport must be a 3-letter airport code');
  const { adults, children } = p.travelers || {};
  if (adults != null && (!Number.isInteger(adults) || adults < 1 || adults > 20)) errors.push('travelers.adults must be 1-20');
  if (children != null && (!Number.isInteger(children) || children < 0 || children > 20)) errors.push('travelers.children must be 0-20');
  const b = p.budget || {};
  if (b.amount != null && (!Number.isFinite(b.amount) || b.amount <= 0 || b.amount > 1000000)) errors.push('budget.amount must be a positive number');
  if (!CURRENCIES.includes(b.currency)) errors.push(`budget.currency must be one of ${CURRENCIES.join(', ')}`);
  if (!BUDGET_SCOPES.includes(b.scope)) errors.push('budget.scope must be total_for_all_travelers or per_person');
  const d = p.dates || {};
  if (d.earliestDeparture && !isIsoDate(d.earliestDeparture)) errors.push('dates.earliestDeparture must be YYYY-MM-DD');
  if (d.latestReturn && !isIsoDate(d.latestReturn)) errors.push('dates.latestReturn must be YYYY-MM-DD');
  if (d.earliestDeparture && d.latestReturn && d.latestReturn < d.earliestDeparture) errors.push('dates.latestReturn is before earliestDeparture');
  if (d.nights != null && (!Number.isInteger(d.nights) || d.nights < 1 || d.nights > 30)) errors.push('dates.nights must be 1-30');
  for (const t of p.preferences?.vacationTypes || []) if (!VACATION_TYPES.includes(t)) errors.push(`unknown vacation type ${t}`);
  for (const a of p.preferences?.accommodation || []) if (!ACCOMMODATION_PREFS.includes(a)) errors.push(`unknown accommodation preference ${a}`);
  return errors;
}

function partySize(p) {
  return (p.travelers?.adults || 0) + (p.travelers?.children || 0);
}

/** Total budget for the whole party in the budget currency, or null when no budget was given. */
function totalBudget(p) {
  const { amount, scope } = p.budget || {};
  if (amount == null) return null;
  return scope === 'per_person' ? amount * Math.max(1, partySize(p)) : amount;
}

/**
 * Essential details only. Ask at most two questions, and only for things that change which trips
 * are possible: where they leave from, roughly when, and how many people.
 */
function clarificationQuestions(p) {
  const qs = [];
  // Most useful first: when (prices and weather), who (every total), then where from.
  if (!p.dates?.month && !p.dates?.earliestDeparture) qs.push({ field: 'dates', question: 'Roughly when do you want to travel (a month is enough)?' });
  if (!p.travelers?.adults) qs.push({ field: 'travelers', question: 'How many people are travelling (adults and children)?' });
  if (!p.origin) qs.push({ field: 'origin', question: 'Which city or airport will you leave from?' });
  return qs.slice(0, 1); // one question at a time (Personal assistant release, 2026-12-03)
}

function describeProfile(p) {
  const parts = [];
  if (p.travelers?.adults) {
    parts.push(`${p.travelers.adults} adult${p.travelers.adults > 1 ? 's' : ''}${p.travelers.children ? ` + ${p.travelers.children} child${p.travelers.children > 1 ? 'ren' : ''}` : ''}`);
  }
  if (p.origin) parts.push(`from ${p.origin.city || p.origin.airport} (${p.origin.airport})`);
  if (p.dates?.label) parts.push(p.dates.label);
  const tb = totalBudget(p);
  if (tb != null) parts.push(`${p.budget.currency} ${tb.toLocaleString('en-US')} total`);
  return parts.join(' · ');
}

module.exports = {
  emptyProfile,
  validateProfile,
  clarificationQuestions,
  partySize,
  totalBudget,
  describeProfile,
  isIsoDate,
  VACATION_TYPES,
  ACCOMMODATION_PREFS,
  BUDGET_SCOPES,
  CURRENCIES,
};
