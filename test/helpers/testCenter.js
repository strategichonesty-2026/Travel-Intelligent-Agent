/**
 * Helpers for tests that feed the Product Quality & Test Center.
 *
 *   recordActual(t, value)  records the test's actual output (shown to admins as "Actual result").
 *                           Use fixtures only; never pass secrets or customer data.
 *   blocked(t, reason)      marks the test BLOCKED (an external dependency or configuration issue
 *                           stopped it), which is different from a pass or a plain skip.
 *   warning(t, reason)      the assertions held, but there is a known, documented limitation
 *                           (e.g. checked with MOCKED providers only, or a planned feature gap).
 *                           Recorded as WARNING, never as PASS. A failed test stays FAIL.
 *   recordCase(t, {input, expected, mode})
 *                           records the test's input, expected outcome and provider mode
 *                           (MOCKED | LIVE | CACHED | STORED | NONE) for the Test Center.
 *
 * Name tests with their requirement and test case IDs, e.g.
 *   test('[REQ-06][TC-REQ06-001] per-person versus total pricing', (t) => { ... })
 */

function recordActual(t, value) {
  t.diagnostic(`tc:actual ${JSON.stringify(value)}`);
}

function blocked(t, reason) {
  t.skip(`BLOCKED: ${reason}`);
}

function warning(t, reason) {
  t.diagnostic(`tc:warning ${String(reason).replace(/\s+/g, ' ').trim()}`);
}

function recordCase(t, { input, expected, mode } = {}) {
  t.diagnostic(`tc:case ${JSON.stringify({ input, expected, mode })}`);
}

module.exports = { recordActual, blocked, warning, recordCase };
