/**
 * Evidence and price verification engine (spec section 7).
 *
 * Every price is a PriceObservation:
 *   { amount, currency, basis, status, provider, sourceUrl, observedAt, maxAgeDays,
 *     taxesIncluded, appliesTo, note, mandatory }
 * basis: per_person | per_room | total | per_person_per_night | per_room_per_night | per_ride | per_bag_one_way | per_day
 *
 * Statuses (never upgraded — an estimate can never become verified):
 *   VERIFIED_LIVE  current provider result for the requested dates, party and product
 *   ADVERTISED     published price; exact requested inventory not confirmed
 *   ESTIMATED      planning estimate, published policy rate or calculation
 *   UNVERIFIED     price or availability could not be established
 *   UNAVAILABLE    provider says the product is unavailable
 */

const STATUS = {
  VERIFIED_LIVE: 'VERIFIED_LIVE',
  ADVERTISED: 'ADVERTISED',
  ESTIMATED: 'ESTIMATED',
  UNVERIFIED: 'UNVERIFIED',
  UNAVAILABLE: 'UNAVAILABLE',
};

const STATUS_LABEL = {
  // Test 5.1 (2026-12-03): plain words for customers; the status codes stay the same.
  VERIFIED_LIVE: 'Live price',
  ADVERTISED: 'Advertised price',
  ESTIMATED: 'Our estimate',
  UNVERIFIED: 'Price not confirmed',
  UNAVAILABLE: 'Not available',
};

// Higher = more trustworthy. Used to compute the weakest link of a total.
const STATUS_RANK = { VERIFIED_LIVE: 4, ADVERTISED: 3, ESTIMATED: 2, UNVERIFIED: 1, UNAVAILABLE: 0 };

const BASES = ['per_person', 'per_room', 'total', 'per_person_per_night', 'per_room_per_night', 'per_ride', 'per_bag_one_way', 'per_day'];

function ageDays(observedAt, now = Date.now()) {
  if (!observedAt) return null;
  const t = new Date(observedAt).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((now - t) / 86400000);
}

/**
 * Applies freshness rules. A VERIFIED_LIVE price older than its maxAgeDays is no longer current
 * for booking: it is shown as ADVERTISED ("was live on <date>, refresh"). Other statuses keep
 * their status but are flagged stale. Never upgrades a status.
 */
function assess(obs, { now = Date.now() } = {}) {
  if (!obs) return null;
  const status = STATUS[obs.status] ? obs.status : STATUS.UNVERIFIED;
  const age = ageDays(obs.observedAt, now);
  const maxAge = Number.isFinite(obs.maxAgeDays) ? obs.maxAgeDays : status === STATUS.VERIFIED_LIVE ? 1 : 30;
  const stale = age != null && age > maxAge;
  let effectiveStatus = status;
  if (status === STATUS.VERIFIED_LIVE && stale) effectiveStatus = STATUS.ADVERTISED;
  if ((obs.amount == null || !Number.isFinite(obs.amount)) && status !== STATUS.UNAVAILABLE) effectiveStatus = STATUS.UNVERIFIED;
  const refreshBy = obs.observedAt ? new Date(new Date(obs.observedAt).getTime() + maxAge * 86400000).toISOString() : null;
  return { ...obs, status, effectiveStatus, ageDays: age, stale, refreshBy, label: STATUS_LABEL[effectiveStatus] };
}

/**
 * Several observations for the same item (e.g. two providers' fares). Returns the one to budget
 * with plus any discrepancy. Policy: prefer the most trustworthy fresh status; among equals, use
 * the customer's own quote, else the HIGHER amount (conservative for budgeting), and report the spread.
 */
function reconcile(observations, { now = Date.now() } = {}) {
  const assessed = (observations || []).filter(Boolean).map((o) => assess(o, { now }));
  const priced = assessed.filter((o) => o.amount != null && Number.isFinite(o.amount));
  if (priced.length === 0) return { chosen: assessed[0] || null, discrepancy: null, all: assessed };
  const bestRank = Math.max(...priced.map((o) => STATUS_RANK[o.effectiveStatus]));
  const top = priced.filter((o) => STATUS_RANK[o.effectiveStatus] === bestRank);
  // A quote the customer got for their own trip is more specific than any general price, so it
  // is always used (newest first), even while it is CUSTOMER_PROVIDED and unverified (Customer
  // Test 1, 2026-12-03). Its own label stays on the line. Otherwise the higher amount is used.
  const quotes = priced.filter((o) => o.customerQuote);
  const chosen = quotes.length
    ? quotes.reduce((a, b) => (String(b.observedAt) > String(a.observedAt) ? b : a))
    : top.reduce((a, b) => (b.amount > a.amount ? b : a));
  const amounts = priced.map((o) => o.amount);
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  const discrepancy = priced.length > 1 && max - min > 0.005
    ? { min, max, providers: priced.map((o) => ({ provider: o.provider, amount: o.amount, status: o.effectiveStatus, sourceUrl: o.sourceUrl })), note: `Providers disagree: ${priced.map((o) => `${o.provider} ${o.currency} ${o.amount}`).join(' vs ')}. ${chosen.customerQuote ? 'Using your quote.' : 'Budgeting with the higher figure.'}` }
    : null;
  return { chosen, discrepancy, all: assessed };
}

function weakestStatus(statuses) {
  if (!statuses.length) return STATUS.UNVERIFIED;
  return statuses.reduce((a, b) => (STATUS_RANK[b] < STATUS_RANK[a] ? b : a));
}

/**
 * Plain words for any status code or "Unverified - reason" text shown to customers (Test 5.1).
 * Data keeps its codes; only what is displayed changes.
 */
const PLAIN = { VERIFIED_LIVE: 'Live price', VERIFIED: 'Live price', ADVERTISED: 'Advertised price', ESTIMATED: 'Our estimate', UNVERIFIED: 'Price not confirmed', UNAVAILABLE: 'Not available' };
function plainLabel(text) {
  if (text == null || text === '') return text;
  const t = String(text);
  if (PLAIN[t]) return PLAIN[t];
  if (t === 'Unverified') return 'Not confirmed yet';
  return t.replace(/^Unverified\s*[—-]\s*/, 'Not confirmed yet: ');
}

module.exports = { plainLabel, STATUS, STATUS_LABEL, STATUS_RANK, BASES, assess, reconcile, weakestStatus, ageDays };
