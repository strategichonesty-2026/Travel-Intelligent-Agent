/**
 * Full vacation cost calculator (spec section 8). One shared engine for cruises, resorts and
 * hotel stays. Works on PriceObservations (evidence.js) and never hides a missing number:
 *
 * - Converts every line to the party total from its basis (per person, per room, per night...).
 * - Skips anything the product already includes (no double counting) and removes duplicate keys.
 * - Lines in another currency are NOT converted (no verified FX source); they are excluded from
 *   the total and marked UNVERIFIED with an explanation.
 * - Essential lines with no trustworthy amount make the total "incomplete": the dashboard then
 *   says "at least $X" and budget remaining is "at most $Y", never a confident number.
 * - Optional items (insurance, excursions) are listed separately and only added when selected.
 * - A contingency buffer is added on top of the known essential subtotal.
 */

const { STATUS, assess, reconcile, weakestStatus } = require('./evidence');
const { PLANNING_ALLOWANCES, FLIGHT_REFERENCES, BAG_FEES } = require('../data/advisorCatalog');

function round2(n) {
  return Math.round(n * 100) / 100;
}

function rooms(party) {
  // Two adults per room; children share with adults.
  return Math.max(1, Math.ceil((party.adults || 1) / 2));
}

/** Multiplier from a price basis to the whole-party total. */
function multiplier(basis, ctx) {
  const people = (ctx.party.adults || 0) + (ctx.party.children || 0);
  switch (basis) {
    case 'per_person': return people;
    case 'per_room': return rooms(ctx.party);
    case 'total': return 1;
    case 'per_person_per_night': return people * ctx.nights;
    case 'per_room_per_night': return rooms(ctx.party) * ctx.nights;
    case 'per_ride': return ctx.rides;
    case 'per_bag_one_way': return ctx.bags * 2;
    case 'per_day': return ctx.nights;
    default: return null;
  }
}

/**
 * Test 5.1 (2026-12-03): the shown calculation must be exactly the one used. A unit price keeps
 * its cents ($18.50, never a rounded $19), the quantity says what it counts (2 people × 7
 * nights), and the line total is unit × quantity to the cent.
 */
function exactMoney(n, currency = 'USD') {
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  const body = whole ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency === 'USD' ? '$' : `${currency} `}${body}`;
}

const BASIS_TEXT = { per_person: 'per person', per_room: 'per room', total: 'in total', per_person_per_night: 'per person per night', per_room_per_night: 'per room per night', per_ride: 'per ride', per_bag_one_way: 'per bag, each way', per_day: 'per day' };

/** What the multiplier counts, in words: "2 people × 7 nights". */
function quantityParts(basis, ctx) {
  const people = (ctx.party.adults || 0) + (ctx.party.children || 0);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  switch (basis) {
    case 'per_person': return [n(people, 'person', 'people')];
    case 'per_room': return [n(rooms(ctx.party), 'room', 'rooms')];
    case 'total': return [];
    case 'per_person_per_night': return [n(people, 'person', 'people'), n(ctx.nights, 'night', 'nights')];
    case 'per_room_per_night': return [n(rooms(ctx.party), 'room', 'rooms'), n(ctx.nights, 'night', 'nights')];
    case 'per_ride': return [n(ctx.rides, 'ride', 'rides')];
    case 'per_bag_one_way': return [n(ctx.bags, 'bag', 'bags'), '2 flights'];
    case 'per_day': return [n(ctx.nights, 'day', 'days')];
    default: return [];
  }
}

function calcText(unit, basis, ctx, total, currency) {
  const qty = quantityParts(basis, ctx);
  return `${exactMoney(unit, currency)} ${BASIS_TEXT[basis] || basis.replace(/_/g, ' ')}${qty.length ? ` × ${qty.join(' × ')}` : ''} = ${exactMoney(total, currency)}`;
}

function lineFrom({ key, label, group, observations, ctx, mandatory = true, included = false, optional = false, quantityNote }) {
  const { chosen, discrepancy } = reconcile(observations);
  const base = { key, label, group, mandatory, optional, included, discrepancy, quantityNote: quantityNote || null };
  if (included) {
    return { ...base, status: STATUS.ESTIMATED, total: 0, evidence: chosen, note: 'Included in the package price.' };
  }
  if (!chosen || chosen.amount == null) {
    return { ...base, status: chosen?.effectiveStatus === STATUS.UNAVAILABLE ? STATUS.UNAVAILABLE : STATUS.UNVERIFIED, total: null, evidence: chosen, note: chosen?.note || 'No price found.' };
  }
  if (chosen.currency !== ctx.currency) {
    return { ...base, status: STATUS.UNVERIFIED, total: null, evidence: chosen, note: `Price is in ${chosen.currency}; not converted to ${ctx.currency} (no verified exchange rate).` };
  }
  const m = multiplier(chosen.basis, ctx);
  if (m == null) return { ...base, status: STATUS.UNVERIFIED, total: null, evidence: chosen, note: `Unknown price basis "${chosen.basis}".` };
  const total = round2(chosen.amount * m);
  return {
    ...base,
    status: chosen.effectiveStatus,
    unitAmount: chosen.amount,
    basis: chosen.basis,
    multiplier: m,
    quantity: quantityParts(chosen.basis, ctx),
    calc: calcText(chosen.amount, chosen.basis, ctx, total, ctx.currency),
    total,
    evidence: chosen,
    note: chosen.note || null,
  };
}

function allowance(key, ctx) {
  const a = PLANNING_ALLOWANCES[key];
  return { amount: a.amount, currency: 'USD', basis: a.basis, status: STATUS.ESTIMATED, provider: 'App planning allowance (not a quote)', sourceUrl: null, observedAt: null, maxAgeDays: 100000, note: a.note, planningAllowance: true, _ctx: ctx };
}

/**
 * Builds the cost breakdown for one option + accommodation choice.
 * params: { option, accommodationId, profile, flightObservation (optional live/advertised), selections: { insurance, excursions } }
 */
function calculateTripCost({ option, accommodationId, profile, flightObservation = null, selections = {}, nights: nightsOverride, now = Date.now() }) {
  const party = { adults: profile.travelers?.adults || 1, children: profile.travelers?.children || 0 };
  const people = party.adults + party.children;
  const nights = nightsOverride || option.nights || profile.dates?.nights || option.defaultNights || 4;
  const currency = profile.budget?.currency || 'USD';
  const isCruise = option.type === 'cruise';
  const preCruiseNights = isCruise ? 1 : 0;
  // Rides: airport->hotel->port->airport for cruises (3), airport<->hotel for stays (2).
  const ctx = { party, nights, currency, rides: isCruise ? 3 : 2, bags: party.adults, preNights: preCruiseNights };
  const accommodation = option.accommodationOptions.find((a) => a.id === accommodationId) || option.accommodationOptions[0];
  const included = new Set((option.included || []).map((s) => s.toLowerCase()));
  const includes = (word) => [...included].some((s) => s.includes(word));

  const lines = [];

  // Flights
  const flightRef = FLIGHT_REFERENCES[`${profile.origin?.airport || 'MSP'}-${option.flightRoute}`];
  // Extra flight evidence: recent advertised fares (Travelpayouts) and quotes the customer entered.
  const flightObs = [flightObservation, ...(option.extraFlightObservations || []), flightRef].filter(Boolean);
  lines.push(lineFrom({
    key: 'flights', label: `Round-trip flights ${profile.origin?.airport || '?'} ⇄ ${option.flightRoute}`, group: 'Transport', ctx,
    observations: flightObs.length ? (flightObservation && flightObservation.status === STATUS.VERIFIED_LIVE ? [flightObservation] : flightObs) : [{ amount: null, status: STATUS.UNVERIFIED, provider: 'No flight data', note: `No flight price available for ${profile.origin?.airport || 'your airport'} to ${option.flightRoute}.` }],
    quantityNote: `${people} traveler${people > 1 ? 's' : ''}`,
  }));

  // Checked bags: only when the flight figure is a basic fare (references are basic fares).
  if (!flightObservation || flightObservation.status !== STATUS.VERIFIED_LIVE || !flightObservation.bagsIncluded) {
    lines.push(lineFrom({ key: 'bags', label: 'Checked bags (1 per adult, each way)', group: 'Transport', ctx, observations: [BAG_FEES.basic_carrier], quantityNote: `${ctx.bags} bag(s) × 2 flights` }));
  }

  // Accommodation / fare
  lines.push(lineFrom({
    key: 'accommodation',
    label: isCruise ? `Cruise fare — ${accommodation.label}` : `${option.type === 'all_inclusive_resort' ? 'All-inclusive stay' : 'Hotel'} — ${accommodation.label}, ${nights} nights`,
    group: isCruise ? 'Cruise' : 'Stay', ctx, observations: [accommodation.price, ...(accommodation.extraObservations || [])],
    quantityNote: isCruise ? `${people} guest${people > 1 ? 's' : ''}` : `${rooms(party)} room(s) × ${nights} nights`,
  }));

  // Product fees (gratuities, tourist fees, meals...)
  const seen = new Set(lines.map((l) => l.key));
  for (const fee of option.feeObservations || []) {
    if (seen.has(fee.key)) continue; // never charge the same item twice
    seen.add(fee.key);
    lines.push(lineFrom({ key: fee.key, label: fee.label, group: isCruise ? 'Cruise' : 'Stay', ctx, observations: [fee, ...(fee.extraObservations || [])], mandatory: fee.mandatory !== false }));
  }
  if (isCruise && !seen.has('port_taxes')) {
    const taxesUnclear = accommodation.price?.taxesIncluded !== true;
    lines.push(lineFrom({
      key: 'port_taxes', label: 'Taxes and port fees', group: 'Cruise', ctx,
      observations: [{ amount: taxesUnclear ? null : 0, currency, basis: 'per_person', status: taxesUnclear ? STATUS.UNVERIFIED : STATUS.ADVERTISED, provider: accommodation.price?.provider, sourceUrl: accommodation.price?.sourceUrl, observedAt: accommodation.price?.observedAt, note: taxesUnclear ? 'Not confirmed whether the fare includes taxes and port fees. Check at booking.' : 'Included in the advertised fare.' }],
    }));
  }

  // Pre-cruise hotel
  if (isCruise) {
    const ctxPre = { ...ctx, nights: preCruiseNights };
    lines.push(lineFrom({ key: 'pre_cruise_hotel', label: 'Hotel the night before sailing', group: 'Stay', ctx: ctxPre, observations: [allowance('pre_cruise_hotel_per_room_night')], quantityNote: `${rooms(party)} room × 1 night` }));
  }

  // Transfers, one line per leg (Phase 1). A per-option figure in option.transferCosts (with its own
  // status and source) replaces the generic planning allowance for that leg.
  const legs = isCruise
    ? [['transfer_airport_hotel', 'Transfer: airport → hotel (night before sailing)'], ['transfer_hotel_port', 'Transfer: hotel → cruise port'], ['transfer_port_airport', 'Transfer: cruise port → airport']]
    : [['transfer_airport_hotel', 'Transfer: airport → hotel'], ['transfer_hotel_airport', 'Transfer: hotel → airport']];
  for (const [key, label] of legs) {
    const specific = option.transferCosts?.[key];
    lines.push(lineFrom({
      key, label, group: 'Transport', ctx: { ...ctx, rides: 1 },
      observations: [specific || allowance('airport_transfer_per_ride'), ...(option.transferObservations?.[key] || [])],
      included: includes('transfer'), quantityNote: '1 ride for the group',
    }));
  }

  // Meals and drinks not included (cruise and all-inclusive include meals; hotel stays add a meals line via feeObservations)
  if (option.type === 'all_inclusive_resort') {
    lines.push(lineFrom({ key: 'tips', label: 'Tips at the resort (optional but customary)', group: 'Extras', ctx, observations: [allowance('resort_tips_per_person_per_night')] }));
  }

  // Spending money
  lines.push(lineFrom({ key: 'spending', label: 'Spending money (snacks, souvenirs, extras)', group: 'Extras', ctx: { ...ctx, nights: nights + preCruiseNights }, observations: [allowance('spending_per_person_per_day')] }));

  // A travel advisor's package can include items the app would otherwise add (flights, transfers,
  // taxes, gratuities...). Those lines are kept but cost nothing extra, and say so.
  const coveredKeys = new Set(option.includedKeys || []);
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const covered = coveredKeys.has(l.key) || (coveredKeys.has('transfers') && l.key.startsWith('transfer_'));
    if (covered && !l.included) lines[i] = { ...l, included: true, total: 0, status: STATUS.ADVERTISED, note: 'Included in the package price you were quoted.' };
  }

  const essential = lines.filter((l) => !l.optional);
  const knownSubtotal = round2(essential.reduce((s, l) => s + (l.total || 0), 0));
  const contingencyRate = PLANNING_ALLOWANCES.contingency_rate.rate;
  lines.push({ key: 'contingency', label: `Contingency (${Math.round(contingencyRate * 100)}% of known costs)`, group: 'Extras', mandatory: true, optional: false, status: STATUS.ESTIMATED, total: round2(knownSubtotal * contingencyRate), calc: `${Math.round(contingencyRate * 100)}% of ${exactMoney(knownSubtotal, currency)} known costs = ${exactMoney(round2(knownSubtotal * contingencyRate), currency)}`, note: PLANNING_ALLOWANCES.contingency_rate.note });

  // Optional items
  const optionalLines = [];
  // An advertised tour price (Viator) or a quote outranks the planning allowance in reconcile().
  optionalLines.push(lineFrom({ key: 'excursions', label: 'One excursion each', group: 'Optional', ctx, observations: [allowance('excursion_per_person'), ...(option.excursionObservations || [])], optional: true, mandatory: false }));
  optionalLines.push(lineFrom({ key: 'seats', label: 'Choosing seats on the flights', group: 'Optional', ctx, observations: [allowance('seat_selection_per_person')], optional: true, mandatory: false }));
  if (isCruise) {
    optionalLines.push(lineFrom({ key: 'wifi', label: 'Wi-Fi on the ship', group: 'Optional', ctx, observations: [allowance('cruise_wifi_per_person_per_day')], optional: true, mandatory: false, included: includes('wi-fi') || includes('wifi') }));
    optionalLines.push(lineFrom({ key: 'drinks', label: 'Drinks not included in the fare', group: 'Optional', ctx, observations: [allowance('cruise_drinks_per_person_per_day')], optional: true, mandatory: false, included: includes('drinks package') }));
  }
  if (option.type === 'beach_hotel') {
    optionalLines.push(lineFrom({ key: 'rental_car', label: 'Rental car', group: 'Optional', ctx, observations: [allowance('rental_car_per_day')], optional: true, mandatory: false, quantityNote: `${nights} days` }));
    optionalLines.push(lineFrom({ key: 'car_fuel', label: 'Fuel and parking for the rental car', group: 'Optional', ctx, observations: [allowance('car_fuel_and_parking_per_day')], optional: true, mandatory: false, quantityNote: `${nights} days` }));
  }
  const insuranceAmount = round2((knownSubtotal) * PLANNING_ALLOWANCES.travel_insurance_rate.rate);
  optionalLines.push({ key: 'insurance', label: 'Travel insurance', group: 'Optional', optional: true, mandatory: false, status: STATUS.ESTIMATED, total: insuranceAmount, calc: `${Math.round(PLANNING_ALLOWANCES.travel_insurance_rate.rate * 100)}% of ${exactMoney(knownSubtotal, currency)} known costs = ${exactMoney(insuranceAmount, currency)}`, note: PLANNING_ALLOWANCES.travel_insurance_rate.note });

  for (let i = 0; i < optionalLines.length; i += 1) {
    const l = optionalLines[i];
    if (coveredKeys.has(l.key) && !l.included) optionalLines[i] = { ...l, included: true, total: 0, status: STATUS.ADVERTISED, note: 'Included in the package price you were quoted.' };
  }

  // selections: { insurance, excursions, seats, wifi, drinks, rental_car } (car fuel follows the car).
  const isSelected = (l) => Boolean(selections[l.key] || (l.key === 'car_fuel' && selections.rental_car));
  const selected = optionalLines.filter(isSelected);
  const counted = [...lines, ...selected];
  const total = round2(counted.reduce((s, l) => s + (l.total || 0), 0));
  const missing = counted.filter((l) => l.mandatory && l.total == null);
  const statusOfTotal = missing.length ? STATUS.UNVERIFIED : weakestStatus(counted.filter((l) => l.total).map((l) => l.status));

  const budgetTotal = profile.budget?.amount == null ? null : profile.budget.scope === 'per_person' ? profile.budget.amount * people : profile.budget.amount;
  // Without the main price (fare/room or flights) a "remaining budget" figure would mislead.
  const coreMissing = missing.some((l) => l.key === 'accommodation' || l.key === 'flights');
  const remaining = budgetTotal == null || coreMissing ? null : round2(budgetTotal - total);

  // Potential total range: the low end is the total above; the high end adds every optional extra
  // not chosen yet. Unpriced essentials make the high end unknown, never a guessed number.
  const unselected = optionalLines.filter((l) => !isSelected(l));
  const optionalExtra = round2(unselected.reduce((s, l) => s + (l.total || 0), 0));
  const range = {
    low: total,
    high: missing.length ? null : round2(total + optionalExtra),
    optionalExtra,
    note: missing.length
      ? `At least ${total} ${currency}. The top of the range is unknown until these have a price: ${missing.map((l) => l.label).join(', ')}.`
      : `From ${total} ${currency} (as planned) to ${round2(total + optionalExtra)} ${currency} if you add every optional extra.`,
  };
  const notIncluded = [
    ...missing.map((l) => ({ key: l.key, label: l.label, reason: 'No price found yet' })),
    ...unselected.map((l) => ({ key: l.key, label: l.label, reason: 'Optional, not added' })),
  ];

  const byStatus = {};
  for (const l of counted) {
    if (l.total == null) continue;
    byStatus[l.status] = round2((byStatus[l.status] || 0) + l.total);
  }

  // Customer Test 1 (2026-12-03): never let a partial sum read like the vacation's cost. Known
  // (verified or advertised), estimated and missing amounts are kept apart, and a missing main
  // price (hotel, cabin or flights) makes the total unknown, not "at least" a small number.
  const known = round2((byStatus[STATUS.VERIFIED_LIVE] || 0) + (byStatus[STATUS.ADVERTISED] || 0));
  const estimated = round2(byStatus[STATUS.ESTIMATED] || 0);
  // Test 5.1 (2026-12-03): plain, friendly words that still state every fact.
  const MAIN_WORD = { flights: 'flight', cruise: 'cruise fare', hotel: 'hotel' };
  const mainName = (key) => (key === 'flights' ? 'flights' : option.type === 'cruise' ? 'cruise' : 'hotel');
  const coreNames = [...new Set(missing.filter((l) => l.key === 'accommodation' || l.key === 'flights').map((l) => mainName(l.key)))];
  const whole = (n) => `${currency === 'USD' ? '$' : `${currency} `}${Math.round(n).toLocaleString('en-US')}`;
  const headline = coreMissing
    ? { state: 'unknown', text: `We still need the ${coreNames.map((k) => MAIN_WORD[k]).join(' and ')} price${coreNames.length > 1 ? 's' : ''} to calculate the full cost.`, knownSoFar: total }
    : missing.length
      ? { state: 'partial', text: `At least ${whole(total)}. Still needs a price: ${missing.map((l) => l.label).join(', ')}.`, knownSoFar: total }
      : { state: 'complete', text: `About ${whole(total)} in total.`, knownSoFar: total };

  return {
    optionId: option.id,
    accommodationId: accommodation.id,
    accommodationLabel: accommodation.label,
    currency,
    nights,
    party,
    lines,
    optionalLines,
    total,
    perPerson: round2(total / Math.max(1, people)),
    complete: missing.length === 0,
    range,
    notIncluded,
    coreMissing,
    missing: missing.map((l) => ({ key: l.key, label: l.label, note: l.note })),
    status: statusOfTotal,
    byStatus,
    knownTotal: known,
    estimatedTotal: estimated,
    headline,
    budget: budgetTotal,
    remaining,
    // When something is missing, the real total is higher than shown.
    totalLabel: missing.length ? 'at least' : 'about',
    remainingLabel: missing.length ? 'at most' : 'about',
    withinBudget: budgetTotal == null ? null : missing.length ? (total > budgetTotal ? false : null) : total <= budgetTotal,
    budgetFit: budgetFitOf({ budgetTotal, flex: profile.budget?.flex || 'unknown', total, people, coreMissing, missing: missing.length, currency }),
    includedItems: option.included || [],
    computedAt: new Date(now).toISOString(),
  };
}

/**
 * Where a trip stands against the budget (Personal assistant release, 2026-12-03). Plain states:
 *   no_budget, unknown (main price missing: never called affordable), within, within_so_far
 *   (minor items still unpriced), over. `overBy` / `remaining` are for all travelers.
 */
function budgetFitOf({ budgetTotal, flex, total, people, coreMissing, missing, currency }) {
  const perPerson = round2(total / Math.max(1, people));
  if (budgetTotal == null) return { state: 'no_budget', flex, budget: null, total, perPerson, text: 'No budget given' };
  const fmt = (n) => `${currency === 'USD' ? '$' : `${currency} `}${Math.round(n).toLocaleString('en-US')}`;
  const base = { flex, budget: budgetTotal, budgetPerPerson: round2(budgetTotal / Math.max(1, people)), total, perPerson };
  if (coreMissing) return { ...base, state: 'unknown', remaining: null, overBy: total > budgetTotal ? round2(total - budgetTotal) : null, text: total > budgetTotal ? `Already ${fmt(total - budgetTotal)} above your ${fmt(budgetTotal)} budget, even before the main price` : `We can't compare this with your ${fmt(budgetTotal)} budget until we have the main price` };
  if (total > budgetTotal) {
    const overBy = round2(total - budgetTotal);
    return { ...base, state: 'over', remaining: null, overBy, overPct: Math.round((overBy / budgetTotal) * 100), text: `About ${fmt(overBy)} above your ${fmt(budgetTotal)} budget${missing ? ' (a little more once the missing costs have a price)' : ''}` };
  }
  const remaining = round2(budgetTotal - total);
  if (missing) return { ...base, state: 'within_so_far', remaining, overBy: null, text: `Within your ${fmt(budgetTotal)} budget so far, with up to ${fmt(remaining)} left. Some smaller costs still need a price` };
  return { ...base, state: 'within', remaining, overBy: null, text: `Within your ${fmt(budgetTotal)} budget, with about ${fmt(remaining)} left` };
}

module.exports = { budgetFitOf, calculateTripCost, multiplier, rooms, quantityParts, exactMoney, assessPrice: assess };
