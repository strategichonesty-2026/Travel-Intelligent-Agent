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
const { parseWithRules } = require('./intentParser');

const NUM = { one: 1, two: 2, three: 3, a: 1, an: 1 };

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

  const budget = /\b(budget|spend|afford|max(imum)?)\b[^$\d]*\$?\s?(\d{1,3}(?:,\d{3})+|\d{3,6})/.exec(t) || /\$\s?(\d{1,3}(?:,\d{3})+|\d{3,6})\b.*\b(budget|total)\b/.exec(t);
  if (budget) {
    const amount = Number((budget[3] || budget[1]).replace(/,/g, ''));
    return {
      kind: 'budget',
      apply: (p) => {
        const from = p.budget.amount;
        p.budget.amount = amount;
        return [{ field: 'budget', from: from == null ? 'not set' : money(from), to: money(amount) }];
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
  const message = String(text || '').slice(0, 500).trim();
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

  const after = snapshot(updated.report);
  const change = { at: new Date().toISOString(), message, kind: intent.kind, changes, before, after, reply };
  updated.history.push(change);
  if (updated.history.length > 100) updated.history.splice(0, updated.history.length - 100);
  return { trip: updated, reply, change };
}

module.exports = { handleMessage, interpret };
