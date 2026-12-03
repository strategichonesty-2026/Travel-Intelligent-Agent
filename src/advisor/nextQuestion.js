/**
 * Adaptive questionnaire (Personal assistant release, 2026-12-03). After each request or answer,
 * picks the ONE question that would most change the recommendation, from what is still unknown
 * in the trip profile. Never asks what the profile already holds or what the customer skipped.
 * Each question has quick answers that are sent as ordinary chat messages, so typing a free
 * answer works the same way, and every answer updates the same trip profile.
 */

const { money } = require('./ranking');

function totalBudget(p) {
  const b = p.budget || {};
  if (b.amount == null) return null;
  return b.scope === 'per_person' ? b.amount * ((p.travelers?.adults || 1) + (p.travelers?.children || 0)) : b.amount;
}

/** Candidate questions, most important first. Each: { field, ask(p) -> question|null }. */
const QUESTIONS = [
  {
    field: 'dates',
    ask: (p) => (p.dates?.month || p.dates?.earliestDeparture ? null : { question: 'Roughly when do you want to travel? A month is enough.', why: 'Prices and weather change a lot by month.', answers: ['In January 2027', 'In February 2027', 'I am flexible on dates'] }),
  },
  {
    field: 'travelers',
    ask: (p) => (p.travelers?.adults ? null : { question: 'How many people are travelling?', why: 'Every total is for the whole group.', answers: ['2 adults', '2 adults and 2 children'] }),
  },
  {
    field: 'origin',
    ask: (p) => (p.origin ? null : { question: 'Which city or airport will you leave from?', why: 'Flights are often the biggest cost after the room or cabin.', answers: ['Minneapolis (MSP)', 'Chicago (ORD)'] }),
  },
  {
    field: 'budget',
    ask: (p) => (p.budget?.amount != null ? null : { question: 'Do you have a total budget in mind for everyone?', why: 'So I can show what fits and what would cost more.', answers: ['Budget $2,000 total', 'Budget $3,000 total', 'No fixed budget'] }),
  },
  {
    field: 'budget_flex',
    ask: (p) => {
      if (p.budget?.amount == null || ['firm', 'flexible'].includes(p.budget.flex)) return null;
      const b = money(totalBudget(p), p.budget.currency);
      return { question: `Is ${b} your maximum total budget, or a target you could stretch a little for the right vacation?`, why: 'A maximum means I never recommend anything above it; a target lets me show what a little more would add.', answers: [`${b} is my maximum`, 'It is a target, I can stretch a little'] };
    },
  },
  {
    field: 'trip_type',
    ask: (p) => ((p.preferences?.vacationTypes || []).length ? null : { question: 'Are you leaning toward a cruise, a resort, or open to both?', why: 'So I compare the right kinds of trips.', answers: ['Show me cruises', 'Show me resorts', 'Open to both'] }),
  },
  {
    field: 'nights',
    ask: (p, report) => {
      if (p.dates?.nights) return null;
      const lengths = [...new Set((report?.options || []).map((o) => o.dates?.nights).filter(Boolean))];
      if (lengths.length < 2) return null;
      return { question: `The options range from ${Math.min(...lengths)} to ${Math.max(...lengths)} nights. How long would you like to be away?`, why: 'Trips of different lengths are not equal; a shorter trip costs less.', answers: ['4 nights', '5 nights', '7 nights'] };
    },
  },
  {
    field: 'room',
    ask: (p, report) => {
      if ((p.preferences?.accommodation || []).length) return null;
      if (!(report?.options || []).some((o) => o.type === 'cruise')) return null;
      return { question: 'For a cruise, does a balcony or sea view matter to you, or is the simplest cabin fine?', why: 'A balcony can add a few hundred dollars for two.', answers: ['Show me balcony cabins', 'The simplest cabin is fine'] };
    },
  },
];

/** The next question to ask, or null when nothing important is missing. */
function nextQuestion(profile, report = null) {
  const skipped = new Set(profile?.skipped || []);
  for (const q of QUESTIONS) {
    if (skipped.has(q.field)) continue;
    const out = q.ask(profile || {}, report);
    if (out) return { field: q.field, ...out, skip: `Skip this question (${q.field.replace('_', ' ')})` };
  }
  return null;
}

module.exports = { nextQuestion, QUESTIONS };
