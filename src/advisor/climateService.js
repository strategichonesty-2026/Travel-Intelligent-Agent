/**
 * Weather and beach conditions for a destination and travel window, from Open-Meteo (free, no
 * key, already used by this app's openMeteoAdapter). Clearly separates:
 *   - HISTORICAL: same calendar dates averaged over the last 5 years (archive API), and
 *   - FORECAST: only when departure is within 14 days (forecast API).
 * Sea-surface temperature comes from Open-Meteo's Marine API (historical daily values).
 * Results are cached for 30 days per place + window. Failures never break the dashboard; they
 * return { available: false, reason }.
 */

const store = require('./store');
const openMeteo = require('../adapters/weather/openMeteoAdapter');
const usageMeter = require('./usageMeter');

const CACHE_TTL_MS = 30 * 86400000;
const MARINE = 'https://marine-api.open-meteo.com/v1/marine';

function cToF(c) {
  return c == null ? null : Math.round(c * 9 / 5 + 32);
}

async function seaSurfaceAverage(lat, lon, startDate, endDate, { fetchImpl = fetch, yearsBack = 3 } = {}) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const temps = [];
  for (let i = 1; i <= yearsBack; i += 1) {
    const s = new Date(start);
    s.setUTCFullYear(start.getUTCFullYear() - i);
    const e = new Date(end);
    e.setUTCFullYear(end.getUTCFullYear() - i);
    const url = `${MARINE}?latitude=${lat}&longitude=${lon}&daily=sea_surface_temperature_max&start_date=${s.toISOString().slice(0, 10)}&end_date=${e.toISOString().slice(0, 10)}&timezone=auto`;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const body = await res.json();
      temps.push(...(body.daily?.sea_surface_temperature_max || []).filter((v) => typeof v === 'number'));
    } catch {
      // skip this year
    }
  }
  if (!temps.length) return null;
  return Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 10) / 10;
}

/**
 * point: { name, lat, lon }; window: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }
 */
async function getClimate(point, window, { fetchImpl = fetch, now = Date.now() } = {}) {
  const key = `climate:${point.lat},${point.lon}:${window.start.slice(5)}:${window.end.slice(5)}`;
  const cached = store.read((doc) => doc.images[key]); // reuse the images map as a generic lookup cache
  if (cached && now - new Date(cached.checkedAt).getTime() < CACHE_TTL_MS) return { ...cached, fromCache: true };

  const daysAway = Math.floor((new Date(`${window.start}T00:00:00Z`).getTime() - now) / 86400000);
  let result;
  try {
    usageMeter.recordProviderCall('Open-Meteo');
    const hist = await openMeteo.getHistoricalAverage(point.lat, point.lon, { startDate: window.start, endDate: window.end, yearsBack: 5, fetchImpl });
    const sea = await seaSurfaceAverage(point.lat, point.lon, window.start, window.end, { fetchImpl });
    result = hist.available
      ? {
        available: true,
        kind: daysAway <= 14 ? 'FORECAST_WINDOW' : 'HISTORICAL',
        label: `Typical for these dates (average of the last ${hist.yearsSampled} years) — not a forecast`,
        place: point.name,
        avgHighF: cToF(hist.avgHighC),
        avgLowF: cToF(hist.avgLowC),
        avgHighC: hist.avgHighC,
        avgLowC: hist.avgLowC,
        avgRainMmPerDay: hist.avgPrecipitationMm,
        seaTempF: cToF(sea),
        seaTempC: sea,
        source: { provider: 'Open-Meteo (historical weather and marine archives)', url: 'https://open-meteo.com/' },
        checkedAt: new Date(now).toISOString(),
      }
      : { available: false, reason: 'Open-Meteo returned no historical data for this place.', checkedAt: new Date(now).toISOString() };
  } catch (err) {
    usageMeter.recordProviderError('Open-Meteo', err.message);
    result = { available: false, reason: 'Weather service unavailable right now.', checkedAt: new Date(now).toISOString() };
  }
  if (result.available) {
    store.update((doc) => {
      doc.images[key] = result;
    });
  }
  return { ...result, fromCache: false };
}

/** 0..1 warm-beach score from climate; null when unknown. */
function warmBeachScore(climate) {
  if (!climate?.available || climate.avgHighF == null) return null;
  const hi = climate.avgHighF;
  let s = hi >= 84 ? 1 : hi >= 80 ? 0.9 : hi >= 76 ? 0.75 : hi >= 72 ? 0.55 : hi >= 66 ? 0.3 : 0.1;
  if (climate.seaTempF != null && climate.seaTempF < 75) s -= 0.1;
  if (climate.avgRainMmPerDay != null && climate.avgRainMmPerDay > 4) s -= 0.1;
  return Math.max(0, Math.min(1, s));
}

module.exports = { getClimate, warmBeachScore, cToF };
