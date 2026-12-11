'use strict';
/**
 * A record of who agreed to which version of the Terms and Privacy Policy, and when (Terms and consent, 2026-12-11).
 * Kept per account, removed when the account is deleted, and included in "Download my data".
 */
const store = require('./store');
const { TERMS_VERSION, PRIVACY_VERSION } = require('../legal/documents');

function record(userId, { source = 'signup', now = new Date() } = {}) {
  if (!userId) return false;
  return store.update((doc) => {
    doc.consents = doc.consents || {};
    doc.consents[userId] = { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: now.toISOString(), source: String(source).slice(0, 20) };
    return true;
  });
}

function get(userId) {
  return store.read((doc) => (doc.consents?.[userId] ? { ...doc.consents[userId] } : null));
}

/** True when the form's agreement box was ticked. */
function agreed(body) {
  return body?.agree === 'on' || body?.agree === 'true';
}

module.exports = { record, get, agreed };
