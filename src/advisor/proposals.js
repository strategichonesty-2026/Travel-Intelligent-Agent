/**
 * Travel Advisor Quote Comparison (Phase 1, approved 2026-12-03).
 *
 * A "proposal" is a whole package a travel advisor (for example Linda) offered: what it is, the
 * price, what the price includes, cancellation and payment terms. TIA runs it through the SAME cost
 * engine as its own research, so the comparison shows the costs the proposal leaves out (flights,
 * transfers, gratuities, port taxes...), anything still unpriced, the price status of every line,
 * and the total, next to TIA's own research for the same trip and TIA's recommended trip.
 *
 * Rules:
 *   - The advisor's price is CUSTOMER_PROVIDED: UNVERIFIED until the customer confirms it, then
 *     ADVERTISED (a quote). Never VERIFIED_LIVE. A pasted quote is read by quoteText.js.
 *   - Items the proposal says are included cost nothing extra and say so; everything else is
 *     added with its own status, exactly as in the trip report.
 *   - Missing cancellation terms are shown as "not stated", never assumed.
 *   - Proposals belong to one trip, are visible only to its owner and never appear on share links.
 */

const { calculateTripCost } = require('./costCalculator');
const { STATUS } = require('./evidence');
const { applyQuotes } = require('./quotes');

const MAX_PROPOSALS_PER_TRIP = 20;
const TYPES = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Hotel stay' };
const INCLUDE_CHOICES = {
  flights: 'Flights',
  bags: 'Checked bags',
  transfers: 'Airport and port transfers',
  port_taxes: 'Taxes and port fees',
  service_charge: 'Gratuities / service charges',
  pre_cruise_hotel: 'Hotel the night before sailing',
  drinks: 'Drinks package',
  wifi: 'Wi-Fi',
  excursions: 'Excursions',
  insurance: 'Travel insurance',
};

function cleanUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}

function text(v, max) {
  return String(v || '').trim().slice(0, max);
}

/** Checks form input. researchOptions = the trip's researched options (for "based on"). */
function validate(input, researchOptions, { now = new Date() } = {}) {
  const b = input || {};
  const title = text(b.title, 120);
  if (!title) return { ok: false, error: 'Give the proposal a short name, for example "Carnival Breeze balcony, Jan 11".' };
  const provider = text(b.provider, 80);
  if (!provider) return { ok: false, error: 'Say who made the proposal.' };
  const base = (researchOptions || []).find((o) => o.id === b.basedOn) || null;
  if (b.basedOn && !['other', 'auto'].includes(b.basedOn) && !base) return { ok: false, error: 'Pick which TIA option it matches, or "Something else".' };
  const type = base ? base.type : b.type;
  if (!TYPES[type]) return { ok: false, error: 'Pick the kind of trip.' };
  const arrivalAirport = base ? base.arrivalAirport : String(b.arrivalAirport || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(arrivalAirport)) return { ok: false, error: 'Enter the 3-letter airport you would fly to, for example MIA.' };
  const nights = Number(b.nights || base?.nights);
  if (!Number.isInteger(nights) || nights < 1 || nights > 30) return { ok: false, error: 'Enter the number of nights (1 to 30).' };
  const amount = Number(String(b.amount || '').replace(/[$,\s]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return { ok: false, error: 'Enter the quoted price as a number.' };
  if (!['total', 'per_person'].includes(b.basis)) return { ok: false, error: 'Say whether the price is the total or per person.' };
  const currency = ['USD', 'CAD', 'EUR', 'MXN'].includes(b.currency) ? b.currency : 'USD';
  const today = now.toISOString().slice(0, 10);
  const quotedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(b.quotedOn || '')) ? String(b.quotedOn) : today;
  if (quotedOn > today) return { ok: false, error: 'The quote date cannot be in the future.' };
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.startDate || '')) ? String(b.startDate) : null;
  const finalPaymentDue = /^\d{4}-\d{2}-\d{2}$/.test(String(b.finalPaymentDue || '')) ? String(b.finalPaymentDue) : null;
  if (b.sourceUrl && !cleanUrl(b.sourceUrl)) return { ok: false, error: 'The link must start with https:// or http://.' };
  const raw = Array.isArray(b.includes) ? b.includes : b.includes ? [b.includes] : [];
  const includes = [...new Set(raw.map(String).filter((k) => INCLUDE_CHOICES[k]))];
  return {
    ok: true,
    proposal: {
      title, provider, basedOn: base ? base.id : 'other', type, arrivalAirport, nights, startDate,
      amount, currency, basis: b.basis, includes,
      cancellation: text(b.cancellation, 400),
      deposit: text(b.deposit, 200),
      finalPaymentDue,
      quotedOn,
      sourceUrl: cleanUrl(b.sourceUrl),
      note: text(b.note, 300),
      confirmed: b.confirmed === 'yes' || b.confirmed === true,
      // From a pasted quote: what was read from it and what it does not say (Customer Test 1).
      pasted: b.pasted ? { text: text(b.pasted, 4000), found: b.pastedFound || null, missing: Array.isArray(b.pastedMissing) ? b.pastedMissing.slice(0, 20) : [] } : null,
      enteredAt: now.toISOString(),
    },
  };
}

/** A plain option for a proposal that matches nothing TIA researched (planning figures only). */
function genericOption(p) {
  const fees = [];
  if (p.type === 'cruise') {
    fees.push({ key: 'service_charge', label: 'Daily gratuities', amount: 17, currency: 'USD', basis: 'per_person_per_night', status: STATUS.ESTIMATED, provider: 'App planning figure (typical cruise gratuity)', sourceUrl: null, observedAt: null, maxAgeDays: 100000, planningAllowance: true, note: 'Typical daily cruise gratuity per guest; the cruise line sets the real rate.' });
  }
  if (p.type === 'beach_hotel') {
    fees.push({ key: 'meals', label: 'Meals (not included)', amount: 60, currency: 'USD', basis: 'per_person_per_night', status: STATUS.ESTIMATED, provider: 'App planning allowance', sourceUrl: null, observedAt: null, maxAgeDays: 100000, mandatory: true, planningAllowance: true, note: 'Planning allowance for meals per person per day (not a quote).' });
  }
  return {
    id: 'proposal-other', type: p.type, name: p.title, shortName: p.title, operator: p.provider,
    nights: p.type === 'cruise' ? p.nights : undefined, defaultNights: p.nights,
    arrivalAirport: p.arrivalAirport, flightRoute: p.arrivalAirport,
    included: [], feeObservations: fees, accommodationOptions: [],
  };
}

function proposalObservation(p) {
  return {
    amount: p.amount, currency: p.currency, basis: p.basis, status: p.confirmed ? STATUS.ADVERTISED : STATUS.UNVERIFIED,
    provider: `Proposal from ${p.provider}`, sourceUrl: p.sourceUrl,
    observedAt: `${p.quotedOn}T12:00:00.000Z`, maxAgeDays: 14, customerQuote: true, customerProvided: true,
    taxesIncluded: p.includes.includes('port_taxes') ? true : null,
    note: `Package price quoted on ${p.quotedOn}. Confirm it is still valid before paying.`,
  };
}

/** Cost of one proposal through the shared engine. */
function costProposal(p, trip) {
  const research = applyQuotes(trip.research, trip.quotes || []);
  const result = (research?.results || []).find((r) => r.option.id === p.basedOn) || null;
  const option = JSON.parse(JSON.stringify(result ? result.option : genericOption(p)));
  option.accommodationOptions = [{ id: 'proposal', label: p.title, tags: [], price: proposalObservation(p) }];
  option.includedKeys = p.includes.flatMap((k) => (k === 'service_charge' ? ['service_charge', 'tips'] : [k]));
  if (p.type === 'cruise') option.nights = p.nights;
  const flightObservation = p.includes.includes('flights') ? null : (result?.flight?.observation || null);
  return calculateTripCost({ option, accommodationId: 'proposal', profile: trip.profile, flightObservation, nights: p.nights });
}

/** TIA's own cost for the option a proposal is based on (its recommended room or cabin). */
function tiaCostFor(optionId, report) {
  const o = (report?.options || []).find((x) => x.id === optionId);
  return o ? { option: o, cost: o.cost } : null;
}

function summarize(cost) {
  const counted = cost.lines.filter((l) => !l.optional);
  return {
    total: cost.total,
    totalLabel: cost.totalLabel,
    range: cost.range,
    status: cost.status,
    remaining: cost.remaining,
    remainingLabel: cost.remainingLabel,
    complete: cost.complete,
    headline: cost.headline,
    missing: cost.missing,
    byStatus: cost.byStatus,
    includedByPackage: counted.filter((l) => l.included).map((l) => l.label),
    addedByTia: counted.filter((l) => !l.included && l.key !== 'accommodation' && l.total != null && l.total > 0).map((l) => ({ key: l.key, label: l.label, total: l.total, status: l.status, note: l.note })),
  };
}

/**
 * Builds the comparison for every proposal on a trip:
 * [{ index, proposal, cost, summary, sameTrip: {name, summary} | null, cancellationStated, warnings[] }]
 * plus TIA's recommended option for reference.
 */
function compare(trip) {
  if (!trip?.research || !Array.isArray(trip.proposals) || !trip.proposals.length) return null;
  const report = trip.report;
  const rec = (report.options || []).find((o) => o.id === report.recommendation?.optionId) || report.options?.[0] || null;
  const rows = trip.proposals.map((p, index) => {
    const cost = costProposal(p, trip);
    const same = p.basedOn !== 'other' ? tiaCostFor(p.basedOn, report) : null;
    const warnings = [];
    if (!p.cancellation) warnings.push('Cancellation terms not stated. Ask before paying a deposit.');
    if (!cost.complete) warnings.push(`Still needs a price: ${cost.missing.map((m) => m.label).join(', ')}.`);
    if (p.type === 'cruise' && !p.includes.includes('port_taxes')) warnings.push('Ask whether taxes and port fees are included in the fare.');
    const ageDays = Math.floor((Date.now() - new Date(`${p.quotedOn}T12:00:00Z`).getTime()) / 86400000);
    if (ageDays > 14) warnings.push(`This quote is ${ageDays} days old. Ask whether the price still holds.`);
    return {
      index, proposal: p, cost, summary: summarize(cost),
      sameTrip: same ? { name: `${same.option.shortName} (${same.cost.accommodationLabel})`, summary: summarize(same.cost) } : null,
      cancellationStated: Boolean(p.cancellation), warnings,
    };
  });
  return {
    rows,
    recommended: rec ? { id: rec.id, name: `${rec.shortName} (${rec.cost.accommodationLabel})`, summary: summarize(rec.cost) } : null,
  };
}

module.exports = { validate, compare, costProposal, genericOption, TYPES, INCLUDE_CHOICES, MAX_PROPOSALS_PER_TRIP };
