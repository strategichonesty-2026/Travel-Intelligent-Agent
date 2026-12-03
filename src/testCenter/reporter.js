const { execFileSync } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const os = require('os');

/**
 * node:test reporter that turns a REAL test run into a Test Center report
 * ("tia-test-report/v1"). Used by `npm run test:report`; see docs/TEST_CENTER.md.
 *
 *   - Every leaf test becomes one result with its real status, duration and error.
 *   - t.skip('BLOCKED: reason') is recorded as blocked; any other skip or todo as not_run.
 *   - t.diagnostic('tc:actual <json>') inside a test records that test's actual output.
 *   - Requirement and test case IDs are read from the test name: "[REQ-06][TC-REQ06-001] ...".
 *   - t.diagnostic('tc:warning <reason>') turns a PASSED test into WARNING (known limitation).
 *     It can never turn a failed test into anything but FAIL.
 *   - t.diagnostic('tc:case <json>') records { input, expected, mode } for the result
 *     (mode = MOCKED | LIVE | CACHED | STORED | NONE).
 */

const ACTUAL_PREFIX = 'tc:actual ';
const WARNING_PREFIX = 'tc:warning ';
const CASE_PREFIX = 'tc:case ';

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

function runMetadata(startedAt, env = process.env) {
  const inCi = env.GITHUB_ACTIONS === 'true';
  const commit = env.TEST_CENTER_COMMIT || env.GITHUB_SHA || git(['rev-parse', 'HEAD']);
  const branch = env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']);
  let version = null;
  try {
    version = require(path.join(process.cwd(), 'package.json')).version || null;
  } catch {
    version = null;
  }
  return {
    id: inCi ? `gha-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT || 1}` : `local-${crypto.randomUUID()}`,
    kind: 'automated',
    source: inCi ? 'ci' : 'local',
    environment: env.TEST_CENTER_ENVIRONMENT || (inCi ? 'ci (GitHub Actions)' : 'local development'),
    commit,
    branch,
    version,
    ciRunUrl: inCi && env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
    startedAt,
    runner: { node: process.version, platform: `${os.platform()}-${os.arch()}` },
  };
}

function relFile(file) {
  if (!file) return null;
  const f = String(file).replace(/^file:\/\//, '');
  const rel = path.relative(process.cwd(), f);
  return rel.startsWith('..') ? path.basename(f) : rel.split(path.sep).join('/');
}

function statusOf(type, data) {
  if (type === 'test:fail') return 'fail';
  if (data.skip !== undefined && data.skip !== false) {
    return typeof data.skip === 'string' && /^BLOCKED\b/i.test(data.skip) ? 'blocked' : 'not_run';
  }
  if (data.todo !== undefined && data.todo !== false) return 'not_run';
  return 'pass';
}

module.exports = async function* testCenterReporter(source) {
  const startedAt = new Date().toISOString();
  const results = [];
  const stacks = new Map(); // file -> stack of { name, hasChildren }
  const lastDone = new Map(); // `${file}#${nesting}` -> result (for diagnostics)

  for await (const event of source) {
    const { type, data } = event;
    if (!data) continue;
    const key = data.file || '';
    if (type === 'test:start') {
      if (!stacks.has(key)) stacks.set(key, []);
      const stack = stacks.get(key);
      if (stack.length) stack[stack.length - 1].hasChildren = true;
      stack.push({ name: data.name, hasChildren: false });
    } else if (type === 'test:pass' || type === 'test:fail') {
      const stack = stacks.get(key) || [];
      const frame = stack.pop() || { hasChildren: false };
      if (data.details && data.details.type === 'suite') continue;
      if (frame.hasChildren && type === 'test:pass') continue; // parent of real tests: children carry results
      const err = data.details && data.details.error;
      const cause = err && (err.cause || err);
      const result = {
        name: data.name,
        file: relFile(data.file),
        status: statusOf(type, data),
        durationMs: data.details ? data.details.duration_ms : null,
        skipReason: typeof data.skip === 'string' ? data.skip : (typeof data.todo === 'string' ? data.todo : null),
        error: type === 'test:fail' && cause ? { message: String(cause.message || cause).slice(0, 4000), stack: cause.stack ? String(cause.stack).split('\n').slice(0, 12).join('\n') : null } : null,
      };
      results.push(result);
      lastDone.set(`${key}#${data.nesting}`, result);
    } else if (type === 'test:diagnostic' && typeof data.message === 'string') {
      const target = lastDone.get(`${key}#${data.nesting}`);
      if (!target) continue;
      if (data.message.startsWith(ACTUAL_PREFIX)) {
        const raw = data.message.slice(ACTUAL_PREFIX.length);
        try {
          target.actual = JSON.parse(raw);
        } catch {
          target.actual = raw;
        }
      } else if (data.message.startsWith(WARNING_PREFIX)) {
        const reason = data.message.slice(WARNING_PREFIX.length).trim();
        target.warnings = [...(target.warnings || []), reason];
        if (target.status === 'pass') target.status = 'warning';
      } else if (data.message.startsWith(CASE_PREFIX)) {
        try {
          const c = JSON.parse(data.message.slice(CASE_PREFIX.length));
          if (c && typeof c === 'object') {
            if (c.input !== undefined) target.input = c.input;
            if (c.expected !== undefined) target.expected = c.expected;
            if (c.mode) target.providerMode = String(c.mode);
          }
        } catch {
          // ignore a malformed case record; the result itself still counts
        }
      }
    }
  }

  const report = {
    format: 'tia-test-report/v1',
    run: { ...runMetadata(startedAt), finishedAt: new Date().toISOString() },
    results,
    evidence: [],
  };
  yield `${JSON.stringify(report, null, 2)}\n`;
};
