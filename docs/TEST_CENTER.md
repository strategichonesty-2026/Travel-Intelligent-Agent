# Product Quality & Test Center

The Test Center (`/test-center`) shows whether each Definition of Done requirement has been
implemented **and tested**, using only results recorded from real test runs. It never contains
hand-entered PASS records or stored counts: every number on the page is computed from stored
executions at request time. With no recorded execution a requirement shows **NOT RUN**.

## Pages and APIs

| Path | Who | What |
|---|---|---|
| `/test-center` | admin | Requirements (collapsed one-line rows), statuses, test cases, test data (fixtures), expected and actual results, errors, evidence, CI links, counts, release readiness, run history |
| `/test-center/admin` | admin | The same page (older address, kept so existing links work) |
| `/test-center/admin/evidence/:id` | admin | One evidence item (log, screenshot, scan, report) |
| `GET /api/test-center/summary` | admin | Short JSON summary (no evidence, fixtures data, actual output or errors) |
| `GET /api/test-center/admin/summary` | admin | Full JSON summary |
| `GET /api/test-center/status` | admin | Latest run id; the open page polls this and refreshes itself when a new run arrives |
| `POST /api/test-center/ingest` | CI token or admin | Store one test report |

Admin = HTTP Basic sign-in with the `ADMIN_PASSWORD` environment variable (any username), or a
signed-in Advisor account with role admin (an email listed in `ADMIN_EMAILS` when the account was
created; the same rule `/advisor/admin` uses). CI = `Authorization: Bearer <TEST_CENTER_INGEST_TOKEN>`.
Both fail closed when unset.

**Since 2026-12-02 the whole Test Center is for the site owner only** (Gopu's request). Before,
anyone could read the page and the summary and status APIs, with evidence restricted. Now visitors
get a "site owner only" page (401 with the browser sign-in box, or 403 when no admin password is
set) and there is no public link to it; the main menu shows "Quality & Test Center" only to the
signed-in admin. The GitHub upload (`POST /api/test-center/ingest` with the token), the automatic
acceptance run after a deploy and all stored history are unchanged.

## Setup on Railway (one time)

1. **Volume** (keeps history across deploys): add a volume to the service mounted at `/data`, then
   set `TEST_CENTER_DATA_DIR=/data/test-center`. Without it the page warns that history is wiped
   on each deploy. Cost estimate from the storage report: about $0.15 a month for 1 GB.
2. **Variables:** `ADMIN_PASSWORD` (your sign-in), `TEST_CENTER_INGEST_TOKEN` (32+ random characters).
3. **GitHub secrets** (repo Settings > Secrets and variables > Actions): `TEST_CENTER_URL` (the site's
   https address) and `TEST_CENTER_INGEST_TOKEN` (same value as on Railway).

After that, every push to `main` and every pull request runs `.github/workflows/test-center.yml`,
which runs the suite, keeps `test-results/` as a 90-day artifact, and sends the report to the site.

## Running locally

```bash
npm run test:report                 # runs the real suite, writes test-results/report.json
npm run test-center:ingest -- --local   # stores it in TEST_CENTER_DATA_DIR (default data/test-center)
npm start                           # open http://localhost:3100/test-center
```

`npm run test-center:ingest` with `TEST_CENTER_URL` and `TEST_CENTER_INGEST_TOKEN` set sends the
report to that site instead (https only).

## Linking tests to requirements

Requirement IDs are stable: `REQ-01` to `REQ-12` (spec 19C, same order), later additions
`REQ-13` to `REQ-15`, Phase 1 from `REQ-16`, the pre-launch scenarios `REQ-40` to `REQ-46`
(REQ-40 to REQ-49 are reserved for pre-launch and beta-readiness work), and `TQC-01` (the Test Center itself). Test case IDs are catalogued in `src/testCenter/catalog/testCases.js`.

Put the IDs in the test name:

```js
const { recordActual, blocked } = require('../helpers/testCenter');

test('[REQ-06][TC-REQ06-001] per-person versus total pricing', (t) => {
  const total = costFor(fixture);           // use labelled fixtures, never live prices
  recordActual(t, { total });               // shown to admins as "Actual result"
  assert.equal(total, 1000);
});

test('[REQ-12][TC-REQ12-004] advisor page at 390 px', (t) => {
  if (!browserAvailable) return blocked(t, 'Chromium could not start'); // BLOCKED, not PASS
  ...
});
```

- A test with a `TC-...` ID counts toward that catalogued test case.
- A test with only `[REQ-xx]` tags is shown under that requirement as an extra test and its
  result counts toward the requirement status.
- A catalogue rule can also claim tests by file (`match: { files: [...] }`); untagged tests are
  claimed by `TC-REQ12-006` (existing regression suite).
- When you add a real test for a catalogued case, set `automated: true` on it.

Two more helpers (2026-12):

```js
const { recordCase, warning } = require('../helpers/testCenter');

test('[REQ-40][TC-INC-012] "Something cheap"', (t) => {
  recordCase(t, { input: 'something cheap', expected: 'asks one question; no amount invented', mode: 'NONE' });
  ...assertions...
  warning(t, '"Cheap" is not yet kept as a price preference.'); // recorded as WARNING, not PASS
});
```

- `recordCase` stores the input, the expected outcome and where provider data came from
  (`MOCKED`, `LIVE`, `CACHED`, `STORED` or `NONE`) with that result.
- `warning` marks a test whose assertions held but that has a known, written-down limitation.
  It is stored as WARNING. A WARNING never counts as a pass for readiness, and it can never hide
  a failure: a failed test stays FAIL.

## Status rules (spec 19F)

For each test case the latest execution counts (several tests on one case: any fail = fail).

| Requirement status | When |
|---|---|
| FAIL | any associated test case's latest execution failed |
| BLOCKED | otherwise any latest execution is blocked (`t.skip('BLOCKED: ...')`) |
| NOT RUN | no associated test case has ever executed |
| PENDING | some executed, at least one has no result yet |
| WARNING | all executed, none failed or blocked, at least one WARNING (known limitation) |
| PASS | every associated test case's latest execution passed |

Implementation status ("in development", "partial", "implemented") is shown separately and never
changes the test status. Release readiness says "Not production-ready" while any requirement is
not PASS (a WARNING counts as not PASS), any test fails or is blocked, or security tests are not
all passing.

Pre-launch scenarios (REQ-40 to REQ-46, 130 test cases) are described in `docs/PRE_LAUNCH_QA.md`.

## Report format `tia-test-report/v1`

```json
{
  "format": "tia-test-report/v1",
  "run": {
    "id": "gha-123456-1",
    "kind": "automated",
    "source": "ci",
    "environment": "ci (GitHub Actions)",
    "commit": "<40-char sha>",
    "branch": "main",
    "version": "0.1.0",
    "ciRunUrl": "https://github.com/<owner>/<repo>/actions/runs/123456",
    "startedAt": "2026-12-01T12:00:00Z",
    "finishedAt": "2026-12-01T12:00:09Z"
  },
  "results": [
    {
      "name": "[REQ-06][TC-REQ06-001] per-person versus total pricing",
      "file": "test/advisor/cost.test.js",
      "status": "pass",
      "durationMs": 3.2,
      "actual": { "total": 1000 },
      "error": null,
      "skipReason": null
    }
  ],
  "evidence": [
    { "type": "log", "title": "Execution log", "text": "..." },
    { "type": "ci_run", "title": "Workflow run", "url": "https://..." },
    { "type": "screenshot", "title": "Mobile 390px", "testCaseId": "TC-TQC-012", "file": { "contentType": "image/png", "base64": "..." } }
  ]
}
```

`status` is `pass`, `fail`, `blocked` or `not_run`. Evidence types: log, screenshot, api_summary,
price_breakdown, image_attribution, db_validation, security_scan, report, ci_run, commit,
manual_review. A run id can be stored only once (a retry gets HTTP 409), and stored runs are
never changed.

### Manual verification

Set `"kind": "manual"`, `"source": "manual"`, a `"reviewer"` name and at least one evidence item
(for example a `manual_review` note or screenshot), then send it with
`npm run test-center:ingest -- --report path/to/manual.json`. The page marks those results
"Manually verified by <reviewer>".

## Storage and safety

- Files under `TEST_CENTER_DATA_DIR`: definitions (`requirements.json`, `test_cases.json`,
  `fixtures.json`, refreshed from code at start) and append-only history (`test_runs.jsonl`,
  `test_results.jsonl`, `evidence.jsonl`, `app_versions.jsonl`, `schema_migrations.jsonl`).
  The storage module has no update or delete for history.
- Migrations (`src/testCenter/migrations.js`) only create files and add definitions; each runs once.
- Everything ingested is redacted: known secret variables, provider keys, bearer tokens, emails,
  database URLs and absolute paths. Test fixtures are labelled test data and contain no customer data.
- The deployed commit is recorded from `RAILWAY_GIT_COMMIT_SHA` so the page can say whether the
  results belong to the deployed version.

## Traveler acceptance tests (TIA-001 to TIA-012, REQ-14)

The 12 traveler scenarios live in `src/acceptance/cases.js` (exact sentences in
`src/acceptance/requests.js`). `src/acceptance/runner.js` sends each one to a running copy of the
app over HTTP, exactly like a browser: `POST /api/intelligence/plan`, then `POST /plan` and the page
it redirects to. The checks run on that real output and the full evidence record is stored as the
test's actual result.

Where runs come from:

| Source | Providers | How |
| --- | --- | --- |
| CI (`test/acceptance/tia.test.js`) | MOCKED (labelled test stand-ins) | every `npm test` / `npm run test:report` |
| Deployed app (`source: server`) | LIVE | automatically ~30 s after each new deployed commit, and from the admin "Run again" buttons |

* Turn the automatic run off with `ACCEPTANCE_AUTORUN=false`. It runs once per commit; restarts do not repeat it.
* The run uses a secret made fresh at every start (`x-tia-acceptance` header), so these requests skip
  rate and usage limits, never call the AI, and their trips are marked as test data.
* Status: FAIL if any check fails; BLOCKED if a provider the run used failed (never PASS); PASS only
  when every check passed. With no stored run a test is NOT RUN.
* The section at the top of `/test-center` shows counts, last run, commit, completion (100% only when
  all 12 pass) and the verdict, which needs all 12 to have passed on LIVE data. Each row expands to 17
  evidence items: test, request, input, extracted data (expected and actual), expected and actual
  routing, expected and actual output, every check, services and providers with LIVE/MOCKED/stored
  labels, sources with dates, errors and warnings, executed time, duration, environment and commit,
  the log, and history with changes from the previous run.
* The inputs are the published scenarios and the outputs are public travel research (secrets are
  redacted when stored), so this evidence is visible without signing in. Running tests needs admin
  sign-in, a same-site request, and is limited to 6 starts per 15 minutes.
