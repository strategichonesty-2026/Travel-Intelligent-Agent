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

function budgetTableHtml(o, esc) {
  const t = budgetTable(o);
  if (!t) return '';
  const cell = (r) => (r.amount == null ? '<span class="muted">Not priced yet</span>' : `${r.partial || r.atLeast ? 'at least ' : r.state === 'estimate' ? 'about ' : ''}${esc(money(r.amount, t.currency))}`);
  const tag = (s) => `<span class="bt-tag bt-${esc(s)}">${esc(STATE_LABEL[s])}</span>`;
  const dates = o.dates?.start && o.dates?.end ? `${shortDate(o.dates.start)} to ${shortDate(o.dates.end)}` : null;
  const example = dates && o.dates?.note && /Example dates/.test(o.dates.note);
  return `<div class="budget-table" data-budget-table="${esc(o.id)}"><table class="simple bt" aria-label="Budget for ${esc(o.shortName)}"><thead><tr><th scope="col">Cost</th><th scope="col" class="num">Amount</th><th scope="col">Price</th></tr></thead><tbody>
  ${t.rows.map((r) => `<tr data-row="${esc(r.id)}" data-state="${esc(r.state)}"><th scope="row">${esc(r.label)}</th><td class="num">${cell(r)}</td><td>${tag(r.state)}</td></tr>`).join('')}
  <tr class="bt-total" data-row="total" data-state="${esc(t.total.state)}"><th scope="row">Total for everyone</th><td class="num"><strong>${cell(t.total)}</strong></td><td>${tag(t.total.state)}</td></tr>
  </tbody></table>
  ${example ? `<p class="small muted bt-dates">Example dates: ${esc(dates)}.</p>` : ''}
  <details class="simple-more"><summary>What do Verified, Estimate and Missing mean?</summary><p class="small">Verified: a live price for your dates. Estimate: our planning figure, or a published price for other dates. Missing: no price found yet.${example ? ' These are example dates, not dates you chose. Prices change by date.' : ''}</p></details></div>`;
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
 * Replacement for a "Good news ... within budget" line when the option that "fits" still has an
 * estimated or missing main price. Returns null when the original line is already accurate.
 */
function plainBudgetLine(report, original) {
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
  budgetTable, budgetTableHtml, plainBudgetLine, hotelLimit, hotelLimitText, mainPriceUnconfirmed,
  cardPhoto, diverseReport, isOpenWarmBeach, otherBeachPlaces, otherBeachPlacesHtml, dreamMatch, STATE_LABEL,
};
