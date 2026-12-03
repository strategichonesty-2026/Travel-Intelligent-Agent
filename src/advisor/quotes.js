/**
 * Prices the customer enters themselves, for example a quote from a travel agent, a cruise line
 * call or a booking site (Phase 1, 2026-12-03).
 *
 * A quote is evidence like any other price: it keeps who quoted it, when, a link if there is one,
 * and it is ADVERTISED (a quote is not a live provider answer). It belongs to one saved trip and is
 * never shared with other customers. Quotes are applied to a copy of the research at report time,
 * so adding or removing one re-prices the trip without calling any provider again.
 */

const { STATUS } = require('./evidence');

const MAX_QUOTES_PER_TRIP = 40;
const BASIS_CHOICES = {
  total: 'Total for everyone',
  per_person: 'Per person',
  per_room_per_night: 'Per room, per night',
  per_person_per_night: 'Per person, per night',
};

/** Places a quote can apply to for one option: flights, each room/cabin choice, each fee, excursions. */
function targetsFor(option) {
  return [
    { id: 'flights', label: 'Flights (round trip)' },
    ...(option.accommodationOptions || []).map((a) => ({ id: `accommodation:${a.id}`, label: `${option.type === 'cruise' ? 'Cruise fare' : 'Room'}: ${a.label}` })),
    ...(option.feeObservations || []).map((f) => ({ id: `fee:${f.key}`, label: f.label })),
    { id: 'excursions', label: 'Excursions or tours' },
  ];
}

function cleanUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}

/**
 * Validates form input against the trip's own options. Returns { ok, quote } or { ok:false, error }.
 * input: { optionId, target, amount, currency, basis, provider, quotedOn, sourceUrl, note }
 */
function validate(input, options, { now = new Date() } = {}) {
  const b = input || {};
  const option = (options || []).find((o) => o.id === b.optionId);
  if (!option) return { ok: false, error: 'Pick which trip option the quote is for.' };
  const target = targetsFor(option).find((t) => t.id === b.target);
  if (!target) return { ok: false, error: 'Pick what the quote covers.' };
  const amount = Number(String(b.amount || '').replace(/[$,\s]/g, ''));
  if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) return { ok: false, error: 'Enter the quoted amount as a number.' };
  if (!BASIS_CHOICES[b.basis]) return { ok: false, error: 'Pick how the price is counted.' };
  const provider = String(b.provider || '').trim().slice(0, 80);
  if (!provider) return { ok: false, error: 'Say who gave you the quote.' };
  const today = now.toISOString().slice(0, 10);
  const quotedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(b.quotedOn || '')) ? String(b.quotedOn) : today;
  if (quotedOn > today) return { ok: false, error: 'The quote date cannot be in the future.' };
  const currency = ['USD', 'CAD', 'EUR', 'MXN'].includes(b.currency) ? b.currency : 'USD';
  if (b.sourceUrl && !cleanUrl(b.sourceUrl)) return { ok: false, error: 'The link must start with https:// or http://.' };
  return {
    ok: true,
    quote: {
      optionId: option.id,
      optionName: option.shortName,
      target: target.id,
      targetLabel: target.label,
      amount,
      currency,
      basis: b.basis,
      provider,
      quotedOn,
      sourceUrl: cleanUrl(b.sourceUrl),
      note: String(b.note || '').trim().slice(0, 300),
      confirmed: b.confirmed === 'yes' || b.confirmed === true,
      enteredAt: now.toISOString(),
    },
  };
}

function observationFor(q) {
  return {
    amount: q.amount,
    currency: q.currency,
    basis: q.basis,
    // CUSTOMER_PROVIDED: unverified until the customer says they confirmed it with the seller;
    // even then it is an advertised quote, never a live price.
    status: q.confirmed ? STATUS.ADVERTISED : STATUS.UNVERIFIED,
    provider: `Your quote from ${q.provider}`,
    customerProvided: true,
    sourceUrl: q.sourceUrl,
    observedAt: `${q.quotedOn}T12:00:00.000Z`,
    maxAgeDays: 14,
    customerQuote: true,
    // The customer's free-text note stays in their quote list only; it is never copied into the
    // report's cost lines, which share links show.
    note: `Quote you entered on ${q.enteredAt.slice(0, 10)} (quoted ${q.quotedOn}). Confirm it is still valid before booking.`,
  };
}

/** Returns a copy of the research results with the trip's quotes attached as evidence. */
function applyQuotes(researchResult, quotes) {
  if (!researchResult || !Array.isArray(quotes) || quotes.length === 0) return researchResult;
  const copy = JSON.parse(JSON.stringify(researchResult));
  for (const r of copy.results || []) {
    const opt = r.option;
    for (const q of quotes.filter((x) => x.optionId === opt.id)) {
      const obs = observationFor(q);
      const [kind, id] = q.target.split(':');
      if (kind === 'flights') opt.extraFlightObservations = [...(opt.extraFlightObservations || []), obs];
      else if (kind === 'excursions') opt.excursionObservations = [...(opt.excursionObservations || []), obs];
      else if (kind === 'accommodation') {
        const acc = opt.accommodationOptions.find((a) => a.id === id);
        if (acc) acc.extraObservations = [...(acc.extraObservations || []), obs];
      } else if (kind === 'fee') {
        const fee = (opt.feeObservations || []).find((f) => f.key === id);
        if (fee) fee.extraObservations = [...(fee.extraObservations || []), obs];
      }
    }
  }
  return copy;
}

module.exports = { validate, applyQuotes, targetsFor, observationFor, BASIS_CHOICES, MAX_QUOTES_PER_TRIP };
