/**
 * "Your travel profile" (owner request 2026-12-07): optional, private, per account.
 *
 *   homeAirport  3-letter airport code, e.g. MSP. Used when a request does not say where from.
 *   homeZip      5-digit US ZIP. Used for drive times on camping and getaway trips.
 *   dreams       up to 3 dream vacations, in the person's own words. Shown as one-tap ideas on
 *                Discover, and an option that matches one is marked "On your dream list".
 *                They never change prices or the ranking.
 *
 * Stored on the account record (doc.users[id].travelProfile), so "Download my data" already
 * includes it and "Delete my account" already removes it. "Delete my travel profile" clears it.
 */

const store = require('../advisor/store');

const MAX_DREAMS = 3;
const DREAM_MAX_LEN = 80;
const FIELDS = ['homeAirport', 'homeZip', 'dreams'];

function cleanText(s, n) {
  return String(s || '').replace(/[<>"`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function empty() {
  return { homeAirport: null, homeZip: null, dreams: [] };
}

function get(userId) {
  if (!userId) return empty();
  return store.read((doc) => {
    const tp = doc.users?.[userId]?.travelProfile || {};
    return {
      homeAirport: /^[A-Z]{3}$/.test(tp.homeAirport || '') ? tp.homeAirport : null,
      homeZip: /^\d{5}$/.test(tp.homeZip || '') ? tp.homeZip : null,
      dreams: Array.isArray(tp.dreams) ? tp.dreams.filter((d) => typeof d === 'string' && d).slice(0, MAX_DREAMS) : [],
    };
  });
}

function isEmpty(p) {
  return !p || (!p.homeAirport && !p.homeZip && !(p.dreams || []).length);
}

/** Checks the form. Returns { ok, profile } or { ok:false, error }. Empty fields are allowed. */
function validate(input = {}) {
  const airport = cleanText(input.homeAirport, 10).toUpperCase();
  if (airport && !/^[A-Z]{3}$/.test(airport)) return { ok: false, error: 'Home airport: please type the 3-letter airport code, for example MSP.' };
  const zip = cleanText(input.homeZip, 10);
  if (zip && !/^\d{5}$/.test(zip)) return { ok: false, error: 'Home ZIP: please type 5 digits, for example 55449.' };
  if (zip && !require('../geo/usGeo').zipInfo(zip)) return { ok: false, error: `I could not find ZIP ${zip}. Please check the 5 digits, for example 55449.` };
  const raw = Array.isArray(input.dreams) ? input.dreams : [input.dream1, input.dream2, input.dream3];
  const dreams = [...new Set(raw.map((d) => cleanText(d, DREAM_MAX_LEN)).filter(Boolean))].slice(0, MAX_DREAMS);
  return { ok: true, profile: { homeAirport: airport || null, homeZip: zip || null, dreams } };
}

function save(userId, input) {
  const v = validate(input);
  if (!v.ok) return v;
  const done = store.update((doc) => {
    const u = doc.users?.[userId];
    if (!u) return false;
    const rest = { ...(u.travelProfile || {}) };
    for (const k of FIELDS) delete rest[k];
    u.travelProfile = { ...rest, ...Object.fromEntries(Object.entries(v.profile).filter(([, val]) => val != null && !(Array.isArray(val) && !val.length))), updatedAt: new Date().toISOString() };
    return true;
  });
  return done ? { ok: true, profile: v.profile } : { ok: false, error: 'Please sign in again.' };
}

/** "Delete my travel profile": removes every field of it. */
function clear(userId) {
  return store.update((doc) => {
    const u = doc.users?.[userId];
    if (!u) return false;
    u.travelProfile = {};
    return true;
  });
}

/** The site's base profile with this person's home airport and ZIP on top (for the engine). */
function homeProfileFor(userId, base) {
  const p = get(userId);
  return { ...base, ...(p.homeAirport ? { airport: p.homeAirport } : {}), ...(p.homeZip ? { homeZip: p.homeZip } : {}) };
}

module.exports = { get, save, clear, validate, isEmpty, homeProfileFor, MAX_DREAMS, DREAM_MAX_LEN };
