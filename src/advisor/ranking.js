/**
 * Personalized, explainable ranking (spec section 9). Scores each researched option on eight
 * factors and explains the winner and its compromises in plain English.
 *
 * Inputs are only the customer's profile and the evidence the planner gathered. There is no
 * affiliate, commission or provider-placement input anywhere in this module, so commercial
 * arrangements cannot change the order. Weights are listed in WEIGHTS and shown on the dashboard.
 */

const { calculateTripCost } = require('./costCalculator');
const { STATUS_RANK } = require('./evidence');
const { warmBeachScore } = require('./climateService');

const WEIGHTS = { budget: 25, weather: 15, accommodation: 10, tripType: 10, food: 10, experience: 10, convenience: 10, priceConfidence: 10 };
const FACTOR_LABEL = {
  budget: 'Budget fit', weather: 'Weather & beach', accommodation: 'Room or cabin match', tripType: 'Trip type you asked for',
  food: 'Food you like', experience: 'Destination experience', convenience: 'Dates & travel ease', priceConfidence: 'Price confidence',
};

function money(n, currency = 'USD') {
  if (n == null) return '—';
  return `${currency === 'USD' ? '$' : `${currency} `}${Math.round(n).toLocaleString('en-US')}`;
}

/**
 * Chooses the accommodation to recommend: among rooms/cabins whose complete cost fits the budget,
 * the best match to stated preferences (cheaper on ties); if none fits, the best match overall.
 * priceSensitive ("find a cheaper option") picks the cheapest fully-priced choice instead.
 */
function preferredAccommodation(option, profile, costsById, { priceSensitive = false } = {}) {
  const wants = profile.preferences?.accommodation || [];
  const scored = option.accommodationOptions.map((a) => {
    const cost = costsById[a.id];
    const priced = cost.lines.find((l) => l.key === 'accommodation')?.total != null;
    return {
      id: a.id,
      matches: wants.filter((w) => a.tags.includes(w)).length,
      total: priced ? cost.total : Infinity,
      fits: priced && cost.budget != null && cost.total <= cost.budget,
    };
  });
  const byMatchThenPrice = (x, y) => y.matches - x.matches || x.total - y.total;
  if (priceSensitive) return [...scored].sort((x, y) => x.total - y.total || y.matches - x.matches)[0].id;
  const fitting = scored.filter((x) => x.fits);
  if (fitting.length) return fitting.sort(byMatchThenPrice)[0].id;
  return [...scored].sort(byMatchThenPrice)[0].id;
}

function budgetScore(cost) {
  if (cost.lines.find((l) => l.key === 'accommodation')?.total == null) return 0.1; // main price unknown
  if (cost.budget == null) return 0.6;
  if (cost.complete) {
    if (cost.total <= cost.budget) return 0.7 + 0.3 * Math.min(1, (cost.budget - cost.total) / (0.2 * cost.budget));
    return Math.max(0, 0.4 * (1 - ((cost.total - cost.budget) / cost.budget) * 3));
  }
  // Only minor items are missing (e.g. a tourist fee): fits so far, but not proven.
  return cost.total > cost.budget ? 0 : 0.5 + 0.2 * Math.min(1, (cost.budget - cost.total) / (0.2 * cost.budget));
}

function foodScore(option, profile) {
  const wanted = (profile.preferences?.food || []).filter((f) => !['vegetarian', 'vegan', 'gluten_free', 'halal', 'kosher'].includes(f));
  if (!wanted.length) return { score: 0.6, hits: [], misses: [] };
  const hits = [];
  const misses = [];
  let points = 0;
  for (const f of wanted) {
    const direct = (option.food || []).find((x) => x.tags.includes(f) && x.status !== 'NO_EVIDENCE');
    const partial = f === 'spicy' && (option.food || []).find((x) => x.tags.includes('spicy_possible') && x.status !== 'NO_EVIDENCE');
    if (direct) {
      hits.push(f);
      points += 1;
    } else if (partial) {
      hits.push(`${f} (possible)`);
      points += 0.5;
    } else misses.push(f);
  }
  return { score: points / wanted.length, hits, misses };
}

function accommodationScore(option, profile, costsById) {
  const wants = profile.preferences?.accommodation || [];
  if (!wants.length) return 0.6;
  let best = 0.2;
  for (const a of option.accommodationOptions) {
    const m = wants.filter((w) => a.tags.includes(w)).length / wants.length;
    if (m === 0) continue;
    const priced = costsById[a.id]?.lines.find((l) => l.key === 'accommodation')?.total != null;
    best = Math.max(best, m * (priced ? 1 : 0.7));
  }
  return best;
}

/** Confidence in the price: weighted by how much of the total each status covers. */
function priceConfidence(cost) {
  const rankOf = { VERIFIED_LIVE: 1, ADVERTISED: 0.75, ESTIMATED: 0.5, UNVERIFIED: 0, UNAVAILABLE: 0 };
  const known = cost.lines.filter((l) => l.total);
  const sum = known.reduce((s, l) => s + l.total, 0);
  if (!sum) return 0;
  const weighted = known.reduce((s, l) => s + l.total * (rankOf[l.status] ?? 0), 0) / sum;
  return Math.round(weighted * (cost.complete ? 1 : 0.6) * 100) / 100;
}

function convenienceScore(r) {
  let s = r.dates.dateFit === true ? 1 : r.dates.dateFit === null ? 0.6 : 0.1;
  if (r.option.type === 'cruise') s -= 0.1; // needs a pre-cruise night
  if (r.option.departurePort === 'GALVESTON') s -= 0.1; // extra ground transfer from Houston
  return Math.max(0, s);
}

function experienceScore(r, profile) {
  let s = r.option.experienceScore ?? 0.6;
  if (profile.constraints?.firstTimeCruiser && r.option.type === 'cruise' && r.option.firstTimerFriendly && r.option.nights <= 4) s += 0.15;
  if (r.option.adultsOnly && (profile.travelers?.children || 0) === 0) s += 0.05;
  return Math.min(1, s);
}

function scoreResult(r, profile, opts = {}) {
  const costsById = {};
  for (const a of r.option.accommodationOptions) {
    costsById[a.id] = calculateTripCost({ option: r.option, accommodationId: a.id, profile, flightObservation: r.flight?.observation, nights: r.dates.nights });
  }
  const accId = preferredAccommodation(r.option, profile, costsById, opts);
  const cost = costsById[accId];
  const food = foodScore(r.option, profile);
  const weather = warmBeachScore(r.climate);
  const types = profile.preferences?.vacationTypes || [];
  const factors = {
    budget: budgetScore(cost),
    weather: weather == null ? 0.5 : weather,
    accommodation: accommodationScore(r.option, profile, costsById),
    tripType: (types.length === 0 || types.includes(r.option.type) || (r.option.type === 'beach_hotel' && types.includes('flight_hotel')) ? 1 : 0.4) * (r.destinationMatch ? 1 : 0.7),
    food: food.score,
    experience: experienceScore(r, profile),
    convenience: convenienceScore(r),
    priceConfidence: priceConfidence(cost),
  };
  const weights = { ...WEIGHTS, ...(opts.priceSensitive ? { budget: 40 } : {}) };
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  const score = Math.round((Object.entries(factors).reduce((s, [k, v]) => s + v * weights[k], 0) / totalWeight) * 100);
  return { optionId: r.option.id, score, factors, weights, accommodationId: accId, cost, costsById, food };
}

function explain(winner, runnerUp, r, profile) {
  const c = winner.cost;
  const acc = r.option.accommodationOptions.find((a) => a.id === winner.accommodationId);
  const parts = [];
  parts.push(`My recommendation is ${r.option.shortName} with ${/^[aeiou]/i.test(acc.label) ? 'an' : 'a'} ${acc.label.toLowerCase()}.`);
  if (c.budget != null) {
    if (c.complete && c.total <= c.budget) parts.push(`The estimated total for your group is ${money(c.total, c.currency)}, which leaves about ${money(c.remaining, c.currency)} of your ${money(c.budget, c.currency)} budget.`);
    else if (!c.complete && c.total <= c.budget) parts.push(`The costs we could price come to at least ${money(c.total, c.currency)}; ${c.missing.length} item(s) still need a price (${c.missing.map((m) => m.label.toLowerCase()).join(', ')}), so check them before booking.`);
    else parts.push(`It comes to ${c.totalLabel} ${money(c.total, c.currency)}, which is ${money(c.total - c.budget, c.currency)} over your ${money(c.budget, c.currency)} budget. Nothing fully priced fits the budget, so see the ways to stay within it below before deciding.`);
  }
  if (r.option.type === 'cruise') parts.push(`Meals and entertainment are included${r.option.portsOfCall?.length ? `, with stops at ${r.option.portsOfCall.map((p) => p.label.split(' (')[0]).join(' and ')}` : ''}.`);
  if (r.option.type === 'all_inclusive_resort') parts.push('Food and drinks are included at the resort, so there are few surprise costs once you arrive.');
  if (profile.constraints?.firstTimeCruiser && r.option.type === 'cruise' && r.option.nights <= 4) parts.push('A short cruise is a low-risk way to try cruising for the first time.');
  if (r.climate?.available) parts.push(`Typical weather for these dates: highs around ${r.climate.avgHighF}°F${r.climate.seaTempF ? `, sea about ${r.climate.seaTempF}°F` : ''} (historical average, not a forecast).`);
  const balcony = r.option.accommodationOptions.find((a) => a.tags.includes('balcony') && a.id !== winner.accommodationId);
  const accPriced = (id) => winner.costsById[id]?.lines.find((l) => l.key === 'accommodation')?.total != null;
  if (balcony && accPriced(balcony.id) && accPriced(winner.accommodationId)) {
    const diff = winner.costsById[balcony.id].total - c.total;
    if (diff > 0) parts.push(`A ${balcony.label.toLowerCase()} is available for about ${money(diff, c.currency)} more if you want private outdoor space.`);
  }
  const compromises = [];
  if (winner.food.misses.length) compromises.push(`no verified evidence of ${winner.food.misses.join(', ')} food`);
  if (!c.complete) compromises.push('some costs are not yet priced');
  if (c.status === 'ADVERTISED' || c.status === 'ESTIMATED') compromises.push('prices are advertised or estimated, not live quotes');
  if (r.dates.dateFit === false) compromises.push('no sailing or stay fits your exact window');
  for (const l of r.option.limitations || []) if (compromises.length < 5) compromises.push(l.charAt(0).toLowerCase() + l.slice(1));
  if (compromises.length) parts.push(`Trade-offs: ${compromises.join('; ')}.`);
  if (runnerUp) parts.push(`The next best is ${runnerUp.name} (matches your preferences ${runnerUp.score} out of 100).`);
  return parts.join(' ');
}

/** Ranks research results. Returns { ranked: [...], recommendation }. */
function rank(researchResults, profile, opts = {}) {
  const scored = researchResults.map((r) => ({ r, s: scoreResult(r, profile, opts) }));
  // Customer Test 1 (2026-12-03): an option whose main price (hotel, cabin or flights) is unknown
  // cannot be compared on cost, so it is listed after every option with its main costs priced and
  // can never be called "Best overall". Within each group the score decides.
  // Personal assistant release (2026-12-03): the budget decides the order before the score.
  // Tier 0: main price known and within budget (or no budget). Tier 1: priced but over budget
  // (closest to the budget first). Tier 2: main price unknown. Within a tier the score
  // decides. Nothing over budget, and nothing without its main price, is ever "Best overall".
  const priced = (x) => !x.s.cost.coreMissing;
  const over = (x) => priced(x) && x.s.cost.budgetFit?.state === 'over';
  const tier = (x) => (!priced(x) ? 2 : over(x) ? 1 : 0);
  const firm = profile.budget?.flex === 'firm';
  scored.sort((a, b) => (tier(a) - tier(b)) || (tier(a) === 1 ? a.s.cost.total - b.s.cost.total : 0) || (b.s.score - a.s.score));
  const ranked = scored.map(({ r, s }, i) => ({ rank: i + 1, ...s, name: r.option.shortName }));
  if (!ranked.length) return { ranked, recommendation: null };
  const top = scored[0];
  const topPriced = priced(top) && !over(top);
  const anyPriced = scored.some(priced);
  const runnerUp = ranked[1] || null;
  const completes = ranked.filter((x) => x.cost.complete);
  const bestValue = completes.length ? completes.reduce((a, b) => (b.cost.total < a.cost.total ? b : a)) : null;
  const add = (id, label) => { badges[id] = [...new Set([...(badges[id] || []), label])]; };
  const badges = {};
  if (topPriced) { add(top.s.optionId, 'Best overall'); if (top.s.cost.budget != null) add(top.s.optionId, 'Best fit within budget'); }
  else if (over(top)) add(top.s.optionId, 'Closest alternative above budget');
  else add(top.s.optionId, 'Closest match (price unknown)');
  const overs = scored.filter(over);
  if (overs.length && topPriced) add(overs.reduce((a, b) => (b.s.cost.total < a.s.cost.total ? b : a)).s.optionId, 'Closest alternative above budget');
  // Best experience for your preferences: the highest score without the budget factor.
  const noBudget = (x) => x.s.score - (x.s.factors.budget * x.s.weights.budget * 100) / Object.values(x.s.weights).reduce((a, b) => a + b, 0);
  const bestExperience = scored.filter(priced).sort((a, b) => noBudget(b) - noBudget(a))[0];
  if (bestExperience && bestExperience !== top) add(bestExperience.s.optionId, 'Best experience for your preferences');
  // A flexible or target budget: the best option within 25% over, shown with what it costs extra.
  if (profile.budget?.amount != null && !firm) {
    const stretch = overs.filter((x) => (x.s.cost.budgetFit.overPct ?? 100) <= 25).sort((a, b) => b.s.score - a.s.score)[0];
    if (stretch && (!topPriced || stretch.s.score > top.s.score)) add(stretch.s.optionId, 'Best if you can stretch');
  }
  // One best option per trip type, so a cruise, a resort and a beach hotel are never hidden
  // behind each other (Customer Test 1, finding 2).
  const TYPE_BADGE = { cruise: 'Best cruise', all_inclusive_resort: 'Best resort', beach_hotel: 'Best beach hotel' };
  const types = new Set(scored.map((x) => x.r.option.type));
  if (types.size > 1) {
    for (const type of types) {
      const first = scored.find((x) => x.r.option.type === type);
      if (first && first !== top && TYPE_BADGE[type]) add(first.s.optionId, TYPE_BADGE[type]);
    }
  }
  if (bestValue) add(bestValue.optionId, 'Lowest known total');
  if (profile.constraints?.firstTimeCruiser) {
    const cruise = ranked.find((x) => scored.find((y) => y.s.optionId === x.optionId).r.option.type === 'cruise');
    if (cruise) add(cruise.optionId, 'Best first cruise');
  }
  return {
    ranked,
    badges,
    recommendation: {
      optionId: top.s.optionId,
      accommodationId: top.s.accommodationId,
      text: topPriced
        ? explain(top.s, runnerUp, top.r, profile)
        : over(top)
          ? `Nothing we priced fits your ${money(top.s.cost.budget, top.s.cost.currency)} budget yet, so there is no best overall choice. The closest is ${top.r.option.shortName} at about ${money(top.s.cost.total, top.s.cost.currency)}, about ${money(top.s.cost.total - top.s.cost.budget, top.s.cost.currency)} above your budget. You can look at ways to spend less, or tell us if the budget can stretch.`
          : `None of the options has its main price yet, so there is no best overall choice. ${top.r.option.shortName} matches your request most closely, but ${top.s.cost.headline.text.charAt(0).toLowerCase()}${top.s.cost.headline.text.slice(1)} Add a quote or check the provider before comparing costs.`,
      score: top.s.score,
      complete: topPriced,
      withinBudget: topPriced && top.s.cost.budget != null,
      anyPriced,
    },
    weights: WEIGHTS,
    factorLabels: FACTOR_LABEL,
    rankingPolicy: 'Ranked only on your preferences and the evidence shown. No commissions or paid placement affect the order.',
  };
}

module.exports = { rank, scoreResult, budgetScore, foodScore, WEIGHTS, FACTOR_LABEL, money, STATUS_RANK };
