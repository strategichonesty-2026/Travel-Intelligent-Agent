/**
 * Camping in a named region, e.g. the North Shore of Lake Superior (owner request 2026-12-07,
 * comparison with ChatGPT, Claude, Gemini and Perplexity).
 *
 * View-only. Reads what the frozen engine found (campgrounds, groups, month, nights, travelers)
 * and adds:
 *   - an order that puts state parks you can book online first, closest drive first (for a tent
 *     trip, parks whose drive-in sites are all electric go after the others),
 *   - a "When to book" box (Minnesota state parks open bookings 120 days ahead at 8 a.m. Central),
 *   - a trip cost table in the Verified / Estimate / Missing style, with help text and links,
 *   - three short tips for the month,
 *   - for a tent trip, the saved RV camping style (hookups, waterfront, showers) shown only as an
 *     optional check instead of on every card.
 * It never changes the engine's prices, ranking or groups (only the order cards are shown in).
 *
 * Sources (checked 2026-12-07):
 *   DNR reservations FAQ: 120 days, 8 a.m. Central, $8 online / $10 phone reservation fee.
 *   DNR news 2026-03-09: vehicle permit $7 a day or $35 a year; weekends book up first.
 *   DNR drive-in fee page: base rate by park, +$10 electric, taxes extra.
 *   USDA Thrifty Food Plan, June 2026: $58.50 (women 20-50) to $73.50 (men 20-50) a week.
 */

const { NORTH_SHORE_CAMPGROUNDS } = require('../data/northShoreCampgrounds');
const { getRegion } = require('../intelligence/regions');

const CHECKED = 'December 7, 2026';
const SRC = {
  faq: 'https://www.dnr.state.mn.us/reserve-faq/index.html',
  tips: 'https://www.dnr.state.mn.us/news/2026/03/09/minnesota-dnr-shares-tips-planning-summers-camping-trips',
  permit: 'https://www.dnr.state.mn.us/state-parks/permit.html',
  fees: 'https://dnr.state.mn.us/state_parks/standard_camping.html',
  reserve: 'https://reservemn.usedirect.com/MinnesotaWeb/',
  firewood: 'https://dnr.state.mn.us/firewood/index.html',
  food: 'https://www.fns.usda.gov/research/cnpp/usda-food-plans/cost-food-monthly-reports',
  gas: 'https://gasprices.aaa.com/?state=MN',
};
const FEES = Object.freeze({ onlineReservation: 8, permitDay: 7, permitYear: 35 });
// USDA Thrifty Food Plan, June 2026, per person per week (adults 20-50). A grocery floor, not a menu.
const FOOD_WEEK = Object.freeze({ low: 58.5, high: 73.5 });
// Same planning figures the engine uses for camping fuel (dealBoard.js).
const CAR = Object.freeze({ mph: 55, mpg: 22, fuel: 3.5 });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RECORDS = new Map(NORTH_SHORE_CAMPGROUNDS.map((c) => [c.id, c]));

const money = (n) => (n == null || !Number.isFinite(n) ? '—' : `$${Math.round(n).toLocaleString('en-US')}`);
const fmt = (d, withYear = true) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/** Camping on a named region (the camping page with a "Where" the engine recognised). */
function isRegionCamping(run) {
  const result = run?.results?.[0];
  return Boolean(result && result.categoryId === 'camping' && (run.understanding?.profile?.preferences?.regions || []).length);
}

const isTent = (request) => /\btents?\b/i.test(String(request || ''));

/** The stored record behind a result card (North Shore records only). */
const recordOf = (item) => RECORDS.get(item.id) || null;
const isStatePark = (item) => /State Park/.test(item.name) && /\bMN\b/.test(item.location || '');
const allElectric = (rec) => Boolean(rec && /all electric/i.test((rec.siteTypes || [])[0] || ''));

/**
 * Card order inside each group: state parks you can book online first, then the shortest drive
 * from home. On a tent trip, a park whose drive-in sites are all electric (you pay for power you
 * do not need) goes after the parks with non-electric sites.
 */
function orderItems(items, tent) {
  const key = (i) => {
    const rec = recordOf(i);
    return [
      isStatePark(i) && rec?.hasOnlineReservation ? 0 : 1,
      tent && allElectric(rec) ? 1 : 0,
      typeof rec?.drivingHoursFrom55449 === 'number' ? rec.drivingHoursFrom55449 : 99,
    ];
  };
  return items
    .map((it, idx) => ({ it, idx, k: key(it) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.idx - b.idx)
    .map((x) => x.it);
}

const SAVED_STYLE_WHY = /^Your saved camping style|^Meets your saved camping style/;
const SAVED_STYLE_SUMMARY = /\s*\d+ of the matches and alternatives also meet your saved camping style \([^)]*\); that is shown on each card and does not remove any result\./;

/**
 * The engine's result, shown for a camping trip on a named region: same groups and counts, cards
 * in the order above, the site types on each card, and (tent trip) no saved RV style on the cards.
 */
function adjustResult(run) {
  const result = run.results[0];
  const tent = isTent(run.understanding?.request);
  const groupsOf = (g) => result.items.filter((i) => i.group === g);
  const decorate = (it) => {
    const rec = recordOf(it);
    const why = (it.why || []).filter((w) => !(tent && SAVED_STYLE_WHY.test(w)));
    if (rec?.siteTypes?.length) why.push(`Sites (official page): ${rec.siteTypes.join('; ')}.`);
    if (tent && allElectric(rec)) why.push('Every drive-in site here is electric, so a tent pays the electric rate. The cart-in sites are the tent option.');
    return { ...it, why };
  };
  const items = [...orderItems(groupsOf('best'), tent), ...orderItems(groupsOf('alternative'), tent)].map(decorate);
  const summary = tent
    ? result.summary.replace(SAVED_STYLE_SUMMARY, ' Your saved camping style (hookups, waterfront, showers) is for RV trips, so it is not used to judge this tent trip.')
    : result.summary;
  const styleChecks = tent ? result.items.map((i) => ({ name: i.name, line: (i.why || []).find((w) => SAVED_STYLE_WHY.test(w)) })).filter((x) => x.line) : [];
  return { ...result, items, summary, tent, styleChecks };
}

/* ---------------- When to book ---------------- */

/** Arrival dates to show: the exact dates if given, else the 1st, 15th and last day of the month. */
function arrivals(profile) {
  const d = profile?.dates || {};
  if (d.flexible === false && d.earliestDeparture) return [new Date(`${d.earliestDeparture}T00:00:00Z`)];
  const m = MONTHS.indexOf(d.month);
  if (m < 0 || !d.year) return [];
  const last = new Date(Date.UTC(d.year, m + 1, 0)).getUTCDate();
  return [1, 15, last].map((day) => new Date(Date.UTC(d.year, m, day)));
}

/** Booking opens 120 days before arrival (DNR). */
const opensOn = (arrival) => addDays(arrival, -120);

function whenToBookHtml(run, esc, todayIn = null) {
  const p = run.understanding?.profile || {};
  const list = arrivals(p);
  const today = todayIn ? new Date(todayIn) : null;
  const rows = list.map((a) => {
    const o = opensOn(a);
    const past = today && o <= today;
    return `<li data-arrival="${esc(a.toISOString().slice(0, 10))}" data-opens="${esc(o.toISOString().slice(0, 10))}">Arrive <b>${esc(fmt(a, false))}</b>: booking opens <b>${esc(fmt(o))}</b> at 8:00 a.m. Central${past ? ' (already open)' : ''}</li>`;
  }).join('');
  const monthText = p.dates?.month && p.dates?.year ? `${p.dates.month} ${p.dates.year}` : 'your dates';
  return `<div class="cs-box cs-book" id="cs-book">
    <h4>When to book</h4>
    <p>Minnesota state park campsites open for booking <b>120 days before your arrival day, at 8:00 a.m. Central time</b>. Popular North Shore parks fill fast for summer, so book on the first morning.</p>
    ${rows ? `<ul class="cs-dates">${rows}</ul><p class="small muted">For ${esc(monthText)}, the booking day moves one day later for each later arrival day. Verify the exact day on the DNR site.</p>` : '<p class="small muted">Tell me your arrival date and I will work out the booking day.</p>'}
    <p class="small"><b>Weekdays are easier:</b> weekends, electric sites and the most popular parks book up first. Arriving Sunday to Thursday gives you a better chance. If a park is full, turn on "Notify me" on the booking site.</p>
    <p class="small"><a href="${esc(SRC.faq)}" target="_blank" rel="noopener">DNR booking rules ↗</a> · <a href="${esc(SRC.reserve)}" target="_blank" rel="noopener">ReserveMN booking site ↗</a></p>
  </div>`;
}

/* ---------------- Trip cost ---------------- */

function travelers(profile) {
  return Math.max(1, (profile?.travelers?.adults || 2) + (profile?.travelers?.children || 0));
}

/** Cost rows for one campground. */
function tripCost(item, run) {
  const p = run.understanding?.profile || {};
  const rec = recordOf(item);
  const nights = p.dates?.nights || null;
  const people = travelers(p);
  const days = nights ? nights + 1 : null;
  const rate = item.price?.amount ?? null;
  const rows = [];
  rows.push(rate != null && nights
    ? { id: 'site', label: `Campsite (${nights} nights)`, state: 'verified', low: rate * nights, high: rate * nights, sub: `${money(rate)} a night, plus tax`, help: { text: `${rec?.nightlyRate?.notes || 'Published nightly rate.'} From the official page, checked ${CHECKED}. It is not a check that a site is free on your dates.`, link: { url: item.links?.[0]?.url || SRC.reserve, text: 'Check free sites on the booking page' } } }
    : { id: 'site', label: nights ? `Campsite (${nights} nights)` : 'Campsite', state: 'missing', low: null, high: null, help: { text: nights ? 'No published nightly rate for this campground yet. Check the booking page.' : 'Tell me how many nights, and I will add the campsite cost.', link: item.links?.[0]?.url ? { url: item.links[0].url, text: 'Booking page' } : null } });
  const state = isStatePark(item);
  if (state) {
    rows.push({ id: 'reservation', label: 'Online reservation fee', state: 'verified', low: FEES.onlineReservation, high: FEES.onlineReservation, help: { text: `The DNR charges $${FEES.onlineReservation} to book online ($10 by phone). It is not refunded. Checked ${CHECKED}.`, link: { url: SRC.faq, text: 'DNR booking rules' } } });
    const daily = days ? FEES.permitDay * days : null;
    rows.push({ id: 'permit', label: 'State park vehicle permit', state: 'verified', low: daily != null ? Math.min(daily, FEES.permitYear) : FEES.permitDay, high: FEES.permitYear, help: { text: `Every car in a state park needs a permit: $${FEES.permitDay} a day, or $${FEES.permitYear} for a year-round permit good for 12 months${days ? ` (your ${days} days in the park: ${money(daily)} in daily permits)` : ''}. You can buy it when you book. Checked ${CHECKED}.`, link: { url: SRC.permit, text: 'Buy a permit (DNR)' } } });
  }
  const own = require('./driveFrom').hoursFrom(run, item.location);
  const hours = own ? own.hours : rec?.drivingHoursFrom55449;
  if (typeof hours === 'number') {
    const miles = Math.round(hours * 2 * CAR.mph);
    const gas = (miles / CAR.mpg) * CAR.fuel;
    const gasLabel = own ? `Gas from ${own.fromLabel.replace(/ \(\d+\)$/, '')} and back` : 'Gas from home and back';
    rows.push({ id: 'gas', label: gasLabel, state: 'estimate', low: gas, high: gas, help: { text: `Our estimate: about ${miles} miles round trip from ${own ? own.fromLabel : 'home (55449)'}, at ${CAR.mpg} miles a gallon and $${CAR.fuel.toFixed(2)} a gallon. Check today's gas price.`, link: { url: SRC.gas, text: 'Minnesota gas prices (AAA)' } } });
  } else {
    rows.push({ id: 'gas', label: 'Gas from home and back', state: 'missing', low: null, high: null, help: { text: 'No drive time recorded for this campground.', link: null } });
  }
  if (days) {
    const low = (FOOD_WEEK.low / 7) * people * days;
    const high = (FOOD_WEEK.high / 7) * people * days;
    rows.push({ id: 'food', label: `Food (${people} ${people === 1 ? 'person' : 'people'}, ${days} days)`, state: 'estimate', low, high, help: { text: `Groceries at the USDA low-cost level (Thrifty Food Plan, June 2026: $${FOOD_WEEK.low.toFixed(2)} to $${FOOD_WEEK.high.toFixed(2)} a week per adult). It is a floor: snacks, drinks and a restaurant stop in a North Shore town cost more.`, link: { url: SRC.food, text: 'USDA food cost reports' } } });
  } else {
    rows.push({ id: 'food', label: 'Food', state: 'missing', low: null, high: null, help: { text: 'Tell me how many nights, and I will add food.', link: null } });
  }
  rows.push({ id: 'firewood', label: 'Firewood', state: 'missing', low: null, high: null, help: { text: 'Buy firewood at the park or close by: Minnesota limits firewood brought from home to stop tree pests. We have not checked the price.', link: { url: SRC.firewood, text: 'DNR firewood rules' } } });
  const known = rows.filter((r) => r.low != null);
  const low = known.reduce((s, r) => s + r.low, 0);
  const high = known.reduce((s, r) => s + r.high, 0);
  const missing = rows.filter((r) => r.low == null).map((r) => r.id);
  return { rows, total: { low, high, missing }, nights, people };
}

function rangeText(low, high) {
  if (low == null) return '<span class="muted">Not priced yet</span>';
  if (Math.round(high) === Math.round(low)) return money(low);
  return `${money(low)} to ${money(high)}`;
}

function costTableHtml(item, cost, esc) {
  const id = String(item.id).replace(/[^a-z0-9-]/g, '');
  const LABEL = { verified: 'Verified', estimate: 'Estimate', missing: 'Missing' };
  const link = (l, cls = '') => (l && /^https:\/\//.test(l.url) ? `<a class="bt-link${cls}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)} ↗</a>` : '');
  const tag = (s, label, helpId) => `<button type="button" class="bt-tag bt-${esc(s)} bt-info" aria-expanded="false" aria-controls="${esc(helpId)}" title="What does this mean?">${esc(label)} <span class="bt-i" aria-hidden="true">?</span></button>`;
  const help = (helpId, text, l) => `<tr class="bt-help-row" id="${esc(helpId)}" hidden><td colspan="3"><p class="small">${esc(text)}${l ? ` ${link(l)}` : ''}</p></td></tr>`;
  const rows = cost.rows.map((r) => {
    const helpId = `bth-cs-${id}-${r.id}`;
    const quick = r.state === 'missing' && r.help.link ? `<br>${link(r.help.link, ' bt-quick')}` : '';
    const sub = r.sub ? `<br><span class="small muted">${esc(r.sub)}</span>` : '';
    return `<tr data-row="${esc(r.id)}" data-state="${esc(r.state)}"><th scope="row">${esc(r.label)}</th><td class="num">${rangeText(r.low, r.high)}${sub}${quick}</td><td>${tag(r.state, LABEL[r.state], helpId)}</td></tr>${help(helpId, r.help.text, r.help.link)}`;
  }).join('');
  const t = cost.total;
  const onlyFirewood = t.missing.length === 1 && t.missing[0] === 'firewood';
  const totalLabel = onlyFirewood ? 'Firewood not included' : t.missing.length ? 'Not complete yet' : 'Estimate';
  const totalId = `bth-cs-${id}-total`;
  const totalText = 'This adds up the costs we can price, plus tax on the campsite. Verified rows are published official prices; Estimate rows are our figures. Some AI assistants put this kind of trip at about $300 to $450 for 2 adults and 3 nights, with more restaurant food (not checked).';
  return `<div class="budget-table" data-budget-table="cs-${esc(id)}"><table class="simple bt" aria-label="Trip cost at ${esc(item.name)}"><thead><tr><th scope="col">Cost</th><th scope="col" class="num">Amount</th><th scope="col">Price</th></tr></thead><tbody>
  ${rows}
  <tr class="bt-total" data-row="total" data-state="${t.missing.length ? 'missing' : 'estimate'}"><th scope="row">Total for ${cost.people === 1 ? 'you' : `${cost.people} people`}</th><td class="num"><strong>${rangeText(t.low, t.high)}</strong>${onlyFirewood ? '<br><span class="small muted">plus firewood and tax</span>' : ''}</td><td>${tag(t.missing.length ? 'missing' : 'estimate', totalLabel, totalId)}</td></tr>${help(totalId, totalText, null)}
  </tbody></table></div>`;
}

function costHtml(result, run, esc) {
  const best = result.items.filter((i) => i.group === 'best');
  const top = best[0] || result.items[0];
  if (!top) return '';
  const cost = tripCost(top, run);
  const others = best.slice(1, 3).map((i) => ({ i, c: tripCost(i, run) })).filter((x) => x.c.total.low);
  return `<div class="cs-box cs-cost" id="cs-cost">
    <h4>Trip cost at ${esc(top.name)}</h4>
    ${costTableHtml(top, cost, esc)}
    ${others.length ? `<p class="small">Same trip at ${others.map((x) => `${esc(x.i.name)}: ${rangeText(x.c.total.low, x.c.total.high)}`).join('; ')}.</p>` : ''}
    <details class="simple-more"><summary>What do Verified, Estimate and Missing mean?</summary><p class="small">Verified: a published price on the official Minnesota DNR page (checked ${CHECKED}); it is not a check that a site is free. Estimate: our own figure. Missing: no price yet. Tap a label to see why and where to check.</p></details>
  </div>`;
}

/* ---------------- Tips ---------------- */

const TIPS = {
  July: [
    ['Bugs', 'July is mosquito and biting-fly season. Pack a head net and insect repellent, and a screen tent if you have one.'],
    ['Cool nights', 'Nights next to Lake Superior can be cool even in July. Bring warm layers, a hat and a sleeping bag rated for chilly nights.'],
    ['Offline maps and firewood', 'Phone signal is patchy along the shore and in the parks: download offline maps before you leave. Buy firewood at the park or close by, not from home.'],
  ],
};
const GENERAL_TIPS = [
  ['Weather', 'The weather by Lake Superior changes fast and is cooler than the Twin Cities. Bring rain gear and warm layers.'],
  ['Offline maps', 'Phone signal is patchy along the shore and in the parks: download offline maps before you leave.'],
  ['Firewood', 'Buy firewood at the park or close by, not from home.'],
];

function tipsHtml(run, esc) {
  const month = run.understanding?.profile?.dates?.month;
  const tips = TIPS[month] || GENERAL_TIPS;
  return `<div class="cs-box cs-tips" id="cs-tips"><h4>${month && TIPS[month] ? `Tips for ${esc(month)}` : 'Tips'}</h4><ul>${tips.map(([h, t]) => `<li><b>${esc(h)}:</b> ${esc(t)}</li>`).join('')}</ul></div>`;
}

/**
 * "My pick" for camping on a named region (owner review 2026-12-08): the first campground the page
 * shows, with why, cost and the next step (when booking opens) in three short lines.
 */
function campingPick(run, result) {
  const { whoText } = require('./myPick');
  const best = (result?.items || []).filter((i) => i.group === 'best');
  const top = best[0];
  if (!top) return null;
  const p = run.understanding?.profile || {};
  const rec = recordOf(top);
  const own = require('./driveFrom').hoursFrom(run, top.location);
  const hours = own ? own.hours : rec?.drivingHoursFrom55449;
  const rate = top.price?.amount;
  const month = p.dates?.month;
  const bits = [month ? `Open in ${month}` : 'It matches what you asked'];
  if (typeof hours === 'number') bits.push(`about ${hours} hours' drive from ${own ? own.fromLabel : 'home'}`);
  if (isStatePark(top) && rec?.hasOnlineReservation) bits.push('and you can book it online');
  const why = `${bits.join(', ').replace(/, and /, ' and ')}.${rate != null ? ` Sites are ${money(rate)} a night.` : ''}`;
  const cost = tripCost(top, run);
  const t = cost.total;
  const costText = t.low ? `About ${rangeText(t.low, t.high)} for ${whoText(cost.people)}${t.missing.includes('firewood') ? ', plus firewood' : ''}.` : null;
  const first = arrivals(p)[0];
  const next = isStatePark(top) && first
    ? `Booking opens ${fmt(opensOn(first))} at 8 a.m. Central for a ${fmt(first, false).replace(/^\w+, /, '')} arrival. Book that morning, because summer sites go fast.`
    : 'Check for a free site on the booking page, then book.';
  return { id: top.id, name: top.name, why, cost: costText, next };
}

/** The planning boxes shown under the campground cards. */
function campingPlanHtml(run, result, esc, { today = null } = {}) {
  const anyStatePark = result.items.some((i) => i.group === 'best' && isStatePark(i));
  const region = getRegion((run.understanding?.profile?.preferences?.regions || [])[0]);
  const optional = result.styleChecks?.length
    ? `<details class="cs-style"><summary>Optional: check against my saved camping style</summary><p class="small muted">Your Profile has an RV camping style (waterfront, hookups, flush toilets, hot showers). It does not change the results above.</p><ul class="small">${result.styleChecks.map((s) => `<li><b>${esc(s.name)}:</b> ${esc(s.line.replace(/^Your saved camping style \(Profile\):\s*/, ''))}</li>`).join('')}</ul></details>`
    : '';
  return `<section class="cs-plan" id="cs-plan" aria-labelledby="cs-h">
    <h3 class="req-h3" id="cs-h">Plan your ${esc(region?.shortLabel?.replace(/^the /, '') || 'camping')} trip</h3>
    <div class="cs-grid">
      ${anyStatePark ? whenToBookHtml(run, esc, today) : ''}
      ${costHtml(result, run, esc)}
      ${tipsHtml(run, esc)}
    </div>
    ${optional}
  </section>`;
}

const CSS = `
  .cs-plan { margin-top: 8px; }
  .cs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; align-items: start; }
  .cs-box { background: #fff; border: 1px solid #e3dac8; border-radius: 8px; padding: 12px 14px; }
  .cs-box h4 { margin: 0 0 6px; font-size: 16px; }
  .cs-box p { margin: 6px 0; }
  .cs-dates { margin: 6px 0; padding-left: 18px; font-size: 14px; }
  .cs-dates li { margin: 3px 0; }
  .cs-book { border-left: 4px solid #3f6e7a; }
  .cs-tips ul { margin: 4px 0; padding-left: 18px; font-size: 14px; }
  .cs-tips li { margin: 4px 0; }
  .cs-style { margin-top: 12px; font-size: 13px; }
  .cs-style summary { cursor: pointer; }
  .cs-style ul { padding-left: 18px; }
`;

module.exports = { campingPick, isRegionCamping, isTent, orderItems, adjustResult, arrivals, opensOn, tripCost, campingPlanHtml, CSS, FEES };
