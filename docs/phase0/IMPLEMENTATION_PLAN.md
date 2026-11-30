# Implementation Plan — smallest path to the Travel Advisor (Phase 0 output, 2026-11-30)

Principle: **add beside, do not rebuild.** Keep Node, Express 5, Railway, the adapter pattern and all existing features. Add one new page (`/advisor`) and a few small modules. Each phase stops for Product Owner approval.

## Independent assessment (short)

- The current app is a well-tested, honest **camping and weekend-flight dashboard**, not an advisor. About 60% of its code (camping, getaways) is not needed for the advisor, but it works and should stay.
- The **adapter pattern, money caps and honesty rules are solid foundations** and save real work.
- Two things are actively **misleading today** and should be fixed before anything else: test-mode Duffel prices shown as VERIFIED, and closed northern campgrounds recommended for a January warm trip.
- The directive's "verified price for every option" is **not reachable for hotels, cruises and packages** on a $25/month budget, because those providers require partner approval. The smallest honest product is: **AI understands the request → app picks good-fit options from a curated catalog → live flight prices (Duffel) + real weather + official advisory + official booking links + clearly labeled cost estimates → 3 to 5 ranked options in plain English.** That answers the Product Owner's "cruise or Mexico?" question truthfully today.
- Build for **personal use first** (password-protected). Public customers come after Phase 4 security work.

## New modules (all additive)

| Module | File (planned) | Job |
|---|---|---|
| Intent engine | `src/advisor/intentParser.js` | One AI call: sentence → trip profile JSON (validated). Falls back to a simple form if AI is off or over cap. |
| Trip profile | `src/advisor/tripProfile.js` | Shape + validation + "which missing items matter" (asks at most 1–2 questions). |
| Research planner | `src/advisor/researchPlanner.js` | Picks candidate trip options by type (cruise, all-inclusive, flight+hotel, domestic) using catalog + real climate fit. |
| Catalog additions | `src/data/advisorCatalog.js` | Warm places incl. Caribbean, cruise departure ports and typical itineraries with official cruise-line search links (no prices). |
| Evidence manager | `src/advisor/evidence.js` | Every fact carries provider, URL, time, currency, dates, availability, tax status, kind (LIVE / OFFICIAL_SITE / ESTIMATE / UNAVAILABLE). |
| Cost calculator | `src/advisor/costCalculator.js` | Quoted + estimated extra lines + estimated total + remaining budget. Estimate inputs live in one data file, each with its source link. |
| Recommendation engine | `src/advisor/recommend.js` | Ranks, picks Best overall / Best budget / Best alternative, writes pros/cons, keeps safety warnings separate and always visible. |
| Usage meter | extend `callBudget.js` | Monthly counters for AI + providers, shown on a small status page. |
| Advisor page | `src/routes/advisor.js` | Mobile-first chat-style page: text box → results page. |

Reused unchanged: Duffel flights adapter, flight selection rules, Google Places (names/ratings), Open-Meteo adapter (finally wired in), budget and travel-time models, cache.

## Phase 1A — Fix what is misleading (about 1 day, before anything else)

1. Label Duffel test-mode offers as "TEST DATA — not a real price" using Duffel's `live_mode` flag; never VERIFIED.
2. Treat January–March as warm-escape months (make season months configurable).
3. Do not mark a campground RECOMMENDED when its season of operation excludes the trip dates.
4. Fix the date label/search mismatch; reject invalid dates with a clear error.
5. Simple password on profile edit endpoints; turn on `express-rate-limit`.
6. `npm audit fix`; re-run tests.
7. Review/merge or close branch `claude/intelligent-edison-753jad`.

Tests: unit tests for each fix + the January request returning warm places first.

## Phase 1B — Natural-language advisor, first recommendations (about 1–2 weeks)

Scope: intent engine, trip profile, research planner, catalog additions (incl. cruises as link-only), weather, advisory link, basic cost calculator (flight quoted when live; everything else estimated), recommendation engine, new `/advisor` page, AI cap and usage counter.

Acceptance:
- The Product Owner's January sentence returns 3–5 options that include at least one cruise and at least one Mexico option, with weather, estimated total for 2 people, remaining budget against $1,500, evidence labels and official links.
- No number appears without its label (LIVE / ESTIMATE / TEST / UNAVAILABLE).
- 10 end-to-end scenarios pass using recorded provider replies (no live calls in tests).

## Phase 2 — Provider research and integrations

Research (written report, no purchases): cruise lines (Carnival, Norwegian, Royal Caribbean, MSC), cruise comparison and affiliate programs, Expedia / Booking.com / package providers, Amadeus Enterprise. For each: API exists?, approval needed?, terms, rate limits, cost. Integrate only those that are self-service and within budget, or that the Product Owner approves.

## Phase 3 — Full cost, evidence checks, smarter ranking

Full extra-cost lines (port fees, gratuities, transfers, pre-cruise hotel, excursions), expiry of old results, currency checks, ranking that weighs total cost, weather, travel time, preferences.

## Phase 4 — Saved trips, mobile polish, security, production readiness

Railway volume or Postgres (Product Owner choice), saved trips, accounts if going public, privacy notice, 30 end-to-end scenarios, booking link checks, load and abuse limits.

## Monthly operating cost (estimates, to confirm before spending)

| Item | Today | After Phase 1 |
|---|---|---|
| Railway hosting | Current plan (check your Railway bill) | Same; volume adds a small amount (Phase 4) |
| Duffel | $0 (test mode) | $0 to small; live searches may incur fees without bookings — **Product Owner decision** |
| Google Places | Capped at 50 calls/week by code; likely within Google's free monthly allowance — confirm in Google Cloud billing | Same |
| Open-Meteo | $0 | $0 |
| AI (Claude API) | $0 | Hard cap suggested at **$5/month**, enforced in code |
| **Additional total** | — | **Target ≤ $10/month**, well under the $25 limit |

## Assumptions

- Personal use first; one traveler profile is acceptable for Phases 1–3.
- Estimates (for example cruise gratuities per day) will come from official published pages with links, never from AI.
- The AI only reads the request and writes explanations from facts the app supplies; it never produces prices.

## Approval requested

Please approve (or change): **Phase 1A fixes**, then **Phase 1B scope**, plus the five decisions in GAP_ANALYSIS.md section 5.
