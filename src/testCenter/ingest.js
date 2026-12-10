const { Buffer } = require('buffer');
const { newId } = require('./store');
const { sanitizeValue, truncate, redactString } = require('./sanitize');
const { RESULT_STATUSES, EVIDENCE_TYPES, TEST_CATEGORIES, PROVIDER_MODES } = require('./statuses');

/**
 * Ingests one test report (format "tia-test-report/v1", see docs/TEST_CENTER.md) into storage.
 * Every report becomes a NEW run with new result records; nothing earlier is changed. A report
 * whose run id was already ingested is refused, so retries cannot double count.
 */

const REPORT_FORMAT = 'tia-test-report/v1';
const LIMITS = { results: 5000, evidence: 40, fileBytes: 600 * 1024 };
const REQ_TAG = /\[((?:REQ|TQC)-\d{2})\]/g;
const TC_TAG = /\[?\b(TC-[A-Z0-9]+-\d{3}|TIA-\d{3})\b\]?/g;
const FILE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'text/plain': 'txt', 'application/json': 'json' };

class IngestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function isIsoDate(v) {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v));
}

function normalizeFile(file) {
  if (!file) return null;
  const s = String(file).replace(/^file:\/\//, '').replace(/\\/g, '/');
  const idx = s.search(/(^|\/)(test|src|scripts)\//);
  return idx === -1 ? s.split('/').pop() : s.slice(idx === 0 ? 0 : idx + 1);
}

function tagsFromName(name) {
  const requirementIds = [...String(name).matchAll(REQ_TAG)].map((m) => m[1]);
  const testCaseIds = [...String(name).matchAll(TC_TAG)].map((m) => m[1]);
  return { requirementIds, testCaseIds };
}

/** Links each raw result to catalogued test cases (by tag, then file rule, then untagged rule). */
function mapResults(rawResults, testCases) {
  const byId = new Map(testCases.map((tc) => [tc.id, tc]));
  const fileRules = testCases.filter((tc) => tc.match && (tc.match.file || tc.match.files));
  const untaggedRule = testCases.find((tc) => tc.match && tc.match.untagged);

  return rawResults.map((r) => {
    const tags = tagsFromName(r.name);
    const file = normalizeFile(r.file);
    const explicit = [r.testCaseId, ...tags.testCaseIds].filter(Boolean);
    let testCaseIds = [...new Set(explicit)];
    let mappedBy = testCaseIds.length ? 'name_tag' : null;
    if (!testCaseIds.length && file) {
      const hits = fileRules.filter((tc) => (tc.match.files || [tc.match.file]).includes(file)
        && (!tc.match.namePattern || new RegExp(tc.match.namePattern).test(r.name)));
      if (hits.length) {
        testCaseIds = hits.map((tc) => tc.id);
        mappedBy = 'file_rule';
      }
    }
    let requirementIds = [...new Set([...(r.requirementIds || []), ...tags.requirementIds])];
    for (const id of testCaseIds) {
      const tc = byId.get(id);
      if (tc) requirementIds = [...new Set([...requirementIds, ...tc.requirementIds])];
    }
    if (!testCaseIds.length && !requirementIds.length && untaggedRule) {
      testCaseIds = [untaggedRule.id];
      requirementIds = [...untaggedRule.requirementIds];
      mappedBy = 'untagged_rule';
    }
    const catalogued = testCaseIds.filter((id) => byId.has(id));
    return {
      ...r,
      file,
      testCaseIds: catalogued,
      uncataloguedTestCaseIds: testCaseIds.filter((id) => !byId.has(id)),
      requirementIds,
      mappedBy: mappedBy || (requirementIds.length ? 'requirement_tag' : 'unmapped'),
    };
  });
}

function validateReport(report) {
  if (!report || typeof report !== 'object') throw new IngestError('Report must be a JSON object.');
  if (report.format !== REPORT_FORMAT) throw new IngestError(`Unsupported report format; expected "${REPORT_FORMAT}".`);
  const run = report.run;
  if (!run || typeof run !== 'object') throw new IngestError('Report is missing "run".');
  if (!Array.isArray(report.results)) throw new IngestError('Report is missing "results".');
  if (report.results.length > LIMITS.results) throw new IngestError(`Too many results (max ${LIMITS.results}).`, 413);
  if (report.evidence && (!Array.isArray(report.evidence) || report.evidence.length > LIMITS.evidence)) {
    throw new IngestError(`"evidence" must be an array of at most ${LIMITS.evidence} items.`);
  }
  if (!['automated', 'manual'].includes(run.kind || 'automated')) throw new IngestError('run.kind must be "automated" or "manual".');
  if (!isIsoDate(run.startedAt) || !isIsoDate(run.finishedAt)) throw new IngestError('run.startedAt and run.finishedAt must be ISO timestamps.');
  if (run.kind === 'manual') {
    if (!run.reviewer || typeof run.reviewer !== 'string') throw new IngestError('Manual verification needs run.reviewer.');
    if (!report.evidence || report.evidence.length === 0) throw new IngestError('Manual verification needs at least one evidence item.');
  }
  report.results.forEach((r, i) => {
    if (!r || typeof r.name !== 'string' || !r.name.trim()) throw new IngestError(`results[${i}].name is required.`);
    if (!RESULT_STATUSES.includes(r.status)) throw new IngestError(`results[${i}].status must be one of ${RESULT_STATUSES.join(', ')}.`);
  });
  (report.evidence || []).forEach((e, i) => {
    if (!EVIDENCE_TYPES.includes(e.type)) throw new IngestError(`evidence[${i}].type must be one of ${EVIDENCE_TYPES.join(', ')}.`);
    if (e.url && !/^https:\/\//.test(e.url)) throw new IngestError(`evidence[${i}].url must be https.`);
    if (e.file && (!FILE_EXT[e.file.contentType] || typeof e.file.base64 !== 'string')) {
      throw new IngestError(`evidence[${i}].file must have base64 and a png, jpeg, webp, text or json contentType.`);
    }
  });
}

const KEEP_EVIDENCE_RUNS = 10;

/**
 * Keeps the disk from filling up: evidence FILES (screenshots, logs) are kept only for the newest
 * `keepRuns` runs. Run, result and evidence records are never touched; an old record whose file
 * was removed shows "Evidence file missing from storage". Returns what was removed.
 */
function pruneOldEvidenceFiles(store, { keepRuns = KEEP_EVIDENCE_RUNS } = {}) {
  const runs = [...store.readLog('test_runs')].sort((a, b) => (Date.parse(b.finishedAt || b.ingestedAt) || 0) - (Date.parse(a.finishedAt || a.ingestedAt) || 0));
  const newest = new Set(runs.slice(0, keepRuns).map((r) => r.id));
  const keep = new Set(store.readLog('evidence').filter((e) => newest.has(e.runId)).map((e) => e.storedFile));
  let files = 0;
  let bytes = 0;
  for (const f of store.listEvidenceFiles()) {
    if (keep.has(f)) continue;
    const size = store.deleteEvidenceFile(f);
    if (size) { files += 1; bytes += size; }
  }
  return { files, bytes };
}

function ingestReport(store, report, { receivedVia = 'api' } = {}) {
  validateReport(report);
  const run = report.run;
  const runId = run.id ? String(run.id).slice(0, 120) : newId('run');
  if (store.readLog('test_runs').some((r) => r.id === runId)) {
    throw new IngestError(`Run ${runId} was already ingested; runs are never overwritten.`, 409);
  }

  const testCases = store.readDefinitions('test_cases');
  const ingestedAt = new Date().toISOString();
  const mapped = mapResults(report.results, testCases);

  const results = mapped.map((r) => ({
    id: newId('res'),
    runId,
    name: truncate(redactString(r.name), 300),
    file: r.file,
    testCaseIds: r.testCaseIds,
    uncataloguedTestCaseIds: r.uncataloguedTestCaseIds,
    requirementIds: r.requirementIds,
    mappedBy: r.mappedBy,
    category: TEST_CATEGORIES.includes(r.category) ? r.category : null,
    status: r.status,
    durationMs: Number.isFinite(r.durationMs) ? Math.round(r.durationMs * 1000) / 1000 : null,
    error: r.error ? sanitizeValue({ message: r.error.message, stack: r.error.stack }, { maxString: 3000 }) : null,
    skipReason: r.skipReason ? truncate(redactString(r.skipReason), 500) : null,
    actual: r.actual === undefined ? null : sanitizeValue(r.actual),
    // 2026-12: per-result input, expected outcome, provider mode and warnings (all optional).
    input: r.input === undefined ? null : sanitizeValue(r.input),
    expected: r.expected === undefined ? null : sanitizeValue(r.expected),
    providerMode: PROVIDER_MODES.includes(r.providerMode) ? r.providerMode : null,
    warnings: Array.isArray(r.warnings) ? r.warnings.slice(0, 10).map((w) => truncate(redactString(String(w)), 500)) : [],
    verification: run.kind === 'manual' ? 'manual' : 'automated',
    reviewer: run.kind === 'manual' ? truncate(redactString(run.reviewer), 80) : null,
    executedAt: run.finishedAt,
  }));

  const totals = { total: results.length, pass: 0, fail: 0, blocked: 0, not_run: 0, warning: 0 };
  for (const r of results) totals[r.status] += 1;

  const evidence = [];
  for (const e of report.evidence || []) {
    const id = newId('ev');
    const rec = {
      id,
      runId,
      testCaseId: e.testCaseId ? String(e.testCaseId).slice(0, 40) : null,
      type: e.type,
      title: truncate(redactString(e.title || e.type), 200),
      url: e.url ? redactString(e.url) : null,
      text: e.text ? truncate(redactString(e.text), 20000) : null,
      storedFile: null,
      contentType: null,
      restricted: true,
      createdAt: ingestedAt,
    };
    if (e.file) {
      let buf = Buffer.from(e.file.base64, 'base64');
      if (buf.length > LIMITS.fileBytes) throw new IngestError(`evidence file "${rec.title}" exceeds ${LIMITS.fileBytes} bytes.`, 413);
      if (e.file.contentType.startsWith('text/') || e.file.contentType === 'application/json') {
        buf = Buffer.from(redactString(buf.toString('utf8')));
      }
      rec.storedFile = store.saveEvidenceFile(id, FILE_EXT[e.file.contentType], buf);
      rec.contentType = e.file.contentType;
    }
    evidence.push(rec);
  }

  const runRecord = {
    id: runId,
    kind: run.kind || 'automated',
    source: ['ci', 'local', 'manual', 'server'].includes(run.source) ? run.source : 'local',
    environment: truncate(redactString(run.environment || 'unknown'), 60),
    commit: run.commit ? String(run.commit).replace(/[^0-9a-f]/gi, '').slice(0, 40) || null : null,
    branch: run.branch ? truncate(redactString(run.branch), 120) : null,
    version: run.version ? truncate(redactString(run.version), 60) : null,
    ciRunUrl: run.ciRunUrl && /^https:\/\//.test(run.ciRunUrl) ? run.ciRunUrl : null,
    reviewer: run.kind === 'manual' ? truncate(redactString(run.reviewer), 80) : null,
    notes: run.notes ? truncate(redactString(run.notes), 2000) : null,
    runner: run.runner ? sanitizeValue(run.runner) : null,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    durationMs: Date.parse(run.finishedAt) - Date.parse(run.startedAt),
    ingestedAt,
    receivedVia,
    totals,
  };

  // Results and evidence first, the run last: a run record only appears once its data is stored.
  store.append('test_results', results);
  store.append('evidence', evidence);
  store.append('test_runs', runRecord);
  if (runRecord.commit || runRecord.version) {
    store.append('app_versions', {
      id: newId('ver'), kind: 'test_run', commit: runRecord.commit, version: runRecord.version,
      branch: runRecord.branch, environment: runRecord.environment, runId, seenAt: ingestedAt,
    });
  }
  try {
    pruneOldEvidenceFiles(store);
  } catch {
    // cleaning up must never fail an upload
  }
  return { run: runRecord, resultCount: results.length, evidenceCount: evidence.length };
}

/** Records the running deployment once per commit (Railway sets RAILWAY_GIT_COMMIT_SHA). */
function recordDeployment(store, env = process.env) {
  const commit = (env.RAILWAY_GIT_COMMIT_SHA || env.APP_COMMIT_SHA || '').replace(/[^0-9a-f]/gi, '').slice(0, 40) || null;
  const version = env.APP_VERSION || null;
  if (!commit && !version) return null;
  const already = store.readLog('app_versions').find((v) => v.kind === 'deployment' && v.commit === commit && v.version === version);
  if (already) return already;
  const rec = {
    id: newId('ver'), kind: 'deployment', commit, version,
    branch: env.RAILWAY_GIT_BRANCH || null,
    environment: env.RAILWAY_ENVIRONMENT_NAME || env.NODE_ENV || 'production',
    seenAt: new Date().toISOString(),
  };
  store.append('app_versions', rec);
  return rec;
}

module.exports = { pruneOldEvidenceFiles, KEEP_EVIDENCE_RUNS, ingestReport, recordDeployment, mapResults, validateReport, tagsFromName, normalizeFile, IngestError, REPORT_FORMAT };
