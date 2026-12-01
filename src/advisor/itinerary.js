/**
 * Day-by-day itinerary and map data (spec section 10). Built only from known facts: sailing dates
 * and port times from the cited listing, live flight times when a live offer exists, and real
 * coordinates. Where a time or route is not known, it says so instead of inventing one.
 */

const { PLACES } = require('../data/advisorCatalog');
const { addDays } = require('./researchPlanner');

function fmtDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function flightLine(flight, direction, origin, dest) {
  const offer = flight?.status === 'LIVE' ? flight.offer : null;
  const slice = offer?.itineraries?.[direction === 'out' ? 0 : 1];
  if (slice?.segments?.length) {
    const first = slice.segments[0];
    const last = slice.segments[slice.segments.length - 1];
    return `Fly ${first.departure.airportCode} ${first.departure.localTime?.slice(11, 16)} → ${last.arrival.airportCode} ${last.arrival.localTime?.slice(11, 16)} (${slice.stops === 0 ? 'nonstop' : `${slice.stops} stop${slice.stops > 1 ? 's' : ''}`}, live offer).`;
  }
  return `Fly ${origin} → ${dest}. Flight times not verified yet — choose a flight that lands by early afternoon.`;
}

function buildItinerary(r, profile) {
  const o = r.option;
  const origin = profile.origin?.airport || 'your airport';
  const days = [];
  if (!r.dates.start) return { days, note: 'Add travel dates to see a day-by-day plan.' };
  if (o.type === 'cruise') {
    const fly = addDays(r.dates.start, -1);
    days.push({
      date: fly, title: 'Travel day', location: PLACES[o.arrivalAirport]?.name || o.arrivalAirport,
      travel: [flightLine(r.flight, 'out', origin, o.arrivalAirport), 'Transfer to a hotel near the port.'],
      stay: 'Pre-cruise hotel (book separately)', activities: ['Settle in; flying in the day before protects you from flight delays.'],
      meals: ['Dinner on your own'], reminders: ['Pack passports or birth certificates + photo ID', 'Keep cruise documents in your carry-on'],
    });
    days.push({
      date: r.dates.start, title: 'Embarkation', location: PLACES[o.departurePort]?.name,
      travel: ['Transfer to the cruise terminal. Your boarding time is on your cruise documents.'],
      stay: `${o.shortName} — your cabin`, activities: ['Safety drill, explore the ship, sail-away'],
      meals: ['Included: buffet and main dining room'], reminders: ['Gratuities are charged daily to your onboard account'],
    });
    const ports = o.portsOfCall || [];
    for (let d = 1; d < o.nights; d += 1) {
      const port = ports.find((p) => p.day === d);
      days.push({
        date: addDays(r.dates.start, d),
        title: port ? port.label : 'At sea or port (not verified)',
        location: port ? port.label : 'Not verified',
        travel: [],
        stay: `${o.shortName}`,
        activities: port ? [`In port ${port.time} (as listed for the ${o.portsSource?.note ? 'cited' : ''} sailing; confirm on your booking)`, 'Beach time or an optional excursion'] : ['Check your booking for this day\'s port'],
        meals: ['Included: buffet and main dining room'],
        reminders: port ? ['Be back on board 30–60 minutes before departure'] : [],
      });
    }
    days.push({
      date: r.dates.end, title: 'Disembark and fly home', location: PLACES[o.departurePort]?.name,
      travel: ['Disembark in the morning; transfer to the airport.', flightLine(r.flight, 'back', o.arrivalAirport, origin)],
      stay: 'Home', activities: [], meals: ['Breakfast on board'], reminders: ['Book a flight after about noon to allow for disembarkation'],
    });
  } else {
    const nights = r.dates.nights;
    const isAi = o.type === 'all_inclusive_resort';
    for (let d = 0; d <= nights; d += 1) {
      const date = addDays(r.dates.start, d);
      if (d === 0) {
        days.push({
          date, title: 'Arrival', location: PLACES[o.arrivalAirport]?.name,
          travel: [flightLine(r.flight, 'out', origin, o.arrivalAirport), 'Transfer to the hotel.'],
          stay: o.shortName, activities: ['Check in, beach or pool'], meals: [isAi ? 'Included at the resort' : 'Dinner on your own'],
          reminders: o.documentsKey === 'mexico_flight' ? ['Passport required', 'Keep the immigration form you receive on arrival'] : [],
        });
      } else if (d === nights) {
        days.push({
          date, title: 'Fly home', location: PLACES[o.arrivalAirport]?.name,
          travel: ['Check out and transfer to the airport.', flightLine(r.flight, 'back', o.arrivalAirport, origin)],
          stay: 'Home', activities: [], meals: [isAi ? 'Breakfast at the resort' : 'Breakfast on your own'], reminders: ['International flights: arrive at the airport 3 hours early'],
        });
      } else {
        days.push({
          date, title: d === Math.ceil(nights / 2) ? 'Optional excursion day' : 'Beach and relaxation', location: o.shortName,
          travel: [], stay: o.shortName,
          activities: d === Math.ceil(nights / 2) ? ['Optional paid excursion (not included)', 'Or a quiet beach day'] : ['Beach, pool, spa or reading'],
          meals: [isAi ? 'Included at the resort' : 'Meals on your own (budgeted as an estimate)'], reminders: [],
        });
      }
    }
  }
  return { days: days.map((d) => ({ ...d, dateLabel: fmtDate(d.date) })), note: 'Times shown come from the cited listing or a live flight offer; anything else is marked as not verified.' };
}

function point(key, role) {
  const p = PLACES[key];
  return p ? { key, role, name: p.name, lat: p.lat, lon: p.lon, approximate: Boolean(p.approximate) } : null;
}

/** Map pins and straight-line connectors (explicitly NOT routes). */
function buildMap(r, profile) {
  const o = r.option;
  const pts = [];
  const origin = profile.origin?.airport;
  if (origin && PLACES[origin]) pts.push(point(origin, 'Departure airport'));
  pts.push(point(o.arrivalAirport, 'Arrival airport'));
  if (o.type === 'cruise') {
    pts.push(point(o.departurePort, 'Cruise port'));
    for (const p of o.portsOfCall || []) pts.push(point(p.place, 'Port of call'));
  } else {
    pts.push(point(o.location, 'Stay (approximate area)'));
    if (o.id.includes('cancun') || o.regions.includes('cancun')) pts.push(point('PLAYA_DELFINES', 'Beach'));
  }
  const points = pts.filter(Boolean);
  const lines = [];
  if (origin && PLACES[origin]) lines.push({ from: origin, to: o.arrivalAirport, kind: 'flight', label: 'Flight (drawn as a straight line, not the flight path)' });
  if (o.type === 'cruise' && o.portsOfCall?.length) {
    const seq = [o.departurePort, ...o.portsOfCall.map((p) => p.place), o.departurePort];
    for (let i = 0; i < seq.length - 1; i += 1) lines.push({ from: seq[i], to: seq[i + 1], kind: 'cruise', label: 'Port order (straight line, not the ship\'s route)' });
  }
  return { points, lines: lines.map((l) => ({ ...l, fromPt: PLACES[l.from], toPt: PLACES[l.to] })).filter((l) => l.fromPt && l.toPt), attribution: '© OpenStreetMap contributors' };
}

module.exports = { buildItinerary, buildMap };
