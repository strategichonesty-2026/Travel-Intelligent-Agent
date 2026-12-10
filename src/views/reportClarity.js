/**
 * Plainer trip reports (owner request 2026-12-07, warm-beach comparison with other AI assistants).
 *
 * View-only helpers. They read the report the frozen engine already built and never change a price,
 * a rank or a budget figure:
 *
 *   - budgetTable(option):     flights, hotel, food & extras and total, each labeled
 *                              Verified / Estimate / Missing.
 *   - plainBudgetLine(report): replaces "Good news: ... within budget" when a main price is not
 *                              confirmed, e.g. "fits your budget if the hotel costs under $X".
 *   - hotelLimitText(option):  the same idea for one option whose hotel price is missing.
 *   - cardPhoto(option):       a beach photo for a beach option, or none rather than a wrong one.
 *   - diverseReport(report):   one option per destination for an open warm-beach request, so the
 *                              short report shows different places instead of two Cancún resorts.
 *   - otherBeachPlaces(report): link-only searches for popular warm beaches the app has no data for.
 */

const catalog = require('../data/advisorCatalog');

const VERIFIED = 'VERIFIED_LIVE';
const STATE_LABEL = { verified: 'Verified', estimate: 'Estimate', missing: 'Missing' };
const CONTINGENCY_RATE = catalog.PLANNING_ALLOWANCES?.contingency_rate?.rate || 0;

function money(n, currency = 'USD') {
  if (n == null || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
}

const isFlight = (l) => l.key === 'flights' || l.key === 'bags';
const isStay = (l) => ['accommodation', 'port_taxes', 'pre_cruise_hotel'].includes(l.key);
const isContingency = (l) => l.key === 'contingency';

function bucketState(lines) {
  const counted = lines.filter((l) => l.mandatory !== false && !l.optional);
  if (!counted.length) return null;
  if (counted.some((l) => !l.included && (l.total == null || !Number.isFinite(l.total)))) return 'missing';
  if (counted.every((l) => l.included || l.status === VERIFIED)) return 'verified';
  return 'estimate';
}

function bucketSum(lines) {
  return lines.reduce((s, l) => s + (Number.isFinite(l.total) ? l.total : 0), 0);
}

/**
 * Four rows for the top of an option. Amounts are the report's own line totals, summed.
 * A row is "missing" when any of its required lines has no price yet.
 */
function budgetTable(o) {
  const c = o?.cost;
  if (!c || !Array.isArray(c.lines)) return null;
  const lines = c.lines.filter((l) => !l.optional);
  const groups = [
    { id: 'flights', label: 'Flights', lines: lines.filter(isFlight) },
    { id: 'hotel', label: o.type === 'cruise' ? 'Cruise fare' : 'Hotel', lines: lines.filter(isStay) },
    { id: 'extras', label: o.type === 'all_inclusive_resort' ? 'Food & extras (food is included)' : 'Food & extras', lines: lines.filter((l) => !isFlight(l) && !isStay(l)) },
  ];
  const rows = groups.filter((g) => g.lines.length).map((g) => {
    const state = bucketState(g.lines);
    const amount = bucketSum(g.lines);
    return { id: g.id, label: g.label, state, amount: state === 'missing' && amount === 0 ? null : amount, partial: state === 'missing' && amount > 0 };
  });
  if (!rows.some((r) => r.id === 'flights')) rows.unshift({ id: 'flights', label: 'Flights', state: 'missing', amount: null, partial: false, note: 'not part of this plan' });
  const states = rows.map((r) => r.state);
  const totalState = states.includes('missing') ? 'missing' : states.every((s) => s === 'verified') ? 'verified' : 'estimate';
  const total = Number.isFinite(c.total) ? c.total : bucketSum(lines);
  return { currency: c.currency || 'USD', rows, total: { label: 'Total', state: totalState, amount: total, atLeast: totalState === 'missing' } };
}

/* ---------- help and live-price links for Estimate and Missing rows (2026-12-07) ---------- */

const safeHttps = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const monthDayYear = (iso) => shortDate(iso).replace(',', '');

/** Google Flights search for this trip: the customer's airport, the option's airport and dates. */
function flightsSearchUrl(o, report) {
  const c = catalog.OPTIONS.find((x) => x.id === o.id);
  const to = c?.arrivalAirport || c?.flightRoute || null;
  if (!to) return null;
  const from = report?.profile?.origin?.airport || null;
  const when = o.dates?.start && o.dates?.end ? ` on ${monthDayYear(o.dates.start)} returning ${monthDayYear(o.dates.end)}` : '';
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights${from ? ` from ${from}` : ''} to ${to}${when}`)}`;
}

/**
 * Where the customer can see the live hotel (or cruise) price: the official site the report
 * already links to, else the hotel search link the app already uses, else Google Hotels for the city.
 */
function stayPriceLink(o) {
  const c = catalog.OPTIONS.find((x) => x.id === o.id);
  const links = (o.bookingLinks || []).filter((b) => safeHttps(b.url));
  const official = links.find((b) => b.official);
  if (official) return { url: official.url, site: o.type === 'cruise' ? 'the cruise line\'s official site' : 'the hotel\'s official site' };
  const search = links.find((b) => /google\.com\/travel\/hotels/.test(b.url)) || links[0];
  if (search) return { url: search.url, site: hostOf(search.url) === 'google.com' ? 'Google Hotels' : hostOf(search.url) };
  const city = c?.hotelSearch?.city;
  return city ? { url: `https://www.google.com/travel/hotels/${encodeURIComponent(city)}`, site: 'Google Hotels' } : null;
}

/** Official pages for small costs with no price (e.g. the Visitax), from the app's own data. */
function extrasPriceLinks(o, lines) {
  const c = catalog.OPTIONS.find((x) => x.id === o.id);
  return lines.filter((l) => !l.included && !Number.isFinite(l.total)).map((l) => {
    const fee = (c?.feeObservations || []).find((f) => f.key === l.key);
    const url = safeHttps(fee?.sourceUrl);
    return { label: l.label, url, site: url ? hostOf(url) : null };
  });
}

/** Short plain-English help, and at most one live-price link, for one row of the budget table. */
function rowHelp(o, row, report) {
  const stay = o.type === 'cruise' ? 'cruise fare' : 'hotel';
  if (row.state === 'verified') return null;
  if (row.id === 'flights') {
    const url = flightsSearchUrl(o, report);
    const link = url ? { url, text: 'Check flights on Google Flights', site: 'Google Flights' } : null;
    if (row.note) return { text: 'This plan does not include flights. If you need to fly, check the price for your dates.', link };
    if (row.state === 'missing') return { text: 'We don\'t have a flight price yet. Check the live price for your dates, then add it to the total.', link };
    return { text: 'This is our estimate from fares we saw for other dates, not a live price. Check today\'s price for your dates before you book.', link };
  }
  if (row.id === 'hotel') {
    const l = stayPriceLink(o);
    const link = l ? { url: l.url, text: `Check ${stay} prices`, site: l.site } : null;
    if (row.state === 'missing') return { text: `We don't have a verified ${stay} price. Check the live price here, then add it to the total.`, link };
    return { text: `This is a published ${stay} price for other dates, not a live price for your dates. Check the live price before you book.`, link };
  }
  if (row.id === 'extras') {
    const WORDS = { meals: 'meals', transfer_airport_hotel: 'airport rides', transfer_hotel_airport: 'airport rides', tips: 'tips', spending: 'spending money' };
    const parts = [...new Set((row.lines || []).map((l) => WORDS[l.key]).filter(Boolean))];
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'small costs';
    if (row.state === 'missing') {
      const gaps = extrasPriceLinks(o, row.lines || []);
      const first = gaps.find((g) => g.url);
      return { text: `Our planning figure for ${list}. One small cost has no price yet: ${gaps.map((g) => g.label).join(', ')}.`, link: first ? { url: first.url, text: 'Check this fee', site: first.site } : null };
    }
    return { text: `Our planning figure for ${list}. It is not a price you can book, so it may be more or less for you.`, link: null };
  }
  return null;
}

/** "Hotel not included yet" and friends, instead of a bare "Missing" on the total. */
function totalStatus(t, o) {
  if (t.total.state !== 'missing') return { label: STATE_LABEL[t.total.state], text: t.total.state === 'estimate' ? 'Some of these prices are our estimates, not live prices. Check them before you book.' : 'All prices are live prices for your dates.' };
  const stay = o.type === 'cruise' ? 'Cruise fare' : 'Hotel';
  const miss = t.rows.filter((r) => r.state === 'missing' && r.amount == null).map((r) => r.id);
  const label = miss.includes('flights') && miss.includes('hotel') ? `Flights and ${stay.toLowerCase()} not included yet`
    : miss.includes('hotel') ? `${stay} not included yet`
      : miss.includes('flights') ? 'Flights not included yet'
        : 'Not complete yet';
  const what = miss.includes('hotel') ? `the ${stay.toLowerCase()}` : miss.includes('flights') ? 'the flights' : 'one or more small costs';
  return { label, text: `This total adds up only the costs we know. It does not include ${what} yet, so your real total will be higher. Use the price links above, then add what you find.` };
}

/**
 * A rough hotel range for a stay with no verified price (owner OK 2026-12-10, "Option A"). Display only:
 * it is never added to a total, ranking or budget check, and it is always labelled "not a quote".
 * One flat, easy-to-explain assumption for US hotels: $110 to $220 a night.
 */
const PLANNING_NIGHT = { low: 110, high: 220 };
function planningRange(o, t) {
  const nights = o?.cost?.nights || o?.dates?.nights;
  if (o?.type === 'cruise' || t?.currency !== 'USD' || !(nights > 0)) return null;
  return { low: PLANNING_NIGHT.low * nights, high: PLANNING_NIGHT.high * nights, nights };
}

function budgetTableHtml(o, esc, report = null) {
  const t = budgetTable(o);
  if (!t) return '';
  const id = String(o.id).replace(/[^a-zA-Z0-9_-]/g, '');
  // Each row keeps its lines so the help can name the small cost that has no price yet.
  const lines = o.cost.lines.filter((l) => !l.optional);
  for (const r of t.rows) r.lines = lines.filter(r.id === 'flights' ? isFlight : r.id === 'hotel' ? isStay : (l) => !isFlight(l) && !isStay(l));
  const linkHtml = (l, cls = '') => (l && safeHttps(l.url) ? `<a class="bt-link${cls}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)} ↗</a>` : '');
  const range = planningRange(o, t);
  const cell = (r) => (r.amount == null ? (r.id === 'hotel' && r.state === 'missing' && range ? `<span class="muted">Not priced yet</span><br><small class="bt-range">Planning range: about ${esc(money(range.low, t.currency))} to ${esc(money(range.high, t.currency))} for ${range.nights} night${range.nights === 1 ? '' : 's'}. A rough guide, not a quote, and not in the total.</small>` : '<span class="muted">Not priced yet</span>') : `${r.partial || r.atLeast ? 'at least ' : r.state === 'estimate' ? 'about ' : ''}${esc(money(r.amount, t.currency))}`);
  // The tag is a button that opens a help line under the row: tap on a phone, click on a computer.
  // Without JavaScript the help lines are simply shown (see .no-js in advisor.css).
  const tag = (s, label, helpId) => (helpId
    ? `<button type="button" class="bt-tag bt-${esc(s)} bt-info" aria-expanded="false" aria-controls="${esc(helpId)}" title="What does this mean?">${esc(label)} <span class="bt-i" aria-hidden="true">?</span></button>`
    : `<span class="bt-tag bt-${esc(s)}">${esc(label)}</span>`);
  const helpRow = (helpId, text, link, extra = '') => `<tr class="bt-help-row" id="${esc(helpId)}" hidden><td colspan="3"><p class="small">${esc(text)}${link ? ` ${linkHtml(link)}` : ''}</p>${extra}</td></tr>`;
  const rowsHtml = t.rows.map((r) => {
    const help = rowHelp(o, r, report);
    const helpId = help ? `bth-${id}-${r.id}` : null;
    // A missing price shows its live-price link right away, without a tap.
    const quick = help?.link && r.state === 'missing' && r.amount == null ? `<br>${linkHtml(help.link, ' bt-quick')}` : '';
    return `<tr data-row="${esc(r.id)}" data-state="${esc(r.state)}"><th scope="row">${esc(r.label)}</th><td class="num">${cell(r)}${quick}</td><td>${tag(r.state, STATE_LABEL[r.state], helpId)}</td></tr>${help ? helpRow(helpId, help.text, help.link) : ''}`;
  }).join('');
  const ts = totalStatus(t, o);
  const totalHelpId = t.total.state === 'verified' ? null : `bth-${id}-total`;
  const hotelMissing = t.rows.some((r) => r.id === 'hotel' && r.state === 'missing' && r.amount == null);
  const others = t.rows.filter((r) => r.id !== 'hotel' && r.state === 'missing' && r.amount == null && !r.note);
  // Optional: the customer types the hotel price they found and sees a new total. On their screen
  // only: nothing is saved and the report's own figures do not change.
  const stay = o.type === 'cruise' ? 'cruise fare' : 'hotel';
  const hasContingency = lines.some(isContingency);
  const budget = budgetOf(report);
  const calc = hotelMissing && !others.length && Number.isFinite(t.total.amount) ? `<div class="bt-calc" data-bt-calc data-base="${esc(String(Math.round(t.total.amount)))}" data-rate="${esc(String(hasContingency ? CONTINGENCY_RATE : 0))}" data-currency="${esc(t.currency)}"${budget != null ? ` data-budget="${esc(String(budget))}"` : ''}>
    <label class="small" for="btc-${esc(id)}">Found a ${esc(stay)} price? Type the total for all nights:</label>
    <span class="bt-calc-row"><span aria-hidden="true">$</span><input id="btc-${esc(id)}" type="number" inputmode="numeric" min="0" step="1" placeholder="e.g. 1200"></span>
    <p class="small bt-calc-out" aria-live="polite"></p>
    <p class="small muted">Only on your screen. Nothing is saved.</p></div>` : '';
  const totalTag = tag(t.total.state, ts.label, totalHelpId);
  const totalHelp = totalHelpId ? helpRow(totalHelpId, ts.text, null) : '';
  const dates = o.dates?.start && o.dates?.end ? `${shortDate(o.dates.start)} to ${shortDate(o.dates.end)}` : null;
  const example = dates && o.dates?.note && /Example dates/.test(o.dates.note);
  return `<div class="budget-table" data-budget-table="${esc(o.id)}"><table class="simple bt" aria-label="Budget for ${esc(o.shortName)}"><thead><tr><th scope="col">Cost</th><th scope="col" class="num">Amount</th><th scope="col">Price</th></tr></thead><tbody>
  ${rowsHtml}
  <tr class="bt-total" data-row="total" data-state="${esc(t.total.state)}"><th scope="row">Total for everyone</th><td class="num"><strong>${cell(t.total)}</strong></td><td>${totalTag}</td></tr>${totalHelp}
  </tbody></table>
  ${calc}
  ${example ? `<p class="small muted bt-dates">Example dates: ${esc(dates)}.</p>` : ''}
  <details class="simple-more"><summary>What do Verified, Estimate and Missing mean?</summary><p class="small">Verified: a live price for your dates. Estimate: our planning figure, or a published price for other dates. Missing: no price found yet. Tap a label in the table to see why, and where to check the live price for free.${example ? ' These are example dates, not dates you chose. Prices change by date.' : ''}</p></details></div>`;
}

function shortDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function budgetOf(report) {
  const b = report?.choices?.budget;
  if (Number.isFinite(b)) return b;
  const p = report?.profile || {};
  if (p.budget?.amount == null) return null;
  const people = (p.travelers?.adults || 0) + (p.travelers?.children || 0);
  return p.budget.scope === 'per_person' ? p.budget.amount * Math.max(1, people) : p.budget.amount;
}

/**
 * The most the hotel (or cruise fare) may cost so the whole trip stays within the budget, using
 * the other costs as they are shown. The 8% contingency grows with the hotel price, so it is taken
 * into account. Returns null when it cannot be worked out honestly.
 */
function hotelLimit(o, budget) {
  const c = o?.cost;
  if (!c || !Number.isFinite(budget)) return null;
  const lines = c.lines.filter((l) => !l.optional);
  if (!lines.some((l) => l.key === 'accommodation')) return null;
  const others = lines.filter((l) => l.key !== 'accommodation' && !isContingency(l));
  if (others.some((l) => !l.included && !Number.isFinite(l.total) && ['flights', 'meals'].includes(l.key))) return null;
  const base = bucketSum(others);
  const hasContingency = lines.some(isContingency);
  const limit = (hasContingency ? budget / (1 + CONTINGENCY_RATE) : budget) - base;
  if (!(limit > 0)) return { amount: 0, nights: c.nights || o.dates?.nights || null };
  const nights = c.nights || o.dates?.nights || null;
  return { amount: Math.floor(limit), perNight: nights ? Math.floor(limit / nights) : null, nights, smallMissing: others.some((l) => !l.included && !Number.isFinite(l.total)) };
}

function stayWord(o) {
  return o.type === 'cruise' ? 'cruise fare' : 'hotel';
}

function limitSentence(o, lim, budget, currency) {
  const stay = stayWord(o);
  const span = lim.nights ? ` for ${lim.nights} night${lim.nights === 1 ? '' : 's'}${lim.perNight && o.type !== 'cruise' ? ` (about ${money(lim.perNight, currency)} a night)` : ''}` : '';
  return `${o.shortName} fits your ${money(budget, currency)} budget if the ${stay} costs under ${money(lim.amount, currency)}${span}.`;
}

/** Is any main price (flights or hotel) not a live, confirmed price? */
function mainPriceUnconfirmed(o) {
  const lines = (o?.cost?.lines || []).filter((l) => !l.optional && (isFlight(l) || isStay(l)) && !l.included);
  return lines.some((l) => l.status !== VERIFIED || !Number.isFinite(l.total)) || (o?.cost?.missing || []).length > 0;
}

/**
 * Wording only (owner review 2026-12-10): "We haven't found a complete vacation within $X" read like
 * a "no" when the real reason was that no option has a flight price yet. When every option is
 * missing its flight price AND the known costs so far still fit the budget, say that plainly.
 * Returns null when the original line is already accurate (for example, over budget already).
 */
function missingFlightLine(report) {
  const budget = budgetOf(report);
  const options = report.options || [];
  if (budget == null || !options.length) return null;
  const cur = report.choices?.currency || report.profile?.budget?.currency || 'USD';
  const tables = options.map((o) => budgetTable(o));
  if (tables.some((t) => !t)) return null;
  const flightMissing = (t) => t.rows.some((r) => r.id === 'flights' && r.state === 'missing');
  if (!tables.every(flightMissing)) return null;
  const stillFits = tables.some((t) => Number.isFinite(t.total.amount) && t.total.amount <= budget);
  if (!stillFits) return null;
  return `We can't say yet whether a trip fits your ${money(budget, cur)} budget, because none of the options has a flight price yet. Check a flight price with the link in an option and we can finish the total.`;
}

/**
 * Wording only: when every option's known costs already pass the budget, say so in the headline
 * instead of the hopeful "haven't found ... yet". Returns null when any option is still within budget.
 */
function overBudgetLine(report) {
  const budget = budgetOf(report);
  const options = report.options || [];
  if (budget == null || !options.length) return null;
  const tables = options.map((o) => budgetTable(o));
  if (tables.some((t) => !t || !Number.isFinite(t.total.amount))) return null;
  if (!tables.every((t) => t.total.amount > budget)) return null;
  const cur = report.choices?.currency || report.profile?.budget?.currency || 'USD';
  return `Every option we looked at already costs more than your ${money(budget, cur)} budget, even before any missing prices. Try a higher budget, a shorter trip or other dates.`;
}

/**
 * The recommendation paragraph can say "Nothing we priced fits your budget yet" while the headline
 * says "we can't say yet" (no flight price). Make the two agree. Returns null when no change is needed.
 */
function plainRecommendation(report) {
  const text = report?.recommendation?.text;
  if (!text || !/^Nothing we priced fits/i.test(text)) return null;
  if (!missingFlightLine(report)) return null;
  const top = (report.options || []).find((o) => o.id === report.recommendation.optionId) || (report.options || [])[0];
  return `There is no best overall choice yet, because none of the options has a flight price.${top ? ` ${top.shortName} matches your request most closely.` : ''} Check a flight price and we can finish the total.`;
}

/**
 * Replacement for a "Good news ... within budget" line when the option that "fits" still has an
 * estimated or missing main price. Returns null when the original line is already accurate.
 */
function plainBudgetLine(report, original) {
  if (original && /^We haven't found a complete vacation/i.test(original)) return missingFlightLine(report) || overBudgetLine(report);
  if (!original || !/^Good news/i.test(original)) return null;
  const budget = budgetOf(report);
  if (budget == null) return null;
  const cur = report.choices?.currency || report.profile?.budget?.currency || 'USD';
  const fitting = (report.options || []).filter((o) => ['within', 'within_so_far'].includes(o.cost?.budgetFit?.state));
  if (!fitting.length || !fitting.some(mainPriceUnconfirmed)) return null;
  const o = fitting[0];
  const lim = hotelLimit(o, budget);
  const tail = ' These prices are our estimates, not confirmed prices, so check them before you book.';
  if (lim && lim.amount > 0) return `${limitSentence(o, lim, budget, cur)}${tail}`;
  return `${o.shortName} may fit your ${money(budget, cur)} budget, at about ${money(o.cost.total, cur)} so far.${tail}`;
}

/** For one option whose hotel price is missing: "Fits your budget if the hotel is under $X". */
function hotelLimitText(o, report) {
  const budget = budgetOf(report);
  if (budget == null || !o?.cost) return null;
  const stayMissing = o.cost.lines.some((l) => l.key === 'accommodation' && !l.optional && !l.included && !Number.isFinite(l.total));
  if (!stayMissing) return null;
  const lim = hotelLimit(o, budget);
  const cur = o.cost.currency || 'USD';
  if (!lim) return null;
  if (lim.amount <= 0) return `The other costs alone already reach your ${money(budget, cur)} budget, before the ${stayWord(o)}.`;
  const span = lim.nights ? ` for ${lim.nights} night${lim.nights === 1 ? '' : 's'}${lim.perNight && o.type !== 'cruise' ? ` (about ${money(lim.perNight, cur)} a night)` : ''}` : '';
  return `Fits your ${money(budget, cur)} budget if the ${stayWord(o)} is under ${money(lim.amount, cur)}${span}.`;
}

/* ---------- photos ---------- */

const BEACH_TYPES = new Set(['all_inclusive_resort', 'beach_hotel']);
// Words in a photo's caption that mean it is not a beach scene (owner report: a rocky coast for
// Cancún and a street with vintage cars for Miami Beach).
const NOT_BEACH = /\b(cars?|vintage|street|avenue|ocean drive|traffic|road|parking|night|rocks?|rocky|cliffs?|skyline|buildings?|construction|art deco|map|interior|lobby)\b/i;

/** The photo for an option card: for a beach option only a beach photo, or none at all. */
function cardPhoto(o) {
  const imgs = o?.images?.images || [];
  if (!BEACH_TYPES.has(o?.type)) return imgs[0] || null;
  return imgs.find((i) => (i.category === 'beach' || (i.match === 'EXACT_SUBJECT' && i.category === 'resort_exterior'))
    && !NOT_BEACH.test(`${i.altText || ''} ${i.label || ''}`)) || null;
}

/* ---------- destinations ---------- */

function destinationKey(o) {
  if (o.type === 'cruise') return `cruise:${o.id}`;
  const c = catalog.OPTIONS.find((x) => x.id === o.id);
  return c?.climateKey || c?.arrivalAirport || o.id;
}

function isOpenWarmBeach(report) {
  const p = report?.profile || {};
  const prefs = p.preferences || {};
  if ((prefs.destinations || []).length) return false;
  const beachy = (prefs.activities || []).includes('beach') || /\bbeach/i.test(p.rawRequest || '');
  return beachy && (prefs.weather === 'warm' || /\bwarm|sun|tropical/i.test(p.rawRequest || '') || beachy);
}

/**
 * For an open warm-beach request: keeps the best option of each destination, so the short report
 * shows different places. The order (the engine's ranking) is unchanged. Otherwise the report as is.
 */
function diverseReport(report) {
  if (!isOpenWarmBeach(report)) return report;
  const seen = new Set();
  const options = (report.options || []).filter((o) => {
    const k = destinationKey(o);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return options.length === (report.options || []).length ? report : { ...report, options };
}

// Popular warm beaches for winter the app has no researched data for yet. Link-only: no prices.
const OTHER_BEACHES = [
  { name: 'Punta Cana, Dominican Republic', airport: 'PUJ', hotels: 'Punta Cana' },
  { name: 'Montego Bay, Jamaica', airport: 'MBJ', hotels: 'Montego Bay, Jamaica' },
  { name: 'Puerto Vallarta, Mexico', airport: 'PVR', hotels: 'Puerto Vallarta' },
];

function otherBeachPlaces(report) {
  if (!isOpenWarmBeach(report)) return [];
  if ((report.profile?.preferences?.exclusions || []).some((x) => ['mexico', 'caribbean'].includes(x))) return [];
  const from = report.profile?.origin?.airport || null;
  return OTHER_BEACHES.map((b) => ({
    name: b.name,
    flightsUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights${from ? ` from ${from}` : ''} to ${b.airport}`)}`,
    hotelsUrl: `https://www.google.com/travel/hotels/${encodeURIComponent(b.hotels)}`,
  }));
}

function otherBeachPlacesHtml(report, esc) {
  const places = otherBeachPlaces(report);
  if (!places.length) return '';
  return `<section class="other-beaches" aria-labelledby="ob-title"><h3 id="ob-title">More warm beaches to compare</h3>
  <p class="small">We have not researched these yet, so we show no prices. Check flights and hotels on these sites.</p>
  <ul class="ob-list">${places.map((p) => `<li><strong>${esc(p.name)}</strong> <span class="ob-links"><a href="${esc(p.flightsUrl)}" target="_blank" rel="noopener">Flights ↗</a> <a href="${esc(p.hotelsUrl)}" target="_blank" rel="noopener">Hotels ↗</a></span></li>`).join('')}</ul></section>`;
}

/* ---------- travel profile: dream vacations ---------- */

/** The dream vacation an option matches, if any (word match on the option's name and regions). */
function dreamMatch(o, dreams = []) {
  if (!dreams.length) return null;
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const hay = norm(`${o.shortName} ${o.name} ${(o.regions || []).join(' ')}`);
  return dreams.find((d) => norm(d).split(/[^a-z]+/).filter((w) => w.length >= 4 && !['trip', 'vacation', 'beach', 'resort', 'with', 'from', 'some', 'week', 'days'].includes(w)).some((w) => hay.includes(w))) || null;
}

module.exports = {
  plainRecommendation,
  budgetTable, budgetTableHtml, rowHelp, totalStatus, flightsSearchUrl, stayPriceLink, plainBudgetLine, hotelLimit, hotelLimitText, mainPriceUnconfirmed,
  cardPhoto, diverseReport, isOpenWarmBeach, otherBeachPlaces, otherBeachPlacesHtml, dreamMatch, STATE_LABEL,
};
