# Current State — Travel Intelligence Agent (Phase 0 audit)

Audit date: 2026-11-30. Commit audited: `584b052` on `main` (2026-10-19).
Auditor: Claude Code. No source code was changed during this audit.

## 1. What the app is today

The app is a **personal trip-research dashboard for one traveler living in Minnesota (ZIP 55449, airport MSP)**. It was built mostly around **camping near home** and **short 3-night flight getaways (Thursday to Sunday)**.

It is **not yet a travel advisor**. It cannot read a sentence like "somewhere warm in January for two, $1,500, cruise or Mexico?". It has no AI at all. Users pick a date and tick preference boxes, and it shows a ranked table.

## 2. Technology (verified from code)

| Item | What is used |
|---|---|
| Language / runtime | Node.js (CommonJS). Tested here on Node 22. |
| Web framework | Express 5, server-rendered HTML (one big file, `src/routes/dashboard.js`, 780 lines). No React or front-end build. |
| Security middleware | `helmet` (on). `express-rate-limit` is installed but **never used**. |
| Flights | Duffel, through the official `@duffel/api` SDK. |
| Hotels | Google Places API (New). Gives names and star ratings only. **No prices.** |
| Weather | Open-Meteo adapter exists but is **never called** by any page or API. |
| Campgrounds | Hand-researched data file (17 favorites + 15 similar discoveries) with source links. |
| Other adapters | Recreation.gov (RIDB) works if a key is set. NPS, Outdoorsy and Vrbo are stubs or unused. |
| Database | **None.** Three small JSON files on local disk: profile, API cache, API call counter. Railway's disk is wiped on every redeploy. |
| Tests | Node built-in test runner. 29 test files, 177 tests. |
| Lint | ESLint 9, flat config. |
| Hosting | Railway, Nixpacks build, `node src/index.js`, health check `/health`. |
| Authentication | **None.** Anyone with the URL can view and edit the profile. |

## 3. Screens (dashboard tabs at `/`)

Discover (deal table), Camping, Getaways, Colorado, Niagara Falls & Great Lakes, Mexico, Southern California, Florida, Arizona & Nevada, Cruise, Profile.

## 4. APIs

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/` | Dashboard HTML (all tabs) |
| POST | `/profile` | Saves the profile form (no login) |
| GET / PUT | `/api/profile` | Read / change profile as JSON (no login) |
| POST | `/api/profile/reset` | Reset profile (no login) |
| POST | `/recommendations` | Destination discovery from date + preference words |
| GET | `/campgrounds/favorites`, `/qualified`, `/ranked`, `/discover`, `/favorites/:id`, `/favorites/:id/booking` | Campground data and booking links |
| POST | `/getaways` | Driving-distance stays (RV, campsite, cabin, farm stay) as search links |
| GET | `/scoring/weights`, POST `/scoring/preview` | Show or try scoring weights |

## 5. Live site (checked 2026-11-30 from the built-in browser)

- `/health` returns `{"status":"ok"}`.
- **Duffel and Google Places keys ARE set on the live site** (the earlier quick assessment said no keys were set; that is not correct for production).
- **The Duffel token is a test-mode token.** Proof: several rows show the flight "Duffel Airways ZZ9070", which is Duffel's made-up test airline. Test mode returns fake offers, even when they carry real airline names (for example "Aeromexico AM5018 $1,769.88"). The app labels these prices **VERIFIED**. This breaks the product's core rule: never present invented prices as real.
- Discover and Camping pages take about 5 seconds to load, because each load checks every campground booking link live.
- On a phone (375 px wide) the page fits, but the deal table is 2,915 px wide and must be scrolled sideways (14 columns).

## 6. Tests and checks run

| Check | Result |
|---|---|
| `npm ci` | OK |
| `npm test` | **177 passed, 0 failed** (about 6.6 s) |
| `npm run lint` | Clean, no errors |
| `npm audit` | **6 known vulnerabilities in dependencies** (1 critical `proxy-addr`, 3 high `body-parser`, `brace-expansion`, `js-yaml`, 2 moderate `qs`, `ip-address`). All are indirect; `npm audit fix` is expected to resolve them. |
| Manual API tests (local) | See section 7 |

The tests only cover small functions with fake data. There are **no end-to-end tests** of a real customer request.

## 7. The Product Owner's January scenario, tested

Request: 2 people, Minnesota, warm place, January 2027, about $1,500, cruise or Mexico.

| Test | Result |
|---|---|
| Type the request in plain English | **Not possible.** No text box, no AI. `POST /recommendations {"query": "..."}` returns `startDate is required`. |
| `POST /recommendations` start 2027-01-14, preferences `mexico, beach, cruise` | **Wrong.** Returns 8 places, all camping or northern: Shell Lake WI, St. Croix River, Minnesota State Parks, Wisconsin Lakes, Iowa Lakes, Colorado, Niagara Falls, Great Lakes. Same result on the live site. Cause: those three words are not understood, and January is not treated as a warm-escape month. |
| Same, with preference `warm weather` | Returns 7 warm places (Cancun first), but all have the same score (70), so the ranking means nothing. San Diego is missing because it lacks the `warm-resort` tag. |
| Dashboard Discover, 2027-01-14, `warm weather` | **Top 3 are Minnesota/Wisconsin campgrounds**, with Shell Lake marked **RECOMMENDED**. Shell Lake's own data says its water is shut off in cold weather; Pettibone is open "early spring to October"; Lake Elmo is open "April 24 to October 17". The app recommends closed campgrounds in January. |
| Dashboard "Find a Warm Getaway" for January | Shows 8 warm places with (test-mode) flight prices and hotel names. No trip total, no budget check, no cruise, no all-inclusive. |
| Cruise tab | Empty on purpose: "No cruise line data has been researched yet". |
| Trip length | Fixed at 3 nights, Thursday to Sunday. A 5 to 7 night cruise cannot be represented. |
| Budget | The $1,500 in the request is ignored by `/recommendations` (accepted, never used). |

## 8. Other confirmed defects

1. **Date mismatch.** If the user picks a start date that is not a Thursday (for example Monday 2027-01-11), the table says "2027-01-11 → 2027-01-17" and "3 nights", but flights are searched for Thursday 01-14 to Sunday 01-17. (`src/services/dealBoard.js`, `buildDealBoard`.)
2. **Bad dates are accepted.** `startDate: "banana"` returns results instead of an error.
3. **Season rules hard-coded for one person.** Only June to August (camping) and November to December (warm escape) are special. January to March count as neutral.
4. **Profile can be changed by anyone** on the public internet. No login, no CSRF protection.
5. **Saved data is lost on redeploy** (profile, cache, call counters live on Railway's temporary disk).
6. **An unmerged branch exists**: `claude/intelligent-edison-753jad` ("Polish deal board: money format, evidence-aware status, Out/Back flight text"), 1 commit, 4 files. It should be reviewed and merged or closed before Phase 1 work starts on the deal board.

## 9. Good things worth keeping

- A strong honesty culture in the code: missing prices show as UNVERIFIED, never guessed (except the test-mode bug above).
- Clean adapter pattern (`isConfigured()` gate, never throws into callers).
- Weekly API call caps and a cache to protect money.
- Careful provider research already recorded in `TECH_DECISION.md` (Amadeus self-service closed, Booking.com closed to new partners, Expedia and Duffel Stays sales-gated).
- Good campground research with source links and confidence levels.
