/**
 * Optional Claude calls for the advisor, behind a hard monthly spend cap.
 *
 * - Off unless ANTHROPIC_API_KEY is set on the server. The key never reaches the browser.
 * - AI_MONTHLY_CAP_USD (default 5, per the Product Owner's decision) is enforced BEFORE each call
 *   using the worst-case cost of that call; once the month's spend would pass the cap, calls stop
 *   and the advisor keeps working on rules alone.
 * - The AI only reads the customer's words or answers from facts the app supplies. It never
 *   produces prices, availability or booking links.
 * - Model: ADVISOR_AI_MODEL (default claude-opus-5-5). Prices per million tokens are in
 *   MODEL_PRICES; a cheaper model (e.g. claude-haiku-5-5) fits far more calls under the cap.
 */

const usageMeter = require('./usageMeter');

const MODEL_PRICES = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};

const MAX_OUTPUT_TOKENS = 1500;

let clientOverride = null;

function model() {
  return process.env.ADVISOR_AI_MODEL || 'claude-opus-5-5';
}

function monthlyCapUsd() {
  const n = Number(process.env.AI_MONTHLY_CAP_USD);
  return Number.isFinite(n) && n >= 0 ? n : 5;
}

function isConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY) || Boolean(clientOverride);
}

function priceFor(m) {
  // Unknown model: assume the most expensive known price so the cap stays safe.
  return MODEL_PRICES[m] || { input: 10, output: 50 };
}

function costUsd(m, inputTokens, outputTokens) {
  const p = priceFor(m);
  return (inputTokens * p.input + outputTokens * p.output) / 1e6;
}

function worstCaseCostUsd(m, promptChars) {
  // ~4 characters per token is a conservative over-estimate for English input.
  return costUsd(m, Math.ceil(promptChars / 3) + 600, MAX_OUTPUT_TOKENS);
}

function capStatus() {
  const spent = usageMeter.aiSpentThisMonth();
  return { spentUsd: spent, capUsd: monthlyCapUsd(), remainingUsd: Math.max(0, monthlyCapUsd() - spent), configured: isConfigured(), model: model() };
}

function getClient() {
  if (clientOverride) return clientOverride;
  const Anthropic = require('@anthropic-ai/sdk');
  const Ctor = Anthropic.default || Anthropic;
  return new Ctor({ timeout: 20000, maxRetries: 1 });
}

/** For tests only: inject a fake client with beta.messages.create(). */
function setClientForTests(fake) {
  clientOverride = fake;
}

async function guardedCall({ system, user, schema }) {
  if (!isConfigured()) return { ok: false, reason: 'AI is off (ANTHROPIC_API_KEY not set); rule-based parsing used.' };
  const m = model();
  const worst = worstCaseCostUsd(m, system.length + user.length + JSON.stringify(schema || {}).length);
  if (usageMeter.aiSpentThisMonth() + worst > monthlyCapUsd()) {
    usageMeter.recordAiRefused();
    return { ok: false, reason: `Monthly AI cap of $${monthlyCapUsd().toFixed(2)} reached; rule-based parsing used.` };
  }
  try {
    const request = {
      model: m,
      max_tokens: MAX_OUTPUT_TOKENS,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    };
    if (/^claude-(opus-5-5|sonnet-5-5|fable-5)/.test(m)) {
      request.betas = ['server-side-fallback-2026-07-01'];
      request.fallbacks = 'default';
    }
    const response = await getClient().beta.messages.create(request);
    const spent = costUsd(m, response.usage?.input_tokens || 0, response.usage?.output_tokens || 0);
    usageMeter.recordAiSpend(spent);
    if (response.stop_reason === 'refusal') return { ok: false, reason: 'AI declined the request; rule-based result used.', costUsd: spent };
    const text = (response.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { ok: true, text, costUsd: spent };
  } catch (err) {
    usageMeter.recordProviderError('Anthropic', err?.message || 'AI call failed');
    return { ok: false, reason: 'AI call failed; rule-based result used.' };
  }
}

const PROFILE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['origin_airport', 'origin_city', 'adults', 'children', 'budget_amount', 'budget_currency', 'budget_scope', 'earliest_departure', 'latest_return', 'nights', 'vacation_types', 'accommodation', 'food', 'activities', 'destinations', 'first_time_cruiser'],
  properties: {
    origin_airport: { type: ['string', 'null'], description: '3-letter IATA code of the departure airport, or null if not stated' },
    origin_city: { type: ['string', 'null'] },
    adults: { type: ['integer', 'null'] },
    children: { type: 'integer' },
    budget_amount: { type: ['number', 'null'] },
    budget_currency: { type: 'string', enum: ['USD', 'CAD', 'EUR', 'GBP', 'MXN'] },
    budget_scope: { type: 'string', enum: ['total_for_all_travelers', 'per_person'] },
    earliest_departure: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    latest_return: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    nights: { type: ['integer', 'null'] },
    vacation_types: { type: 'array', items: { type: 'string', enum: ['cruise', 'all_inclusive_resort', 'flight_hotel', 'beach_hotel'] } },
    accommodation: { type: 'array', items: { type: 'string', enum: ['ocean_view', 'balcony', 'suite', 'oceanfront', 'adults_only'] } },
    food: { type: 'array', items: { type: 'string' } },
    activities: { type: 'array', items: { type: 'string' } },
    destinations: { type: 'array', items: { type: 'string' } },
    first_time_cruiser: { type: 'boolean' },
  },
};

async function extractTripProfile(text, { today = new Date() } = {}) {
  const system = 'You extract travel requirements from a customer request into JSON. Use only what the customer wrote; use null for anything not stated. Do not invent prices, dates or places. Today is ' + today.toISOString().slice(0, 10) + '.';
  const res = await guardedCall({ system, user: String(text).slice(0, 2000), schema: PROFILE_SCHEMA });
  if (!res.ok) return res;
  let j;
  try {
    j = JSON.parse(res.text);
  } catch {
    return { ok: false, reason: 'AI returned unreadable JSON; rule-based result used.' };
  }
  const profile = {
    origin: j.origin_airport ? { airport: String(j.origin_airport).toUpperCase(), city: j.origin_city, source: 'request' } : null,
    travelers: { adults: j.adults, children: j.children || 0, childAges: [] },
    budget: { amount: j.budget_amount, currency: j.budget_currency || 'USD', scope: j.budget_scope || 'total_for_all_travelers' },
    dates: { earliestDeparture: j.earliest_departure, latestReturn: j.latest_return, nights: j.nights, flexible: true, month: null, year: null, label: null },
    preferences: { weather: null, vacationTypes: j.vacation_types || [], destinations: j.destinations || [], accommodation: j.accommodation || [], food: j.food || [], activities: j.activities || [] },
    constraints: { firstTimeCruiser: Boolean(j.first_time_cruiser), passport: 'unknown', mobility: false, seasickness: false, adultsOnly: false, notes: [] },
    assumptions: [],
  };
  return { ok: true, profile, costUsd: res.costUsd };
}

/** Answer a free-form question strictly from supplied facts (used by the trip chat). */
async function answerFromFacts(question, facts) {
  const system = 'You are a travel advisor. Answer the customer in 2-4 plain sentences using ONLY the facts provided. If the facts do not answer the question, say you have not verified that yet. Never state a price, availability or policy that is not in the facts.';
  const user = `Facts (JSON):\n${JSON.stringify(facts).slice(0, 12000)}\n\nCustomer question: ${String(question).slice(0, 500)}`;
  return guardedCall({ system, user });
}

module.exports = { extractTripProfile, answerFromFacts, capStatus, isConfigured, costUsd, worstCaseCostUsd, setClientForTests, MODEL_PRICES };
