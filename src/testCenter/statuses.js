/**
 * Status vocabularies for the Product Quality & Test Center (spec section 19F).
 *
 * Requirement status is always DERIVED from stored test results (see summary.js). Nothing in the
 * codebase sets a requirement to PASS directly, and implementation status is tracked separately
 * so "built" can never be confused with "tested".
 */

const REQUIREMENT_STATUS = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
  BLOCKED: 'BLOCKED',
  PENDING: 'PENDING',
  NOT_RUN: 'NOT RUN',
  // Every test ran and none failed, but at least one passed with a known, documented limitation
  // (for example: only checked with MOCKED providers, or a feature gap that is planned). A WARNING
  // is never counted as a pass for release readiness.
  WARNING: 'WARNING',
});

const RESULT_STATUS = Object.freeze({
  PASS: 'pass',
  FAIL: 'fail',
  BLOCKED: 'blocked',
  NOT_RUN: 'not_run',
  // The test ran and its assertions held, but it recorded a known limitation with
  // t.diagnostic('tc:warning <reason>') (see test/helpers/testCenter.js warning()).
  WARNING: 'warning',
});

const RESULT_STATUSES = Object.values(RESULT_STATUS);

const IMPLEMENTATION_STATUS = Object.freeze({
  NOT_STARTED: 'not_started',
  IN_DEVELOPMENT: 'in_development',
  PARTIAL: 'partial',
  IMPLEMENTED: 'implemented',
});

const TEST_CATEGORIES = Object.freeze([
  'unit', 'integration', 'api', 'e2e', 'regression', 'security', 'responsive', 'image', 'database', 'manual',
  // 2026-12 pre-launch customer-reality and resilience scenarios.
  'incomplete', 'ambiguous', 'negative', 'provider_failure', 'resilience', 'usability', 'privacy', 'backup',
]);

/** Where a test's provider data came from. Recorded per result with tc:case { mode }. */
const PROVIDER_MODES = Object.freeze(['MOCKED', 'LIVE', 'CACHED', 'STORED', 'NONE']);

const EVIDENCE_TYPES = Object.freeze([
  'log', 'screenshot', 'api_summary', 'price_breakdown', 'image_attribution', 'db_validation',
  'security_scan', 'report', 'ci_run', 'commit', 'manual_review',
]);

const REQUIREMENT_GROUP = Object.freeze({
  DEFINITION_OF_DONE: 'definition_of_done',
  TEST_CENTER: 'test_center',
});

module.exports = {
  REQUIREMENT_STATUS,
  RESULT_STATUS,
  RESULT_STATUSES,
  IMPLEMENTATION_STATUS,
  TEST_CATEGORIES,
  EVIDENCE_TYPES,
  REQUIREMENT_GROUP,
  PROVIDER_MODES,
};
