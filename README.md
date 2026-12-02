# Travel Intelligence Agent

An autonomous travel-research backend for a Minnesota-based traveler: seasonal-aware
destination discovery, strict site-level campground qualification, and honest
booking-link/booking-status surfacing. Built per the "Autonomous Travel Intelligence
Agent" specification addendum — see [TECH_DECISION.md](./TECH_DECISION.md) for the
reuse-vs-build evaluation behind each piece.

This is a research and recommendation engine, not a booking engine: it never
fabricates prices, availability, or reservation URLs. Anything it can't verify against
a real source is marked `UNKNOWN` or `RESEARCH_ONLY` rather than guessed.

## Status

This initial scaffold implements the parts of the spec that are pure business logic
and testable without paid/gated vendor credentials:

- **Seasonal Fit Score** (spec §1, §27) — June-August prioritizes camping/outdoor
  destinations; November-December prioritizes warm-weather escapes; other months are
  neutral. `src/domain/seasonalEngine.js`
- **Weighted scoring engine** (spec §2, §20) — default trip and camping-value weights,
  user-overridable per request via `POST /scoring/preview`. `src/domain/scoringEngine.js`
- **Automatic destination discovery** (spec §3, §28) — no destination required; ranks a
  curated seasonal candidate pool against stated preferences and explains why each
  candidate was surfaced. `src/domain/destinationDiscovery.js`
- **Booking status / link integrity** (spec §5-7, §15, §26) — `RESEARCH_ONLY` /
  `CHECK_AVAILABILITY` / `BOOKING_READY` / `MONITOR` / `BOOKED` / `EXPIRED`, link
  validation, and the mandatory "price confirmed at checkout" disclaimer.
  `src/domain/bookingStatus.js`
- **Booking order** (spec §9), including limited-inventory reordering.
  `src/domain/bookingOrder.js`
- **Strict campsite qualification** (spec §12-14, §17-19) — individual-site waterfront
  (not campground-level "lake access"), water/electric hookups with amperage,
  bathhouse facilities, seasonal-suspension checks, driving-tier classification, and
  cost calculation with fuel clearly labeled as estimated.
  `src/domain/campingQualification.js`
- **Favorite Campground List** (spec §10) — seeded with the traveler's 14 named
  properties in `src/data/favoriteCampgrounds.js`, each defaulted to `UNKNOWN` until
  backed by a sourced research pass (see `data/campground-research.md`).
- **Flexible Getaway Finder** (added 2026-10-09) — short, driving-distance getaways
  across RV rentals, campsites, cabins/vacation rentals, and farm stays. No
  destination required, same as automatic discovery above. Every candidate is an
  honest deep link (`site:provider.com ...` search) unless Recreation.gov (RIDB) is
  configured, in which case real federal campground facilities are included at
  `CHECK_AVAILABILITY`. An RV rental + campsite pair gets a combined
  `CONFIRMED` / `PARTIALLY_CONFIRMED` / `MANUAL_COORDINATION` status. See
  TECH_DECISION.md's "Flexible Getaway Finder" entry for the full provider research.
  `src/services/getawayService.js`, `POST /getaways`.

### Not yet implemented (requires credentials this codebase can't self-provision)

Flight search, hotel search, Recreation.gov (RIDB) facility data, and NPS park-alert
data all require a self-service developer signup this codebase cannot complete on its
own. Those adapters (`src/adapters/flights`, `src/adapters/hotels`,
`src/adapters/recreationGov`, `src/adapters/nps`) are fully interfaced but return
`configured: false` until real API keys are supplied via `.env` — see `.env.example`
and TECH_DECISION.md's "Follow-up needed" section. Until then, every automatic
recommendation is intentionally capped at `RESEARCH_ONLY`.

## Unified Advisor homepage (`/`)

The home page is the Advisor: describe a trip in your own words and it is sent to the right category,
compared across categories, researched as a discovery, or answered with one clarifying question. All
nine category tabs keep their addresses. See `docs/UNIFIED_ADVISOR.md`. The 12 traveler acceptance
tests (TIA-001 to TIA-012) and their evidence are at the top of `/test-center`.

## AI Travel Advisor (`/advisor`)

Describe a trip in one sentence and get a photo-rich, researched report. It compares cruises,
all-inclusive resorts and beach hotels with complete costs for the whole group, a ranked and
explained recommendation, an itinerary, maps and a chat to adjust the plan. Every price is labeled
VERIFIED LIVE, ADVERTISED, ESTIMATED, UNVERIFIED or UNAVAILABLE. Booking happens through external
provider links only. See [docs/ADVISOR.md](./docs/ADVISOR.md) and
[docs/ADVISOR_PROVIDERS.md](./docs/ADVISOR_PROVIDERS.md).

## Profile editing (Phase 1A)

Changing the profile (the Profile tab, `PUT /api/profile`, `POST /api/profile/reset`) requires the
`ADMIN_PASSWORD` environment variable. The browser asks for it with its own sign-in box (any
username). With `ADMIN_PASSWORD` unset, profile editing is turned off. Every profile-changing
request must also come from this site (its `Origin` or `Referer` must match), so scripts calling
the JSON API must send `Origin: https://<your-domain>`. Flight prices from Duffel's
test mode are never shown; only offers Duffel marks as live inventory can show a VERIFIED price.

## Running

```bash
npm install
cp .env.example .env   # optional — only needed once the gated adapters have keys
npm run dev
```

```bash
npm test
npm run lint
```

## API

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Liveness check |
| POST | `/recommendations` | Automatic destination discovery — `{ startDate, endDate?, budget?, travelers?, preferences?: string[], weights? }` |
| GET | `/campgrounds/favorites` | The traveler's favorite campground list, with qualification verdicts |
| GET | `/campgrounds/favorites/qualified` | Only campgrounds passing strict site-level qualification |
| GET | `/campgrounds/favorites/ranked` | Value-ranked with BEST VALUE / BEST FACILITIES / BEST CLOSE-TO-HOME labels |
| GET | `/campgrounds/favorites/:id` | Single campground with qualification detail |
| GET | `/campgrounds/favorites/:id/booking` | Booking status, link validation, price disclaimer |
| POST | `/getaways` | Flexible Getaway Finder — `{ startDate, endDate?, locationQuery?, stayTypes?: ('RV_RENTAL'\|'CAMPSITE'\|'VACATION_RENTAL'\|'FARM_STAY')[], budget?, travelTime?, maxDriveHours? }` |
| GET | `/scoring/weights` | Default trip and camping scoring weights |
| POST | `/scoring/preview` | Preview a weighted score with custom weights |

## Data sourcing

`src/data/favoriteCampgrounds.js` and any campground discovered as "similar" (spec
§11, §22) must carry a `verification.sources` URL and `verification.confidence`
(`HIGH`/`MEDIUM`/`LOW`) before being treated as qualified — see spec §14 and §21 for
why (Shell Lake's official reservation system, which exposes site-level waterfront and
hookup data, is the model for `HIGH` confidence; campground-level-only claims are
`MEDIUM`; third-party aggregators are `LOW`).

## Product Quality & Test Center

`/test-center` (site owner only: admin password or an Advisor admin account) shows every Definition of Done requirement as a one-line row with its status
(PASS, FAIL, BLOCKED, PENDING, NOT RUN) computed from real recorded test runs, with test cases,
test data, expected vs actual results, evidence and history underneath. `npm run test:report`
runs the suite and writes the report; CI sends it to the site. Setup and the report format are in
[docs/TEST_CENTER.md](docs/TEST_CENTER.md).
