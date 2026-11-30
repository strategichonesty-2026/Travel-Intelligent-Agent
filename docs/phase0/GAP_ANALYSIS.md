# Gap Analysis (Phase 0 audit, 2026-11-30)

Goal: a customer types a trip need in plain English and gets 3 to 5 honest, ranked options with costs, evidence and booking links.

## 1. Must fix first (wrong or misleading today)

| # | Gap | Why it matters | Size |
|---|---|---|---|
| F1 | Duffel **test-mode** offers labeled **VERIFIED** on the live site | Shows fake prices as real. Breaks the core trust rule. | Small |
| F2 | January–March not treated as warm-escape season | January Mexico request returns Minnesota camping | Small |
| F3 | Campgrounds recommended when closed for the season | Shell Lake marked RECOMMENDED in January | Small |
| F4 | Date label vs. searched-dates mismatch when start is not a Thursday | Wrong dates shown next to prices | Small |
| F5 | Invalid dates accepted | Silent wrong results | Small |
| F6 | Profile editable by anyone | Someone could change your settings | Small (password) |
| F7 | 6 dependency advisories | Known vulnerabilities | Small (`npm audit fix` + tests) |

## 2. Missing for the advisor (by directive section)

| Area | Gap | Size | Phase |
|---|---|---|---|
| A | Text box + AI parser that turns a sentence into a trip profile (origin, travelers, dates/flexibility, budget + currency, places, length, style) | Medium | 1 |
| A | Follow-up question only when a missing item changes the answer (for example dates or budget) | Small | 1 |
| B | Trip types beyond "fly + hotel 3 nights": cruise, all-inclusive, package, longer stays | Medium | 1 |
| B | Wider catalog: Caribbean, more Mexico, Gulf/Florida cruise ports, Hawaii, domestic warm | Small (data) | 1 |
| B | Cruise options from official cruise-line sites (link only, no invented price) | Small | 1 |
| C | Research of cruise line / OTA / affiliate access, terms, costs | Research | 2 |
| D | Cost calculator: quoted + estimated extras (transfers, gratuities, taxes/port fees, meals, pre-cruise hotel, excursions) + total + remaining budget, each line labeled | Medium | 1 (basic) / 3 (full) |
| E | Weather for the travel dates (Open-Meteo, already coded) | Small | 1 |
| E | Official travel advisory level + link | Small | 1 |
| F | 3–5 ranked recommendations with includes/excludes, pros/cons, why-best, safety shown separately from score | Medium | 1 |
| G | Evidence record per fact: provider, URL, retrieved time, currency, dates, availability, tax status, kind (live / official site / estimate / unavailable) | Medium | 1 (structure) |
| H | New conversation-first result page, mobile-first, plain English | Medium | 1 |
| H | Save trip | Medium (needs storage) | 4 |
| 7 | AI call cap, monthly usage counter, cost shown on a page | Small | 1 |
| 8 | 30 end-to-end scenarios; January scenario as acceptance test | Medium | 1 (first 10) → 4 (30) |
| Public | Accounts, privacy notice, terms, rate limiting, abuse controls | Medium | 4 |

## 3. Gaps that cannot be closed cheaply (be honest with customers)

| Gap | Reason | Honest handling |
|---|---|---|
| Live hotel / resort / all-inclusive prices | Every major source is partner-gated or closed to new applicants (see TECH_DECISION.md Phase 4) | Official link + "price not checked" + labeled estimate range with its source |
| Live cruise fares | No known self-service public API from the big lines (to be confirmed in Phase 2) | Official cruise-line link + "check fare on site" |
| Bookable packages | Same as hotels | Link to the package provider's own search |
| "Verified total cost" | Needs all parts priced live | Show "Quoted (live flights)" + "Estimated (rest)" + "Estimated total", never "verified total" |

## 4. Not needed for the advisor goal (leave alone)

Campground qualification, favorites list, Getaway Finder (RV/cabins/farm stays), booking order, trip-length model, NPS, Outdoorsy, Vrbo stubs. They keep working; the advisor does not depend on them.

## 5. Product Owner decisions needed

1. **Switch Duffel to a live token?** Gives real flight prices. May bring search fees if there are no bookings (check Duffel pricing). Until then, flight prices must be labeled "test data".
2. **Personal-first, public-later?** I recommend Phase 1 for personal use behind a simple password, and public launch only after Phase 4 security work.
3. **AI provider spend cap.** I suggest a hard cap of $5/month for AI calls inside the $25 total.
4. **Railway volume** (small monthly cost) so data survives redeploys. Needed by Phase 4 at the latest.
5. **Unmerged branch** `claude/intelligent-edison-753jad`: merge or close.
