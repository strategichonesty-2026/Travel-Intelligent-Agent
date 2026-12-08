/**
 * Interactive travel advisor (spec section 12). Understands follow-ups such as "what if our
 * budget increases to $2,300?", "one week later", "show me balcony cabins", "find a cheaper
 * option", "add one more night", "compare X with Y", "is this beach good for swimming?".
 *
 * Changes update the saved trip profile and re-rank. Only changes that affect *what can be
 * found* (dates, travelers, origin) re-run research — and those reuse cached images, weather and
 * flight results, so nothing is fetched twice. Every change is logged with what changed and how
 * the recommendation moved. Questions are answered from the report's own evidence; when that
 * evidence doesn't answer, the reply says so (AI, if enabled, may only rephrase those facts).
 */

const { assemble } = require('./planService');
const { research, addDays } = require('./researchPlanner');
const { money } = require('./ranking');
const aiClient = require('./aiClient');
const { nextQuestion } = require('./nextQuestion');
const { parseWithRules, budgetFlex, ORIGINS } = require('./intentParser');
const { redactPersonal, hasRemovedPlaceholder, PRIVACY_NOTE } = require('./privacyRedact');

const TYPE_WORDS = [['cruise', /\bcruis(e|es|ing)\b/], ['all_inclusive_resort', /\b(all[- ]inclusive|resorts?)\b/], ['beach_hotel', /\b(beach hotels?|hotels?|flight (and|\+) hotel)\b/]];
const TYPE_TEXT = { cruise: 'cruises', all_inclusive_resort: 'all-inclusive resorts', beach_hotel: 'beach hotels' };

function skip(p, field) {
  p.skipped = [...new Set([...(p.skipped || []), field])];
}

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function findOptions(text, report) {
  const t = text.toLowerCase();
  return report.options.filter((o) => {
    const names = [o.shortName, o.name, o.operator].map((n) => n.toLowerCase());
    const keywords = names.flatMap((n) => n.split(/[\s—-]+/)).filter((w) => w.length > 4 && !['night', 'cruise', 'hotel', 'resort', 'adults', 'inclusive', 'bahamas', 'caribbean'].includes(w));
    return names.some((n) => t.includes(n)) || keywords.some((k) => t.includes(k));
  });
}

/** Classifies a message. Returns { kind, apply?(profile) -> changes[], answer?(report) -> text, rerank } */
function interpret(text, report) {
  const t = text.toLowerCase().trim();

  // Personal assistant release (2026-12-03): answers to the one adaptive question, and changes of
  // mind, all update the same trip profile. Nothing the customer said earlier is dropped.
  const skipped = /^skip this question \(([a-z ]+)\)/.exec(t);
  if (skipped) {
    const field = skipped[1].trim().replace(' ', '_');
    return { kind: 'skip', apply: (p) => { skip(p, field); return [{ field: 'question', from: field.replace('_', ' '), to: 'skipped (not asked again)' }]; } };
  }

  // Beta test 2026-12-07 (F02, F03, F07): "make it 3 people", exact new dates and "per person"
  // budgets were ignored in the trip chat.
  const PER_PERSON = /\b(per person|per head|each|pp|a head|apiece)\b/;
  const TOTAL = /\b(total|for (all of us|everyone|both of us|the group)|altogether|combined|in all)\b/;
  const hasAmountWords = /\$\s?\d|\b\d{3,6}\b/.test(t);
  if (!hasAmountWords && /\bbudget\b/.test(t) && (PER_PERSON.test(t) || TOTAL.test(t))) {
    const perPerson = PER_PERSON.test(t) && !/\bnot (per person|each)\b/.test(t);
    return {
      kind: 'budget_scope',
      apply: (p) => {
        const from = p.budget.scope === 'per_person' ? 'per person' : 'total for everyone';
        p.budget.scope = perPerson ? 'per_person' : 'total_for_all_travelers';
        const amount = p.budget.amount == null ? '' : ` (${money(p.budget.amount)}${perPerson ? ' each' : ''})`;
        return [{ field: 'budget', from, to: `${perPerson ? 'per person' : 'total for everyone'}${amount}` }];
      },
    };
  }

  const WORD_N = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
  const people = new RegExp(`\\b(?:make it|now|change (?:it )?to|we(?:'re| are| will be)|there (?:are|will be)|it'?s|for)?\\s*${WORD_N}\\s+(?:people|persons|travell?ers|guests|of us|in total|total)\\b`).exec(t)
    || new RegExp(`\\b(?:make it|we(?:'re| are| will be) now)\\s+${WORD_N}\\b(?!\\s*(?:nights?|days?|weeks?|%|\\$))`).exec(t);
  const onePlus = /\b(?:add|plus|bring(?:ing)?)\s+(?:one|a|1)\s+(?:more\s+)?(?:person|adult|traveller|traveler|friend|guest)\b|\bone more (?:person|adult|traveller|traveler)\b/.test(t);
  if ((people || onePlus) && !/\badults?\b|\b(child|children|kids?)\b/.test(t)) {
    return {
      kind: 'travelers', research: true,
      apply: (p) => {
        const from = `${p.travelers.adults} adults, ${p.travelers.children} children`;
        const children = p.travelers.children || 0;
        const total = people ? (NUM[people[1]] || Number(people[1])) : (p.travelers.adults || 0) + children + 1;
        if (total >= 1 && total <= 20) p.travelers.adults = Math.max(1, total - children);
        return [{ field: 'travelers', from, to: `${p.travelers.adults} adults, ${p.travelers.children} children` }];
      },
    };
  }

  const exactDates = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?\s*(?:-|–|to|through|until)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?\d{1,2}\b|\b\d{1,2}\s*(?:-|–|to)\s*\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t);
  if (exactDates) {
    const parsed = parseWithRules(text, { today: new Date() });
    const d = parsed.dates || {};
    const past = (parsed.conflicts || []).find((c) => c.code === 'DATES_IN_PAST');
    const todayIso = new Date().toISOString().slice(0, 10);
    if (past || (d.latestReturn && d.latestReturn < todayIso) || !d.month) {
      const inPast = past || (d.latestReturn && d.latestReturn < todayIso);
      return { kind: inPast ? 'dates_past' : 'dates_unclear', answer: () => (inPast ? 'Those dates are in the past, so I kept your trip dates as they were. Which dates would you like instead? For example "February 8 to 13, 2027".' : 'I could not read those dates. Please write them like "February 8 to 13, 2027".') };
    }
    return {
      kind: 'dates', research: true,
      apply: (p) => {
        const from = p.dates.label || 'not set';
        p.dates = { ...p.dates, ...d };
        if (d.nights) p.dates.nights = d.nights;
        return [{ field: 'dates', from, to: p.dates.label }];
      },
    };
  }

  if (/\bno (fixed |set |real )?budget\b/.test(t)) {
    return { kind: 'budget_flex', apply: (p) => { skip(p, 'budget'); skip(p, 'budget_flex'); const from = p.budget.amount == null ? 'not set' : money(p.budget.amount); p.budget.amount = null; p.budget.flex = 'unknown'; return [{ field: 'budget', from, to: 'no fixed budget' }]; } };
  }

  const hasAmount = /\b(budget|spend|afford|max(imum)?)\b[^$\d]*\$?\s?(\d{1,3}(?:,\d{3})+|\d{3,6})/.test(t) || /\$\s?(\d{1,3}(?:,\d{3})+|\d{3,6})\b.*\b(budget|total)\b/.test(t);
  if (!hasAmount && /\b(budget|max(imum)?|stretch|target|firm|hard limit|can'?t go over|cannot go over)\b/.test(t)) {
    const flex = budgetFlex(t) === 'unknown' ? (/\b(target|stretch|flexible|bit more|little more)\b/.test(t) ? 'flexible' : null) : budgetFlex(t);
    if (flex) {
      return {
        kind: 'budget_flex',
        apply: (p) => {
          const from = p.budget.flex || 'unknown';
          p.budget.flex = flex === 'target' ? 'flexible' : flex;
          return [{ field: 'budget', from: from === 'unknown' ? 'not said' : from, to: p.budget.flex === 'firm' ? 'a firm maximum' : 'a target you can stretch a little' }];
        },
      };
    }
  }

  // Trip types: "no cruises", "show me resorts", "open to both", "add cruises".
  const typeHit = TYPE_WORDS.filter(([, re]) => re.test(t)).map(([id]) => id);
  const negated = /\b(no|not|don'?t|do not|without|remove|drop|skip|rather not|not interested in)\b/.test(t);
  if (/\bopen to (both|all|anything|everything)\b/.test(t) || (typeHit.length && /^(show me|only|just|add|also|include|what about|how about|no|not|remove|drop|without|don'?t|do not)\b/.test(t) && !/\b(balcon|ocean|sea[- ]?view|suite)\w*\b/.test(t))) {
    return {
      kind: 'types', research: true,
      apply: (p) => {
        const from = (p.preferences.vacationTypes || []).map((x) => TYPE_TEXT[x] || x).join(', ') || 'any';
        let types = new Set(p.preferences.vacationTypes || []);
        p.preferences.exclusions = p.preferences.exclusions || [];
        if (/\bopen to (both|all|anything|everything)\b/.test(t)) {
          types = new Set(['cruise', 'all_inclusive_resort', 'beach_hotel'].filter((x) => !p.preferences.exclusions.includes(x)));
        } else if (negated) {
          for (const x of typeHit) { types.delete(x); if (!p.preferences.exclusions.includes(x)) p.preferences.exclusions.push(x); }
        } else if (/^(only|just)\b/.test(t)) {
          types = new Set(typeHit);
          p.preferences.exclusions = p.preferences.exclusions.filter((x) => !typeHit.includes(x));
        } else {
          for (const x of typeHit) types.add(x);
          p.preferences.exclusions = p.preferences.exclusions.filter((x) => !typeHit.includes(x));
        }
        p.preferences.vacationTypes = [...types];
        skip(p, 'trip_type');
        return [{ field: 'trip types', from, to: p.preferences.vacationTypes.map((x) => TYPE_TEXT[x] || x).join(', ') || 'none' }];
      },
    };
  }

  if (/\b(simplest|cheapest|basic|any) (cabin|room)\b.*\b(fine|ok|okay|good)\b|\bno balcony\b/.test(t)) {
    return { kind: 'accommodation', apply: (p) => { const from = (p.preferences.accommodation || []).join(', ') || 'none'; p.preferences.accommodation = []; skip(p, 'room'); return [{ field: 'room or cabin', from, to: 'simplest is fine' }]; } };
  }

  if (/\b(flexible|any time|anytime|open) (on|with|about)? ?(the )?dates?\b|\bdates? (are|is) flexible\b/.test(t)) {
    return { kind: 'dates_flex', apply: (p) => { skip(p, 'dates'); p.dates.flexible = true; return [{ field: 'dates', from: p.dates.label || 'not set', to: `${p.dates.label || 'any time'} (flexible)` }]; } };
  }

  const origin = ORIGINS.find((o) => o.re.test(t));
  if (origin && (/\b(from|leave|leaving|fly(ing)? out of|depart\w*|home airport|we live|i live|i am in|i'm in)\b/.test(t) || t.length <= 30)) {
    return { kind: 'origin', research: true, apply: (p) => { const from = p.origin ? `${p.origin.city || ''} (${p.origin.airport})`.trim() : 'not set'; p.origin = { airport: origin.airport, city: origin.city, source: 'request' }; return [{ field: 'departure airport', from, to: `${origin.city} (${origin.airport})` }]; } };
  }

  const budget = /\b(budget|spend|afford|max(imum)?)\b[^$\d]*\$?\s?(\d{1,3}(?:,\d{3})+|\d{3,6})/.exec(t) || /\$\s?(\d{1,3}(?:,\d{3})+|\d{3,6})\b.*\b(budget|total)\b/.exec(t);
  if (budget) {
    const amount = Number((budget[3] || budget[1]).replace(/,/g, ''));
    return {
      kind: 'budget',
      apply: (p) => {
        const from = p.budget.amount;
        p.budget.amount = amount;
        const flex = budgetFlex(text);
        if (flex !== 'unknown') p.budget.flex = flex;
        if (/\b(per person|per head|each|pp|apiece)\b/.test(t)) p.budget.scope = 'per_person';
        else if (/\b(total|for (all of us|everyone|both of us)|altogether|combined)\b/.test(t)) p.budget.scope = 'total_for_all_travelers';
        const each = p.budget.scope === 'per_person' ? ' per person' : '';
        return [{ field: 'budget', from: from == null ? 'not set' : money(from), to: `${money(amount)}${each}` }];
      },
    };
  }

  const shift = /\b(one|two|three|a|\d)\s+weeks?\s+(later|earlier|sooner)\b/.exec(t);
  if (shift) {
    const weeks = (NUM[shift[1]] || Number(shift[1])) * (shift[2] === 'later' ? 1 : -1);
    return {
      kind: 'dates', research: true,
      apply: (p) => {
        const from = `${p.dates.earliestDeparture} to ${p.dates.latestReturn}`;
        p.dates.earliestDeparture = addDays(p.dates.earliestDeparture, weeks * 7);
        p.dates.latestReturn = addDays(p.dates.latestReturn, weeks * 7);
        p.dates.label = `${p.dates.earliestDeparture} to ${p.dates.latestReturn}`;
        return [{ field: 'dates', from, to: p.dates.label }];
      },
    };
  }

  const month = /\b(in|during|move to|try)\s+(january|february|march|april|may|june|july|august|september|october|november|december)(\s+\d{4})?\b/.exec(t);
  if (month) {
    return {
      kind: 'dates', research: true,
      apply: (p) => {
        const parsed = parseWithRules(`${month[2]}${month[3] || ''}`, { today: new Date() });
        const from = p.dates.label;
        p.dates = { ...p.dates, ...parsed.dates, nights: p.dates.nights };
        return [{ field: 'dates', from, to: p.dates.label }];
      },
    };
  }

  const nights = /\b(add|plus|one more|extra)\b.*\bnights?\b|\b(\d+)\s+nights?\b|\b(one|a)\s+(fewer|less)\s+night/.exec(t);
  if (nights) {
    return {
      kind: 'nights', research: true,
      apply: (p) => {
        const current = p.dates.nights || report.options.find((o) => o.type !== 'cruise')?.dates.nights || 4;
        let to = current;
        if (nights[2]) to = Number(nights[2]);
        else if (nights[4]) to = Math.max(1, current - 1);
        else to = current + (Number((/add (\d+)/.exec(t) || [])[1]) || 1);
        p.dates.nights = to;
        return [{ field: 'nights', from: current, to }];
      },
      note: 'Cruise lengths are fixed by the sailing; extra nights apply to hotel and resort stays.',
    };
  }

  const travelers = /\b(\d+|one|two|three|four|five|six)\s+adults?\b|\badd (a|one|\d) (child|kid)/.exec(t);
  if (travelers) {
    return {
      kind: 'travelers', research: true,
      apply: (p) => {
        const from = `${p.travelers.adults} adults, ${p.travelers.children} children`;
        if (travelers[1]) p.travelers.adults = NUM[travelers[1]] || Number(travelers[1]) || p.travelers.adults;
        if (travelers[2]) p.travelers.children += NUM[travelers[2]] || Number(travelers[2]) || 1;
        return [{ field: 'travelers', from, to: `${p.travelers.adults} adults, ${p.travelers.children} children` }];
      },
    };
  }

  const acc = /\b(balcon(y|ies)|ocean[- ]?view|sea[- ]?view|suite)\b/.exec(t);
  if (acc && /\b(show|prefer|want|switch|only|with|see)\b/.test(t)) {
    const tag = /balcon/.test(acc[1]) ? 'balcony' : /suite/.test(acc[1]) ? 'suite' : 'ocean_view';
    return {
      kind: 'accommodation',
      apply: (p) => {
        const from = (p.preferences.accommodation || []).join(', ') || 'none';
        p.preferences.accommodation = tag === 'ocean_view' ? ['ocean_view'] : [tag];
        return [{ field: 'accommodation preference', from, to: tag.replace('_', ' ') }];
      },
    };
  }

  if (/\b(cheaper|less expensive|lower (price|cost)|save money|budget option)\b/.test(t)) {
    return { kind: 'cheaper', priceSensitive: true, apply: () => [{ field: 'priority', from: 'best overall', to: 'lowest total cost' }] };
  }

  if (/\b(indian|nepali)\b.*\bfood|\bfood\b.*\b(indian|nepali)\b/.test(t)) {
    return {
      kind: 'food', apply: (p) => {
        const add = /nepali/.test(t) ? 'nepali' : 'indian';
        const from = p.preferences.food.join(', ') || 'none';
        if (!p.preferences.food.includes(add)) p.preferences.food.push(add);
        return [{ field: 'food preference', from, to: p.preferences.food.join(', ') }];
      },
      answer: (r) => {
        const withEvidence = r.options.filter((o) => (o.food || []).some((f) => f.tags.includes('indian') && f.status !== 'NO_EVIDENCE'));
        return withEvidence.length
          ? `Options with some evidence of Indian food: ${withEvidence.map((o) => o.shortName).join(', ')}. ${withEvidence.map((o) => o.food.find((f) => f.tags.includes('indian')).claim).join(' ')}`
          : 'None of the researched resorts or ships has verified evidence of Indian cuisine. Miami Beach (independent hotel) gives you the most restaurant choice. I have not claimed Indian food for any property without evidence.';
      },
    };
  }

  if (/\b(compare|versus|vs\.?)\b/.test(t)) {
    const found = findOptions(t, report);
    if (found.length >= 2) {
      return {
        kind: 'compare',
        answer: () => found.slice(0, 3).map((o) => `${o.shortName}: ${o.cost.totalLabel} ${money(o.cost.total, o.cost.currency)} for your group (${o.cost.status.toLowerCase().replace('_', ' ')}), score ${o.score}, ${o.climate?.available ? `highs ~${o.climate.avgHighF}°F` : 'weather not loaded'}${o.foodMatch?.misses?.length ? `, no evidence for ${o.foodMatch.misses.join('/')}` : ''}.`).join(' ') + ' See the Compare Trips tab for the full side-by-side.',
      };
    }
  }

  if (/\bswim(ming)?\b|\bbeach\b.*\bgood\b/.test(t)) {
    return {
      kind: 'question',
      answer: (r) => {
        const target = findOptions(t, r)[0] || r.options.find((o) => o.id === r.recommendation?.optionId);
        if (!target) return 'I need a trip option to answer that.';
        const sea = target.climate?.available && target.climate.seaTempF ? ` Typical sea temperature for your dates is about ${target.climate.seaTempF}°F (historical average).` : ' Sea temperature is not loaded yet.';
        return `${target.shortName}: ${target.beach?.summary || 'No beach information verified.'}${sea} Always follow the beach flag system on the day.`;
      },
    };
  }

  if (/\bfirst[- ]time cruis|\bfirst cruise\b/.test(t)) {
    return {
      kind: 'question',
      answer: (r) => {
        const cruises = r.options.filter((o) => o.type === 'cruise').sort((a, b) => a.dates.nights - b.dates.nights || b.score - a.score);
        if (!cruises.length) return 'No cruises are in this plan yet.';
        const c = cruises[0];
        return `For a first cruise I would pick ${c.shortName}: ${c.dates.nights} nights is long enough to enjoy the ship without a big commitment, meals and entertainment are included, and ${c.portsOfCall.length ? `it stops at ${c.portsOfCall.map((p) => p.label.split(' (')[0]).join(' and ')}` : 'ports are listed on the booking page'}.`;
      },
    };
  }

  return { kind: 'unknown' };
}

function snapshot(report) {
  const rec = report.options.find((o) => o.id === report.recommendation?.optionId);
  return rec ? { optionId: rec.id, name: rec.shortName, accommodation: rec.recommendedAccommodationId, total: rec.cost.total, totalLabel: rec.cost.totalLabel, remaining: rec.cost.remaining } : null;
}

/**
 * Applies a message to a trip. trip: { profile, report, research, history[] }.
 * Returns { trip (updated copy), reply, change }.
 */
async function handleMessage(trip, text, { fetchImpl = fetch } = {}) {
  // Personal numbers are removed before anything is read, saved or shown back (beta test 2026-12-07, T50).
  const redacted = redactPersonal(String(text || '').slice(0, 500).trim());
  const message = redacted.text;
  const privacy = redacted.removed.length || hasRemovedPlaceholder(message) ? PRIVACY_NOTE : '';
  const intent = interpret(message, trip.report);
  const updated = clone(trip);
  updated.history = updated.history || [];
  const before = snapshot(trip.report);
  let changes = [];
  let reply;

  if (intent.apply) {
    const profile = clone(trip.profile);
    changes = intent.apply(profile);
    updated.profile = profile;
    if (intent.research) {
      updated.research = await research(profile, { fetchImpl });
    }
    // "Cheaper" stays on until the budget is changed; any other change keeps the current mode.
    updated.priceSensitive = intent.kind === 'cheaper' ? true : intent.kind === 'budget' ? false : Boolean(trip.priceSensitive);
    updated.report = assemble(profile, updated.research, { priceSensitive: updated.priceSensitive, quotes: updated.quotes || [] });
    const after = snapshot(updated.report);
    const moved = before && after && (before.optionId !== after.optionId || before.accommodation !== after.accommodation);
    reply = [
      `Updated: ${changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join('; ')}.`,
      intent.note || '',
      after ? `Recommendation: ${after.name} (${after.accommodation.replace('_', ' ')}), ${after.totalLabel} ${money(after.total)} total${after.remaining != null ? `, ${after.remaining >= 0 ? `${money(after.remaining)} left in budget` : `${money(-after.remaining)} over budget`}` : ''}.` : '',
      moved ? `This changed from ${before.name} (${before.accommodation.replace('_', ' ')}).` : before ? 'Same recommendation as before; costs were recalculated.' : '',
      intent.answer ? intent.answer(updated.report) : '',
    ].filter(Boolean).join(' ');
  } else if (intent.answer) {
    reply = intent.answer(trip.report);
  } else {
    const facts = { summary: trip.report.summary, recommendation: trip.report.recommendation?.text, options: trip.report.options.map((o) => ({ name: o.shortName, type: o.type, total: o.cost.total, totalLabel: o.cost.totalLabel, status: o.cost.status, included: o.included, highlights: o.highlights, limitations: o.limitations, food: o.food.map((f) => f.claim), beach: o.beach?.summary, climate: o.climate?.available ? { highF: o.climate.avgHighF, seaF: o.climate.seaTempF } : null })) };
    const ai = await aiClient.answerFromFacts(message, facts);
    reply = ai.ok ? ai.text : 'I can change the budget, dates ("one week later", "in February"), nights, travelers, room type ("show me balcony cabins"), find cheaper options, compare two trips, or answer questions about food, beaches and first cruises. I could not answer that one from verified data.';
  }

  if (privacy) reply = intent.kind === 'unknown' ? privacy : `${privacy} ${reply}`;
  // One question at a time: after each answer, the next thing worth asking (never a repeat).
  const next = nextQuestion(updated.profile, updated.report);
  if (next && intent.apply) reply = `${reply} Next question: ${next.question}`;
  const after = snapshot(updated.report);
  const change = { at: new Date().toISOString(), message, kind: intent.kind, changes, before, after, reply };
  updated.history.push(change);
  if (updated.history.length > 100) updated.history.splice(0, updated.history.length - 100);
  return { trip: updated, reply, change };
}

module.exports = { handleMessage, interpret };
