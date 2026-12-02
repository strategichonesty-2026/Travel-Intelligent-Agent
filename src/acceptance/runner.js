/**
 * Runs the TIA acceptance cases against a RUNNING copy of the application over HTTP, exactly as
 * a traveler's browser would, and records what actually happened:
 *
 *   1. POST /api/intelligence/plan   the shared engine's full answer with its evidence trace
 *   2. POST /plan (the homepage form) and follow the redirect to the page the traveler lands on
 *
 * Each case's checks (cases.js) are then evaluated on that real output. Nothing is filled in by
 * hand: the evidence stored for the Quality & Test Center is the output of these calls.
 *
 * Status of a case:
 *   FAIL     a check failed (or the application returned an error)
 *   BLOCKED  an external provider the run used failed or timed out, so the result is not proof
 *   PASS     every check passed and no provider failed
 * The data mode says whether providers were LIVE or MOCKED (test stand-ins).
 */

const crypto = require('crypto');
const { CASES } = require('./cases');
const { understoodFacts } = require('../views/intelligenceViews');

const HEADER = 'x-tia-acceptance';

function cookieHeader(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
}

function keepCookies(jar, res) {
  for (const c of res.headers.getSetCookie?.() || []) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    if (i > 0) jar[kv.slice(0, i)] = kv.slice(i + 1);
  }
}

async function http(baseUrl, method, path, { json, form, jar, token }) {
  const headers = { Cookie: cookieHeader(jar), Origin: baseUrl };
  if (token) headers[HEADER] = token;
  let body;
  if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body, redirect: 'manual' });
  keepCookies(jar, res);
  return res;
}

function topResults(api) {
  const out = [];
  for (const r of api.results || []) {
    for (const i of (r.items || []).slice(0, 4)) {
      out.push({
        category: r.label,
        name: i.name,
        price: i.price?.amount != null ? `${i.price.totalLabel === 'at least' ? 'at least ' : ''}$${Math.round(i.price.amount).toLocaleString('en-US')} ${i.price.basis || ''}`.trim() : 'no price',
        label: i.price?.label || 'UNVERIFIED',
        limitations: (i.limitations || []).slice(0, 3),
      });
    }
  }
  return out;
}

function sourcesOf(api) {
  const list = [];
  for (const r of api.results || []) for (const s of r.sources || []) list.push({ label: `${r.label}: ${s.label}`, url: s.url, checkedAt: s.checkedAt || null });
  for (const r of api.results || []) for (const h of r.highlights || []) if (h.url) list.push({ label: `${r.label}: ${h.name}`, url: h.url, checkedAt: h.researchedAt || null });
  for (const o of api.comparison || []) for (const u of o.sources || []) list.push({ label: o.name, url: u, checkedAt: null });
  const seen = new Set();
  return list.filter((s) => (seen.has(s.url) ? false : seen.add(s.url))).slice(0, 20);
}

/**
 * Runs one case. options: { baseUrl, token, environment, commit, version }.
 * Returns the evidence record (also used as the test's "actual" output).
 */
async function runCase(def, { baseUrl, token = null, environment = 'unknown', commit = null, version = null } = {}) {
  const started = Date.now();
  const executedAt = new Date(started).toISOString();
  const log = [`${executedAt} start ${def.id} against ${baseUrl.replace(/\/\/[^/]*@/, '//')}`];
  const errors = [];
  const ev = { request: def.request, api: null, page: null };
  const jar = {};

  try {
    const res = await http(baseUrl, 'POST', '/api/intelligence/plan', { json: { request: def.request }, jar, token });
    log.push(`POST /api/intelligence/plan -> HTTP ${res.status}`);
    if (res.ok) ev.api = await res.json();
    else errors.push(`Engine API returned HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  } catch (err) {
    errors.push(`Engine API call failed: ${err.message}`);
  }

  try {
    const res = await http(baseUrl, 'POST', '/plan', { form: { request: def.request }, jar, token });
    const location = res.headers.get('location');
    ev.page = { status: res.status, location, targetStatus: null, html: '' };
    log.push(`POST /plan -> HTTP ${res.status}${location ? ` -> ${location.slice(0, 80)}` : ''}`);
    if (location) {
      const target = await http(baseUrl, 'GET', location, { jar, token });
      ev.page.targetStatus = target.status;
      ev.page.html = await target.text();
      log.push(`GET ${location.slice(0, 80)} -> HTTP ${target.status} (${ev.page.html.length} bytes)`);
    } else {
      ev.page.html = await res.text();
    }
  } catch (err) {
    errors.push(`Homepage form call failed: ${err.message}`);
  }

  const checks = def.checks.map((c, i) => {
    let out;
    try {
      out = c.run(ev);
    } catch (err) {
      out = { pass: false, actual: `check could not run: ${err.message}` };
    }
    log.push(`check ${i + 1} ${out.pass ? 'PASS' : 'FAIL'}: ${c.description}`);
    return { n: i + 1, description: c.description, expected: c.expected, actual: typeof out.actual === 'string' ? out.actual : JSON.stringify(out.actual), pass: out.pass };
  });

  const api = ev.api || {};
  const providers = api.providers || [];
  const providerFailures = providers.filter((p) => p.mode === 'ERROR' || (p.mode === 'LIVE' && p.failed > 0));
  const failed = checks.filter((c) => !c.pass);
  let status = 'pass';
  let statusReason = `All ${checks.length} checks passed.`;
  if (errors.length || failed.length) {
    status = 'fail';
    statusReason = errors.length ? errors.join(' ') : `${failed.length} of ${checks.length} checks failed: ${failed.map((c) => `#${c.n} ${c.description}`).join('; ')}`;
  }
  if (providerFailures.length) {
    status = 'blocked';
    statusReason = `External provider unavailable: ${providerFailures.map((p) => `${p.name} (${(p.errors || []).join(', ') || 'failed'})`).join('; ')}. ${failed.length ? `${failed.length} check(s) also failed.` : 'All checks passed, but the result is not proof while a provider failed.'}`;
  }
  const durationMs = Date.now() - started;
  log.push(`${new Date().toISOString()} end ${def.id}: ${status.toUpperCase()} in ${durationMs} ms`);

  const profile = api.understood?.profile || null;
  return {
    format: 'tia-evidence/v1',
    caseId: def.id,
    name: def.name,
    category: def.category,
    request: def.request,
    input: {
      calls: [
        { method: 'POST', path: '/api/intelligence/plan', body: { request: def.request } },
        { method: 'POST', path: '/plan', form: { request: def.request } },
        ...(ev.page?.location ? [{ method: 'GET', path: ev.page.location }] : []),
      ],
    },
    extracted: profile ? understoodFacts(profile).map(([label, value]) => ({ label, value })) : [],
    extractedRaw: profile ? {
      origin: profile.origin, travelers: profile.travelers, dates: profile.dates, budget: profile.budget, nightlyBudget: profile.nightlyBudget,
      departureRegion: profile.departureRegion, constraints: { maxDriveMinutes: profile.constraints?.maxDriveMinutes ?? null },
      preferences: profile.preferences, assumptions: profile.assumptions,
    } : null,
    expectedExtraction: def.expectedExtraction.map(([label, value]) => ({ label, value })),
    expectedRouting: def.expectedRouting,
    actualRouting: api.routing ? { mode: api.routing.mode, categories: (api.routing.categories || []).map((c) => c.label), explanation: api.routing.explanation, landedOn: ev.page?.location || '(stayed on the homepage)' } : null,
    expectedOutput: def.expectedOutput,
    actualOutput: {
      summaries: (api.results || []).map((r) => `${r.label}: ${r.summary}`),
      topResults: topResults(api),
      comparison: (api.comparison || []).map((o) => ({ rank: o.rank, name: o.name, total: o.total, totalLabel: o.totalLabel, label: o.priceLabel, withinBudget: o.withinBudget })),
      recommendation: api.recommendation?.text || null,
      questions: [...(api.understood?.questions || []).map((q) => q.question), ...(api.results || []).flatMap((r) => r.followUps || [])],
    },
    checks,
    services: api.services || [],
    providers,
    dataMode: api.dataMode || 'unknown',
    sources: sourcesOf(api),
    warnings: api.warnings || [],
    errors,
    status,
    statusReason,
    executedAt,
    durationMs,
    environment,
    appVersion: version,
    commit,
    log,
  };
}

/** Runs several cases one after another (predictable provider load). */
async function runSuite(options = {}, ids = null) {
  const defs = ids ? CASES.filter((c) => ids.includes(c.id)) : CASES;
  const out = [];
  for (const def of defs) out.push(await runCase(def, options));
  return out;
}

/** Wraps evidence records as a tia-test-report/v1 report for the Test Center store. */
function toReport(evidenceList, { runId, source, environment, commit, branch = null, version = null, startedAt, finishedAt }) {
  return {
    format: 'tia-test-report/v1',
    run: {
      id: runId || `tia-${source}-${crypto.randomUUID()}`,
      kind: 'automated',
      source,
      environment,
      commit,
      branch,
      version,
      startedAt,
      finishedAt,
    },
    results: evidenceList.map((e) => ({
      name: `[REQ-14][${e.caseId}] ${e.name}`,
      file: 'src/acceptance/cases.js',
      status: e.status,
      durationMs: e.durationMs,
      actual: e,
      error: e.status === 'fail' ? { message: e.statusReason } : null,
      skipReason: e.status === 'blocked' ? `BLOCKED: ${e.statusReason}` : null,
    })),
    evidence: [{ type: 'log', title: `Acceptance run log (${evidenceList.length} case(s))`, text: evidenceList.map((e) => e.log.join('\n')).join('\n\n') }],
  };
}

module.exports = { runCase, runSuite, toReport, HEADER, CASES };
