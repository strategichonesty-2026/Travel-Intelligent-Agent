# AI Travel Advisor (`/advisor`)

One plain-English request becomes a researched, photo-rich trip report: options across trip types,
complete costs for the whole group, a ranked and explained recommendation, a day-by-day plan, maps,
and a chat that adjusts the plan. It is built on the existing Node + Express 5 app (no new
framework). The older dashboard, campground and getaway features are not changed.

Booking always happens on the provider's own site through an external link. There are no payments
in the app, and no price is ever invented.

## Try it

```bash
npm install
npm start            # http://localhost:3100/advisor
npm test             # whole suite, including the advisor tests
```

Paste the benchmark request on the landing page:

> We are two adults from Minneapolis. We want a warm vacation in January 2027. Our maximum total
> budget is $2,000. We like spicy food, beaches and relaxation. We prefer ocean-view or balcony
> accommodation. We are first-time cruisers but are also interested in Cancun all-inclusive resorts.

## How a plan is built

| Step | Code | Notes |
|---|---|---|
| Parse the request | `src/advisor/intentParser.js`, `tripProfile.js` | Rules first. Claude adds to the rules' result only when `ANTHROPIC_API_KEY` is set, and only after its output passes validation. At most 2 clarifying questions (departure city, dates, travelers). |
| Pick categories and candidates | `src/advisor/researchPlanner.js`, `src/data/advisorCatalog.js` | Cruises, all-inclusive resorts and beach hotels. Each catalog fact keeps its source URL and date. |
| Photos | `src/advisor/imageService.js`, `src/adapters/images/*` | Wikimedia Commons by curated category. Every photo carries its source, author, license and match level. |
| Weather | `src/advisor/climateService.js` | Open-Meteo historical averages and sea temperature (free, no key). |
| Flights | existing `src/adapters/flights` (Duffel) | `VERIFIED LIVE` only for a live-mode Duffel offer. Otherwise a labeled estimate or "unavailable". |
| Full cost | `src/advisor/costCalculator.js`, `evidence.js` | Flights, bags, room, fees, taxes, pre-cruise hotel, transfers, tips, spending money and contingency. Each line carries one of five statuses. |
| Rank and explain | `src/advisor/ranking.js` | Eight weighted factors (budget 25%). No affiliate input exists. |
| Itinerary and map | `src/advisor/itinerary.js` | Real coordinates. Lines are labeled as straight lines, and no travel times are invented. |
| Chat | `src/advisor/conversation.js` | Budget, dates, nights, travelers, room type, cheaper, compare, food, beaches and first cruise. Only changes to dates, nights or travelers re-run research. |
| Pages and API | `src/routes/advisor.js`, `src/views/advisorViews.js`, `src/public/advisor/*` | Landing page, 8-tab dashboard, share links, print/PDF, account and admin pages. |

### Price statuses

| Status | Meaning |
|---|---|
| VERIFIED LIVE | Returned by a live provider API for these dates. It becomes ADVERTISED once it is past its freshness window. |
| ADVERTISED | Published by a named source (with a link and date), but not for the customer's exact booking. |
| ESTIMATED | A planning allowance or a reference fare for other dates. |
| UNVERIFIED | We know the cost exists but have no trustworthy amount. Totals then read "at least $X". |
| UNAVAILABLE | No source was reached. |

If any core cost (the room or the flights) has no price, the report shows the remaining budget as
"unknown" rather than calculating it from incomplete numbers.

## Accounts, plans and limits

- Accounts use email and password. Passwords are hashed with scrypt, and session tokens are stored hashed.
  Cookies are HttpOnly and SameSite=Lax.
- Guests can plan trips. A guest's trips move to their account when they sign up.
- The plans are set in `src/data/subscriptionPlans.js`:

  | Plan | Price | Trip plans per month | Saved trips |
  |---|---|---|---|
  | Guest | free | 3 | 0 |
  | Free Explorer | free | 5 | 5 |
  | Travel Plus | $12.99 | 60 | 100 |
  | Travel Pro | $29.99 | 300 | 1000 |

  Travel Pro is inactive. Since there are no payments yet, an admin assigns plans.
- The same request within 10 minutes reuses the existing trip instead of researching again.
- Share links are read-only and can be revoked. They hide the original request text and owner
  details, and they carry `noindex`.
- The admin page is `/advisor/admin`. It is open to accounts listed in `ADMIN_EMAILS`, or to the
  existing `ADMIN_PASSWORD` login. It shows usage, AI spend against the cap, and provider errors.
  It also lets you record a manual price observation (with a source URL) and assign plans.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATA_DIR` | `data/` | Where `advisor.local.json` is stored. **On Railway, mount a volume here**, or trips and accounts are lost on every redeploy. |
| `ANTHROPIC_API_KEY` | unset | Turns on AI parsing and AI answers to free-form chat questions. Without it the app uses rules only. |
| `AI_MONTHLY_CAP_USD` | `5` | Hard monthly cap. Each call is checked against its worst-case cost before it is sent. |
| `ADVISOR_AI_MODEL` | `claude-opus-5-5` | Model choice. `claude-haiku-5-5` is roughly 40× cheaper per call. |
| `ADVISOR_AI_FOR_GUESTS` | `false` | When off, only signed-in users can trigger AI calls. |
| `ADMIN_EMAILS` | unset | Comma-separated emails that get the admin role when they sign up. |
| `PLAN_PLUS_PRICE_USD`, `PLAN_PRO_PRICE_USD` | 12.99, 29.99 | Displayed plan prices. |
| `GUEST_PLANS_PER_MONTH` | `3` | Guest trip-plan limit. |
| `PUBLIC_SITE_URL` | unset | Included in the User-Agent sent to Wikimedia, as their API policy asks. |
| `UNSPLASH_ACCESS_KEY`, `PEXELS_API_KEY` | unset | Optional stock photos, always labeled "Illustrative". |

See [ADVISOR_PROVIDERS.md](./ADVISOR_PROVIDERS.md) for the providers and their credentials.

## Storage

- Storage is one JSON document, written atomically.
- Schema changes are versioned migrations that only add data (currently version 3). The old file is
  copied to `advisor.local.json.backup-v<N>` before each upgrade.
- An unreadable file is set aside rather than deleted.
- This is fine for personal use and a handful of users. Moving to Postgres would be the next step
  if the user count grows.

## Tests

Each test name carries a Test Center ID, for example `[REQ-06][TC-REQ06-002]`. Tests record their
actual result with `t.diagnostic('tc:actual …')`. Providers are replaced by clearly labeled
fixtures (`test/fixtures/advisorFixtures.js`), so tests make no network calls.

| File | Cases |
|---|---|
| `test/advisorParser.test.js` | TC-REQ01-001…003 (benchmark parsing, clarification) |
| `test/advisorCost.test.js` | TC-REQ05-001/002, TC-REQ06-001…005, TC-REQ07-001…004 |
| `test/advisorImages.test.js` | TC-REQ03-001…004 |
| `test/advisorPlanner.test.js` | TC-REQ02-001…003, TC-REQ08-001…003, TC-REQ09-001/002, TC-REQ12-003 |
| `test/advisorConversation.test.js` | TC-REQ10-001/002 |
| `test/advisorApi.test.js` | TC-REQ01-004, TC-REQ03-004, TC-REQ04-001 (markup), TC-REQ11-001/002, TC-REQ12-002/003/005 |
| `test/advisorE2e.test.js` | TC-REQ04-001/002, TC-REQ12-004 in a real browser. Reported as `BLOCKED` when Playwright or Chromium is missing. |

TC-REQ12-001 (dependency audit) is covered by `npm audit --omit=dev`, which currently reports 0
vulnerabilities.

## Known limitations

- **Prices.** The cruise and resort fares are advertised figures from cited articles and listings,
  with dates attached, not live inventory. They go stale, and the report says how old each one is.
  Port taxes for the MSC sailing are not published in a usable form, so they are UNVERIFIED and
  totals read "at least". There is no live cruise or hotel price feed until a partner API is approved.
- **Flights.** Duffel stays in test mode (the live key is on hold). Test-mode offers are never shown
  as VERIFIED LIVE. Without Duffel, flights use a labeled reference fare.
- **Catalog.** The catalog is curated: 5 options around the benchmark (2 cruises, 2 Cancún resorts,
  1 Miami Beach stay). New destinations need catalog entries with sources, or a provider adapter.
- **Photos.** Wikimedia thumbnails are JPEG, not WebP. Riu Cancún has no exact-property category, so
  it shows destination photos labeled as such.
- **Maps.** OpenStreetMap's public tiles are fine for light personal use. Heavier traffic needs a
  tile provider under their tile usage policy.
- **Weather licensing.** Open-Meteo's free API is for non-commercial use. A paid SaaS launch needs their commercial plan or another weather source.
- **Payments.** No payment provider is connected. Plans are assigned by an admin.
- **PDF.** Export uses the browser's print to PDF with a print stylesheet.

## Decisions only the Product Owner can make

1. Whether to add `ANTHROPIC_API_KEY`. The app works without it. With it, spend stays under the $5/month cap.
2. Whether to mount a Railway volume at `DATA_DIR`. This is needed for saved trips and accounts in
   production. Railway bills volumes by size used, and this file is small; check the current Railway pricing page before you turn it on.
3. Whether to set `ADMIN_EMAILS` to your own email.
4. Whether to apply for partner APIs (Expedia Rapid, cruise-line or consolidator feeds). These
   unlock live hotel and cruise prices. See ADVISOR_PROVIDERS.md.
5. Whether to use a Duffel live key. This stays on hold until you approve the pricing.
6. Whether to add a payment provider (e.g. Stripe) for Travel Plus.
7. Whether to buy an Open-Meteo commercial plan before charging customers.
