'use strict';
/**
 * US places from open data (owner request 2026-12-10): is this ZIP real, what city is it, and which
 * airports are nearest. Data files live in src/data/geo (see the README there for sources and licences).
 * Loaded once, on first use. Nothing here changes prices, ranking or the travel engine.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'geo');
let zips = null;
let airports = null;
let cities = null;

function load() {
  if (zips) return;
  zips = new Map();
  for (const line of fs.readFileSync(path.join(DIR, 'us-zips.tsv'), 'utf8').split('\n')) {
    const [zip, city, state, lat, lon] = line.split('\t');
    if (zip && lat) zips.set(zip, { zip, city, state, lat: Number(lat), lon: Number(lon) });
  }
  airports = [];
  for (const line of fs.readFileSync(path.join(DIR, 'us-airports.tsv'), 'utf8').split('\n')) {
    const [code, city, state, lat, lon, size, name] = line.split('\t');
    if (code && lat) airports.push({ code, city, state, lat: Number(lat), lon: Number(lon), size, name });
  }
}

/** { zip, city, state, lat, lon } for a real 5-digit US ZIP, else null. */
function zipInfo(zip) {
  load();
  return zips.get(String(zip || '').trim()) || null;
}

/** Straight-line miles between two points. */
function miles(a, b) {
  const R = 3958.8;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * The nearest airports to a ZIP, big ones first within reach. Returns [{ code, city, state, name, miles }].
 * A small airport is only listed if no big one is within 60 miles.
 */
function nearestAirports(zip, count = 3) {
  const z = typeof zip === 'object' ? zip : zipInfo(zip);
  if (!z) return [];
  load();
  const all = airports.map((a) => ({ ...a, miles: Math.round(miles(z, a)) })).sort((x, y) => x.miles - y.miles);
  const big = all.filter((a) => a.size === 'L');
  const near = all.filter((a) => a.miles <= 60 || a === all[0]);
  const pool = [...new Map([...near.slice(0, 2), ...big.slice(0, count)].map((a) => [a.code, a])).values()];
  // A big airport within an hour's drive comes first (Dallas: DFW before Love Field), then by distance.
  const HUBS = new Set(['DFW', 'ORD', 'JFK', 'IAH', 'LAX', 'MIA', 'SFO', 'IAD', 'ATL']);
  const rank = (a) => (HUBS.has(a.code) && a.miles <= 60 ? -1 : a.size === 'L' && a.miles <= 60 ? 0 : 1);
  return pool.sort((x, y) => rank(x) - rank(y) || x.miles - y.miles).slice(0, count)
    .map(({ code, city, state, name, miles: m }) => ({ code, city, state, name, miles: m }));
}

/** Is this 3-letter code a US airport with scheduled flights? */
function isUsAirport(code) {
  load();
  const c = String(code || '').toUpperCase();
  return airports.some((a) => a.code === c);
}

/** "Denver, CO" for a ZIP, or '' when unknown. */
function placeLabel(zip) {
  const z = zipInfo(zip);
  return z ? `${z.city}, ${z.state}` : '';
}

/** A rough drive time in hours between two ZIPs: straight line x 1.25 at 55 mph. Always an estimate. */
function driveHoursEstimate(zipA, zipB) {
  const a = zipInfo(zipA); const b = zipInfo(zipB);
  if (!a || !b) return null;
  return Math.round(((miles(a, b) * 1.25) / 55) * 10) / 10;
}

/** First ZIP record for a "City, ST" (any ZIP of that city; good enough for a town-to-town estimate). */
function cityInfo(city, state) {
  load();
  if (!cities) {
    cities = new Map();
    for (const z of zips.values()) {
      const k = `${z.city.toLowerCase()}|${z.state}`;
      if (!cities.has(k)) cities.set(k, z);
    }
  }
  return cities.get(`${String(city || '').trim().toLowerCase()}|${String(state || '').trim().toUpperCase()}`) || null;
}

module.exports = { cityInfo, zipInfo, nearestAirports, isUsAirport, placeLabel, driveHoursEstimate, miles };
