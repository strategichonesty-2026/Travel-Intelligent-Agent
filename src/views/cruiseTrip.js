/**
 * Cruise request on the Cruise page (owner request 2026-12-07, comparison with ChatGPT, Claude,
 * Gemini and Perplexity for "Two adults from Minneapolis, Caribbean cruise in March 2027, 7 nights,
 * total budget $4,000").
 *
 * LASTING LOGIC ONLY. Nothing here names a year or a ship. Sailings and fares live in
 * src/data/cruiseSailings.js (the one file to refresh). This file:
 *   - shows only sailings that match the month (and year) and the number of nights asked, and
 *     hides sailings whose date has passed;
 *   - shows a fare only while it is fresh (FARE_MAX_AGE_DAYS); an older fare becomes "Fare may have
 *     changed: check the live price" with the official link, and is left out of the total;
 *   - works out Easter (Gregorian computus), spring break season, Monday holidays, Thanksgiving and
 *     Christmas for any year, and warns when a sailing touches them;
 *   - works out "fly in the day before" and the usual final-payment date from the sailing date;
 *   - builds the budget table (Advertised / Estimate / Missing, tap help, live-price links);
 *   - asks one question at a time: cabin type, then departure port.
 * It never changes the frozen engine's prices, ranking or budget figures.
 */

const data = require('../data/cruiseSailings');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CABINS = { inside: 'Inside', oceanview: 'Ocean view', balcony: 'Balcony' };
const DAY = 86400000;

/* ---------------- calendar rules (any year) ---------------- */

const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const isoDay = (d) => d.toISOString().slice(0, 10);
const parseDay = (s) => new Date(`${s}T00:00:00Z`);
const startOfDay = (d) => utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const fmt = (d, withYear = false) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const fmtShort = (d, withYear = true) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** Easter Sunday (Western churches), anonymous Gregorian algorithm. */
function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month - 1, day);
}

/** The n-th given weekday (0 = Sunday) of a month; n = -1 is the last one. */
function nthWeekday(year, monthIdx, weekday, n) {
  if (n < 0) {
    const last = utc(year, monthIdx + 1, 0);
    return addDays(last, -((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = utc(year, monthIdx, 1);
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + 7 * (n - 1));
}

/**
 * Busy travel periods for a year, each { name, start, end, kind, text }. Monday holidays are the
 * Saturday-to-Monday weekend. Spring break season: most US school and college breaks fall from the
 * second Saturday of March to the Sunday after Easter (whichever is later, at least 3 weeks).
 */
function busyPeriods(year) {
  const mondayWeekend = (name, monthIdx, n) => {
    const mon = nthWeekday(year, monthIdx, 1, n);
    return { name, start: addDays(mon, -2), end: mon, kind: 'holiday' };
  };
  const easter = easterSunday(year);
  const sbStart = nthWeekday(year, 2, 6, 2);
  const sbEnd = new Date(Math.max(addDays(sbStart, 22).getTime(), addDays(easter, 7).getTime()));
  const thanksgiving = nthWeekday(year, 10, 4, 4);
  return [
    { name: 'New Year holidays', start: utc(year, 0, 1), end: utc(year, 0, 3), kind: 'holiday' },
    mondayWeekend('Martin Luther King Jr. Day weekend', 0, 3),
    mondayWeekend("Presidents' Day weekend", 1, 3),
    { name: 'spring break season', start: sbStart, end: sbEnd, kind: 'spring-break' },
    { name: 'Easter week', start: addDays(easter, -7), end: addDays(easter, 1), kind: 'easter', easter },
    mondayWeekend('Memorial Day weekend', 4, -1),
    { name: 'Fourth of July', start: utc(year, 6, 3), end: utc(year, 6, 5), kind: 'holiday' },
    mondayWeekend('Labor Day weekend', 8, 1),
    { name: 'Thanksgiving week', start: addDays(thanksgiving, -3), end: addDays(thanksgiving, 3), kind: 'holiday' },
    { name: 'Christmas and New Year holidays', start: utc(year, 11, 20), end: utc(year, 11, 31), kind: 'holiday' },
  ];
}

/** Busy periods a trip from `start` to `end` touches (the morning you arrive home does not count). */
function busyFor(start, end) {
  const years = [...new Set([start.getUTCFullYear(), end.getUTCFullYear()])];
  return years.flatMap(busyPeriods).filter((p) => p.start < end && p.end >= start);
}

function busyText(p) {
  if (p.kind === 'easter') return `Easter week (Easter Sunday is ${fmtShort(p.easter)}): one of the busiest cruise weeks, with more families on board and higher fares.`;
  if (p.kind === 'spring-break') return `Spring break season (about ${fmtShort(p.start, false)} to ${fmtShort(p.end)}): ships are fuller with families and students and fares are often higher.`;
  return `${p.name[0].toUpperCase()}${p.name.slice(1)} (${fmtShort(p.start, false)} to ${fmtShort(p.end)}): busier and often pricier.`;
}

/* ---------------- what the customer asked ---------------- */

function travelers(profile) {
  return Math.max(1, (profile?.travelers?.adults || 2) + (profile?.travelers?.children || 0));
}

function budgetTotal(profile) {
  const b = profile?.budget;
  if (b?.amount == null) return null;
  return b.scope === 'per_person' ? b.amount * travelers(profile) : b.amount;
}

/** Region named in the request. Only the Caribbean (incl. Bahamas, Mexico) is in the data file. */
function regionOf(request) {
  const t = String(request || '').toLowerCase();
  const other = t.match(/\b(alaska|hawaii|mediterranean|europe|greek isles|norway|norwegian fjords|baltic|asia|japan|australia|new zealand|south america|panama canal|canada|new england|transatlantic|river)\b/);
  if (other) return { id: other[1], label: other[1].replace(/\b[a-z]/g, (c) => c.toUpperCase()), inData: false };
  return { id: 'caribbean', label: 'Caribbean', inData: true };
}

function portFrom(request, query) {
  if (query === 'any') return 'any';
  if (data.PORTS[query]) return query;
  const t = String(request || '').toLowerCase();
  if (/\bgalveston\b|\bhouston\b/.test(t)) return 'galveston';
  if (/\bmiami\b/.test(t)) return 'miami';
  if (/\bcanaveral\b|\borlando\b/.test(t)) return 'port-canaveral';
  return null;
}

function cabinFrom(request, query) {
  if (CABINS[query]) return query;
  const t = String(request || '').toLowerCase();
  if (/\bbalcon(y|ies)\b|\bverandah?\b/.test(t)) return 'balcony';
  if (/\bocean[- ]?view\b|\bwindow\b|\boutside cabin\b/.test(t)) return 'oceanview';
  if (/\binside\b|\binterior\b/.test(t)) return 'inside';
  return null;
}

/** What to match: month/year, nights (exact or range), region, port. */
function wantedFrom(run, { port: portQuery = '', cabin: cabinQuery = '' } = {}) {
  const u = run.understanding || {};
  const p = u.profile || {};
  const d = p.dates || {};
  const monthIdx = MONTHS.indexOf(d.month);
  return {
    monthIdx,
    year: monthIdx >= 0 ? d.year || null : null,
    month: monthIdx >= 0 ? MONTHS[monthIdx] : null,
    nights: d.nights || null,
    nightsRange: d.nightsRange || null,
    region: regionOf(u.request),
    port: portFrom(u.request, portQuery),
    cabin: cabinFrom(u.request, cabinQuery),
  };
}

/* ---------------- matching and freshness ---------------- */

function ageDays(checked, today) {
  return Math.floor((startOfDay(today) - parseDay(checked)) / DAY);
}

/** Is the stored fare still recent enough to show as a price? */
function fareFresh(s, today) {
  return ageDays(s.checked, today) <= data.FARE_MAX_AGE_DAYS;
}

function nightsMatch(s, w) {
  if (w.nights) return s.nights === w.nights;
  if (w.nightsRange) return s.nights >= (w.nightsRange.min || 0) && s.nights <= (w.nightsRange.max || 99);
  return true;
}

/**
 * Sailings for the request. Past sailings are always hidden. Without a month, the next 12 months.
 * Returns { matches, sameMonthOtherLength, upcoming } so the page can explain an empty result.
 */
function matchSailings(w, today, sailings = data.SAILINGS) {
  const t0 = startOfDay(today);
  const upcoming = sailings.filter((s) => parseDay(s.depart) > t0);
  const inRegion = upcoming.filter((s) => w.region.inData && s.region === w.region.id);
  const inWindow = inRegion.filter((s) => {
    const dep = parseDay(s.depart);
    if (w.monthIdx >= 0) return dep.getUTCMonth() === w.monthIdx && (!w.year || dep.getUTCFullYear() === w.year);
    return dep <= addDays(t0, 366);
  });
  const matches = inWindow.filter((s) => nightsMatch(s, w));
  return { matches, sameMonthOtherLength: inWindow.length - matches.length, upcoming: upcoming.length };
}

/* ---------------- budget ---------------- */

function money(n) {
  return n == null || !Number.isFinite(n) ? '—' : `$${Math.round(n).toLocaleString('en-US')}`;
}

function flightsUrl(from, airport, s) {
  const out = addDays(parseDay(s.depart), -1);
  const back = addDays(parseDay(s.depart), s.nights);
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights${from ? ` from ${from}` : ''} to ${airport} on ${isoDay(out)} returning ${isoDay(back)}`)}`;
}
function hotelUrl(port) {
  return `https://www.google.com/travel/hotels/${encodeURIComponent(`${data.PORTS[port].short} cruise port`)}`;
}
function transferUrl(port) {
  return `https://www.google.com/search?q=${encodeURIComponent(`${data.PORTS[port].flyTo.replace(/ \(.*\)/, '')} airport to ${data.PORTS[port].short} cruise port shuttle price`)}`;
}

/** Budget rows for one sailing. Nothing is "Verified": no price here is live. */
function sailingBudget(s, run, { cabin = 'inside', today = new Date() } = {}) {
  const p = run.understanding?.profile || {};
  const people = travelers(p);
  const port = data.PORTS[s.port];
  const from = p.origin?.airport || null;
  const fresh = fareFresh(s, today);
  const fare = s.fares[cabin];
  const rows = [];
  const officialLink = { url: s.official || s.source.url, text: `Check the live fare on the ${s.line} site` };

  rows.push(fresh && Number.isFinite(fare)
    ? { id: 'fare', label: `Cruise fare, ${CABINS[cabin].toLowerCase()} cabin (${money(fare)} x ${people})`, state: 'advertised', low: fare * people, high: fare * people, help: { text: `Lowest advertised fare per person, sharing a cabin, as listed on ${fmtShort(parseDay(s.checked))}. Not a live price: fares change often, so check before you book.`, link: officialLink, source: s.source } }
    : { id: 'fare', label: `Cruise fare, ${CABINS[cabin].toLowerCase()} cabin`, state: 'missing', stale: true, low: null, high: null, help: { text: Number.isFinite(fare) ? `Fare may have changed: the ${money(fare)} per person we saw was checked on ${fmtShort(parseDay(s.checked))}, which is too old to show as a price. Check the live price.` : 'We have no fare for this cabin type. Check the live price.', link: officialLink, source: s.source } });

  rows.push({ id: 'taxes', label: 'Taxes and port fees', state: 'missing', low: null, high: null, help: { text: 'The fare listing does not include taxes and port fees. The cruise line shows them before you pay. Add them to the total.', link: officialLink } });

  const fl = from ? data.FLIGHT_ESTIMATES[`${from}-${port.airports[0]}`] : null;
  rows.push(fl
    ? { id: 'flights', label: `Flights ${from} to ${port.flyTo} (${people})`, state: 'estimate', low: fl.low * people, high: Math.max(fl.high, fl.peakMedian) * people, help: { text: `Typical round trip ${money(fl.low)} to ${money(fl.high)} per person on this route${fl.peakMonth ? `; ${fl.peakMonth} is one of the priciest months (middle price about ${money(fl.peakMedian)})` : ''}. Not a price for your dates. Fly in the day before the ship leaves.`, link: { url: flightsUrl(from, port.airports[0], s), text: 'Check flights on Google Flights' }, source: { name: 'Kayak route page', url: fl.source } } }
    : { id: 'flights', label: `Flights to ${port.flyTo}`, state: 'missing', low: null, high: null, help: { text: 'We don\'t have a flight figure for your home airport yet. Check the live price, then add it to the total. Fly in the day before the ship leaves.', link: { url: flightsUrl(from, port.airports[0], s), text: 'Check flights on Google Flights' } } });

  const pairs = Math.ceil(people / 2);
  rows.push(port.transferPerRide != null
    ? { id: 'transfer', label: 'Airport to port and back', state: 'estimate', low: port.transferPerRide * 2 * pairs, high: port.transferPerRide * 2 * pairs, help: { text: `${port.transferNote} Two rides. Our planning figure, not a quote.`, link: { url: transferUrl(s.port), text: 'Check shuttle prices' }, source: port.transferSource ? { name: 'Shuttle report', url: port.transferSource } : null } }
    : { id: 'transfer', label: 'Airport to port and back', state: 'missing', low: null, high: null, help: { text: port.transferNote, link: { url: transferUrl(s.port), text: 'Check shuttle prices' } } });

  rows.push({ id: 'hotel', label: `Hotel the night before (${pairs} room${pairs === 1 ? '' : 's'})`, state: 'estimate', low: data.EXTRAS.preCruiseHotelPerRoom * pairs, high: data.EXTRAS.preCruiseHotelPerRoom * pairs, help: { text: `Our planning figure for one night near ${port.short} so a late flight cannot make you miss the ship. Not a live price.`, link: { url: hotelUrl(s.port), text: 'Check hotel prices on Google Hotels' } } });

  const g = data.GRATUITY[s.line];
  rows.push(g
    ? { id: 'gratuities', label: `Daily gratuities ($${g.perPersonPerDay % 1 ? g.perPersonPerDay.toFixed(2) : g.perPersonPerDay} x ${s.nights} nights x ${people})`, state: 'estimate', low: g.perPersonPerDay * s.nights * people, high: g.perPersonPerDay * s.nights * people, help: { text: `${g.note} Published rate; it can change before you sail.`, link: null, source: { name: 'Gratuity source', url: g.source } } }
    : { id: 'gratuities', label: 'Daily gratuities', state: 'missing', low: null, high: null, help: { text: 'Most lines add a daily charge per person. Check the line\'s rate.', link: officialLink } });

  const extras = (data.EXTRAS.excursionPerPerson + data.EXTRAS.drinksPerPersonPerDay * s.nights) * people;
  rows.push({ id: 'extras', label: 'Excursions and drinks (light)', state: 'estimate', low: extras, high: extras, help: { text: `Our planning figure: one shore excursion each (${money(data.EXTRAS.excursionPerPerson)}) and a few paid drinks a day (${money(data.EXTRAS.drinksPerPersonPerDay)} per person). A drink package costs much more; see the tips below.`, link: null } });

  const known = rows.filter((r) => r.low != null);
  const low = known.reduce((sum, r) => sum + r.low, 0);
  const high = known.reduce((sum, r) => sum + r.high, 0);
  const missing = rows.filter((r) => r.low == null).map((r) => r.id);
  const budget = budgetTotal(p);
  let fits = null;
  if (budget != null) {
    const left = budget - high;
    const what = missing.includes('fare') ? 'the cruise fare, taxes and port fees together stay' : missing.length === 1 && missing[0] === 'taxes' ? 'taxes and port fees stay' : `the costs we could not price (${missing.map((m) => rows.find((r) => r.id === m).label.toLowerCase()).join(', ')}) stay`;
    fits = left > 0
      ? { ok: true, text: `Fits your ${money(budget)} budget if ${what} under ${money(left)} (using the higher estimates).` }
      : { ok: false, text: `At the higher estimates this is ${money(-left)} over your ${money(budget)} budget before ${missing.includes('fare') ? 'the fare and taxes' : 'taxes and port fees'}. A cheaper port, an inside cabin or lower flight prices help.` };
  }
  return { rows, total: { low, high, missing, state: missing.length ? 'missing' : 'estimate' }, fits, budget, fresh };
}

/* ---------------- HTML ---------------- */

function budgetTableHtml(s, b, esc) {
  const id = s.id.replace(/[^a-z0-9-]/g, '');
  const LABEL = { advertised: 'Listed price', estimate: 'Our estimate', missing: 'No price yet' };
  const link = (l, cls = '') => (l && /^https:\/\//.test(l.url) ? `<a class="bt-link${cls}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)} ↗</a>` : '');
  const tag = (st, label, helpId) => `<button type="button" class="bt-tag bt-${esc(st)} bt-info" aria-expanded="false" aria-controls="${esc(helpId)}" title="What does this mean?">${esc(label)} <span class="bt-i" aria-hidden="true">?</span></button>`;
  const help = (helpId, h) => `<tr class="bt-help-row" id="${esc(helpId)}" hidden><td colspan="3"><p class="small">${esc(h.text)}${h.link ? ` ${link(h.link)}` : ''}${h.source && /^https:\/\//.test(h.source.url) ? ` <a class="small" href="${esc(h.source.url)}" target="_blank" rel="noopener">Source: ${esc(h.source.name)} ↗</a>` : ''}</p></td></tr>`;
  const rows = b.rows.map((r) => {
    const helpId = `bth-cr-${id}-${r.id}`;
    let amount;
    const quick = r.help.link ? `<br>${link({ url: r.help.link.url, text: 'Check live price' }, ' bt-quick')}` : '';
    if (r.stale) amount = `<span class="cr-stale">Fare may have changed</span>${quick}`;
    else if (r.low == null) amount = `<span class="muted">Not priced yet</span>${quick}`;
    else amount = r.high !== r.low ? `${money(r.low)} to ${money(r.high)}` : money(r.low);
    return `<tr data-row="${esc(r.id)}" data-state="${esc(r.state)}"><th scope="row">${esc(r.label)}</th><td class="num">${amount}</td><td>${tag(r.state, LABEL[r.state], helpId)}</td></tr>${help(helpId, r.help)}`;
  }).join('');
  const t = b.total;
  const totalId = `bth-cr-${id}-total`;
  const missingLabel = t.missing.length === 1 && t.missing[0] === 'taxes' ? 'Taxes not included yet' : 'Not complete yet';
  return `<div class="budget-table" data-budget-table="cr-${esc(id)}"><table class="simple bt" aria-label="Budget for ${esc(s.ship)} on ${esc(s.depart)}"><thead><tr><th scope="col">Cost</th><th scope="col" class="num">Amount</th><th scope="col">Price</th></tr></thead><tbody>
  ${rows}
  <tr class="bt-total" data-row="total" data-state="${esc(t.state)}"><th scope="row">Total for everyone</th><td class="num"><strong>${t.high !== t.low ? `${money(t.low)} to ${money(t.high)}` : money(t.low)}</strong><br><span class="small muted">plus ${esc(t.missing.map((m) => b.rows.find((r) => r.id === m).label.toLowerCase().replace(/ \(.*\)$/, '').replace(/^cruise fare.*/, 'the cruise fare')).join(', '))}</span></td><td>${tag(t.state, missingLabel, totalId)}</td></tr>${help(totalId, { text: 'This total adds up only the costs we can estimate. Your real total will be higher. Use the price links above, then add what you find.', link: null })}
  </tbody></table>
  ${b.fits ? `<p class="small co-fits${b.fits.ok ? '' : ' neg'}"><strong>${esc(b.fits.text)}</strong></p>` : ''}
  </div>`;
}

function hrefWith(request, params) {
  const q = new URLSearchParams({ tab: 'cruise', q: request });
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return `/?${q.toString()}#cr-trip`;
}

/** One question at a time: cabin type first, then the port. */
function questionHtml(request, w, ports, esc) {
  const done = [];
  if (w.cabin) done.push(`<p><b>Cabin:</b> ${esc(CABINS[w.cabin])}. <a href="${esc(hrefWith(request, { port: w.port || '' }))}">Change</a></p>`);
  if (w.cabin && w.port) done.push(`<p><b>Port:</b> ${esc(w.port === 'any' ? 'Any port' : data.PORTS[w.port].short)}. <a href="${esc(hrefWith(request, { cabin: w.cabin }))}">Change</a></p>`);
  const doneHtml = done.length ? `<div class="co-q co-q-done">${done.join('')}</div>` : '';
  if (!w.cabin) {
    const btn = (c, sub) => `<a class="co-q-btn" href="${esc(hrefWith(request, { cabin: c, port: w.port || '' }))}">${esc(CABINS[c])}<span class="cr-q-sub">${esc(sub)}</span></a>`;
    return `<div class="co-q" role="group" aria-labelledby="cr-q-h"><p class="co-q-bubble" id="cr-q-h"><b>One question:</b> Which kind of cabin would you like?</p>
      <div class="co-q-btns">${btn('inside', 'lowest price, no window')}${btn('oceanview', 'a window')}${btn('balcony', 'your own outdoor space')}</div>
      <p class="small muted">Prices below use inside cabins until you choose.</p></div>`;
  }
  if (!w.port && ports.length > 1) {
    const btn = (p) => `<a class="co-q-btn" href="${esc(hrefWith(request, { cabin: w.cabin, port: p }))}">${esc(p === 'any' ? 'Any port' : data.PORTS[p].short)}</a>`;
    return `${doneHtml}<div class="co-q" role="group" aria-labelledby="cr-q-h2"><p class="co-q-bubble" id="cr-q-h2"><b>Next question:</b> Which port would you like to leave from?</p>
      <div class="co-q-btns">${ports.map(btn).join('')}${btn('any')}</div>
      <p class="small muted">${esc(ports.map((p) => `${data.PORTS[p].short}: ${data.PORTS[p].note}`).join(' '))}</p></div>`;
  }
  return doneHtml;
}

/** One short busy-week line for a sailing card; the full explanation is in the tips once. */
function busyShort(periods) {
  const names = periods.map((p) => (p.kind === 'spring-break' ? 'spring break' : p.name));
  return `Busy ${names.length > 1 ? 'weeks' : 'week'}: ${names.join(' and ')}. Ships are fuller and fares are often higher.`;
}

/** The plain line above the sailings. */
function introText(matched, shown, top, w, esc) {
  const from = shown !== matched ? ` ${shown} leave from ${esc(data.PORTS[w.port].short)}.` : '';
  const first = shown > top ? ` Here are the ${top} with the lowest cost.` : '';
  return `I found ${matched} cruise${matched === 1 ? '' : 's'} that match${matched === 1 ? 'es' : ''} your month and ${w.nights ? `${w.nights} nights` : 'trip length'}.${from}${first} Prices are from cruise listings and may change, so check before you book.`;
}

function sailingCard(s, i, run, w, today, esc) {
  const cabin = w.cabin || 'inside';
  const b = sailingBudget(s, run, { cabin, today });
  const dep = parseDay(s.depart);
  const back = addDays(dep, s.nights);
  const port = data.PORTS[s.port];
  const busy = busyFor(dep, back);
  const flyIn = addDays(dep, -1);
  const finalPay = addDays(dep, -90);
  const label = b.fresh
    ? `<span class="lbl lbl-advertised" title="The price the company shows. It may have changed. Taxes and fees may be extra.">Listed price · checked ${esc(fmtShort(parseDay(s.checked)))}</span>`
    : `<span class="lbl cr-lbl-stale" title="The fare we saw is too old to show as a price">Fare may have changed · checked ${esc(fmtShort(parseDay(s.checked)))}</span>`;
  const fare = s.fares[cabin];
  return `<article class="card cr-sailing" data-sailing="${esc(s.id)}" data-fresh="${b.fresh ? 'yes' : 'no'}">
    <div class="card-head"><h3>${i + 1}. ${esc(s.ship)}</h3>${label}</div>
    <p class="cr-when"><b>${esc(fmt(dep))} to ${esc(fmt(back, true))}</b> · ${s.nights} nights from ${esc(port.short)} · ${esc(s.line)}</p>
    <p class="small"><b>${esc(s.route)}:</b> ${esc(s.stops.join(' · '))} · ${s.seaDays} days at sea</p>
    <p class="small">${b.fresh && Number.isFinite(fare) ? `<b>${esc(CABINS[cabin])} cabin from ${money(fare)} per person</b> (advertised, before taxes and port fees).` : `<b class="cr-stale">Fare may have changed: check the live price.</b>`} <a href="${esc(s.official || s.source.url)}" target="_blank" rel="noopener">${esc(s.line)} (official) ↗</a> · <a href="${esc(s.source.url)}" target="_blank" rel="noopener">Fare source ↗</a></p>
    ${busy.length ? `<p class="small co-warn">${esc(busyShort(busy))}</p>` : ''}
    <details class="cr-budget"${i === 0 ? ' open' : ''}><summary>Budget for this cruise</summary>${budgetTableHtml(s, b, esc)}</details>
    <details class="cr-plan"><summary>Key dates for this sailing</summary><ul class="co-things">
      <li><b>Fly in ${esc(fmt(flyIn, true))}</b>, the day before the ship leaves, and stay near ${esc(port.short)}.</li>
      <li><b>Final payment</b> is usually due 75 to 90 days before sailing, so around ${esc(fmtShort(finalPay))}. Check your booking for the exact date.</li>
      <li><b>Back on ${esc(fmt(back, true))}</b>: ships arrive early in the morning; book a flight after about noon.</li>
    </ul></details>
  </article>`;
}

function tipsHtml(w, people, nights, esc) {
  const n = nights || 7;
  const pk = data.EXTRAS.drinkPackagePerDay;
  const monthBusy = w.monthIdx >= 0 && w.year ? busyFor(utc(w.year, w.monthIdx, 1), utc(w.year, w.monthIdx + 1, 0)) : [];
  const items = [
    `<b>Drink packages are the biggest budget trap.</b> They cost about ${money(pk.low)} to ${money(pk.high)} per person a day, so about ${money(pk.low * n)} to ${money(pk.high * n)} each for ${n} nights. Most lines make both adults in a cabin buy one. Water, tea, basic coffee and the main restaurants are included. <a href="${esc(pk.source)}" target="_blank" rel="noopener">Package prices ↗</a>`,
    `<b>Wi-Fi is extra:</b> plan about ${money(data.EXTRAS.wifiPerPersonPerDay)} per person per day (about ${money(data.EXTRAS.wifiPerPersonPerDay * n * people)} for ${people} for ${n} nights) if you both want to be online. Not in the total above.`,
    '<b>Tips are added to your onboard bill every day</b> unless you prepay them. They are in the table above.',
    '<b>Fly in the day before.</b> If a flight is late on sailing day, the ship will not wait. One hotel night is cheaper than a missed cruise.',
    '<b>Bring a passport.</b> You may not need one on a cruise that starts and ends at the same US port, but you will if you ever have to fly home from another country. <a href="https://www.cbp.gov/travel/us-citizens/western-hemisphere-travel-initiative" target="_blank" rel="noopener">US rules ↗</a>',
    '<b>Travel insurance</b> covers missed departures and medical care at sea, which your health plan may not.',
  ];
  return `<div class="cr-tips"><h3 class="req-h3">Traps and timing tips</h3>
    ${monthBusy.length ? `<div class="co-dates">${monthBusy.map((p) => `<p class="co-warn"><b>Busy dates in ${esc(w.month)}:</b> ${esc(busyText(p))}</p>`).join('')}</div>` : ''}
    <ul class="co-things cr-tip-list">${items.map((t) => `<li>${t}</li>`).join('')}</ul></div>`;
}

function searchLinksHtml(w, esc) {
  const g = `https://www.google.com/search?q=${encodeURIComponent(`${w.nights ? `${w.nights} night ` : ''}${w.region.label} cruise ${w.month ? `${w.month} ${w.year || ''}` : ''}`.trim())}`;
  const lines = Object.entries(data.LINES).map(([name, l]) => `<a class="ui-link-out" href="${esc(l.search)}" target="_blank" rel="noopener">${esc(name)} (official)</a>`).join('');
  return `<div class="ui-links req-links cr-search">${lines}<a class="ui-link-out" href="${esc(g)}" target="_blank" rel="noopener">Search all cruise lines</a></div>`;
}

/** The matching sailings in the order the page shows them: cheapest known total first. */
function rankSailings(run, w, matches, today) {
  const shown = w.port && w.port !== 'any' ? matches.filter((s) => s.port === w.port) : matches;
  const cabinKey = w.cabin || 'inside';
  // Cheapest known total first; sailings whose fare may have changed go after the others.
  const ranked = shown.map((s) => ({ s, b: sailingBudget(s, run, { cabin: cabinKey, today }) }))
    .sort((a, b) => Number(b.b.fresh) - Number(a.b.fresh) || a.b.total.low - b.b.total.low || a.s.depart.localeCompare(b.s.depart))
    .map((x) => x.s);
  return { shown, ranked };
}

/**
 * "My pick" for the cruise page (owner review 2026-12-08): the first sailing the page shows, with
 * why, cost and the next step in three short lines. Null when no sailing matches.
 */
function cruisePick(run, { cabin = '', port = '', today = new Date() } = {}) {
  const { whoText } = require('./myPick');
  const p = run.understanding?.profile || {};
  const w = wantedFrom(run, { cabin, port });
  const { matches } = matchSailings(w, today);
  if (!matches.length) return null;
  const { ranked } = rankSailings(run, w, matches, today);
  const s = ranked[0];
  if (!s) return null;
  const b = sailingBudget(s, run, { cabin: w.cabin || 'inside', today });
  const dep = parseDay(s.depart);
  const where = data.PORTS[s.port].short;
  const stops = s.stops.filter((x) => !/private/i.test(x)).map((x) => String(x).split(/[,(]/)[0].trim()).slice(0, 2);
  const n = ranked.length;
  const why = `${n > 1 ? `The lowest cost of the ${n} cruises that match.` : 'The one cruise that matches your month and nights.'}${stops.length ? ` It stops in ${stops.join(' and ')}.` : ''}`;
  const who = whoText(travelers(p));
  let cost;
  if (!b.fresh) cost = 'Our saved fare is too old to show. Check the live price.';
  else {
    const range = Math.round(b.total.low) === Math.round(b.total.high) ? `About ${money(b.total.low)}` : `About ${money(b.total.low)} to ${money(b.total.high)}`;
    const left = b.budget != null ? b.budget - b.total.high : null;
    cost = `${range} for ${who}, plus taxes and port fees.${left == null ? '' : left > 0 ? ` That leaves about ${money(left)} of your budget for them.` : ` That is already over your ${money(b.budget)} budget.`}`;
  }
  const next = w.cabin
    ? `Check the live fare on the ${s.line} site, then book there. Fly in the day before.`
    : `Choose a cabin type below. Then check the live fare on the ${s.line} site.`;
  return { id: s.id, name: `${s.ship}, ${fmtShort(dep, false)} from ${where}`, why, cost, next };
}

/** Is this a cruise request on the Cruise page? */
function isCruiseRequest(run) {
  return run?.results?.[0]?.categoryId === 'cruise';
}

/** The whole cruise section that replaces the old "What I found in Cruise" list. */
function cruiseTripHtml(run, { cabin = '', port = '', today = new Date() } = {}, esc) {
  const u = run.understanding;
  const p = u.profile || {};
  const w = wantedFrom(run, { cabin, port });
  const people = travelers(p);
  const { matches, sameMonthOtherLength } = matchSailings(w, today);
  const what = `${w.nights ? `${w.nights}-night ` : ''}${w.region.label} cruises${w.month ? ` in ${w.month}${w.year ? ` ${w.year}` : ''}` : ''}`;
  if (!matches.length) {
    const why = !w.region.inData
      ? `We have not checked any ${w.region.label} departure dates yet.`
      : sameMonthOtherLength
        ? `We have checked departure dates that month, but none are ${w.nights || 'that many'} nights, so they are not shown.`
        : 'Our checked list has no departure dates for these dates.';
    return `<section class="cr-trip" id="cr-trip" aria-labelledby="cr-h">
      <h3 class="req-h3" id="cr-h">${esc(what)}</h3>
      <p><b>I found no ${esc(what.replace(/ cruises/, ' sailings'))} in my checked list.</b> ${esc(why)} I won't show other months or other lengths instead. Search the cruise lines directly:</p>
      ${searchLinksHtml(w, esc)}
      ${tipsHtml(w, people, w.nights, esc)}
    </section>`;
  }
  const ports = [...new Set(matches.map((s) => s.port))];
  const { shown, ranked } = rankSailings(run, w, matches, today);
  // Owner review 2026-12-08 (plain-English report card, fix 3): the 3 lowest-cost sailings first;
  // the rest stay one tap away under "Show N more cruises".
  const top = ranked.slice(0, 3);
  const more = ranked.slice(3);
  return `<section class="cr-trip" id="cr-trip" aria-labelledby="cr-h">
    <h3 class="req-h3" id="cr-h">${esc(what)}</h3>
    <p>${introText(matches.length, shown.length, top.length, w, esc)}</p>
    ${questionHtml(u.request, w, ports, esc)}
    ${shown.length ? `<div class="grid cr-grid">${top.map((s, i) => sailingCard(s, i, run, w, today, esc)).join('')}</div>` : `<p>No matching sailing leaves from ${esc(data.PORTS[w.port].short)}. <a href="${esc(hrefWith(u.request, { cabin: w.cabin || '', port: 'any' }))}">Show all ports</a>.</p>`}
    ${more.length ? `<details class="simple-more cr-more"><summary>Show ${more.length} more cruise${more.length === 1 ? '' : 's'}</summary><div class="grid cr-grid">${more.map((s, i) => sailingCard(s, i + top.length, run, w, today, esc)).join('')}</div></details>` : ''}
    <p class="small">Not seeing the right one? ${searchLinksHtml(w, esc)}</p>
    ${tipsHtml(w, people, w.nights, esc)}
    <details class="simple-more"><summary>What do Listed price, Our estimate and No price yet mean?</summary><p class="small">Listed price: the price the company shows, as of the date shown. It may have changed. Our estimate: our best guess. The real price comes at booking. No price yet: we couldn't check this one. A fare older than ${data.FARE_MAX_AGE_DAYS} days is not shown as a price. Tap a label in a table to see why, and where to check the live price for free.</p></details>
  </section>`;
}

const CSS = `
  .cr-trip .cr-when { margin: 4px 0; }
  .cr-grid { margin-top: 10px; }
  .cr-sailing h3 { margin: 0; }
  .cr-sailing details { margin: 8px 0; }
  .cr-sailing summary { cursor: pointer; font-weight: 600; }
  .cr-stale { color: #9b1c1c; font-weight: 600; }
  .cr-lbl-stale { background: #fde6e6; color: #9b1c1c; }
  .bt-advertised { background: #e3eef7; color: #1d4f7a; }
  .cr-q-sub { display: block; font-size: 11px; font-weight: 400; }
  .cr-more { margin: 12px 0; }
  .cr-more > summary { display: inline-block; cursor: pointer; font-weight: 700; color: #1d4f7a; border: 2px solid #1d4f7a; border-radius: 999px; padding: 10px 18px; min-height: 44px; }
  .cr-more[open] > summary { margin-bottom: 10px; }
  .cr-tips { margin-top: 14px; }
  .cr-tips .co-dates p { font-size: 14px; }
  .cr-tip-list li { margin: 6px 0; }
  .cr-search { margin: 8px 0; flex-wrap: wrap; }
  .req-actions .submit-btn { background: #b05535; color: #fff; border: 0; border-radius: 999px; padding: 10px 18px; min-height: 44px; font-weight: 600; cursor: pointer; font-family: inherit; }
  .req-actions .submit-btn:hover, .req-actions .submit-btn:focus-visible { background: #8f4129; }
`;

module.exports = { cruisePick, rankSailings, easterSunday, nthWeekday, busyPeriods, busyFor, regionOf, wantedFrom, matchSailings, fareFresh, ageDays, sailingBudget, isCruiseRequest, cruiseTripHtml, CSS, CABINS };
