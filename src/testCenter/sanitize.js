/**
 * Redaction applied to everything that enters Test Center storage (reports, logs, evidence
 * text). The Test Center must never show credentials or customer personal data.
 */

const SECRET_ENV_NAMES = [
  'ADMIN_PASSWORD', 'TEST_CENTER_INGEST_TOKEN', 'DUFFEL_ACCESS_TOKEN', 'GOOGLE_PLACES_API_KEY',
  'RIDB_API_KEY', 'NPS_API_KEY', 'ODC_PARTNER_ID', 'VRBO_PARTNERIZE_ID', 'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY', 'GITHUB_TOKEN', 'GH_TOKEN', 'UNSPLASH_ACCESS_KEY', 'PEXELS_API_KEY',
  'AMADEUS_API_KEY', 'AMADEUS_API_SECRET', 'DATABASE_URL',
];

const PATTERNS = [
  [/duffel_(test|live)_[A-Za-z0-9_-]+/g, 'duffel_$1_[REDACTED]'],
  [/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GOOGLE_KEY]'],
  [/sk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_API_KEY]'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/(authorization\s*[:=]\s*)(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1$2 [REDACTED]'],
  [/\b(bearer)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]'],
  [/([?&](?:key|api_key|apikey|token|access_token|password)=)[^&\s"']+/gi, '$1[REDACTED]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
  [/postgres(ql)?:\/\/[^\s"']+/gi, '[REDACTED_DATABASE_URL]'],
];

function secretValues(env = process.env) {
  return SECRET_ENV_NAMES.map((n) => env[n]).filter((v) => typeof v === 'string' && v.length >= 6);
}

function redactString(str, env = process.env) {
  let out = String(str);
  for (const v of secretValues(env)) out = out.split(v).join('[REDACTED]');
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  // Absolute paths reveal machine layout; keep paths repo-relative.
  out = out.replace(/(?:file:\/\/)?\/(?:home|Users|root|tmp|opt|app|github\/workspace)[^\s:'")]*?\/(src|test|scripts)\//g, '$1/');
  return out;
}

function truncate(str, max) {
  const s = String(str);
  return s.length > max ? `${s.slice(0, max)}… [truncated ${s.length - max} chars]` : s;
}

// Deep-sanitizes a JSON value; strings are redacted and capped, depth and size are bounded.
function sanitizeValue(value, { maxString = 4000, depth = 0, env = process.env } = {}) {
  if (depth > 8) return '[depth limit]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return truncate(redactString(value, env), maxString);
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => sanitizeValue(v, { maxString, depth: depth + 1, env }));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 100)) {
      if (/password|secret|token|api[_-]?key|authorization|cookie/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v, { maxString, depth: depth + 1, env });
      }
    }
    return out;
  }
  return String(value);
}

module.exports = { redactString, sanitizeValue, truncate, SECRET_ENV_NAMES };
