# Architecture Assessment (Phase 0 audit, 2026-11-30)

## 1. How it is built today

```
Browser ──> Express 5 (src/app.js)
             ├─ routes/dashboard.js   server-rendered HTML for every tab (780 lines: HTML, CSS, logic)
             ├─ routes/recommendations.js, campgrounds.js, getaways.js, scoring.js, profile.js  (JSON APIs)
             │
             ├─ services/   dealBoard, recommendationService, campgroundService, getawayService,
             │              profileService, liveDataCache, callBudget
             ├─ domain/     pure rules: season, scoring, budget, travel time, trip dates, booking status,
             │              flight rules, camping qualification, discovery
             ├─ data/       hand-curated catalogs (16 destinations, 32 campgrounds, 10 stay sources)
             └─ adapters/   duffel (flights), hotels (Google Places), weather (Open-Meteo, unused),
                            recreationGov, nps, outdoorsy, vrboLinkOff
Storage: data/*.local.json on Railway's temporary disk (profile, cache, call counter)
```

It is already a **modular monolith**, which is what the directive asks for. Layers are mostly clean: domain code is pure and well tested, adapters never throw, and services do the joining.

## 2. Strengths to keep

1. **Adapter pattern** (`isConfigured()` + "never invent on failure"). New providers (cruise links, weather, advisories) fit this pattern directly.
2. **Domain modules are small and pure**, easy to reuse for the advisor (budget tiers, travel time, flight selection, booking status).
3. **Money guardrails** already exist (cache + weekly caps).
4. **No unnecessary frameworks.** Express plus plain functions. The directive's "no microservices, no agent framework" rule is already met.
5. **Honest data labeling** is designed in (UNVERIFIED, RESEARCH_ONLY, ESTIMATED).

## 3. Weaknesses that matter for the advisor goal

| # | Weakness | Impact | Needs change? |
|---|---|---|---|
| 1 | **No AI or text understanding layer** | Cannot meet requirement A at all | Yes, add one module |
| 2 | **Single global profile, no users, no login** | Fine for personal use; unsafe for public customers (anyone can edit) | Personal: add a simple admin password. Public: real accounts later (Phase 4) |
| 3 | **No database; JSON files on a temporary disk** | Saved trips, usage tracking, cache all vanish on redeploy | Yes, before "Save trip" (Phase 4). See section 5 |
| 4 | **Trip model is "one destination + flight + hotel, Thu–Sun, 3 nights"** | Cannot represent a 7-night cruise, an all-inclusive package, or flexible dates | Yes, add a `TripOption` shape with a type (cruise / package / flight+hotel / drive) and any length |
| 5 | **Season rules and catalog hard-coded to one person** | Wrong answers outside Nov–Dec and Jun–Aug | Yes, use real climate data (Open-Meteo, already written) instead of month lists |
| 6 | **Dashboard is one 780-line file mixing HTML, CSS and logic** | Hard to add a new chat-style page safely | Add the new advisor page as a new route and file; do not rewrite the old one |
| 7 | **Duffel test token used in production, results labeled VERIFIED** | Shows fake prices as real | Yes, read Duffel's `live_mode` flag and label test data |
| 8 | **Cost model only exists for camping** | No full vacation total | Yes, new cost calculator module |
| 9 | **Two ranking paths** (`recommendationService` and `dealBoard`) | Logic drift | Advisor should use one new path; leave old ones alone |
| 10 | **No end-to-end tests** | Cannot prove the January scenario works | Add scenario tests driven by recorded (fixture) provider replies |

## 4. Provider reality (from TECH_DECISION.md plus this audit)

This decides what is possible under the $25/month limit.

| Need | Provider status | Practical answer |
|---|---|---|
| Flight prices | Duffel: self-service, works. **Needs a live token** (today it is test). Duffel may charge for searches if there are many searches and no bookings; check their current pricing page before switching. | Keep Duffel. Product Owner must decide on live token. |
| Hotel prices | Amadeus self-service closed; Booking.com closed to new partners; Expedia Rapid and Duffel Stays need partner/sales approval | No live hotel prices in the near term. Use official links and clearly marked estimates. |
| Cruise prices | Not researched yet. Major cruise lines (Carnival, Norwegian, Royal Caribbean, MSC) are not known to offer public self-service price APIs; access usually goes through travel-agent or affiliate programs. **Must be researched before any claim.** | Phase 2: research. Phase 1: official cruise-line search links only, marked "price not checked". |
| All-inclusive / packages | Same as hotels (partner-gated) | Links plus estimates, clearly labeled. |
| Weather | Open-Meteo: free, no key, already coded | Use it now. |
| Safety advisories | U.S. State Department publishes travel advisories publicly. Exact feed format to be confirmed in Phase 1. | Show level + link. |
| AI text understanding | Claude API (pay per use) | One small, low-cost model; hard daily cap; cache. |

Conclusion: the directive's goal of "verified quoted price for every option" **cannot be met for hotels, cruises or packages** without partner approvals, which are outside the $25 budget and timeline. The honest design is: **live flight prices + official booking links + clearly labeled estimates + remaining-budget math.** This is still useful, and it is truthful.

## 5. Storage recommendation

There is no existing database to preserve. For the first advisor version (personal use), keep JSON files but move them onto a **Railway volume** so they survive redeploys (small cost, check Railway pricing). Add Postgres only when public accounts and saved trips for many users are approved (Phase 4). This keeps the "additive, no unnecessary dependencies" rule.

## 6. Security notes

- API keys are read from environment variables only. I checked page HTML: no keys appear. Good.
- `npsAdapter.js` puts the API key in a URL query string, which can show up in logs. Unused today; fix if ever used.
- No login on profile edit endpoints; no rate limiting; 6 dependency advisories (`npm audit`). All three must be fixed before any public launch, and the first two are cheap to fix now.
- Free-text customer input sent to an AI model must be length-limited and must never be able to trigger provider calls beyond the caps.

## 7. Verdict

Keep the stack (Node, Express 5, Railway). Keep the adapter pattern and domain modules. **Add** a small set of new modules beside the old code, and a new `/advisor` page. Do not rewrite the dashboard; leave the camping and getaway features as they are.
