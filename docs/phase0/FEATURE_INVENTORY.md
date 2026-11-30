# Feature Inventory (Phase 0 audit, 2026-11-30)

Status meanings:

- **BUILT AND VERIFIED** — exists and I tested it (tests and/or a real run) in this audit.
- **PARTIALLY BUILT** — some of it exists; it does not meet the directive yet.
- **MISSING** — nothing exists.
- **BROKEN** — exists but gives wrong or misleading results.
- **NOT REQUIRED** — exists but not needed for the advisor goal (keep, do not extend).

"Tested how" says what evidence backs the status.

## A. Existing features in the code

| # | Feature | Where | Status | Tested how / notes |
|---|---|---|---|---|
| 1 | Health check | `src/app.js` | BUILT AND VERIFIED | Local and live `/health` return ok |
| 2 | Dashboard with 11 tabs | `src/routes/dashboard.js` | BUILT AND VERIFIED | All 11 tabs return 200 locally; 5 checked live |
| 3 | Personal profile (travelers, airport, budget tiers, trip length, flight days) | `profileService.js`, `defaultProfile.js` | PARTIALLY BUILT | Works, but single shared profile, no login, lost on redeploy |
| 4 | Profile edit form and JSON API | `/profile`, `/api/profile` | BROKEN (for public use) | Works, but anyone can change it; no auth |
| 5 | Seasonal fit score | `seasonalEngine.js` | BROKEN for January–March | Jan 2027 scored "SHOULDER" 50; only Nov–Dec are warm-escape months |
| 6 | Destination discovery (curated catalog of 16 places) | `destinationDiscovery.js`, `seasonalDestinations.js` | PARTIALLY BUILT | Works for listed words; ignores "mexico", "beach", "cruise"; ties on scores |
| 7 | `POST /recommendations` | `recommendationService.js` | PARTIALLY BUILT | Returns ranked places; ignores budget and travelers; accepts invalid dates |
| 8 | Deal board (Discover table) | `dealBoard.js` | BROKEN | Ranks closed campgrounds above warm trips in January; date label mismatch |
| 9 | Duffel flight search | `adapters/flights`, `adapters/duffel` | PARTIALLY BUILT | Live site uses a TEST token; fake offers shown as VERIFIED (see B1) |
| 10 | Flight selection rules (nonstop, times, day) | `flightScheduleRules.js`, `flightSelection.js` | BUILT AND VERIFIED | Unit tests pass; live rows show selected flights |
| 11 | Google Places lodging (names, ratings, no prices) | `adapters/hotels` | BUILT AND VERIFIED | Live rows show real hotel names and ratings; by design no prices |
| 12 | API cache (1 week) and weekly call cap (50/provider) | `liveDataCache.js`, `callBudget.js` | BUILT AND VERIFIED | Unit tests; live rows show "(cached this week)". Resets on redeploy |
| 13 | Usage visibility (`getBudgetStatus`) | `callBudget.js` | PARTIALLY BUILT | Function exists, never shown anywhere |
| 14 | Budget tier labels | `budgetModel.js` | BUILT AND VERIFIED | Unit tests; used for camping only |
| 15 | Travel-time tiers | `travelTimeModel.js` | BUILT AND VERIFIED | Unit tests; used with flight hours |
| 16 | Trip-length tiers | `tripLengthModel.js` | NOT REQUIRED (unused) | Tested but never called by any route |
| 17 | Default trip dates (Thu→Sun, 3 nights) | `tripDates.js` | PARTIALLY BUILT | Works; too rigid for cruises and week-long trips |
| 18 | Candidate status (RECOMMENDED/STRETCH/…) | `candidateStatus.js` | PARTIALLY BUILT | Works; tier-first sort always puts priced camping above unpriced warm trips |
| 19 | Booking status and link validation | `bookingStatus.js` | BUILT AND VERIFIED | Unit tests; camping booking links validated live (HEAD request) |
| 20 | Booking order | `bookingOrder.js` | NOT REQUIRED (unused) | Tested, never called |
| 21 | Weighted scoring engine and `/scoring` API | `scoringEngine.js` | PARTIALLY BUILT | Works; trip score uses only 2 of 9 weights |
| 22 | Campground favorites, strict qualification, ranking | `campgroundService.js`, `campingQualification.js`, data files | NOT REQUIRED for advisor (keep as is) | 17 favorites + 15 discoveries; works; does not check season of operation |
| 23 | Flexible Getaway Finder (`/getaways`) | `getawayService.js` | NOT REQUIRED for advisor (keep as is) | Returns Google site-search links; works |
| 24 | Recreation.gov (RIDB) adapter | `ridbAdapter.js` | PARTIALLY BUILT | Code present; key status on live unknown |
| 25 | Weather (Open-Meteo) | `openMeteoAdapter.js` | PARTIALLY BUILT | Code exists, **never called**, no tests |
| 26 | NPS park alerts | `npsAdapter.js` | NOT REQUIRED (unused) | Never called; puts API key in URL query |
| 27 | Outdoorsy, Vrbo adapters | stubs | NOT REQUIRED | Stubs pending partner approval |
| 28 | Category tabs (Mexico, Florida, …) | dashboard | PARTIALLY BUILT | Lists places with a season score; no prices, no links to book |
| 29 | Cruise tab | dashboard | MISSING (empty on purpose) | Shows "no cruise data researched yet" |
| 30 | "View Saved Trips" button | dashboard | MISSING | Disabled placeholder |
| 31 | Rate limiting | dependency only | MISSING | `express-rate-limit` installed, not used |
| 32 | Mobile layout | dashboard CSS | PARTIALLY BUILT | Viewport tag present; deal table 2,915 px wide on a phone |

## B. Directive requirements vs. today

| Requirement (directive section) | Status | Notes |
|---|---|---|
| A. Natural-language request box | MISSING | No AI, no text input |
| A. Extract departure, travelers, dates, budget, style, duration | MISSING | Profile holds some defaults; nothing parses text |
| A. Ask only material follow-up questions | MISSING | |
| B. Research cruises | MISSING | Cruise list empty |
| B. Mexico / Caribbean | PARTIALLY BUILT | Cancun and Puerto Vallarta only; no Caribbean |
| B. All-inclusive resorts | MISSING | No concept of "all-inclusive" |
| B. Hotels | PARTIALLY BUILT | Names/ratings via Google; no prices |
| B. Flight + hotel packages | MISSING | |
| B. Domestic warm places | PARTIALLY BUILT | 6 places (FL, AZ, NV, CA) |
| C. Provider adapter architecture | BUILT AND VERIFIED | Clean pattern, reusable |
| C. Cruise line / OTA access research | PARTIALLY BUILT | Hotels/OTAs researched in TECH_DECISION.md; cruise lines not researched |
| D. Total vacation cost (fees, transfers, gratuities, meals…) | MISSING | Only camping has a total (rate + fuel estimate) |
| D. Show quoted / estimated / total / remaining budget | MISSING | |
| E. Weather for the dates | MISSING (code exists unused) | Open-Meteo adapter not wired |
| E. Safety / official advisories | MISSING | Only a hard-coded hurricane note on Cancun |
| F. 3–5 ranked recommendations with full detail | MISSING | Table rows lack cost breakdown, includes/excludes, pros/cons |
| F. Safety not hidden by scores | MISSING | |
| G. Evidence: provider, URL, timestamp, currency, tax status | PARTIALLY BUILT | Flights show source + checked time; no currency shown, no tax status, no URL |
| G. Separate live / official / estimate / unavailable | BROKEN | Test-mode Duffel data labeled VERIFIED |
| H. Conversation-first result page (best overall/budget/alternative) | MISSING | |
| H. Save trip | MISSING | |
| H. Grade 10 English | PARTIALLY BUILT | UI uses codes like RESEARCH_ONLY, UNVERIFIED |
| 7. AI call limits | MISSING | No AI yet |
| 7. Provider limits, cache, failure handling | BUILT AND VERIFIED | Weekly caps, cache, never-throw adapters |
| 7. Monthly usage tracking / cost visibility | PARTIALLY BUILT | Weekly counter only, not shown, lost on redeploy |
| 8. 30 end-to-end scenarios | MISSING | 177 unit tests only |
| 9. Keys server-side only | BUILT AND VERIFIED | Keys read from env; none in HTML (checked page source) |
| Security for public customers | MISSING | No auth, no rate limit, open profile edits, 6 dependency advisories |

## C. Duplicate or dead code

- `recommendationService.js` (API) and `dealBoard.js` (dashboard) are two separate ranking paths built on the same discovery function. Only the dashboard path uses flights and hotels.
- Unused modules: `openMeteoAdapter.js`, `npsAdapter.js`, `vrboLinkOffAdapter.js`, `tripLengthModel.js`, `bookingOrder.js`, `getBudgetStatus()`.
- Unused dependency: `express-rate-limit`.
