const store = require('./store');

/**
 * Monthly usage counters (AI spend, searches per account, provider calls) and a capped provider
 * error log. Feeds the AI hard cap, plan usage limits and the admin dashboard.
 */

function monthKey(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

function bucket(doc, key = monthKey()) {
  doc.usage[key] = doc.usage[key] || { aiUsd: 0, aiCalls: 0, aiRefused: 0, searches: {}, providerCalls: {}, plansBuilt: 0 };
  return doc.usage[key];
}

function getMonth(key = monthKey()) {
  return store.read((doc) => JSON.parse(JSON.stringify(doc.usage[key] || { aiUsd: 0, aiCalls: 0, aiRefused: 0, searches: {}, providerCalls: {}, plansBuilt: 0 })));
}

function recordAiSpend(usd) {
  store.update((doc) => {
    const b = bucket(doc);
    b.aiUsd = Math.round((b.aiUsd + usd) * 1e6) / 1e6;
    b.aiCalls += 1;
  });
}

function recordAiRefused() {
  store.update((doc) => {
    bucket(doc).aiRefused += 1;
  });
}

function aiSpentThisMonth() {
  return getMonth().aiUsd;
}

function searchesThisMonth(accountKey) {
  return getMonth().searches[accountKey] || 0;
}

function recordSearch(accountKey) {
  store.update((doc) => {
    const b = bucket(doc);
    b.searches[accountKey] = (b.searches[accountKey] || 0) + 1;
    b.plansBuilt += 1;
  });
}

function recordProviderCall(provider) {
  store.update((doc) => {
    const b = bucket(doc);
    b.providerCalls[provider] = (b.providerCalls[provider] || 0) + 1;
  });
}

const MAX_ERROR_LOG = 200;

function recordProviderError(provider, message) {
  store.update((doc) => {
    doc.providerErrors.push({ at: new Date().toISOString(), provider, message: String(message || '').slice(0, 300) });
    if (doc.providerErrors.length > MAX_ERROR_LOG) doc.providerErrors.splice(0, doc.providerErrors.length - MAX_ERROR_LOG);
  });
}

function recentProviderErrors(limit = 50) {
  return store.read((doc) => doc.providerErrors.slice(-limit).reverse());
}

module.exports = {
  monthKey, getMonth, recordAiSpend, recordAiRefused, aiSpentThisMonth, searchesThisMonth, recordSearch,
  recordProviderCall, recordProviderError, recentProviderErrors,
};
