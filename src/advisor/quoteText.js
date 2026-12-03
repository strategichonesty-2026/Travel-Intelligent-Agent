/**
 * Reads a quote the customer pastes (for example an email from a travel advisor) and pulls out
 * what TIA needs to compare it: the price and what it covers, cabin or room, nights, sailing date,
 * cruise fare, flights, hotel, transfers, taxes and port fees, gratuities, inclusions, cancellation
 * and deposit terms. Customer Test 1 (2026-12-03), finding 3.
 *
 * Rules:
 *   - Only what the text says is used. Nothing is guessed: anything not found is listed as
 *     missing information, so the customer knows what to ask.
 *   - Everything found is CUSTOMER_PROVIDED and UNVERIFIED until the customer confirms it.
 *   - Works offline with plain rules: no AI, no provider API, no cost.
 */

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

const CRUISE_LINES = /\b(carnival|royal caribbean|msc|norwegian|ncl|princess|celebrity|disney cruise|virgin voyages|holland america|costa)\b/i;
const PORTS = [
  [/\bmiami\b/i, 'MIA'], [/\bfort lauderdale|port everglades\b/i, 'FLL'], [/\bport canaveral|orlando\b/i, 'MCO'],
  [/\btampa\b/i, 'TPA'], [/\bgalveston|houston\b/i, 'IAH'], [/\bnew orleans\b/i, 'MSY'], [/\bcanc[uú]n|riviera maya|playa del carmen\b/i, 'CUN'],
  [/\bpunta cana\b/i, 'PUJ'], [/\bmontego bay|jamaica\b/i, 'MBJ'], [/\bnassau\b/i, 'NAS'],
];

// Cost parts, in the order they are checked on each line. The first match wins.
const PARTS = [
  ['gratuities', /\b(gratuit(y|ies)|tips|service charges?)\b/i],
  ['taxes', /\b(taxes|tax|port fees?|port charges?|government fees?)\b/i],
  ['transfers', /\b(transfers?|shuttle)\b/i],
  ['flights', /\b(flights?|air ?fare|airfare|air\b)/i],
  ['hotel', /\b(hotel|pre-?cruise (night|stay)|resort stay|room)\b/i],
  ['insurance', /\binsurance\b/i],
  ['cruiseFare', /\b(cruise fare|fare|cabin|stateroom)\b/i],
  ['total', /\b(total|grand total|package price|price|cost|amount due)\b/i],
];
const PART_LABEL = { cruiseFare: 'Cruise fare', flights: 'Flights', hotel: 'Hotel', transfers: 'Transfers', taxes: 'Taxes and port fees', gratuities: 'Gratuities', insurance: 'Travel insurance', total: 'Total price' };
const INCLUDE_KEY = { flights: 'flights', transfers: 'transfers', taxes: 'port_taxes', gratuities: 'service_charge', hotel: 'pre_cruise_hotel', insurance: 'insurance' };
const INCLUDE_WORDS = [
  ['flights', /\b(flights?|air ?fare|airfare)\b/i], ['transfers', /\btransfers?\b/i], ['port_taxes', /\b(taxes|port fees|port charges)\b/i],
  ['service_charge', /\b(gratuit(y|ies)|tips|service charges?)\b/i], ['pre_cruise_hotel', /\b(hotel|pre-?cruise)\b/i], ['drinks', /\bdrinks?( package)?\b/i],
  ['wifi', /\bwi-?fi\b/i], ['excursions', /\bexcursions?\b/i], ['insurance', /\binsurance\b/i], ['bags', /\b(checked )?bags?\b/i],
];

function amountsIn(line) {
  const out = [];
  const re = /(?:US\$|USD\s?|\$)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?|\b(\d{1,3}(?:,\d{3})+|\d{3,6})(?:\.(\d{2}))?\s?(?:USD|dollars)\b/gi;
  let m;
  while ((m = re.exec(line))) {
    const whole = (m[1] || m[3]).replace(/,/g, '');
    const cents = m[2] || m[4] || '00';
    out.push(Number(`${whole}.${cents}`));
  }
  return out;
}

function isoDate(text) {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) return iso[0];
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i.exec(text);
  if (md) return `${md[3]}-${String(MONTHS[md[1].toLowerCase()]).padStart(2, '0')}-${md[2].padStart(2, '0')}`;
  const us = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(text);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return null;
}

function lineAfter(text, re) {
  const line = text.split(/\n|(?<=\.)\s+/).find((l) => re.test(l));
  return line ? line.trim().slice(0, 300) : '';
}

/**
 * Returns { found: {...}, includes: [...], excluded: [...], missing: [label...], fields: {form fields}, ok }.
 * fields can be passed straight to proposals.validate (after the customer's own form values).
 */
function parseQuoteText(raw) {
  const text = String(raw || '').replace(/\r/g, '').slice(0, 6000);
  const lines = text.split(/\n|;|(?<=\.)\s+(?=[A-Z])/).map((l) => l.trim()).filter(Boolean);
  const parts = {};
  let perPerson = false;
  for (const line of lines) {
    // Words after "including" name what the price covers, not what the price is for.
    const head = line.split(/\b(?:includ\w*|covers)\b/i)[0];
    const amounts = amountsIn(head);
    if (!amounts.length) continue;
    if (/\b(deposit|final payment|due)\b/i.test(head) && !/\btotal\b/i.test(head)) continue;
    const pp = /\b(per (person|guest|traveler|adult)|pp|each|p\/p)\b/i.test(head);
    const part = PARTS.find(([, re]) => re.test(head))?.[0] || (pp || /\bfor (two|2|both)\b/i.test(head) ? 'total' : null);
    if (!part) continue;
    if (part === 'total' || part === 'cruiseFare') perPerson = perPerson || pp;
    if (parts[part] == null) parts[part] = { amount: amounts[amounts.length - 1], perPerson: pp, line: line.slice(0, 200) };
  }

  // What the text says is included or not included.
  const incLine = lines.filter((l) => /\b(includ(es|ed|ing)|covers)\b/i.test(l) && !/\bnot includ|\bexclud/i.test(l)).join(' ');
  const excLine = lines.filter((l) => /\b(not includ(ed|e)|exclud(es|ed|ing)|extra|additional)\b/i.test(l)).join(' ');
  const includes = INCLUDE_WORDS.filter(([, re]) => re.test(incLine)).map(([k]) => k);
  const excluded = INCLUDE_WORDS.filter(([, re]) => re.test(excLine)).map(([k]) => k).filter((k) => !includes.includes(k));
  // A cost part that has its own amount and a total that also exists is part of that total.
  if (parts.total) {
    for (const [p, key] of Object.entries(INCLUDE_KEY)) if (parts[p] && !includes.includes(key) && !excluded.includes(key)) includes.push(key);
  }

  const cruise = CRUISE_LINES.test(text) || /\b(cruise|sailing|stateroom|cabin|ship)\b/i.test(text);
  const resort = /\b(all[- ]inclusive|resort)\b/i.test(text);
  const type = cruise ? 'cruise' : resort ? 'all_inclusive_resort' : /\bhotel\b/i.test(text) ? 'beach_hotel' : null;
  const cabin = (/\b(interior|inside|ocean ?view|oceanview|balcony|suite|deluxe ocean view|junior suite|standard room|ocean front|oceanfront)\b(?:\s+(cabin|stateroom|room))?/i.exec(text) || [])[0] || null;
  const nights = Number((/\b(\d{1,2})[- ]?(night|nt)s?\b/i.exec(text) || [])[1]) || null;
  const line = (CRUISE_LINES.exec(text) || [])[0] || null;
  const ship = (/\b(?:Carnival|Royal Caribbean|MSC|Norwegian|NCL|Princess|Celebrity|Holland America|Costa)\s+([A-Z][a-z]+(?:\s+of\s+the\s+[A-Z][a-z]+)?)/.exec(text) || [])[1] || null;
  const port = PORTS.find(([re]) => re.test(text))?.[1] || null;
  const startDate = isoDate(lineAfter(text, /\b(sail|depart|check-?in|start|embark|travel|leaving)\w*/i) || text);
  const cancellation = lineAfter(text, /\b(cancel|refundable|non-refundable|penalt)/i);
  const deposit = lineAfter(text, /\bdeposit\b/i);
  const finalLine = lineAfter(text, /\bfinal payment\b/i);
  const finalPaymentDue = finalLine ? isoDate(finalLine) : null;

  // The price to compare: the stated total; else the cruise fare or room plus any separately
  // priced parts (each part then counts as included in that price).
  let amount = parts.total?.amount ?? null;
  let basis = perPerson || parts.total?.perPerson ? 'per_person' : 'total';
  if (amount == null) {
    const base = parts.cruiseFare || parts.hotel;
    if (base) {
      const extras = ['taxes', 'gratuities', 'transfers', 'flights'].filter((p) => parts[p] && parts[p].perPerson === base.perPerson);
      amount = Math.round((base.amount + extras.reduce((s, p) => s + parts[p].amount, 0)) * 100) / 100;
      basis = base.perPerson ? 'per_person' : 'total';
      for (const p of extras) if (!includes.includes(INCLUDE_KEY[p])) includes.push(INCLUDE_KEY[p]);
    }
  }

  const missing = [];
  const unmentioned = (key, part) => !includes.includes(key) && !excluded.includes(key) && !parts[part];
  if (amount == null) missing.push('The price (total or per person)');
  if (!cabin) missing.push(type === 'cruise' ? 'Cabin type' : 'Room type');
  if (!nights) missing.push('Number of nights');
  if (!startDate) missing.push(type === 'cruise' ? 'Sailing date' : 'Travel dates');
  if (type === 'cruise' && unmentioned('port_taxes', 'taxes')) missing.push('Whether taxes and port fees are included');
  if (type === 'cruise' && unmentioned('service_charge', 'gratuities')) missing.push('Whether gratuities are included');
  if (unmentioned('flights', 'flights')) missing.push('Flights (not mentioned, so TIA adds an estimate)');
  if (unmentioned('transfers', 'transfers')) missing.push('Transfers (not mentioned, so TIA adds an estimate)');
  if (!cancellation) missing.push('Cancellation terms');
  if (!deposit) missing.push('Deposit');

  const titleBits = [line && ship ? `${line.replace(/\b\w/g, (c) => c.toUpperCase())} ${ship}` : line ? line.replace(/\b\w/g, (c) => c.toUpperCase()) : null, cabin, startDate].filter(Boolean);
  return {
    ok: amount != null && Boolean(type),
    type,
    found: {
      cruiseLine: line, ship, cabin, nights, startDate, port,
      parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, { label: PART_LABEL[k], amount: v.amount, perPerson: v.perPerson }])),
    },
    includes,
    excluded,
    missing,
    fields: {
      title: titleBits.join(', ').slice(0, 120) || 'Pasted quote',
      type: type || undefined,
      arrivalAirport: port || undefined,
      nights: nights || undefined,
      startDate: startDate || undefined,
      amount: amount ?? undefined,
      basis,
      includes,
      cancellation: cancellation || undefined,
      deposit: deposit || undefined,
      finalPaymentDue: finalPaymentDue || undefined,
    },
  };
}

module.exports = { parseQuoteText, amountsIn, isoDate, PART_LABEL };
