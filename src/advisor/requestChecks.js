/**
 * Sanity and conflict checks on a parsed trip request (2026-12, pre-launch QA).
 *
 * The rules parser reads each detail on its own. This module looks at the request as a whole and
 * finds things a careful travel agent would question before searching:
 *   - impossible values (0 or -5 travelers, a $0 budget, dates in the past, a 90-night trip)
 *   - contradictions ("adults-only resort with our 3 kids", "10 nights in a 3 day trip",
 *     "cheap luxury", "we hate cruises but want a cruise")
 *   - ambiguity (two different budgets, two different traveler counts, two currencies)
 *
 * Every finding is { code, field, severity, message }. severity:
 *   'blocking'  the value cannot be used; it is cleared so the normal clarification question asks
 *   'check'     the value is kept, but the customer is told what looks wrong
 *
 * Pure and deterministic: the same text and date always give the same findings. Nothing here
 * invents a value; it only clears or questions what the request said.
 */

const { partySize } = require('./tripProfile');

const MAX_PARTY = 20; // tripProfile.validateProfile allows 1-20 adults
const MAX_NIGHTS = 30;
const MAX_BUDGET = 1000000;
const MIN_PER_PERSON_NIGHT = 25; // below this no real trip option exists anywhere we search

const INTERNATIONAL = ['cancun', 'riviera_maya', 'mexico', 'bahamas', 'caribbean', 'jamaica', 'punta_cana', 'aruba', 'puerto_vallarta', 'cozumel', 'niagara'];
const BEACH_PLACES = ['cancun', 'riviera_maya', 'mexico', 'bahamas', 'caribbean', 'jamaica', 'punta_cana', 'puerto_rico', 'florida', 'hawaii', 'aruba', 'puerto_vallarta', 'cozumel', 'san_diego'];

const WORD_NUM = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)';
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (w) => (/^\d+$/.test(w) ? Number(w) : NUM_WORDS[String(w).toLowerCase()]);

function add(list, code, field, severity, message) {
  if (!list.some((f) => f.code === code)) list.push({ code, field, severity, message });
}

function money(amount, currency) {
  return `${currency === 'USD' ? '$' : `${currency} `}${Number(amount).toLocaleString('en-US')}`;
}

/**
 * Checks and, for blocking findings, clears the bad value on `profile` (in place).
 * Returns the list of findings; also stored on profile.conflicts and summarized in
 * profile.assumptions so every page that already shows assumptions shows them too.
 */
function checkRequest(profile, text, { today = new Date() } = {}) {
  const t = String(text || '');
  const low = t.toLowerCase();
  const found = [];
  const tr = profile.travelers || {};

  // --- travelers ---
  if (new RegExp(`(?<!\\w\\s?)-\\s?${WORD_NUM}\\s+(adults?|people|persons|travell?ers|kids?|children|nights?|days?)\\b`, 'i').test(t)) { // "3-4 nights" is a range, not a negative number
    add(found, 'NEGATIVE_NUMBER', 'travelers', 'blocking', 'The request has a negative number. Please say how many people are going and for how long.');
    if (/-\s?\S+\s+(adults?|people|persons|travell?ers)/i.test(t)) tr.adults = null;
  }
  if (tr.adults === 0) {
    tr.adults = null;
    add(found, 'TRAVELERS_ZERO', 'travelers', 'blocking', 'The request says 0 travelers. How many people are going?');
  }
  if ((tr.adults || 0) + (tr.children || 0) > MAX_PARTY) {
    add(found, 'TRAVELERS_TOO_MANY', 'travelers', 'blocking', `${(tr.adults || 0) + (tr.children || 0)} travelers is more than this app can plan for (up to ${MAX_PARTY}). Large groups need a group-travel agent.`);
    tr.adults = null;
    tr.children = 0;
  }
  const adultCounts = [...low.matchAll(new RegExp(`\\b${WORD_NUM}\\s+(?:adults?|people|persons|travell?ers)\\b`, 'g'))].map((m) => num(m[1])).filter((n) => n >= 0);
  if (new Set(adultCounts).size > 1) {
    add(found, 'TRAVELERS_CONFLICT', 'travelers', 'check', `The request gives more than one number of travelers (${[...new Set(adultCounts)].join(' and ')}). The first one is used; please confirm.`);
  }

  // --- budget ---
  const b = profile.budget || {};
  if (b.amount != null && !(b.amount > 0)) {
    b.amount = null;
    add(found, 'BUDGET_ZERO', 'budget', 'blocking', 'A budget of zero cannot buy a trip. What is the most you want to spend?');
  } else if (b.amount != null && b.amount > MAX_BUDGET) {
    add(found, 'BUDGET_TOO_HIGH', 'budget', 'blocking', `${money(b.amount, b.currency)} looks like a typo. Please check the budget.`);
    b.amount = null;
  }
  const amounts = [...t.matchAll(/(?:\$|€|£|usd\s?|eur\s?|gbp\s?)\s?(\d{1,3}(?:,\d{3})+|\d+)(\s?k\b)?/gi)].map((m) => Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1));
  const perNight = /\b(per|a|an|each|\/)\s?night\b/i.test(t);
  if (!perNight && new Set(amounts).size > 1) {
    add(found, 'BUDGET_CONFLICT', 'budget', 'check', `The request names more than one amount (${[...new Set(amounts)].map((a) => money(a, b.currency || 'USD')).join(', ')}). The first is used as the budget; please confirm.`);
  }
  const currencies = new Set([...t.matchAll(/(us\$|c\$|ca\$|\$|€|£|\busd\b|\bcad\b|\beur\b|\beuros?\b|\bgbp\b|\bpounds\b)/gi)].map((m) => {
    const s = m[1].toLowerCase();
    if (/c\$|ca\$|cad/.test(s)) return 'CAD';
    if (/€|eur/.test(s)) return 'EUR';
    if (/£|gbp|pound/.test(s)) return 'GBP';
    return 'USD';
  }));
  if (currencies.size > 1) add(found, 'CURRENCY_CONFLICT', 'budget', 'check', `The request mixes currencies (${[...currencies].join(' and ')}). Prices are compared in ${b.currency || 'USD'}; please confirm.`);
  if (/\b(per person|each|pp|per head|apiece)\b/i.test(t) && /\b(total|for (both|all|the two|us)|altogether|combined|in all)\b/i.test(t)) {
    add(found, 'BUDGET_SCOPE_UNCLEAR', 'budget', 'check', `The request says both "per person" and "total". The budget is read as ${b.scope === 'per_person' ? 'per person' : 'the total for everyone'}; please confirm.`);
  }
  const nights = profile.dates?.nights;
  const party = Math.max(1, partySize(profile));
  if (b.amount != null && b.amount > 0) {
    const total = b.scope === 'per_person' ? b.amount * party : b.amount;
    const perPersonNight = total / party / (nights || 1);
    if ((nights && perPersonNight < MIN_PER_PERSON_NIGHT) || (!nights && total / party < 100)) {
      add(found, 'BUDGET_TOO_LOW', 'budget', 'check', `${money(total, b.currency)} for ${party} traveler${party > 1 ? 's' : ''}${nights ? ` and ${nights} night${nights > 1 ? 's' : ''}` : ''} is very low. Expect few or no options; a higher budget or a shorter trip would help.`);
    }
  }

  // --- dates ---
  const d = profile.dates || {};
  const todayIso = today.toISOString().slice(0, 10);
  if (d.latestReturn && d.latestReturn < todayIso) {
    add(found, 'DATES_IN_PAST', 'dates', 'blocking', `${d.label || 'Those dates'} ${d.label ? 'is' : 'are'} in the past. When do you want to travel?`);
    profile.dates = { ...d, month: null, year: null, earliestDeparture: null, latestReturn: null, label: null, flexible: true };
  }
  const reversed = /\b(\d{1,2})\s*(?:-|–|to|through)\s*(\d{1,2})\b/.exec(t);
  if (reversed && Number(reversed[1]) > Number(reversed[2]) && Number(reversed[1]) <= 31 && d.month) {
    add(found, 'DATE_RANGE_REVERSED', 'dates', 'check', `The dates ${reversed[1]}–${reversed[2]} end before they start, so the whole month is searched. Please check the dates.`);
  }
  if (nights != null && nights > MAX_NIGHTS) {
    add(found, 'NIGHTS_TOO_LONG', 'dates', 'blocking', `${nights} nights is longer than this app plans for (up to ${MAX_NIGHTS}).`);
    profile.dates.nights = null;
  }
  const nightsSaid = new RegExp(`\\b${WORD_NUM}\\s*(?:-|\\s)?nights?\\b`, 'i').exec(t);
  const daysSaid = new RegExp(`\\b${WORD_NUM}\\s*(?:-|\\s)?days?\\b`, 'i').exec(t);
  if (nightsSaid && daysSaid && num(nightsSaid[1]) >= num(daysSaid[1])) {
    add(found, 'NIGHTS_DAYS_CONFLICT', 'dates', 'check', `${num(nightsSaid[1])} nights does not fit in a ${num(daysSaid[1])}-day trip. ${num(nightsSaid[1])} nights is used; please confirm.`);
  }
  const months = [...low.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/g)].map((m) => m[1]);
  if (new Set(months).size > 1 && !/\b(through|until|to|-)\b/.test(low.slice(low.indexOf(months[0]), low.lastIndexOf(months[months.length - 1])))) {
    add(found, 'MONTHS_CONFLICT', 'dates', 'check', `The request names more than one month (${[...new Set(months)].join(', ')}). ${d.month || 'The first one'} is used; please confirm.`);
  }

  // --- preferences that contradict each other ---
  const p = profile.preferences || {};
  const c = profile.constraints || {};
  if ((c.adultsOnly || (p.accommodation || []).includes('adults_only')) && (tr.children || 0) > 0) {
    add(found, 'ADULTS_ONLY_WITH_CHILDREN', 'preferences', 'check', 'Adults-only resorts do not accept children, but the request includes children. Family-friendly resorts are a better fit.');
  }
  if (/\b(no|not|hate|dislike|don'?t (want|like)|never|avoid)\s+(a\s+|any\s+)?cruis/i.test(t) && (p.vacationTypes || []).includes('cruise')) {
    add(found, 'CRUISE_YES_AND_NO', 'preferences', 'check', 'The request both asks for and rules out a cruise. Should cruises be included?');
  }
  if (/\b(cheap|cheapest|budget|inexpensive|low[- ]cost)\b/i.test(t) && /\b(luxury|luxurious|5[- ]star|five[- ]star|high[- ]end|premium)\b/i.test(t)) {
    add(found, 'CHEAP_AND_LUXURY', 'preferences', 'check', '"Cheap" and "luxury" pull in opposite directions. Results are ranked by value within the budget; please say which matters more.');
  }
  if (/\bski(ing)?\b/i.test(t) && (p.destinations || []).some((x) => BEACH_PLACES.includes(x))) {
    add(found, 'SKI_AT_BEACH', 'preferences', 'check', 'There is no skiing at the beach destination named. Did you mean a ski trip or a beach trip?');
  }
  const coldWords = /\b(snow|snowy|skiing|ski|cold weather|winter wonderland)\b/i.test(t.replace(/\b(escape|get out of|away from|leave|leaving)\s+the\s+(cold|snow|winter)\b/gi, ' '));
  if (p.weather === 'warm' && coldWords && !found.some((f) => f.code === 'SKI_AT_BEACH')) {
    add(found, 'WARM_AND_COLD', 'preferences', 'check', 'The request asks for warm weather and for snow or skiing. Those are different trips; which one comes first?');
  }
  if (c.passport === 'none' && (p.destinations || []).some((x) => INTERNATIONAL.includes(x))) {
    add(found, 'PASSPORT_NEEDED', 'constraints', 'check', 'Flying to the destination named needs a passport. Some closed-loop cruises from US ports accept a birth certificate instead; check the cruise line\'s rules.');
  }

  profile.conflicts = found;
  for (const f of found) profile.assumptions.push(`Please check: ${f.message}`);
  return found;
}

module.exports = { checkRequest, MAX_PARTY, MAX_NIGHTS, MAX_BUDGET, MIN_PER_PERSON_NIGHT };
