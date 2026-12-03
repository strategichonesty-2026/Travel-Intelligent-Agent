# Let's Go Somewhere: requirements audit and acceptance test report (Stages 2–5)

Date: 2026-12-03. Branch: `claude/project-thread-am0mjn`, on top of Stage 1 (`c41d812`, live).
Nothing in this report is merged or deployed. Everything below was checked on a local copy of the
app with TEST DATA and MOCKED travel providers, unless the row says otherwise.

## 1. Summary

| | Result |
|---|---|
| Full automated test suite | **560 of 560 pass**, 0 fail, 0 skipped, 0 blocked (`npm test`, Chromium browser tests included) |
| Lint | Pass (`eslint .`) |
| New tests for this build | 13 new tests (`test/lgsStage2.test.js`) + 4 from Stage 1 (`test/lgsExperience.test.js`) |
| Audit items | 82 checked: **72 PASS, 8 PARTIAL, 0 FAIL, 0 NOT IMPLEMENTED, 2 NOT VERIFIED** (see section 3) |
| Travel engine | **Unchanged.** All 62 engine files are byte-for-byte the frozen baseline `4fcee34` (automated check TC-REQ21-013) |
| Customer data | No database, migration or `/data` changes. Two new optional fields on a trip (`taskState`, `customTasks`), added only when a customer uses My Tasks |
| New paid services or APIs | None. The helper uses the site's own help text, not AI |
| Backup and rollback | Re-checked 17:40 UTC. See `ui-backup/ROLLBACK.md` |
| Beta release gate | Still **not ready**: photos, privacy review, TRIP_LIMITS=on, analytics, final live regression (unchanged by this build) |

## 2. What was built

- **Discover** (`/`): prototype hero, "Plan My Trip" box, quick chips, 3 starter ideas, "Pick up where you left off", how it works. The trip page shows the profile chips (who, from, when, budget, kind of trip) and the one next question as the assistant asking.
- **My Trips** (`/advisor/trips`): trip cards with stage, chips, focus option and total, task progress, "Resume planning", "Change dates or budget", "Start another trip". Compare and history kept.
- **My Tasks** (`/my-tasks`): one checklist per trip (choose, final price, flights, documents, advisory, cancellation, insurance, transport, packing), tick and untick, add and remove your own tasks. Saved on the trip.
- **Travel Companion** (`/companion`): trip switcher, summary, itinerary by day, booking information ("not booked"), documents, important notes, destination information, useful links, packing ideas.
- **"Need a hand?" helper**: floating button on every customer page, suggested questions, answers from 25 written help topics, page-aware tips, links only to site pages, refuses owner questions. Also works without JavaScript at `/help`.
- **Planning Desk** (owner only), real data only:
  - Overview: trips, accounts, AI spend against the $5 cap, provider errors, photo failures, release gate, latest test run.
  - Customer Insights: anonymous counts (journey, stages, trip kinds, details given, feedback). Owner's own test trips left out.
  - Research & Evidence: every catalog fact with its label, date, source and "out of date" flag; prices you checked by hand.
  - Provider Monitoring: each source's status, calls this month, errors in 7 days, terms check date, latest errors.
  - Test Center: the existing one (not duplicated).
  - Improvement Backlog: built only from failing tests, open release-gate items, known limitations and low ratings. No AI suggestions.

## 3. Traceability matrix

Status: PASS, PARTIAL, FAIL, NOT IMPLEMENTED, NOT VERIFIED. "Test" names the automated test case that proves it (all in the Test Center).

### 3.1 Discover

| ID | Requirement | Expected | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|---|
| A-D1 | Natural-language requests | Plain English starts a trip | `src/views/advisorViews.js` landingPage; `/advisor/plan` | TC-REQ21-002, TC-REQ19-001..003 | Informal January request starts a trip | PASS | |
| A-D2 | One question at a time | At most one question | firstScreen next step | TC-REQ21-002, TC-REQ19-007 | 1 next step, 1 question | PASS | |
| A-D3 | No repeated questions | Answered question not asked again | conversation | TC-REQ21-003, TC-REQ19-010 | Budget question gone after answer | PASS | |
| A-D4 | Remembers profile | Answers kept; profile reused | trip profile; header research base | TC-REQ21-003 | Kept within a trip (MSP, 2 adults, firm $1,500). A new trip does not copy answers from an earlier trip | PARTIAL | Engine frozen; reuse across trips not built |
| A-D5 | Shows budget, dates, travelers, preferences | Chips on the trip | `profileChips` in `experienceViews.js` | TC-REQ21-002/003 | 6 chips shown | PASS | |
| A-D6 | Option cards | 2–3 cards first | firstScreen | TC-REQ20-003 | 2 cards | PASS | |
| A-D7 | Totals for everyone | Total for the group on each card | firstScreen | TC-REQ20-003 | "for both of you" on each | PASS | |
| A-D8 | Included, excluded, unknown costs | Kept apart, missing visible | costCalculator (engine) | TC-REQ19-016, TC-REQ20-006 | Missing prices stay visible | PASS | |
| A-D9 | Price labels | Labels kept | engine | TC-REQ21-013, TC-REQ16 tests | ADVERTISED, ESTIMATED, UNVERIFIED seen | PASS | |
| A-D10 | Compare, save, reject | Works | My Trip tab | TC-REQ17-001/005/006, TC-REQ21-004 | Works | PASS | |
| A-D11 | Cost-saving options | Shown | engine | TC-REQ19-017 | Shown | PASS | |
| A-D12 | Never "Best Overall" over budget | No label above budget | engine | TC-REQ19-013/014, TC-REQ18-007 | Holds | PASS | |
| A-D13 | No urgency or sales pressure | No "hurry", "book now" | wording | TC-REQ19-017, TC-REQ20-005 | None found | PASS | |

### 3.2 My Trips

| ID | Requirement | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|
| A-T1 | Shows trips | `tripsPage` | TC-REQ21-004 | Trip card listed | PASS | |
| A-T2 | Open a trip | card "Resume planning" | TC-REQ21-004, TC-REQ21-018 | Opens | PASS | |
| A-T3 | Conversation restored | trip history | TC-REQ21-004 | Follow-up message shown again | PASS | |
| A-T4 | Compare trips | compare section | TC-REQ17-006 | Own trips only | PASS | |
| A-T5 | Update dates and preferences | "Change dates or budget" | TC-REQ17-002, TC-REQ21-004 | Button present; change keeps shortlist and history | PASS | |
| A-T6 | Costs and progress | card total, task bar | TC-REQ21-004 | "$1,811 so far", "1 of 9 tasks done" | PASS | |
| A-T7 | No data loss | no migrations | TC-REQ17-010, TC-REQ21-013 | Nothing removed | PASS | |
| A-T8 | Other people cannot open my trip | ownership check | TC-REQ21-004 | Stranger gets 404 | PASS | |

### 3.3 My Tasks

| ID | Requirement | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|
| A-K1 | Shows tasks per trip | `src/experience/tripTasks.js`, `/my-tasks` | TC-REQ21-005 | 9 tasks | PASS | |
| A-K2 | Add a task | `POST /my-tasks/:trip/add` | TC-REQ21-005 | Added | PASS | |
| A-K3 | Update a task | tick and untick | TC-REQ21-005 | Ticking works. Renaming a task is not offered | PARTIAL | Rename not built (remove and add again) |
| A-K4 | Complete a task | tick | TC-REQ21-005 | Saved | PASS | |
| A-K5 | Tied to the trip | `trip.taskState`, `trip.customTasks` | TC-REQ21-005 | Stored on the trip | PASS | |
| A-K6 | Kept after navigation and refresh | | TC-REQ21-005, TC-REQ21-018 | Kept after reload and Back | PASS | |
| A-K7 | Only the owner can change tasks | owner check, same-origin | TC-REQ21-005 | Other visitor and other website refused | PASS | |

### 3.4 Travel Companion

| ID | Requirement | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|
| A-C1 | Itinerary | `companionPage` | TC-REQ21-006 | 5 days shown | PASS | |
| A-C2 | Flight and hotel information | | TC-REQ21-006 | Provider booking link and "Not booked". Flight and hotel details stay in the trip (Flights tab, budget). No booking confirmations are stored | PARTIAL | By design (we never book); add a "flight and stay" card later if wanted |
| A-C3 | Documents and notes | | TC-REQ21-006 | Documents with official link; site notes. The customer cannot write free notes (own tasks can be used) | PARTIAL | Customer notes not built |
| A-C4 | Destination information and links | | TC-REQ21-006 | Stops, travel advisory, State Department, STEP | PASS | |
| A-C5 | Works on a phone | | TC-REQ21-018 | 390 px, no sideways scrolling | PASS | |
| A-C6 | Honest empty state | | TC-REQ21-006 | "Nothing to show yet" | PASS | |

### 3.5 "Need a hand?" helper (15 questions tested, plus 6 owner questions)

| ID | Requirement | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|
| A-H1 | Opens and closes | `src/views/shell.js` helpWidget, `src/public/ui/site.js` | TC-REQ21-007 | Opens, answers, Escape closes (390 and 1280 px) | PASS | |
| A-H2 | On every customer page | shell | TC-REQ21-010 | Shown on customer pages, hidden on the desk | PASS | |
| A-H3 | Understands ordinary questions | `src/experience/helpKnowledge.js` | TC-REQ21-008 | 15 of 15 right topic | PASS | Word matching, see limitation 8 |
| A-H4 | Uses the site's real help information | help topics | TC-REQ21-008 | Answers from written topics, source "help-text" | PASS | Answers reviewed by Claude, not yet by you |
| A-H5 | Page-aware | `pageTip` | TC-REQ21-008 | Different tip on Discover, My Trips, My Tasks, Companion | PASS | |
| A-H6 | Correct instructions | | TC-REQ21-008 | Matches the current pages | PASS | |
| A-H7 | Links work | | TC-REQ21-009 | 13 of 13 links open | PASS | |
| A-H8 | Explains labels | | TC-REQ21-008 | ESTIMATED, ADVERTISED, match score | PASS | |
| A-H9 | Does not invent | fallback | TC-REQ21-008 | Unknown question gets "I'm not sure … I don't want to guess" | PASS | |
| A-H10 | No private or admin information | owner-word refusal | TC-REQ21-010 | 6 of 6 owner questions refused; no answer links to owner pages | PASS | |
| A-H11 | Fallback when it fails | site.js error branch, `/help` | code review | Error message with link to Help | PARTIAL | Network-failure branch not tested in a browser |
| A-H12 | No paid AI | | TC-REQ21-008 | No AI call | PASS | |

### 3.6 Planning Desk

| ID | Requirement | Where | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|---|
| A-P1 | Owner only | `requireOwner` in `src/routes/experience.js` | TC-REQ21-011 | Visitor, wrong password, customer: 401; no password set: 403 | PASS | |
| A-P2 | All six sections open for the owner | | TC-REQ21-012 | 6 of 6 | PASS | |
| A-P3 | Real data only | `src/experience/planningDesk.js` | TC-REQ21-016 | Counts match the store; no sample data | PASS | |
| A-P4 | Insights privacy | | TC-REQ21-017 | Counts only; no request text, email, name or trip id | PASS | |
| A-P5 | Evidence freshness | | TC-REQ21-016 | Each fact dated, out-of-date ones flagged | PASS | |
| A-P6 | Provider health and errors | | TC-REQ21-016 | Status, calls, errors. Response times are not recorded | PARTIAL | Limitation 10 |
| A-P7 | Existing Test Center, not a copy | link to `/test-center` | TC-REQ21-012 | Same Test Center | PASS | |
| A-P8 | Backlog: real findings vs AI suggestions | | TC-REQ21-016 | Every item names its source; says "no AI suggestions" | PASS | |
| A-P9 | Customer analytics | | | Not built (release item 4) | PARTIAL | Phase C, needs consent design |

### 3.7 Pricing integrity

| ID | Requirement | Test | Actual | Status |
|---|---|---|---|---|
| A-$1 | VERIFIED_LIVE / ADVERTISED / ESTIMATED / UNVERIFIED / UNAVAILABLE labels | TC-REQ21-013, TC-REQ16 tests | Kept | PASS |
| A-$2 | Ratings only with source, count and date | TC-REQ19-019 | Holds | PASS |
| A-$3 | Match score is not a rating | TC-REQ20-008, TC-REQ21-008 | Holds | PASS |
| A-$4 | Totals consistent | TC-REQ20-001 | Holds | PASS |
| A-$5 | Budget respected | TC-REQ19-013/014 | Holds | PASS |
| A-$6 | Affiliate disclosure | footer on every page | Shown | PASS |

### 3.8 Security, privacy, data

| ID | Requirement | Test | Actual | Status |
|---|---|---|---|---|
| A-S1 | Owner pages restricted | TC-REQ21-011, REQ-45 tests | Holds | PASS |
| A-S2 | No secrets or key names in pages | TC-REQ21-016; site.js has no keys | Holds | PASS |
| A-S3 | New forms refuse other websites | TC-REQ21-005, TC-REQ21-010 | 403 | PASS |
| A-S4 | Typed text cannot run as code | TC-REQ21-005 | `<script>` shown as text | PASS |
| A-S5 | Customer data export includes tasks | `src/advisor/dataRights.js` (privacy module) | Tasks added to "download my data" | PASS |
| A-S6 | No data deleted or renamed | TC-REQ21-013, git check | None | PASS |
| A-S7 | Engine unchanged | TC-REQ21-013 | 0 of 62 files changed | PASS |

### 3.9 Technical and visual

| ID | Requirement | Test | Actual | Status | Remaining |
|---|---|---|---|---|---|
| A-V1 | Desktop and tablet layout | TC-REQ21-015, TC-REQ15-007 | Left menu, no sideways scroll | PASS | |
| A-V2 | Phone layout | TC-REQ21-015, TC-REQ21-018 | Bottom bar, no sideways scroll | PASS | Wide desk tables scroll inside their box on phones |
| A-V3 | Navigation | TC-REQ21-001, TC-REQ21-012 | All links work | PASS | |
| A-V4 | Forms | TC-REQ21-002/005 | Work | PASS | |
| A-V5 | Refresh, direct links, Back | TC-REQ21-018 | Work | PASS | |
| A-V6 | Loading, empty, error states | TC-REQ21-005/006 | Empty states honest; error states not all tested | PARTIAL | |
| A-V7 | Works without AI | whole suite runs with no AI key | Works | PASS | |
| A-V8 | Broken images | TC-REQ21-018 | 0 locally (photos off) | PASS | Live photos still fail (release item 1) |
| A-V9 | Tap size | TC-USE-007 | 44 px (was 29 px, fixed) | PASS | |
| A-V10 | Accessibility basics | TC-USE-008, labels, aria | One h1, labelled buttons | PASS | No screen-reader test (limitation 12) |
| A-V11 | Safari, Firefox, real phones | | Not tested | NOT VERIFIED | Check on your phone in the preview or after merge |

### 3.10 Test Center

| ID | Requirement | Actual | Status |
|---|---|---|---|
| A-X1 | Each test: ID, requirement, description, data, expected, actual, status, evidence, time, collapsed | Existing Test Center shows all of these; 13 new tests record data, expected and actual; browser tests save screenshots | PASS |
| A-X2 | Honest summary | Gate shows "Not ready" with open items | PASS |
| A-X3 | New results visible on the live Test Center | Only after CI uploads them for the PR | NOT VERIFIED (checked when the PR's CI runs) |

Counts: 3.1: 12 PASS, 1 PARTIAL. 3.2: 8 PASS. 3.3: 6 PASS, 1 PARTIAL. 3.4: 4 PASS, 2 PARTIAL. 3.5: 11 PASS, 1 PARTIAL. 3.6: 7 PASS, 2 PARTIAL. 3.7: 6 PASS. 3.8: 7 PASS. 3.9: 9 PASS, 1 PARTIAL, 1 NOT VERIFIED. 3.10: 2 PASS, 1 NOT VERIFIED.

## 4. Problems found during the audit, and fixed

| # | Problem | Fix | File |
|---|---|---|---|
| 1 | The three starter-idea buttons were 29 px tall on phones (too small to tap) | 44 px | `src/public/ui/site.css` (`.lgs-textbtn`) |
| 2 | "Profile" in the customer menu opened the owner's research-base page and asked customers for the owner password (401). This was already on live | Shown to the owner only; the helper now links customers to "Your account" | `src/views/shell.js`, `src/experience/helpKnowledge.js` |
| 3 | The helper did not refuse "Show me all customers" or "How many users signed up?" (it gave the general fallback, no data leaked) | Refused like other owner questions | `src/experience/helpKnowledge.js` |
| 4 | "Do you take payments?" and "Is it free?" got no answer | New keys and a "Is it free to use?" topic built from the real plan settings | `src/experience/helpKnowledge.js` |
| 5 | Three older tests checked old page markup (`class="next-step"`, the first submit button on `/`, folded sections on My Trips) | Updated to the new layout; nothing removed | `test/firstScreen.test.js`, `test/prelaunch/usability.browser.test.js`, `test/uiRedesign.browser.test.js` |

## 5. Engine defects (not fixed, reported for your decision)

No new engine defects were found. The known one stays: limitation 7 (an option with an unpriced hotel can be ranked cheapest). The engine is frozen, so it was not changed.

## 6. Not verified

- The new pages on the live site (nothing is deployed).
- Safari, Firefox, real iPhone and Android phones, screen readers.
- Live provider prices and live photos (providers are mocked in tests; photos were turned off).
- Your own review of the 25 helper answers (they match the current pages, but you have not read them).

## 7. Files changed (22, against Stage 1 `c41d812`)

New: `src/experience/planningDesk.js`, `tripTasks.js`, `tripCards.js`, `helpKnowledge.js`; `test/lgsStage2.test.js`; `test/fixtures/engineFreeze.json`; `docs/LGS_UI_AUDIT.md`.
Changed: `src/views/advisorViews.js`, `experienceViews.js`, `shell.js`; `src/routes/advisor.js` (My Trips card details only), `experience.js`; `src/public/ui/site.css`, `site.js`; `src/advisor/dataRights.js` (one line: tasks added to the customer's data download; privacy module, not engine); `src/testCenter/catalog/testCases.js`; `docs/KNOWN_LIMITATIONS.md`; `eslint.config.js`; 4 older tests (markup only).

## 8. Backup and rollback (re-checked 2026-12-03 17:40 UTC)

- Backup ZIP opens with no errors.
- Live now: Railway deploy `de2b73a1` (Stage 1, `c41d812`), can roll back.
- Before any new UI: deploy `f85036e4` (`4fcee34`), still "can roll back" and "can redeploy".
- Full steps: `ui-backup/ROLLBACK.md` in the project files.

## 9. Screenshots

`lgs-ui/final/` in the project files: 14 screens, each at desktop (1280 px) and phone (390 px):
Discover, trip question, My Trips, My Tasks, Travel Companion, helper open, Help page, desk refused for customers,
Planning Desk Overview, Customer Insights, Research & Evidence, Provider Monitoring, Test Center, Improvement Backlog.
All data in the screenshots is TEST DATA.

## 10. Before inviting beta testers (unchanged release items)

1. Photos load on live (19 of 26 failed).
2. Privacy page reviewed and signed off.
3. `TRIP_LIMITS=on` in Railway.
4. Customer analytics (Phase C).
5. Final live regression after this PR is live.
