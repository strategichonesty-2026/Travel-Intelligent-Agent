/**
 * Choices, not sales pitches (Personal assistant release, 2026-12-03). From the options already
 * researched and priced, works out:
 *   stay:     ways to stay within budget (a simpler room or cabin, a shorter or cheaper trip,
 *             other dates), each with its total and how much it saves
 *   upgrades: optional extras for the leading option (a better cabin or room, excursions,
 *             insurance...), each with what it adds, what it costs, that it is optional and
 *             whether it matches what the customer asked for
 *   keep:     the leading option as planned: what must be paid and what is still unverified
 *   brands:   every cruise brand the customer named: researched, researched but no sailing
 *             fits, or not in TIA's sources (never dropped silently)
 *   ratings:  customer ratings are not available from a free source, and TIA's match score is
 *             not a rating
 * Uses only numbers already in the report; nothing is invented. The customer decides.
 */

const { CRUISE_BRANDS } = require('./intentParser');
const { money } = require('./ranking');

const PRICED = (c) => c && !c.coreMissing;
const WANT_TAG = { balcony: 'balcony', ocean_view: 'ocean_view', suite: 'suite', oceanfront: 'oceanfront', adults_only: 'adults_only' };

function nightsOf(o) {
  return o.dates?.nights || o.cost?.nights || null;
}

function stayWithinBudget(report, budget, currency) {
  const out = [];
  if (budget == null) return out;
  for (const o of report.options) {
    const chosen = o.cost;
    for (const a of o.accommodation || []) {
      if (!PRICED(a.cost) || a.cost.total > budget) continue;
      if (a.id === o.recommendedAccommodationId && PRICED(chosen) && chosen.total <= budget) {
        out.push({ kind: 'fits', optionId: o.id, name: o.shortName, accommodation: a.label, nights: nightsOf(o), total: a.cost.total, perPerson: a.cost.perPerson, remaining: Math.round((budget - a.cost.total) * 100) / 100, complete: a.cost.complete, text: `${o.shortName}, ${a.label.toLowerCase()}: about ${money(a.cost.total, currency)} for everyone${a.cost.complete ? '' : ' so far (some costs not priced)'}.` });
      } else if (a.id !== o.recommendedAccommodationId) {
        const saves = PRICED(chosen) ? Math.round((chosen.total - a.cost.total) * 100) / 100 : null;
        if (saves != null && saves <= 0) continue; // only cheaper rooms are a way to save
        out.push({ kind: 'simpler_room', optionId: o.id, name: o.shortName, accommodation: a.label, nights: nightsOf(o), total: a.cost.total, perPerson: a.cost.perPerson, saves, complete: a.cost.complete, text: `Choose ${/^[aeiou]/i.test(a.label) ? 'an' : 'a'} ${a.label.toLowerCase()} on ${o.shortName}: about ${money(a.cost.total, currency)}${saves > 0 ? `, ${money(saves, currency)} less` : ''}.` });
      }
    }
  }
  const tips = [];
  const longest = Math.max(0, ...report.options.map((o) => nightsOf(o) || 0));
  const shorter = report.options.filter((o) => PRICED(o.cost) && nightsOf(o) && nightsOf(o) < longest).sort((a, b) => a.cost.total - b.cost.total)[0];
  if (shorter) tips.push({ kind: 'shorter', text: `A shorter trip: ${shorter.shortName} is ${nightsOf(shorter)} nights for about ${money(shorter.cost.total, currency)}.` });
  tips.push({ kind: 'dates', text: 'Other dates: a different week in the same month can be cheaper. Change the dates in My Trip to search again.' });
  tips.push({ kind: 'airport', text: 'Another departure airport, if one is practical for you, can lower the flight cost.' });
  tips.push({ kind: 'extras', text: 'Leave out optional extras (excursions, seat selection, drinks packages) until you know the full price.' });
  return { options: out.sort((a, b) => a.total - b.total).slice(0, 5), tips };
}

function upgradesFor(option, profile, currency) {
  if (!option) return [];
  const base = option.cost;
  const wants = (profile.preferences?.accommodation || []).map((w) => WANT_TAG[w]).filter(Boolean);
  const out = [];
  for (const a of option.accommodation || []) {
    if (a.id === option.recommendedAccommodationId || !PRICED(a.cost) || !PRICED(base)) continue;
    const extra = Math.round((a.cost.total - base.total) * 100) / 100;
    if (extra <= 0) continue;
    const asked = (a.tags || []).some((t) => wants.includes(t));
    out.push({ kind: 'room', label: a.label, adds: (a.tags || []).includes('balcony') ? 'Private outdoor space and a view' : (a.tags || []).includes('ocean_view') ? 'A window with a sea view' : 'A different room or cabin', extraCost: extra, optional: true, worthIt: asked ? 'You asked for this.' : 'Only if it matters to you.' });
  }
  for (const l of base?.optionalLines || []) {
    if (l.total == null) continue;
    out.push({ kind: 'extra', label: l.label, adds: l.note || l.label, extraCost: l.total, status: l.status, optional: true, worthIt: l.key === 'insurance' ? 'Worth considering for any trip that is paid in advance.' : 'Add it only if you want it.' });
  }
  return out.map((u) => ({ ...u, text: `${u.label}: about ${money(u.extraCost, currency)} more. ${String(u.adds).replace(/\.+$/, '')}. Optional: ${u.worthIt.charAt(0).toLowerCase()}${u.worthIt.slice(1)}` }));
}

function keepPlan(option, currency) {
  if (!option) return null;
  const c = option.cost;
  return {
    optionId: option.id,
    name: option.shortName,
    headline: c.headline?.text || null,
    mustPay: c.lines.filter((l) => l.mandatory !== false && l.total != null).map((l) => ({ label: l.label, total: l.total, status: l.status })),
    unverified: c.lines.filter((l) => l.total == null || l.status === 'UNVERIFIED' || l.status === 'ESTIMATED').map((l) => ({ label: l.label, status: l.total == null ? 'NOT PRICED' : l.status })),
    total: c.total,
    currency,
  };
}

/** Every cruise brand the customer named, and what TIA did with it. */
function brandCoverage(report, profile, research) {
  const wanted = profile.preferences?.cruiseLines || [];
  const named = new Map(CRUISE_BRANDS.map(([id, name]) => [id, name]));
  const operatorOf = (o) => String(o.operator || '').toLowerCase();
  const excluded = research?.excluded || report.excluded || [];
  return wanted.map((id) => {
    const name = named.get(id) || id;
    const key = name.split(' ')[0].toLowerCase();
    const shown = report.options.filter((o) => o.type === 'cruise' && operatorOf(o).includes(key));
    const left = excluded.filter((e) => String(e.operator || e.name || '').toLowerCase().includes(key));
    if (shown.length) return { id, name, state: 'researched', text: `${name}: researched. ${shown.length} sailing${shown.length > 1 ? 's' : ''} shown (advertised fares, not live).` };
    if (left.length) return { id, name, state: 'no_fit', text: `${name}: researched, but no sailing fits your dates or trip (${left.map((e) => e.reason).filter(Boolean)[0] || 'see Research & Sources'}).` };
    const short = name.replace(/ (Cruise Line|Cruises|International|Line)$/, '');
    return { id, name, state: 'not_available', text: `${name}: we could not research ${short} sailings. We have no free source for their prices, and we will not guess one. If you have a quote from ${short} or a travel agent, add it under Advisor Quotes and we will compare it with the other options.` };
  });
}

function ratingsNote(profile) {
  return {
    asked: Boolean(profile.preferences?.wantsRatings),
    available: false,
    text: 'Customer ratings: not available. We have no free source of verified cruise or resort review scores yet. "How well this matches your preferences" shows how well an option fits your request; it is not a customer rating, and a popular brand is not proof that customers are happy.',
  };
}

function buildChoices(report, profile, research = null) {
  const currency = profile.budget?.currency || 'USD';
  const lead = report.options[0] || null;
  const budget = lead?.cost?.budget ?? null;
  const fitting = report.options.filter((o) => PRICED(o.cost) && o.cost.budgetFit?.state !== 'over' && budget != null);
  const stay = stayWithinBudget(report, budget, currency);
  return {
    budget,
    flex: profile.budget?.flex || 'unknown',
    currency,
    nothingFits: budget != null && fitting.length === 0,
    // Test 5.1 (2026-12-03): positive and plain, never hiding that nothing fits.
    summary: budget == null
      ? 'You have not given a budget yet, so these are the options that match your request best.'
      : fitting.length
        ? `Good news: ${fitting.length} vacation${fitting.length > 1 ? 's' : ''} with a known main price fit${fitting.length > 1 ? '' : 's'} your ${money(budget, currency)} budget.`
        : `We haven't found a complete vacation within ${money(budget, currency)} yet. But we have a few ideas we can explore.`,
    stay,
    upgrades: upgradesFor(lead, profile, currency),
    keep: keepPlan(lead, currency),
    brands: brandCoverage(report, profile, research),
    ratings: ratingsNote(profile),
  };
}

module.exports = { buildChoices, brandCoverage, upgradesFor, stayWithinBudget };
