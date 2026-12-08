/**
 * Winter mountain trip in Colorado (owner request 2026-12-07, comparison with other AI assistants).
 *
 * View-only. Reads what the frozen engine understood (origin, travelers, month, nights, budget) and
 * its own food-and-spending line, and adds:
 *   - three real mountain towns (+ one pricier alternative) from src/data/coloradoMountainTowns.js,
 *   - a budget table per town in the same Verified / Estimate / Missing style as the Advisor report,
 *     with tap help and free live-price links, lift tickets kept separate and optional,
 *   - example midweek dates, a holiday-weekend warning, and one question: ski or scenery?
 *   - a day-by-day outline where no day repeats.
 * It never changes the engine's prices, ranking or budget figures.
 */

const { TOWNS, FLIGHT_ESTIMATES, WINTER_DRIVING, CHECKED } = require('../data/coloradoMountainTowns');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WINTER_MONTHS = new Set(['December', 'January', 'February', 'March']);
const STYLES = { ski: 'Skiing', scenery: 'Snowy scenery', both: 'Both' };

function money(n) {
  return n == null || !Number.isFinite(n) ? '—' : `$${Math.round(n).toLocaleString('en-US')}`;
}

/** Is this a winter mountain trip on the Colorado page? */
function isWinterMountain(run) {
  const result = run?.results?.[0];
  if (!result || result.categoryId !== 'colorado') return false;
  const p = run.understanding?.profile || {};
  const text = String(run.understanding?.request || '');
  if (WINTER_MONTHS.has(p.dates?.month)) return true;
  return /\b(ski|skiing|snowboard\w*|snow|winter)\b/i.test(text) && !/\b(summer|june|july|august)\b/i.test(text);
}

/** "ski", "scenery", "both" from the page link or the customer's own words; null = ask. */
function styleFrom(request, query) {
  if (STYLES[query]) return query;
  const t = String(request || '');
  const ski = /\b(ski|skiing|skier|skis|snowboard\w*|lift tickets?|slopes)\b/i.test(t) && !/\b(no|not|don'?t|without)\s+(ski|skiing)\b/i.test(t);
  const scenery = /\b(scenery|scenic|sightsee\w*|views?|hot springs?|snowshoe\w*|relax\w*|no ski\w*|don'?t ski|not ski\w*)\b/i.test(t);
  if (ski && scenery) return 'both';
  if (ski) return 'ski';
  if (scenery) return 'scenery';
  return null;
}

const iso = (d) => d.toISOString().slice(0, 10);
function nthMonday(year, monthIdx, n) {
  const d = new Date(Date.UTC(year, monthIdx, 1));
  const shift = (8 - d.getUTCDay()) % 7; // days to the first Monday
  return new Date(Date.UTC(year, monthIdx, 1 + shift + 7 * (n - 1)));
}
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const fmt = (d, withYear = false) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** Holiday weekends that push prices and crowds up, for the trip's month. */
function holidayWeekend(year, monthIdx) {
  if (monthIdx === 1) {
    const mon = nthMonday(year, 1, 3);
    return { name: "Presidents' Day weekend", start: addDays(mon, -2), end: mon };
  }
  if (monthIdx === 0) {
    const mon = nthMonday(year, 0, 3);
    return { name: 'Martin Luther King Jr. Day weekend', start: addDays(mon, -2), end: mon };
  }
  if (monthIdx === 11) return { name: 'the Christmas and New Year holidays', start: new Date(Date.UTC(year, 11, 20)), end: new Date(Date.UTC(year + 1, 0, 2)) };
  return null;
}

/**
 * Example dates: leave on the month's second Monday (midweek, away from the big holiday weekends)
 * for the number of nights asked. Exact dates the customer gave are used as they are.
 */
function sampleDates(profile) {
  const d = profile?.dates || {};
  const nights = d.nights || d.nightsRange?.max || 4;
  const monthIdx = MONTHS.indexOf(d.month);
  if (d.flexible === false && d.earliestDeparture && d.latestReturn) {
    return { start: new Date(`${d.earliestDeparture}T00:00:00Z`), end: new Date(`${d.latestReturn}T00:00:00Z`), nights, example: false, holiday: monthIdx >= 0 && d.year ? holidayWeekend(d.year, monthIdx) : null };
  }
  if (monthIdx < 0 || !d.year) return null;
  let start = nthMonday(d.year, monthIdx, 2);
  const holiday = holidayWeekend(d.year, monthIdx);
  // Long trips that would run into the holiday weekend start a week earlier.
  if (holiday && addDays(start, nights) >= holiday.start && start <= holiday.end) start = nthMonday(d.year, monthIdx, 1);
  return { start, end: addDays(start, nights), nights, example: true, holiday };
}

function travelers(profile) {
  return Math.max(1, (profile?.travelers?.adults || 2) + (profile?.travelers?.children || 0));
}

function budgetTotal(profile) {
  const b = profile?.budget;
  if (b?.amount == null) return null;
  return b.scope === 'per_person' ? b.amount * travelers(profile) : b.amount;
}

/** The engine's own food-and-spending line (an app planning figure), if it made one. */
function foodLine(run) {
  const item = (run.results?.[0]?.items || [])[0];
  return (item?.costLines || []).find((l) => /food/i.test(l.item) && Number.isFinite(l.amount)) || null;
}

function flightsUrl(from, dates) {
  const when = dates ? ` on ${iso(dates.start)} returning ${iso(dates.end)}` : '';
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights${from ? ` from ${from}` : ''} to DEN${when}`)}`;
}
const hotelsUrl = (town) => `https://www.google.com/travel/hotels/${encodeURIComponent(town.hotelSearch)}`;
function carUrl(dates) {
  const when = dates ? ` ${fmt(dates.start)} to ${fmt(dates.end, true)}` : '';
  return `https://www.google.com/search?q=${encodeURIComponent(`car rental Denver airport${when}`)}`;
}

/** Budget rows for one town. Amounts are ranges; nothing is "Verified" because nothing is live. */
function townBudget(town, run, dates) {
  const p = run.understanding?.profile || {};
  const people = travelers(p);
  const nights = dates?.nights || p.dates?.nights || 4;
  const from = p.origin?.airport || null;
  const fl = from ? FLIGHT_ESTIMATES[`${from}-DEN`] : null;
  const rows = [];
  rows.push(fl
    ? { id: 'flights', label: `Flights ${from} to Denver (${people})`, state: 'estimate', low: fl.perPersonLow * people, high: fl.perPersonHigh * people, help: { text: `${fl.note} Check today's price for your dates before you book.`, link: { url: flightsUrl(from, dates), text: 'Check flights on Google Flights' } } }
    : { id: 'flights', label: 'Flights to Denver', state: 'missing', low: null, high: null, help: { text: 'We don\'t have a flight price yet. Check the live price for your dates, then add it to the total.', link: { url: flightsUrl(from, dates), text: 'Check flights on Google Flights' } } });
  const h = town.hotelPerNight;
  rows.push({ id: 'hotel', label: `Hotel (${nights} nights)`, state: 'estimate', low: h.low * nights, high: h.high != null ? h.high * nights : null, perNight: h, help: { text: `${h.note} Not a live price for your dates. Check the live price before you book.`, link: { url: hotelsUrl(town), text: 'Check hotel prices on Google Hotels' } } });
  rows.push({ id: 'car', label: 'Rental car or shuttle', state: 'missing', low: null, high: null, help: { text: `We don't have a rental car price yet. You will want one to reach ${town.name} (${town.driveFromDen.text} from the airport).${town.id === 'winter-park' ? ' The Winter Park Express train is another way, but only Thursday to Sunday.' : ''}`, link: { url: carUrl(dates), text: 'Check rental cars' } } });
  const food = foodLine(run);
  rows.push(food
    ? { id: 'extras', label: 'Food & extras', state: 'estimate', low: food.amount, high: food.amount, help: { text: `Our planning figure for snacks and spending money (${food.item.replace(/^Food and spending money\s*/i, '').replace(/^\((.*)\)$/, '$1')}). It is not a price you can book. Restaurant meals in ski towns can cost more.`, link: null } }
    : { id: 'extras', label: 'Food & extras', state: 'missing', low: null, high: null, help: { text: 'No planning figure for food yet.', link: null } });
  const known = rows.filter((r) => r.low != null);
  const low = known.reduce((s, r) => s + r.low, 0);
  const highKnown = known.every((r) => r.high != null);
  const high = highKnown ? known.reduce((s, r) => s + r.high, 0) : null;
  const missing = rows.filter((r) => r.low == null).map((r) => r.id);
  const budget = budgetTotal(p);
  // "Fits if": what is left for the costs we cannot price, using the higher estimates.
  let fits = null;
  if (budget != null && missing.length === 1 && missing[0] === 'car') {
    const used = highKnown ? high : null;
    if (used != null) fits = budget - used > 0 ? { ok: true, text: `Fits your ${money(budget)} budget if the rental car costs under ${money(budget - used)} (using the higher estimates).` } : { ok: false, text: `At the higher estimates this is ${money(used - budget)} over your ${money(budget)} budget before the rental car. Midweek dates and a cheaper hotel help.` };
    else fits = { ok: true, text: `At the lowest hotel prices, ${money(Math.max(0, budget - low))} of your ${money(budget)} budget is left for a better hotel and the rental car.` };
  }
  return { rows, total: { low, high, state: missing.length ? 'missing' : 'estimate', missing }, fits, budget };
}

function rangeText(low, high, atLeast) {
  if (low == null) return '<span class="muted">Not priced yet</span>';
  if (high == null) return `from ${money(low)}`;
  if (high === low) return `${atLeast ? 'at least ' : 'about '}${money(low)}`;
  return `${atLeast ? 'at least ' : ''}${money(low)} to ${money(high)}`;
}

function budgetTableHtml(town, b, esc) {
  const id = town.id.replace(/[^a-z0-9-]/g, '');
  const LABEL = { verified: 'Verified', estimate: 'Estimate', missing: 'Missing' };
  const link = (l, cls = '') => (l && /^https:\/\//.test(l.url) ? `<a class="bt-link${cls}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)} ↗</a>` : '');
  const tag = (s, label, helpId) => `<button type="button" class="bt-tag bt-${esc(s)} bt-info" aria-expanded="false" aria-controls="${esc(helpId)}" title="What does this mean?">${esc(label)} <span class="bt-i" aria-hidden="true">?</span></button>`;
  const help = (helpId, text, l) => `<tr class="bt-help-row" id="${esc(helpId)}" hidden><td colspan="3"><p class="small">${esc(text)}${l ? ` ${link(l)}` : ''}</p></td></tr>`;
  const rows = b.rows.map((r) => {
    const helpId = `bth-co-${id}-${r.id}`;
    const quick = r.state === 'missing' && r.help.link ? `<br>${link(r.help.link, ' bt-quick')}` : '';
    const per = r.perNight ? `<br><span class="small muted">${r.perNight.high != null ? `${money(r.perNight.low)} to ${money(r.perNight.high)}` : `from ${money(r.perNight.low)}`} a night</span>` : '';
    return `<tr data-row="${esc(r.id)}" data-state="${esc(r.state)}"><th scope="row">${esc(r.label)}</th><td class="num">${rangeText(r.low, r.high)}${per}${quick}</td><td>${tag(r.state, LABEL[r.state], helpId)}</td></tr>${help(helpId, r.help.text, r.help.link)}`;
  }).join('');
  const t = b.total;
  const totalLabel = t.missing.includes('car') && t.missing.length === 1 ? 'Rental car not included yet' : t.state === 'missing' ? 'Not complete yet' : 'Estimate';
  const totalText = t.state === 'missing' ? 'This total adds up only the costs we can estimate. Your real total will be higher. Use the price links above, then add what you find.' : 'These are our estimates, not live prices. Check them before you book.';
  const totalId = `bth-co-${id}-total`;
  return `<div class="budget-table" data-budget-table="co-${esc(id)}"><table class="simple bt" aria-label="Budget for ${esc(town.name)}"><thead><tr><th scope="col">Cost</th><th scope="col" class="num">Amount</th><th scope="col">Price</th></tr></thead><tbody>
  ${rows}
  <tr class="bt-total" data-row="total" data-state="${esc(t.state)}"><th scope="row">Total for everyone</th><td class="num"><strong>${rangeText(t.low, t.high)}</strong>${t.missing.includes('car') ? '<br><span class="small muted">plus the rental car</span>' : ''}</td><td>${tag(t.state, totalLabel, totalId)}</td></tr>${help(totalId, totalText, null)}
  </tbody></table>
  ${b.fits ? `<p class="small co-fits${b.fits.ok ? '' : ' neg'}"><strong>${esc(b.fits.text)}</strong></p>` : ''}
  </div>`;
}

function liftHtml(town, people, style, esc) {
  if (!town.ski?.liftTicketPeak) return `<p class="small co-lift"><b>Lift tickets (optional):</b> ${esc(town.ski.text)}</p>`;
  const open = style === 'ski' || style === 'both';
  return `<p class="small co-lift"><b>Lift tickets (optional, not in the total):</b> ${esc(town.ski.text)} Up to ${money(town.ski.liftTicketPeak)} per person per day at the walk-up window on peak dates, so about ${money(town.ski.liftTicketPeak * people)} a day for ${people}. <span class="bt-tag bt-estimate co-lift-tag">Estimate</span> Buying online a few weeks ahead is usually cheaper.${open ? '' : ' Skip this if you are not skiing.'} <a href="${esc(town.ski.liftSource)}" target="_blank" rel="noopener">Source ↗</a></p>`;
}

/** Day-by-day outline for one town: no day repeats. */
function outline(town, style, dates, from) {
  const nights = dates?.nights || 4;
  const order = style === 'ski' ? ['ski', 'scenery'] : ['scenery', 'ski'];
  const things = [...town.things].filter((t) => style !== 'scenery' || t.style !== 'ski').filter((t) => !/train/i.test(t.name));
  things.sort((a, b) => order.indexOf(a.style) - order.indexOf(b.style));
  const days = [{ day: 1, title: `Fly ${from || 'home'} to Denver and drive to ${town.name}`, detail: `Pick up the rental car at the airport. The drive is ${town.driveFromDen.text} in good weather. Check in.` }];
  const middle = Math.max(0, nights - 1);
  for (let i = 0; i < middle; i += 1) {
    const t = things[i];
    days.push(t ? { day: i + 2, title: t.name, detail: t.detail } : { day: i + 2, title: 'Free day', detail: 'Rest, explore the town, or do your favourite activity again.' });
  }
  days.push({ day: nights + 1, title: 'Drive back to Denver and fly home', detail: `Leave extra time: the drive is ${town.driveFromDen.text}, more if it snows.` });
  return days;
}

function questionHtml(request, style, esc) {
  const href = (s) => `/?tab=colorado&q=${encodeURIComponent(request)}&style=${s}#co-towns`;
  if (style) {
    return `<div class="co-q co-q-done"><p><b>Ski or scenery:</b> ${esc(STYLES[style])}. <a href="${esc(`/?tab=colorado&q=${encodeURIComponent(request)}&style=`)}${esc(style === 'ski' ? 'scenery' : 'ski')}#co-towns">Change</a></p></div>`;
  }
  return `<div class="co-q" role="group" aria-labelledby="co-q-h"><p class="co-q-bubble" id="co-q-h"><b>One question:</b> Do you want to ski, or enjoy the snowy scenery?</p>
    <div class="co-q-btns"><a class="co-q-btn" href="${esc(href('ski'))}">Ski</a><a class="co-q-btn" href="${esc(href('scenery'))}">Enjoy the scenery</a><a class="co-q-btn" href="${esc(href('both'))}">A bit of both</a></div>
    <p class="small muted">Your answer changes the order of the towns and the day-by-day plan.</p></div>`;
}

function townOrder(style) {
  const main = TOWNS.filter((t) => t.tier === 'main');
  if (style === 'ski') return [...main].sort((a, b) => Number(b.style.includes('ski')) - Number(a.style.includes('ski')));
  return main;
}

/**
 * "My pick" for the winter mountain page (owner review 2026-12-08): the first town the page shows,
 * with why, cost and the next step in three short lines.
 */
function mountainPick(run, { style: styleQuery = '' } = {}) {
  const { whoText, firstSentence } = require('./myPick');
  const u = run.understanding || {};
  const p = u.profile || {};
  const style = styleFrom(u.request, styleQuery);
  const town = townOrder(style)[0];
  if (!town) return null;
  const dates = sampleDates(p);
  const b = townBudget(town, run, dates);
  const who = whoText(travelers(p));
  const t = b.total;
  const range = t.high != null && Math.round(t.high) !== Math.round(t.low) ? `About ${money(t.low)} to ${money(t.high)}` : t.high != null ? `About ${money(t.low)}` : `From ${money(t.low)}`;
  const car = t.missing.includes('car');
  const drive = String(town.driveFromDen.text || '').replace(/^about /i, '');
  const why = `${firstSentence(town.pitch)}${drive ? ` About ${drive} from Denver airport.` : ''}`;
  const cost = `${range} for ${who}${car ? ', plus the rental car' : ''}.${b.fits && !b.fits.ok ? ` That is over your ${money(b.budget)} budget at the higher prices.` : ''}`;
  const next = style
    ? 'Check flights and hotels for your dates with the links in the budget table below.'
    : 'Tell me below if you want to ski or enjoy the scenery. Then check the prices for your dates.';
  return { id: town.id, name: town.name, why, cost, next };
}

/** The whole winter mountain section for the Colorado page. */
function winterMountainHtml(run, { style: styleQuery = '' } = {}, esc) {
  const u = run.understanding;
  const p = u.profile || {};
  const style = styleFrom(u.request, styleQuery);
  const dates = sampleDates(p);
  const people = travelers(p);
  const from = p.origin?.airport || null;
  const monthName = p.dates?.month || 'winter';
  const towns = townOrder(style);
  const alt = TOWNS.find((t) => t.tier === 'pricier');
  const datesHtml = dates ? `<div class="co-dates"><p><b>${dates.example ? 'Example dates' : 'Your dates'}:</b> ${esc(fmt(dates.start))} to ${esc(fmt(dates.end, true))} (${dates.nights} nights).${dates.example ? ' Leaving on a Monday and coming back midweek is often cheaper for hotels and lift tickets than a weekend.' : ''}</p>
    ${dates.holiday ? `<p class="co-warn"><b>Busy dates:</b> ${esc(dates.holiday.name)} (${esc(fmt(dates.holiday.start))} to ${esc(fmt(dates.holiday.end, true))}) is one of the busiest times in the mountains. Hotels and lift tickets cost more and the roads are crowded, so avoid it if you can.</p>` : ''}</div>` : '';
  const card = (town, i, pricier = false) => {
    const b = townBudget(town, run, dates);
    const plan = outline(town, style, dates, from);
    return `<article class="card co-town" data-town="${esc(town.id)}">
      <div class="card-head"><h3>${pricier ? 'Pricier alternative: ' : `${i + 1}. `}${esc(town.name)}</h3><span class="lbl lbl-advertised">Stored research</span></div>
      <p>${esc(town.pitch)}</p>
      <p class="small"><b>Drive from Denver airport:</b> ${esc(town.driveFromDen.text)} in good weather.</p>
      <p class="small"><b>Things to do in ${esc(monthName)}:</b></p>
      <ul class="co-things">${town.things.filter((t) => style !== 'scenery' || t.style !== 'ski').map((t) => `<li><a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.name)}</a>: ${esc(t.detail)}</li>`).join('')}</ul>
      <details class="co-budget"${i === 0 && !pricier ? ' open' : ''}><summary>Budget for ${esc(town.name)}</summary>${budgetTableHtml(town, b, esc)}${liftHtml(town, people, style, esc)}</details>
      <details class="co-plan"><summary>Day-by-day plan for ${esc(town.name)}</summary><ol class="req-itin">${plan.map((d) => `<li><b>Day ${d.day}: ${esc(d.title)}</b> ${esc(d.detail)}</li>`).join('')}</ol><p class="disclaimer">Suggested outline, not booked. Check opening times and snow conditions.</p></details>
    </article>`;
  };
  return `
  <section class="co-winter" id="co-towns" aria-labelledby="co-h">
    <h3 class="req-h3" id="co-h">Mountain towns for ${esc(monthName)}</h3>
    <p>${esc(monthName)} is snow season in the Colorado mountains: good for skiing, snowshoeing, hot springs and snowy scenery. Some high roads close in winter, so the plans below only use places that are open.</p>
    ${datesHtml}
    ${questionHtml(u.request, style, esc)}
    <div class="grid co-grid">${towns.map((t, i) => card(t, i)).join('')}</div>
    ${alt ? `<div class="co-alt">${card(alt, 3, true)}</div>` : ''}
    <p class="small co-drive"><b>Winter driving:</b> ${esc(WINTER_DRIVING.text)} <a href="${esc(WINTER_DRIVING.url)}" target="_blank" rel="noopener">Colorado traction law ↗</a></p>
    <details class="simple-more"><summary>What do Verified, Estimate and Missing mean?</summary><p class="small">Verified: a live price for your dates. Estimate: our rough figure from advertised prices, not a live price. Missing: no price yet. Tap a label in a table to see why, and where to check the live price for free. Town details checked ${esc(CHECKED)}.</p></details>
  </section>`;
}

module.exports = { mountainPick, isWinterMountain, styleFrom, sampleDates, holidayWeekend, townBudget, outline, winterMountainHtml, TOWNS };
