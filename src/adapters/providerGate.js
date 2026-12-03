/**
 * One guarded way to call a paid-or-limited outside provider (Phase 1, 2026-12-03).
 *
 * Reuses the app's existing safety pieces instead of adding new ones:
 *   - liveDataCache: a fresh cached answer is used first, so the same search is never paid twice
 *   - callBudget: a hard weekly cap per provider set in code; when it is spent, no call is made
 *     (a stale cached answer is returned instead, clearly marked)
 *   - usageMeter: every call and error shows on the /advisor/admin page
 *   - a timeout, so a slow provider can never hold up a trip plan
 *
 * Returns { status, data, cachedAt, note } where status is one of:
 *   LIVE              the provider answered now
 *   CACHED            a fresh-enough stored answer was reused
 *   STALE_CACHE       weekly cap reached; an older stored answer was used
 *   BUDGET_EXHAUSTED  weekly cap reached and nothing stored
 *   RATE_LIMITED      the provider answered HTTP 429 (its rate or billing limit was reached)
 *   ERROR             the provider failed or timed out (never thrown to the caller)
 */

const { getCacheEntry, setCacheEntry } = require('../services/liveDataCache');
const { tryConsumeBudget } = require('../services/callBudget');
const usageMeter = require('../advisor/usageMeter');

const DEFAULT_TIMEOUT_MS = 12000;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    }),
  ]);
}

// Calls for the same cache key that start before the first one finishes share its result, so a
// plan that researches several options at once fetches a shared list (e.g. Viator's destinations)
// once and spends one weekly-limit unit, not one per option.
const inFlight = new Map();

function gatedCall(opts) {
  const pending = inFlight.get(opts.cacheKey);
  if (pending) return pending;
  const p = gatedCallOnce(opts).finally(() => inFlight.delete(opts.cacheKey));
  inFlight.set(opts.cacheKey, p);
  return p;
}

async function gatedCallOnce({ provider, cacheKey, ttlMs, weeklyCap, call, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const cached = getCacheEntry(cacheKey, ttlMs);
  if (cached && !cached.stale) return { status: 'CACHED', data: cached.data, cachedAt: cached.cachedAt, note: null };
  const { allowed } = tryConsumeBudget(provider, weeklyCap);
  if (!allowed) {
    if (cached) return { status: 'STALE_CACHE', data: cached.data, cachedAt: cached.cachedAt, note: `Weekly ${provider} limit reached; showing a stored result from ${cached.cachedAt}.` };
    return { status: 'BUDGET_EXHAUSTED', data: null, cachedAt: null, note: `Weekly ${provider} limit reached.` };
  }
  usageMeter.recordProviderCall(provider);
  try {
    const data = await withTimeout(Promise.resolve().then(call), timeoutMs);
    setCacheEntry(cacheKey, data);
    return { status: 'LIVE', data, cachedAt: new Date().toISOString(), note: null };
  } catch (err) {
    const message = String(err?.message || err).slice(0, 300);
    usageMeter.recordProviderError(provider, message);
    // HTTP 429 means the provider's own rate or billing limit was reached: say so plainly.
    const limited = err?.status === 429;
    const what = limited ? `${provider} says its usage limit was reached (HTTP 429)` : `${provider} failed (${message})`;
    if (cached) return { status: 'STALE_CACHE', data: cached.data, cachedAt: cached.cachedAt, note: `${what}; showing a stored result from ${cached.cachedAt}.` };
    return { status: limited ? 'RATE_LIMITED' : 'ERROR', data: null, cachedAt: null, note: limited ? `${what}. No price was taken from it.` : `${provider} failed: ${message}` };
  }
}

/** Reads a JSON reply and turns a non-2xx status into an error with the provider's message. */
async function readJson(res, provider) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const detail = body?.error?.message || body?.message || body?.error || '';
    const err = new Error(`${provider} HTTP ${res.status}${detail ? `: ${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 200)}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

module.exports = { gatedCall, readJson, withTimeout };
