/**
 * Friendly one-question-at-a-time intake (owner request 2026-12-06).
 *
 * The advisor first UNDERSTANDS everything it can in the customer's words, then asks only the single most
 * important missing thing, and stops asking as soon as it can show something useful:
 *   essentials = a place, a kind of trip or "surprise me"  +  a month (or "flexible").
 * Everything else has a visible default (2 adults) or is asked later, once, after the first results.
 *
 * The conversation state is a small object kept in the page (hidden field) and re-checked on every step.
 * All validation here is plain code (dates, places, exclusions), never a model's opinion.
 * It reuses the existing parser for reading words and the existing planner for the final answer.
 */

const { findAirport } = require('./airports');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LABELS = {
  colorado: 'Colorado', florida: 'Florida', hawaii: 'Hawaii', mexico: 'Mexico', cancun: 'Cancún', riviera_maya: 'Riviera Maya', bahamas: 'the Bahamas', caribbean: 'the Caribbean',
  jamaica: 'Jamaica', punta_cana: 'Punta Cana', puerto_rico: 'Puerto Rico', aruba: 'Aruba', puerto_vallarta: 'Puerto Vallarta', cozumel: 'Cozumel', niagara: 'Niagara Falls',
  great_lakes: 'the Great Lakes', north_shore: 'the North Shore', san_diego: 'San Diego', southern_california: 'Southern California', arizona: 'Arizona', nevada: 'Nevada', minnesota: 'Minnesota', wisconsin: 'Wisconsin',
};
const label = (id) => LABELS[id] || String(id).replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());

const SKIP_RE = /^\s*(skip|not sure|i don'?t know|dont know|no idea|whatever|any|anything|you pick|up to you)\b/i;
const FLEX_RE = /\b(flexible|any ?time|whenever|not sure|don'?t know|open|no rush|any month|skip)\b/i;
const DISCOVER_RE = /\b(surprise|suggest|ideas?|inspire|anywhere|somewhere|any ?where|open to anything|not sure where|don'?t know where|you pick|up to you|dream)\b/i;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const cleanText = (x, n = 80) => String(x || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

function emptyState(original = '') {
  return { v: 1, original: cleanText(original, 300), dest: [], unknown: '', unknownDone: false, declined: false, noted: false, links: false, discovery: false, weather: '', types: [], activities: [], excl: [], month: null, year: null, flexible: false, adults: 2, adultsSaid: false, children: 0, budget: null, budgetScope: '', mode: '', nights: null, pastAsk: null, asked: [], field: '', nothing: false, note: '', askName: false, cheap: false, keep: false, origin: null, needOrigin: false };
}

/** Re-checks a state that came back from the page: only known fields, clamped and cleaned. */
function sanitize(raw) {
  const s = emptyState(raw?.original);
  if (!raw || typeof raw !== 'object') return s;
  s.dest = (Array.isArray(raw.dest) ? raw.dest : []).map((d) => cleanText(d, 30).toLowerCase().replace(/[^a-z_]/g, '')).filter(Boolean).slice(0, 4);
  s.unknown = cleanText(raw.unknown, 60);
  s.unknownDone = Boolean(raw.unknownDone);
  s.declined = Boolean(raw.declined);
  s.noted = Boolean(raw.noted);
  s.links = Boolean(raw.links);
  s.discovery = Boolean(raw.discovery);
  s.weather = ['warm', 'cold', 'mild'].includes(raw.weather) ? raw.weather : '';
  s.types = (Array.isArray(raw.types) ? raw.types : []).map((t) => cleanText(t, 30)).slice(0, 4);
  s.activities = (Array.isArray(raw.activities) ? raw.activities : []).map((t) => cleanText(t, 30)).slice(0, 6);
  s.excl = (Array.isArray(raw.excl) ? raw.excl : []).map((t) => cleanText(t, 30).toLowerCase()).slice(0, 6);
  s.month = MONTHS.includes(raw.month) ? raw.month : null;
  s.year = Number.isInteger(raw.year) && raw.year >= 2024 && raw.year <= 2040 ? raw.year : null;
  s.flexible = Boolean(raw.flexible);
  s.adults = clamp(parseInt(raw.adults, 10) || 2, 1, 12);
  s.adultsSaid = Boolean(raw.adultsSaid);
  s.children = clamp(parseInt(raw.children, 10) || 0, 0, 10);
  s.budget = Number.isFinite(Number(raw.budget)) && Number(raw.budget) >= 100 ? Math.min(Number(raw.budget), 1000000) : null;
  s.budgetScope = raw.budgetScope === 'per_person' ? 'per_person' : '';
  s.mode = ['fly', 'drive', 'cruise'].includes(raw.mode) ? raw.mode : '';
  s.nights = Number.isInteger(raw.nights) && raw.nights > 0 && raw.nights < 60 ? raw.nights : null;
  if (raw.pastAsk && MONTHS.includes(raw.pastAsk.month)) s.pastAsk = { month: raw.pastAsk.month, year: Number(raw.pastAsk.year) || 0, fixedYear: Number(raw.pastAsk.fixedYear) || 0 };
  s.asked = (Array.isArray(raw.asked) ? raw.asked : []).map((a) => cleanText(a, 20)).slice(0, 30);
  s.field = cleanText(raw.field, 20);
  s.nothing = Boolean(raw.nothing);
  s.note = cleanText(raw.note, 120);
  s.askName = Boolean(raw.askName);
  s.cheap = Boolean(raw.cheap);
  s.keep = Boolean(raw.keep);
  s.needOrigin = Boolean(raw.needOrigin);
  const o = raw.origin;
  s.origin = o && /^[A-Za-z]{3}$/.test(String(o.airport || '')) ? { airport: String(o.airport).toUpperCase(), city: cleanText(o.city, 40) } : null;
  return s;
}

/** Next occurrence of a month, strictly in the future (the current month means next year). */
function futureYear(monthIdx, now) {
  return monthIdx > now.getMonth() ? now.getFullYear() : now.getFullYear() + 1;
}

/** "February", "next month", "this summer", "march 2027"... -> { month, year } or null. */
function monthFromWords(text, now) {
  const t = String(text || '').toLowerCase();
  if (/\bnext month\b/.test(t)) {
    const idx = (now.getMonth() + 1) % 12;
    return { month: MONTHS[idx], year: now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear() };
  }
  const seasons = [[/\b(summer)\b/, 6], [/\b(winter)\b/, 1], [/\b(spring)\b/, 3], [/\b(fall|autumn)\b/, 9]];
  for (const [re, idx] of seasons) if (re.test(t)) return { month: MONTHS[idx], year: futureYear(idx, now), season: true };
  const m = t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?\s*(20\d\d)?/);
  if (!m) return null;
  const idx = MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[1].slice(0, 3)));
  if (idx < 0) return null;
  return { month: MONTHS[idx], year: m[2] ? Number(m[2]) : futureYear(idx, now), explicitYear: Boolean(m[2]) };
}

// Camping, cabins and RVs are a kind of trip too, so they answer "where or what kind of trip?".
const STAY_ACTIVITY = { campground: 'camping', cabin: 'cabin stay', rv: 'RV trip' };
function stayActivities(stayTypes = []) {
  return (stayTypes || []).map((t) => STAY_ACTIVITY[t]).filter(Boolean);
}

/** Builds the starting state from what the parser understood in the first message. */
function startState(parsedProfile, original, { now = new Date(), pastDate = null, unknownPlace = null, note = '', needOrigin = false } = {}) {
  const s = emptyState(original);
  s.note = cleanText(note, 120);
  const pr = parsedProfile || {};
  const pref = pr.preferences || {};
  // A named region ("North Shore", "Grand Marais") is the place; the state around it is not
  // (beta test 2026-12-07, T20-T23 asked "where?" again).
  const regions = pref.regions || [];
  s.dest = [...regions, ...(pref.destinations || []).filter((d) => !(regions.length && d === 'minnesota'))];
  s.weather = pref.weather || '';
  s.types = [...(pref.vacationTypes || [])];
  s.activities = [...(pref.activities || []), ...stayActivities(pref.stayTypes)];
  s.excl = [...(pref.exclusions || [])];
  if (pr.dates?.month) { s.month = pr.dates.month; s.year = pr.dates.year || futureYear(MONTHS.indexOf(pr.dates.month), now); }
  if (pr.travelers?.adults) { s.adults = pr.travelers.adults; s.adultsSaid = true; s.children = pr.travelers.children || 0; }
  if (pr.budget?.amount) { s.budget = pr.budget.amount; s.budgetScope = pr.budget.scope === 'per_person' ? 'per_person' : ''; }
  if (/\b(fly|flying|flight)\b/i.test(original)) s.mode = 'fly';
  else if (/\b(drive|driving|road ?trip)\b/i.test(original)) s.mode = 'drive';
  else if (/\bcruise/i.test(original) && !s.excl.includes('cruise')) s.mode = 'cruise';
  if (DISCOVER_RE.test(original)) s.discovery = true;
  if (/\b(cheap|affordable|inexpensive|low[- ]cost|budget[- ]friendly)\b/i.test(original)) s.cheap = true;
  if (pastDate) s.pastAsk = { month: pastDate.month, year: pastDate.year, fixedYear: pastDate.fixedYear };
  if (unknownPlace) s.unknown = unknownPlace;
  s.needOrigin = Boolean(needOrigin);
  if (pr.origin && pr.origin.source === 'request' && pr.origin.airport) s.origin = { airport: pr.origin.airport, city: cleanText(pr.origin.city || '', 40) };
  s.nothing = !(s.dest.length || s.weather || s.types.length || s.activities.length || s.month || s.discovery || s.unknown || s.pastAsk || pr.budget?.amount || pr.travelers?.adults);
  s.keep = !s.nothing && !unknownPlace && !pastDate;
  return s;
}


/**
 * "Did you mean...?" for a place the app cannot price (owner request 2026-12-10, phone test): a state or
 * a typo that is close to a place the app DOES cover. Words are kept as typed; only a question is added.
 */
const COVERED = [
  ['southern california', 'Southern California', 'the San Diego coast and Palm Springs'],
  ['california', 'Southern California', 'the San Diego coast and Palm Springs, the part of California I can plan'],
  ['san diego', 'Southern California', 'the San Diego coast and Palm Springs'],
  ['palm springs', 'Southern California', 'the San Diego coast and Palm Springs'],
  ['colorado', 'Colorado', 'Rocky Mountain road trips and hiking'],
  ['florida', 'Florida', 'beaches, Miami, Orlando and the Gulf Coast'],
  ['mexico', 'Mexico', 'Cancún, Riviera Maya and Puerto Vallarta'],
  ['cancun', 'Mexico', 'Cancún and the Riviera Maya'],
  ['arizona', 'Arizona & Nevada', 'desert scenery, Phoenix and Las Vegas'],
  ['nevada', 'Arizona & Nevada', 'desert scenery, Phoenix and Las Vegas'],
  ['las vegas', 'Arizona & Nevada', 'desert scenery, Phoenix and Las Vegas'],
  ['niagara', 'Niagara Falls & Great Lakes', 'waterfalls, lakes and waterfronts'],
  ['minnesota', 'Minnesota', 'North Shore, lakes and campgrounds'],
];

function editDistance(a, b) {
  const m = a.length; const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j += 1) d[0][j] = j;
  for (let i = 1; i <= m; i += 1) for (let j = 1; j <= n; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

/** { label, hint } when the typed place is a covered place or a close typo of one, else null. */
function suggestPlace(typed) {
  const t = String(typed || '').toLowerCase().replace(/[^a-z ]/g, '').trim();
  if (t.length < 4) return null;
  const exact = COVERED.find(([k]) => k === t);
  if (exact) return { label: exact[1], hint: exact[2] };
  const near = COVERED.find(([k]) => k.length >= 6 && editDistance(t, k) <= 2);
  return near ? { label: near[1], hint: near[2] } : null;
}

/** The single next thing to do: ask one question, or plan now. */
function nextStep(state) {
  const s = state;
  const dest = s.dest.map(label).join(' or ');
  if (s.links && s.unknown) {
    // Never swap the customer's place for another one (2026-12-07): give honest search links for the
    // place they named, with no prices or availability claimed.
    const q = encodeURIComponent(s.unknown);
    const from = s.origin?.airport || 'MSP';
    return {
      kind: 'links',
      text: `Here is where to research ${s.unknown} yourself. These are search pages, not prices I checked. I keep ${s.unknown} as your destination; I will not swap it for somewhere else.`,
      links: [
        { label: `Flights from ${from} to ${s.unknown} (Google Flights)`, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`flights from ${from} to ${s.unknown}`)}` },
        { label: `Hotels in ${s.unknown} (Google Hotels)`, url: `https://www.google.com/travel/hotels/${q}` },
        { label: `Driving directions to ${s.unknown} (Google Maps)`, url: `https://www.google.com/maps/dir/?api=1&destination=${q}` },
        { label: `Official visitor information for ${s.unknown}`, url: `https://www.google.com/search?q=${encodeURIComponent(`${s.unknown} official visitor guide`)}` },
      ],
      chips: [],
    };
  }
  if (s.noted) return { kind: 'noted', text: `Thank you. I've noted ${s.unknown || 'that place'} so I know people want it. Whenever you're ready, tell me another place or a kind of trip and I'll plan it with you.`, chips: [] };
  if (s.pastAsk) {
    const p = s.pastAsk;
    const lead = dest ? `${dest} sounds great! ` : '';
    return { kind: 'ask', field: 'past', text: `${lead}${p.month} ${p.year} has already passed. Did you mean ${p.month} ${p.fixedYear}?`, chips: [{ label: `Yes, ${p.month} ${p.fixedYear}`, value: 'yes' }, { label: 'A different month', value: 'different' }] };
  }
  if (s.unknown && !s.unknownDone && !s.dest.length) {
    const sug = s.declined ? null : suggestPlace(s.unknown);
    if (sug) {
      return { kind: 'ask', field: 'unknown', text: `I want to be sure I get this right. Did you mean ${sug.label}? That is ${sug.hint}.`, chips: [{ label: `Yes, ${sug.label}`, value: `use ${sug.label}` }, { label: `No, I meant ${s.unknown}`, value: 'declined' }] };
    }
    return { kind: 'ask', field: 'unknown', text: `${s.unknown} sounds lovely! I can't check hotel prices there yet, and I never guess prices. I can still help: I can show places I can plan close to what you want, give you search links for ${s.unknown}, or save it for later.`, chips: [{ label: `Search links for ${s.unknown}`, value: 'links' }, { label: 'Save it for later', value: 'note' }, { label: 'Show places I can plan', value: 'closest' }] };
  }

  const hasWhere = s.dest.length || s.discovery || s.weather || s.types.length || s.activities.length || s.unknownDone;
  if (!hasWhere && s.askName) return { kind: 'ask', field: 'where', text: 'Great, where to?', chips: [{ label: 'Not sure, suggest ideas', value: 'suggest ideas' }] };
  if (!hasWhere) {
    const lead = s.nothing && !s.asked.includes('where') ? "I want to make sure I get this right. " : 'Happy to help! ';
    return { kind: 'ask', field: 'where', text: `${lead}Do you have a place or kind of trip in mind, or shall I suggest some ideas?`, chips: [{ label: 'Suggest ideas', value: 'suggest ideas' }, { label: 'Beach', value: 'beach' }, { label: 'Mountains', value: 'mountains' }, { label: 'City', value: 'city' }, { label: 'I have a place in mind', value: 'place' }] };
  }
  if (!s.month && !s.flexible) {
    const lead = s.dest.length ? `${dest} sounds great! ` : s.discovery && !s.weather ? 'Love it! ' : s.weather ? `A ${s.weather} escape, lovely! ` : '';
    return { kind: 'ask', field: 'when', text: `${lead}When are you thinking of going? A month is enough.`, chips: [{ label: 'Next month', value: 'next month' }, { label: 'February', value: 'February' }, { label: 'March', value: 'March' }, { label: 'Summer', value: 'summer' }, { label: 'Flexible', value: 'flexible' }] };
  }
  if (s.needOrigin && !s.origin) {
    const again = s.asked.filter((x) => x === 'from').length > 0;
    const text = again ? "I don't know that airport yet. Please type a bigger city nearby, or the 3-letter airport code (for example LHR or KTM)." : 'Where will you be leaving from? A city or airport is fine, from anywhere in the world.';
    return { kind: 'ask', field: 'from', text, chips: [] };
  }
  return { kind: 'plan' };
}

/** Reads a customer's words into the state. Only changes what the words actually say. */
async function absorb(state, text, { now = new Date(), parse }) {
  const s = state;
  const t = cleanText(text, 300);
  if (!t) return s;
  const p = (await parse(t, now))?.profile || {};
  const pref = p.preferences || {};
  // "forget Colorado" / "not Colorado, Florida": the named place is removed, the others are kept.
  const forget = [...t.matchAll(/\b(?:forget|scrap|drop|never ?mind|instead of|rather than|not)\s+(?:about\s+)?([A-Za-z][A-Za-z .'-]{2,30}?)(?=[,.;!?]|\s+(?:and|but|we|i)\b|$)/gi)];
  const forgotten = new Set();
  for (const f of forget) {
    const q = (await parse(f[1], now))?.profile?.preferences || {};
    for (const id of q.destinations || []) forgotten.add(id);
  }
  if (forgotten.size) {
    s.dest = s.dest.filter((d) => !forgotten.has(d));
    for (const id of forgotten) if (!s.excl.includes(id) && /\bnot\b|\bwithout\b|\bno\b/i.test(t)) s.excl.push(id);
  }
  const named = [...(pref.regions || []), ...(pref.destinations || []).filter((d) => !((pref.regions || []).length && d === 'minnesota'))].filter((d) => !forgotten.has(d));
  if (named.length) { s.dest = named; s.unknown = ''; s.unknownDone = false; s.discovery = false; s.askName = false; }
  for (const e of pref.exclusions || []) if (!s.excl.includes(e)) s.excl.push(e);
  if (pref.weather) s.weather = pref.weather;
  if ((pref.vacationTypes || []).length) s.types = pref.vacationTypes.filter((v) => !s.excl.includes(v));
  const acts = [...(pref.activities || []), ...stayActivities(pref.stayTypes)];
  if (acts.length) s.activities = [...new Set([...s.activities, ...acts])];
  if (p.travelers?.adults) { s.adults = p.travelers.adults; s.adultsSaid = true; s.children = p.travelers.children || 0; }
  if (p.budget?.amount) { s.budget = p.budget.amount; s.budgetScope = p.budget.scope === 'per_person' ? 'per_person' : ''; }
  if (/\b(fly|flying)\b/i.test(t)) s.mode = 'fly';
  else if (/\b(drive|driving)\b/i.test(t)) s.mode = 'drive';
  else if (/\bcruise/i.test(t) && !/\bno cruise/i.test(t)) s.mode = 'cruise';
  const when = monthFromWords(t, now);
  if (when) {
    const idx = MONTHS.indexOf(when.month);
    const past = when.explicitYear && (when.year < now.getFullYear() || (when.year === now.getFullYear() && idx < now.getMonth()));
    if (past) s.pastAsk = { month: when.month, year: when.year, fixedYear: idx >= now.getMonth() ? now.getFullYear() : now.getFullYear() + 1 };
    else { s.month = when.month; s.year = when.year; s.flexible = false; s.pastAsk = null; }
  } else if (FLEX_RE.test(t) && (s.field === 'when' || /\bdates?\b|\btime\b/i.test(t))) { s.flexible = true; }
  if (DISCOVER_RE.test(t) && !s.dest.length) s.discovery = true;
  if (/\b(cheap|affordable|inexpensive|low[- ]cost|budget[- ]friendly)\b/i.test(t)) s.cheap = true;
  return s;
}

/** Picks the next step and remembers which question is on screen, so the next answer is read for it. */
function finish(s) {
  const step = nextStep(s);
  s.field = step.kind === 'ask' ? step.field : '';
  return { state: s, step };
}

/** One customer turn: a chip value or typed words for the question that was showing, or an edit request. */
async function turn(rawState, { answer = '', edit = '' } = {}, { now = new Date(), parse, unknownFrom = () => null } = {}) {
  const s = sanitize(rawState);
  const a = cleanText(answer, 300);
  if (edit) {
    s.keep = false;
    s.field = ['where', 'when', 'who', 'from'].includes(edit) ? edit : '';
    if (edit === 'from') { s.origin = null; s.asked = s.asked.filter((x) => x !== 'from'); }
    if (edit === 'when') { s.month = null; s.year = null; s.flexible = false; }
    if (edit === 'where') { s.dest = []; s.discovery = false; s.unknown = ''; s.unknownDone = false; s.weather = ''; s.types = []; s.activities = []; s.askName = false; }
    if (edit === 'who') { const step = nextStep(s); s.field = 'who'; return { state: s, step: { ...step, kind: 'ask', field: 'who', text: 'How many people are going? I assumed 2 adults.', chips: [{ label: '2 adults', value: '2 adults' }, { label: 'Just me', value: '1 adult' }, { label: '2 adults, 2 children', value: '2 adults and 2 children' }] } }; }
    s.asked.push(edit);
    return finish(s);
  }
  const field = s.field;
  s.asked.push(field || 'start');
  if (s.pastAsk && (field === 'past' || /^(yes|yep|yeah|ok|okay|sure|correct|right)\b/i.test(a))) {
    if (/^(yes|yep|yeah|ok|okay|sure|correct|right)\b/i.test(a)) {
      // Keep everything else the customer wrote (days, budget, travelers); only the year changes
      // (beta test 2026-12-07, T42).
      const yearRe = new RegExp(`\\b${s.pastAsk.year}\\b`, 'g');
      if (s.pastAsk.year && yearRe.test(s.original)) { s.original = s.original.replace(yearRe, String(s.pastAsk.fixedYear)); s.keep = !s.nothing && !s.unknown; }
      s.month = s.pastAsk.month; s.year = s.pastAsk.fixedYear; s.flexible = false; s.pastAsk = null; s.field = ''; return finish(s);
    }
    s.pastAsk = null;
    s.month = null;
    s.year = null;
    s.field = '';
    if (!monthFromWords(a, now)) return finish(s);
  }
  if (field === 'from') {
    const found = findAirport(a) || (await parse(`from ${a}`, now))?.profile?.origin;
    if (found && found.airport) s.origin = { airport: found.airport, city: cleanText(found.city || '', 40) };
    s.field = '';
    return finish(s);
  }
  if (field === 'unknown') {
    const use = a.match(/^use\s+(.+)/i);
    if (use) { await absorb(s, use[1], { now, parse }); s.field = ''; return finish(s); }
    if (/^declined/i.test(a)) { s.declined = true; s.field = ''; return finish(s); }
    if (/^(links?|search)/i.test(a)) s.links = true;
    else if (/^(closest|show|yes|suggest)/i.test(a)) { s.unknownDone = true; s.discovery = true; } else if (/^(note|later)/i.test(a)) s.noted = true;
    s.field = '';
    return finish(s);
  }
  if (field === 'who') {
    const adultsOnly = a.match(/\b(\d+|one|two|three|four|five|six)\b/i);
    await absorb(s, a, { now, parse });
    if (!s.adultsSaid && adultsOnly) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
      s.adults = clamp(words[adultsOnly[1].toLowerCase()] || parseInt(adultsOnly[1], 10) || 2, 1, 12);
      s.adultsSaid = true;
    }
    s.field = '';
    return finish(s);
  }
  // The "where" questions
  if (field === 'where') {
    if (a === 'place' || /\b(have|got) a (place|destination)|place in mind/i.test(a)) { s.askName = true; return finish(s); }
    if (SKIP_RE.test(a) || /^suggest/i.test(a)) { s.discovery = true; s.field = ''; return finish(s); }
    const kinds = { beach: ['beach'], mountains: ['mountains'], city: ['city sightseeing'] };
    if (kinds[a.toLowerCase()]) {
      s.activities = [...new Set([...s.activities, ...kinds[a.toLowerCase()]])];
      if (a.toLowerCase() === 'beach') s.weather = s.weather || 'warm';
      s.discovery = true;
      s.field = '';
      return finish(s);
    }
  }
  const before = JSON.stringify([s.dest, s.discovery, s.weather, s.types, s.activities]);
  await absorb(s, a, { now, parse });
  const changed = before !== JSON.stringify([s.dest, s.discovery, s.weather, s.types, s.activities]);
  if (field === 'where' && !changed && !s.dest.length) {
    const guess = unknownFrom(a);
    if (guess) { s.unknown = guess; s.unknownDone = false; } else if (SKIP_RE.test(a)) s.discovery = true;
  }
  if (field === 'when' && !s.month && SKIP_RE.test(a)) s.flexible = true;
  s.field = '';
  return finish(s);
}

/** Turns the finished state into one clear request for the existing planner. */
function composeRequest(state, now = new Date()) {
  const s = { ...state };
  // Flexible dates: plan an example month (next month) and say so, so the plan never stalls on a missing date.
  if (!s.month) { const m = monthFromWords('next month', now); if (m) { s.month = m.month; s.year = m.year; } }
  // The customer's own detailed words are kept as they are; only the missing month is added.
  if (s.keep && s.original) {
    const extra = [];
    if (!s.dest.length && s.weather && !/warm|cold|cool/i.test(s.original)) extra.push(`We want somewhere ${s.weather}.`);
    for (const act of s.activities) if (!new RegExp(act.split(' ')[0], 'i').test(s.original)) extra.push(act === 'beach' ? 'We would like a beach vacation.' : act === 'mountains' ? 'We would like a mountain getaway.' : act === 'city sightseeing' ? 'We want a city break.' : '');
    const end = /[.!?]$/.test(s.original.trim()) ? '' : '.';
    const leave = s.origin ? `Leaving from ${s.origin.airport}.` : '';
    return [`${s.original.trim()}${end}`, leave, monthFromWords(s.original, now) ? '' : `In ${s.month} ${s.year}.`, ...extra].filter(Boolean).join(' ');
  }
  const who = s.adults === 2 && !s.children ? 'Two of us' : `${s.adults} adult${s.adults === 1 ? '' : 's'}${s.children ? ` and ${s.children} child${s.children === 1 ? '' : 'ren'}` : ''}`;
  const dest = s.dest.map(label);
  const parts = [`${who}${dest.length ? ` want to go to ${dest.join(' or ')}` : ' want a trip'}${s.month ? ` in ${s.month} ${s.year}` : ' with flexible dates'}.`];
  if (!dest.length && s.weather) parts.push(`We want somewhere ${s.weather}.`);
  for (const act of s.activities) if (act === 'beach') parts.push('We would like a beach vacation.'); else if (act === 'mountains') parts.push('We would like a mountain getaway.'); else if (act === 'city sightseeing') parts.push('We want a city break.'); else if (act === 'camping') parts.push('We want to go camping.'); else if (act === 'cabin stay') parts.push('We want to stay in a cabin.'); else if (act === 'RV trip') parts.push('We want an RV trip.');
  if (s.mode === 'fly') parts.push('We prefer to fly.'); else if (s.mode === 'drive') parts.push('We prefer to drive.'); else if (s.mode === 'cruise') parts.push('We are interested in a cruise.');
  if (s.types.includes('beach_hotel') && s.excl.includes('cruise')) parts.push('We prefer hotels.');
  if (s.origin) parts.push(`Leaving from ${s.origin.airport}.`);
  if (s.cheap && !s.budget) parts.push('We want an affordable trip.');
  if (s.nights) parts.push(`We want ${s.nights} nights.`);
  if (s.budget) parts.push(`Our maximum total budget is $${s.budget.toLocaleString('en-US')}.`);
  for (const e of s.excl) parts.push(`No ${label(e).replace(/^the /, '')}.`);
  return parts.join(' ');
}

/** The "what I understood" chips: { key, label, assumed } (each can be tapped to change). */
function summary(state) {
  const s = state;
  const out = [];
  out.push({ key: 'where', label: s.dest.length ? s.dest.map(label).join(' or ') : s.discovery ? 'Ideas wanted' : (s.unknown ? s.unknown : s.activities.concat(s.weather ? [s.weather] : []).map((x) => x.replace(/_/g, ' ')).join(', ') || 'Where: not set'), assumed: false });
  out.push({ key: 'when', label: s.month ? `${s.month} ${s.year}` : s.flexible ? 'Flexible dates' : 'When: not set', assumed: false });
  out.push({ key: 'who', label: `${s.adults} adult${s.adults === 1 ? '' : 's'}${s.children ? ` + ${s.children} child${s.children === 1 ? '' : 'ren'}` : ''}${s.adultsSaid ? '' : ' (assumed)'}`, assumed: !s.adultsSaid });
  if (s.origin) out.push({ key: 'from', label: `From ${s.origin.city || s.origin.airport}`, assumed: false });
  if (s.cheap && !s.budget) out.push({ key: 'cheap', label: 'Affordable', assumed: false });
  if (s.budget) out.push({ key: 'budget', label: `Budget $${s.budget.toLocaleString('en-US')}`, assumed: false });
  if (s.mode) out.push({ key: 'mode', label: s.mode === 'fly' ? 'Flying' : s.mode === 'drive' ? 'Driving' : 'Cruise', assumed: false });
  for (const e of s.excl) out.push({ key: 'excl', label: `Not ${label(e)}`, assumed: false });
  return out;
}

module.exports = { emptyState, sanitize, startState, nextStep, turn, composeRequest, summary, monthFromWords, label, MONTHS };
