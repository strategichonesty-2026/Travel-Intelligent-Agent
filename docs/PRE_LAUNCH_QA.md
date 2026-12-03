# Pre-launch quality assurance (Phase A, 2026-12)

Part of the controlled-beta plan in the project files (`pre-launch-qa/`). This phase adds tests
only, plus the small fixes those tests found. No analytics, no new services, no cost.

## What was added

| Requirement | Scenarios | Test file | Providers |
|---|---|---|---|
| REQ-40 Incomplete requests understood without guessing | TC-INC-001 to 030 | `test/prelaunch/requests.test.js` | none |
| REQ-41 Ambiguous and contradictory requests named | TC-AMB-001 to 020 | `test/prelaunch/requests.test.js` | none |
| REQ-42 Impossible and boundary inputs handled safely | TC-NEG-001 to 020 | `requests.test.js`, `security.test.js` | none / MOCKED |
| REQ-43 Provider failures never produce invented results | TC-PRV-001 to 020 | `test/prelaunch/providers.test.js` | MOCKED |
| REQ-44 Recovery from crashes and bad data | TC-CRS-001 to 015 | `test/prelaunch/resilience.test.js` | MOCKED |
| REQ-45 Each customer's data stays private and secure | TC-SEC-001 to 015 | `test/prelaunch/security.test.js` | MOCKED |
| REQ-46 Request form easy to use on any device | TC-USE-001 to 010 | `test/prelaunch/usability.browser.test.js` | none (real Chromium) |
| REQ-47 Customers can see, download and delete their data (Phase B) | TC-PRI-001 to 018 | `test/prelaunch/privacy.test.js` | none / MOCKED |
| REQ-48 Data recovered after a damaged or lost file (Phase B) | TC-BAK-001 to 010 | `test/prelaunch/backup.test.js` | none / MOCKED |

Scenario definitions (input, expected outcome, category) live in
`src/testCenter/catalog/scenarios.js` and appear in the Quality & Test Center as test cases.
Every check is a plain code assertion. No AI decides a PASS.

Every test runs on temporary storage created by the test. Nothing runs against production.

## Fixes the scenarios found

| Found by | Problem | Fix |
|---|---|---|
| TC-INC-015 | "a warm trip for 2" did not read 2 travelers | `intentParser.js` reads "for N" (not "for N nights/weeks/$") and says so |
| TC-AMB-001 | "for 2 weeks" gave no trip length | reads "N weeks" as 7×N nights |
| TC-INC-010 | "next month" was ignored | reads the month after today and says so |
| TC-AMB-007, 018 | "flying to Cancun" / "leaving for Mexico" were read as the departure city, so the destination was lost | a travel verb followed by to/for is no longer a departure phrase |
| TC-NEG-006 | "July 2020" produced a trip that ends before it starts | past dates are cleared and the customer is asked again |
| TC-NEG-001..012, TC-AMB-* | 0, negative or 99 travelers, a $0 or $10M budget, 40 nights, adults-only with kids, cheap luxury, two budgets, two months, mixed currencies... were silently accepted | new `src/advisor/requestChecks.js` names each problem as a "Please check:" line and clears values that cannot be used |
| TC-SEC-005 | a shared link to a trip made from the home page showed the customer's own words (names, phone numbers) | `tripForShare` removes the request text everywhere in the shared copy |
| TC-SEC-005 | shared pages carried the private trip id | not written on read-only pages |
| TC-NEG-018 | a request sent as a list or object was planned | the Advisor API requires text (400) |
| TC-NEG-019, TC-CRS-012 | broken JSON answered 500 | body errors answer 400 / 413 with a plain message |
| TC-PRV-007, 008 | a weather reply with no data or text instead of numbers was shown as "typical weather" with empty values | only real numbers are averaged; no data means "unavailable" |
| TC-CRS-010 | unknown pages showed Express's bare "Cannot GET" text | a normal 404 page (JSON for `/api/`) |

`PROVIDER_TIMEOUT_MS` (optional variable) now overrides the 12-second provider time limit. Tests
use it to check time-outs quickly.

## Known limitations (recorded as WARNING, not PASS)

- TC-INC-012: "cheap" is not kept as a price preference; only a dollar amount is.
- TC-INC-029: "with kids" without a number does not trigger a question about children.

## Test Center changes

- New result status WARNING (see `docs/TEST_CENTER.md`).
- Each result can carry its input, expected outcome and provider mode (MOCKED, LIVE, CACHED,
  STORED, NONE).
- 7 new requirements, so the acceptance total moves from 15 to 22. Readiness now lists
  requirements with warnings as a reason the app is not yet beta-ready.

## Not in this phase

- The storage move for the dashboard profile, cache and weekly call budget (they still reset on
  deploy) touches the deal desk, which is out of scope for this work. Listed in the risk register.
- Customer analytics (Phase C) and the Insights Center (Phase D) are not built. The release gate lists them as NOT BUILT.

## Phase B: privacy, data rights, backups and the beta release gate

- **Privacy page** at `/privacy` (redirects to `/advisor/privacy`), linked from every page footer.
  Plain-English draft; not yet reviewed by a lawyer. A note under the request box asks customers
  to leave out names, phone numbers, booking numbers and health details.
- **Export**: "Export trip (JSON)" on a trip page (owner only) and "Download my data" on My
  account. Password hash, salt and session hashes are never included.
- **Delete**: a trip (owner only, confirmation box) or a whole account (password + confirmation).
  An account delete removes the user, all sessions (every device is signed out), owned trips,
  their share links, search history and feedback. Same-origin check on every delete.
- **Retention** (`src/advisor/dataRights.js`, run daily from `src/index.js`): search text 90 days,
  unsaved guest trips 180 days, expired sessions removed. Saved and account trips are kept.
- **Privacy choices**: a usage-statistics opt-out cookie (`tia_privacy`), and Global Privacy
  Control (`Sec-GPC: 1`) always means off. Analytics is not built; the switch exists first.
- **Backups and recovery**: see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).
- **One combined beta release gate** (`src/testCenter/releaseGate.js`, shown in the Test Center
  and in `/api/test-center/summary` as `releaseGate`). It covers both workstreams: original
  requirements, pre-launch QA, privacy, backups, vacation assistant phases 1 and 2 (REQ-16,
  REQ-17 from the other thread), a live run on the deployed version, analytics, insights, the
  privacy review and the owner's sign-off. Items pass only from recorded results; a requirement not
  in the catalog shows NOT BUILT; person checks stay OPEN until Phase F records them. It also says
  whether customer analytics may start (only when privacy and security pass).
- Not changed: camping, getaways and the deal desk (only the shared footer gained a privacy link).
