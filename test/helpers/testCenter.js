/**
 * Helpers for tests that feed the Product Quality & Test Center.
 *
 *   recordActual(t, value)  records the test's actual output (shown to admins as "Actual result").
 *                           Use fixtures only; never pass secrets or customer data.
 *   blocked(t, reason)      marks the test BLOCKED (an external dependency or configuration issue
 *                           stopped it), which is different from a pass or a plain skip.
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

module.exports = { recordActual, blocked };
