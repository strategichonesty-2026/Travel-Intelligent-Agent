/**
 * The simple first screen (Test 5.1 refinement, 2026-12-03). From a finished report, picks the
 * 2 or 3 options worth seeing first and says, in plain words a second-language reader can follow
 * in under a minute:
 *   - what we understood and the total budget
 *   - for each option: the total for everyone, whether it is within or above the budget, and one
 *     or two reasons
 *   - one clear next step
 * Labels are only given when the numbers support them:
 *   "Best fit for your budget"  the best option whose main price is known and that fits the budget
 *   "Closest to your budget"    only when nothing fits: the priced option nearest above the budget
 *   "Worth considering"         a different kind of trip the customer asked about, shown so it is
 *                               not hidden; its price facts are still stated
 * Nothing is invented: every number comes from the report, and a missing price stays missing.
 */

const { money } = require('./ranking');

const TYPE_WORD = { cruise: 'Cruise', all_inclusive_resort: 'All-inclusive resort', beach_hotel: 'Beach hotel', flight_hotel: 'Flight + hotel' };
const TYPE_PLURAL = { cruise: 'a cruise', all_inclusive_resort: 'an all-inclusive resort', beach_hotel: 'a beach hotel', flight_hotel: 'a flight and hotel' };
const PLACE = { mexico: 'Mexico', cancun: 'Cancún', caribbean: 'the Caribbean', florida: 'Florida', bahamas: 'the Bahamas', jamaica: 'Jamaica', puerto_rico: 'Puerto Rico', dominican_republic: 'the Dominican Republic', miami: 'Miami', hawaii: 'Hawaii', costa_rica: 'Costa Rica', aruba: 'Aruba' };

const priced = (o) => o.cost && !o.cost.coreMissing;
const fitState = (o) => o.cost?.budgetFit?.state || 'no_budget';
const fits = (o) => priced(o) && ['within', 'within_so_far'].includes(fitState(o));

function totalBudgetOf(p) {
  const b = p.budget || {};
  if (b.amount == null) return null;
  const people = (p.travelers?.adults || 1) + (p.travelers?.children || 0);
  return b.scope === 'per_person' ? b.amount * people : b.amount;
}

function peopleText(p) {
  const a = p.travelers?.adults || 0;
  const c = p.travelers?.children || 0;
  const n = a + c;
  if (!n) return null;
  if (n === 2 && !c) return 'both of you';
  return `all ${n} of you`;
}

/** One short sentence: who, from where, when and what kind of trip. */
function requestSummary(p) {
  const a = p.travelers?.adults || 0;
  const c = p.travelers?.children || 0;
  const who = a ? `${a} ${a === 1 ? 'adult' : a === 2 && !c ? 'people' : 'adults'}${c ? ` and ${c} ${c === 1 ? 'child' : 'children'}` : ''}` : 'Travelers not given yet';
  const from = p.origin ? ` from ${String(p.origin.city || p.origin.airport).replace('–', '-')}` : '';
  const when = p.dates?.month ? ` in ${p.dates.month} ${p.dates.year || ''}`.trimEnd() : p.dates?.label ? `, ${p.dates.label}` : '';
  const warm = p.preferences?.weather === 'warm' ? ', somewhere warm' : '';
  const types = (p.preferences?.vacationTypes || []).map((t) => TYPE_PLURAL[t] || t.replace(/_/g, ' '));
  const places = (p.preferences?.destinations || []).map((d) => PLACE[d] || d.replace(/_/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase()));
  return `${who}${from}${when}${warm}.${types.length ? ` Looking at ${types.join(' or ')}.` : ''}${places.length ? ` Places you named: ${places.join(', ')}.` : ''}`;
}

/** The plain total line, with any missing price said out loud. */
function totalText(o, who) {
  const c = o.cost;
  const cur = c.currency;
  const missing = (c.missing || []).map((m) => m.label);
  if (c.coreMissing) return { amount: null, text: c.headline.text, missing };
  const amount = c.total;
  const forWho = who ? ` for ${who}` : '';
  return {
    amount,
    text: missing.length ? `At least ${money(amount, cur)}${forWho}` : `About ${money(amount, cur)}${forWho}`,
    note: missing.length ? `Still needs a price: ${missing.join(', ')}.` : null,
    missing,
  };
}

function fitText(o) {
  const f = o.cost.budgetFit || {};
  const cur = o.cost.currency;
  switch (f.state) {
    case 'within': return { state: 'within', text: `Within your budget, about ${money(f.remaining, cur)} left` };
    case 'within_so_far': return { state: 'within', text: `Within your budget so far, up to ${money(f.remaining, cur)} left` };
    case 'over': return { state: 'over', text: `About ${money(f.overBy, cur)} above your budget` };
    case 'unknown': return { state: 'unknown', text: f.overBy != null ? `Already about ${money(f.overBy, cur)} above your budget before the main price` : 'We cannot compare it with your budget yet' };
    default: return { state: 'no_budget', text: 'No budget given' };
  }
}

/** One or two reasons, from facts in the report only. */
function reasonsFor(o, profile, label) {
  const out = [];
  const wanted = new Set(profile.preferences?.destinations || []);
  const place = (o.regions || []).find((r) => wanted.has(r));
  if (label === 'Closest to your budget') out.push('The lowest total we could price for this trip.');
  if ((o.badges || []).includes('Lowest known total') && label !== 'Closest to your budget') out.push('The lowest total we could price.');
  if (place) out.push(`In ${PLACE[place] || place}, which you asked about.`);
  if (o.type === 'cruise') {
    const ports = (o.portsOfCall || []).map((p) => String(p.label).split(' (')[0]).slice(0, 2);
    out.push(`Meals and entertainment on the ship are included${ports.length ? `; stops at ${ports.join(' and ')}` : ''}.`);
  } else if (o.type === 'all_inclusive_resort') {
    out.push('Food and drinks at the resort are included.');
  } else if (o.type === 'beach_hotel') {
    out.push('A hotel by the beach. Meals are not included.');
  }
  if ((o.badges || []).includes('Best experience for your preferences')) out.push('The best match for what you asked for.');
  return [...new Set(out)].slice(0, 2);
}

/** Picks the 2 or 3 options to show first, with labels only where the numbers support them. */
function pickOptions(report) {
  const opts = report.options || [];
  const picked = [];
  const label = new Map();
  const add = (o, l = null) => {
    if (!o || picked.includes(o) || picked.length >= 3) return;
    picked.push(o);
    if (l) label.set(o.id, l);
  };
  const within = opts.filter(fits);
  const overs = opts.filter((o) => priced(o) && fitState(o) === 'over').sort((a, b) => a.cost.total - b.cost.total);
  if (within.length) {
    add(within[0], 'Best fit for your budget');
    add(within[1]);
  } else if (overs.length) {
    add(overs[0], 'Closest to your budget');
  }
  // A different kind of trip the customer asked for is never hidden behind the first pick.
  const wantedTypes = report.profile?.preferences?.vacationTypes || [];
  for (const type of wantedTypes) {
    if (picked.length >= 3 || picked.some((o) => o.type === type)) continue;
    const best = opts.filter((o) => o.type === type).sort((a, b) => (fits(b) - fits(a)) || (priced(b) - priced(a)) || (b.score - a.score))[0];
    add(best, 'Worth considering');
  }
  // A third choice only when it is useful: it fits the budget, or is a small stretch above it.
  if (picked.length < 3) {
    const extra = opts.find((o) => !picked.includes(o) && (fits(o) || (fitState(o) === 'over' && (o.cost.budgetFit.overPct ?? 100) <= 25)));
    add(extra);
  }
  if (!picked.length) opts.slice(0, 2).forEach((o) => add(o));
  return picked.map((o) => ({ option: o, label: label.get(o.id) || null }));
}

/** The one next step. A pending question comes first, because the answer changes the options. */
function nextStep(report, picks, question) {
  const budget = report.choices?.budget;
  const cur = report.choices?.currency || 'USD';
  const anyFits = picks.some((p) => fits(p.option));
  if (question) return { kind: 'question', text: question.question, why: question.why, question };
  if (anyFits) {
    const first = picks.find((p) => fits(p.option)).option;
    return { kind: 'review', text: `Open "View price details" for ${first.shortName}, check what is not included, then confirm the price on the provider's site.`, optionId: first.id };
  }
  if (budget != null) return { kind: 'closer', text: `Ask us to look for something closer to ${money(budget, cur)}: a shorter trip, other dates, or a simpler room or cabin.`, message: 'Find a cheaper option' };
  return { kind: 'budget', text: 'Tell us your total budget, so we can show what fits.', message: null };
}

function buildFirstScreen(report, { question = null } = {}) {
  const p = report.profile || {};
  const cur = p.budget?.currency || 'USD';
  const budget = totalBudgetOf(p);
  const who = peopleText(p);
  const picks = pickOptions(report);
  const anyFits = picks.some((x) => fits(x.option));
  const headline = budget == null
    ? 'Here are the options that match your request best.'
    : anyFits
      ? `Good news: we found ${(report.options || []).filter(fits).length === 1 ? 'a vacation' : 'vacations'} within your ${money(budget, cur)} budget.`
      : `We haven't found a complete vacation within ${money(budget, cur)} yet. But we have a few ideas we can explore.`;
  return {
    request: requestSummary(p),
    budgetText: budget == null ? 'Budget: not given yet' : `Your budget: ${money(budget, cur)}${who ? ` for ${who}` : ' in total'}${p.budget?.flex === 'firm' ? ' (your maximum)' : ''}`,
    budget,
    headline,
    nothingFits: budget != null && !anyFits,
    options: picks.map(({ option: o, label }) => ({
      id: o.id,
      name: o.shortName,
      type: TYPE_WORD[o.type] || o.type,
      nights: o.dates?.nights || null,
      label,
      total: totalText(o, who),
      fit: fitText(o),
      reasons: reasonsFor(o, p, label),
      match: o.score,
    })),
    moreCount: Math.max(0, (report.options || []).length - picks.length),
    next: nextStep(report, picks, question),
  };
}

module.exports = { buildFirstScreen, pickOptions, requestSummary };
