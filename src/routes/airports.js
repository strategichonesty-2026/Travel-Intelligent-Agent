'use strict';
/**
 * Major airports worldwide, so a customer can leave from anywhere. Used only by the friendly intake
 * to turn "Kathmandu" or "ktm" into an airport code. The travel engine reads the code like any other.
 */
const LIST = [
  ['los angeles|lax', 'LAX', 'Los Angeles'], ['san francisco|sfo', 'SFO', 'San Francisco'], ['las vegas', 'LAS', 'Las Vegas'], ['phoenix|phx', 'PHX', 'Phoenix'],
  ['atlanta|atl', 'ATL', 'Atlanta'], ['miami|mia', 'MIA', 'Miami'], ['orlando|mco', 'MCO', 'Orlando'], ['houston|iah', 'IAH', 'Houston'], ['dallas|fort worth|dfw|dallas-fort worth', 'DFW', 'Dallas–Fort Worth'], ['austin|aus', 'AUS', 'Austin'], ['nashville|bna', 'BNA', 'Nashville'], ['charlotte|clt', 'CLT', 'Charlotte'], ['san antonio|sat', 'SAT', 'San Antonio'], ['washington|dulles|iad|dca', 'IAD', 'Washington DC'],
  ['philadelphia|phl', 'PHL', 'Philadelphia'], ['detroit|dtw', 'DTW', 'Detroit'], ['portland|pdx', 'PDX', 'Portland'], ['salt lake city|slc', 'SLC', 'Salt Lake City'], ['san diego', 'SAN', 'San Diego'],
  ['minneapolis|st\\.? paul|saint paul|twin cities|msp', 'MSP', 'Minneapolis–St. Paul'], ['chicago|o\'?hare|ord', 'ORD', 'Chicago'], ['denver|den', 'DEN', 'Denver'], ['dallas|dfw', 'DFW', 'Dallas–Fort Worth'],
  ['new york|nyc|jfk', 'JFK', 'New York'], ['boston|bos', 'BOS', 'Boston'], ['seattle|sea-?tac', 'SEA', 'Seattle'],
  ['toronto|yyz', 'YYZ', 'Toronto'], ['vancouver|yvr', 'YVR', 'Vancouver'], ['montreal|yul', 'YUL', 'Montreal'], ['mexico city', 'MEX', 'Mexico City'], ['cancun|cancún|cun', 'CUN', 'Cancún'],
  ['london|heathrow|lhr', 'LHR', 'London'], ['paris|cdg', 'CDG', 'Paris'], ['amsterdam|ams', 'AMS', 'Amsterdam'], ['frankfurt|fra', 'FRA', 'Frankfurt'], ['madrid', 'MAD', 'Madrid'],
  ['rome|fco', 'FCO', 'Rome'], ['dublin', 'DUB', 'Dublin'], ['zurich|zrh', 'ZRH', 'Zurich'], ['istanbul|ist', 'IST', 'Istanbul'], ['dubai|dxb', 'DXB', 'Dubai'], ['doha|doh', 'DOH', 'Doha'],
  ['delhi|new delhi|del', 'DEL', 'Delhi'], ['mumbai|bom', 'BOM', 'Mumbai'], ['bangalore|bengaluru|blr', 'BLR', 'Bengaluru'], ['kathmandu|ktm', 'KTM', 'Kathmandu'], ['dhaka|dac', 'DAC', 'Dhaka'],
  ['singapore|sin', 'SIN', 'Singapore'], ['bangkok|bkk', 'BKK', 'Bangkok'], ['hong kong|hkg', 'HKG', 'Hong Kong'], ['tokyo|narita|nrt|haneda|hnd', 'HND', 'Tokyo'], ['seoul|icn', 'ICN', 'Seoul'],
  ['beijing|pek', 'PEK', 'Beijing'], ['shanghai|pvg', 'PVG', 'Shanghai'], ['manila|mnl', 'MNL', 'Manila'], ['sydney|syd', 'SYD', 'Sydney'], ['melbourne|mel', 'MEL', 'Melbourne'], ['auckland|akl', 'AKL', 'Auckland'],
  ['johannesburg|jnb', 'JNB', 'Johannesburg'], ['cairo|cai', 'CAI', 'Cairo'], ['nairobi|nbo', 'NBO', 'Nairobi'], ['lagos', 'LOS', 'Lagos'],
  ['sao paulo|são paulo|gru', 'GRU', 'São Paulo'], ['buenos aires|eze', 'EZE', 'Buenos Aires'], ['bogota|bogotá|bog', 'BOG', 'Bogotá'], ['lima', 'LIM', 'Lima'], ['santiago|scl', 'SCL', 'Santiago'],
].map(([re, airport, city]) => ({ re: new RegExp(`^\\s*(?:the\\s+)?(?:${re})(?:\\s+(?:airport|area|city))?\\s*$`, 'i'), airport, city }));

/** { airport, city } for a short answer like "Kathmandu", "ktm" or "London", or null. */
function findAirport(text) {
  const t = String(text || '').trim();
  const hit = LIST.find((o) => o.re.test(t));
  if (hit) return { airport: hit.airport, city: hit.city };
  if (/^[A-Za-z]{3}$/.test(t)) return { airport: t.toUpperCase(), city: '' };
  return null;
}

/** The city name for an airport code, or '' when the list does not know it. */
function cityForAirport(code) {
  const c = String(code || '').toUpperCase();
  const hit = LIST.find((o) => o.airport === c);
  return hit ? hit.city : '';
}

module.exports = { findAirport, cityForAirport };
