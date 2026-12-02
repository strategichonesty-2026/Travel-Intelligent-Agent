# UI redesign: inventory and plan (Phase 0)

Written 2026-12-02 before any page was changed. This is the record of what every page does today,
what must be kept, and how each page is being redesigned to match the Advisor homepage.

The rule for the whole redesign: **only the look changes**. Business logic, APIs, data, scoring,
qualification, prices, provider links, saved trips, the profile, sign-in and tests keep working
exactly as before. The two intentional behavior changes are the ones Gopu asked for (section 4).

## 1. How the app is built today

- Node + Express 5, server-rendered HTML from template strings. No frontend framework.
- Security headers come from helmet. Its Content Security Policy blocks inline scripts, so page
  behavior lives in script files served by the app. Inline `<style>` is allowed. Photos may come
  only from upload.wikimedia.org, images.unsplash.com, images.pexels.com and OpenStreetMap tiles.
- There are **three separate looks** today:
  1. **Advisor pages** (homepage `/`, `/advisor/*`): the approved look. Warm sand background, deep
     ocean and coral, serif headings, big photo hero, rounded cards. CSS in
     `src/public/advisor/advisor.css`, layout in `src/views/advisorViews.js`.
  2. **"Trail Report" deal desk** (`/?tab=...`, all category tabs and Profile): monospaced, olive
     and clay, small uppercase labels, a wide 14-column table. All in `src/routes/dashboard.js`
     with inline CSS.
  3. **Quality & Test Center** (`/test-center`): its own CSS in `src/testCenter/render.js`, with
     only a small "Travel Intelligence Agent" text link back home. **No main header**, which is
     the "can't go back" problem.
- Three different headers: the Advisor top bar, the deal-desk masthead plus tab row, and the Test
  Center title bar.

## 2. Page-by-page inventory

### Advisor homepage `/` (approved design reference)
- Shows: photo hero (cached, attributed Wikimedia photo), request box, Plan My Trip, examples,
  nine category cards, saved trips, recent searches, links to My trips and the Test Center.
- Calls: `POST /plan` (same-origin check), which routes to a category tab (`/?tab=x&q=...`) or a
  trip report. `/?tab=...` and the old deal-desk keys pass through to the deal desk.
- Keep: everything. Only change: the shared header, and **the public Test Center link is removed**.

### Discover `/?tab=discover`
- Shows: 4 quick actions (`filter=all|camping|warm|roadtrip`), "View Saved Trips" (disabled
  placeholder), trip start date, 11 preference checkboxes, Refine search, notes (invalid date,
  dates adjusted to the profile trip pattern), explanation text, show/hide excluded link, the
  ranked deal table (14 columns: rank, destination, status, dates, duration, flight, lodging,
  total cost, budget, travel time, value, evidence, booking, action), sortable by value, cost and
  travel time, paginated 25 rows per page.
- Calls: `buildDealBoard()` (server side, during the page request). No browser API calls.
- Query parameters: `tab, filter, sort, dir, page, startDate, preferences (repeatable or comma
  list), showExcluded, q`. Every link builder (`tabHref, quickActionHref, sortHref, pageHref,
  toggleExcludedHref`) must keep producing the same URLs.
- Data per row: see `src/services/dealBoard.js` (rank, destination, detailHref, tripType,
  seasonNote, candidateStatus, dates, duration, flightSummary, flightPrice, flightSource,
  flightCheckedAt, lodging, lodgingSource, lodgingCheckedAt, totalCost, budgetStatus,
  travelTimeStatus, valueScore, evidenceStatus, bookingStatus, bookingUrl).
- New layout: photo hero; search panel that can be folded away; preference chips with icons;
  four distinct action cards; results as destination cards (photo, rank, status, dates, length,
  drive or flight, cost, budget, travel time, value, evidence, booking) with "More details"
  folded; sort buttons; the full comparison table kept under "Compare in a table"; excluded
  candidates grouped in their own expandable section; same pagination.

### Camping `/?tab=camping`
- Shows: counts (favorites, discoveries, qualified), three card lists: ranked qualified, rest of
  favorites, similar discoveries. Each card: name, verdict (QUALIFIED / FAILED REQUIREMENT /
  INSUFFICIENT EVIDENCE), ambiguity note, location and drive hours, waterfront / water /
  electric (with amps) / sewer / showers chips, blocking requirements, nightly rate, evidence
  level, verified date, booking status, booking button or the reason there is none, price
  disclaimer, sources.
- Calls: `campgroundService` list, qualify, rank, `buildBookingInfo` (link validation).
- New layout: lake/outdoor hero; summary tiles; a filter panel (name search, qualified only,
  waterfront only; runs in the browser on the cards already on the page, nothing new is asked of
  the server); qualified first; amenity icons with yes / no / unknown; price per night large with
  evidence and checked date; booking status always visible; expandable "Why it qualified",
  "Why it failed", "Missing evidence" and "Sources". Failed requirements and missing evidence stay
  visible on the card face as well. Campgrounds have no verified property photos, so the cards
  use an icon band, never a stock photo pretending to be the campground.

### Getaways `/?tab=getaways`
- Shows: start date, end date, location, max drive hours, 4 stay-type checkboxes, Find getaways,
  RV + campsite combo status, provider result cards (source, booking status, stay type, reason,
  search link or Recreation.gov link). "Enter a start date above to search." before searching.
- Calls: `searchGetaways()` server side. Parameters: `startDate, endDate, locationQuery,
  maxDriveHours, stayTypes (repeatable), q`.
- New layout: cabin/lake hero; friendly search panel; stay types as picture-and-icon selection
  cards (still the same checkboxes); a provider directory of the 10 researched sources before
  searching (read from the existing source list); results as consistent provider cards with
  "Research only, no live availability" explained; external links marked with an arrow.

### Destination pages: Colorado, Niagara Falls & Great Lakes, Mexico, Southern California, Florida, Arizona & Nevada (`/?tab=colorado|niagara|mexico|socal|florida|southwest`)
- Shows: seasonal fit date line, catalog cards (name, region, seasonal fit score and reason,
  tags, hurricane note, "curated candidate" disclaimer). Mexico and Florida also show "Researched
  by the Advisor" cards (price with label, highlights, limitations, booking and price-source
  links, researched date).
- Calls: `getDestinationsByCategory(tab, date)`; `advisorCatalog.OPTIONS`.
- New layout (one shared template): large destination photo hero; intro; seasonal fit for the
  chosen date; destination cards with destination photos (labeled "Destination photo"), seasonal
  fit meter, matches with the preferences chosen on Discover, tags, warnings; researched options
  with price labels and links; a "Plan or compare this trip with the Advisor" call to action.
  Scores and catalog data are unchanged.

### Cruise `/?tab=cruise`
- Shows: Advisor catalog cruises: name, lowest price with status (ADVERTISED / UNVERIFIED),
  basis, note, highlights, limitations, official and price-source links, researched date. Empty
  state if no data.
- New layout: cruise hero; one card per cruise with the ship photo only when the app already has
  a verified photo of that exact ship (cached by the Advisor), otherwise a labeled placeholder;
  line, ship, nights, sailings, price and basis, status badge, exclusions and limits, details
  folded, both links kept.

### Profile `/?tab=profile` and `POST /profile`
- Shows: all fields listed in the request (basics, budget, travel time, trip length, flight
  schedule, vehicle and fuel), read-only camping style profile, "Profile saved." note.
- Security: admin password (HTTP Basic, `ADMIN_PASSWORD`) to view and save; same-origin check on
  save; with no password set, editing is turned off.
- Keep: every field name (`budget.preferred.min` etc.), the number/boolean parsing, the redirect
  to `/?tab=profile&saved=1`, the security.
- New layout: friendly sections with short explanations, current values summary, number inputs
  with the same names, ON/OFF dropdowns kept as dropdowns, Save changes and Cancel (Cancel just
  reloads the saved values), confirmation banner, mobile friendly.

### My Trips `/advisor/trips` and `/advisor/account`
- Shows: trip tiles (photo, title, summary) and recent searches; account page adds plan usage.
- Keep: trip loading, saving, sharing (on the trip page). There is no delete action today, so
  none is added.
- New layout: page hero, larger trip cards (photo, title, summary, open report), recent searches
  list, friendly empty state.

### Trip report `/advisor/trips/:id`, sign-in, sign-up, account, advisor admin
- Already in the approved look. They get the shared header and the shared tokens only.

### Quality & Test Center `/test-center`, `/test-center/admin`
- Shows: summary tiles, release readiness, the 12 traveler acceptance tests, all requirements as
  collapsed rows with test cases, actual results, history, evidence (admin), run history. A
  script polls `/api/test-center/status` and reloads on a new run.
- Today: the page and its summary API are public (evidence is admin only).
- New: admin only (section 4), shared header, same colors and type, compact rows kept.

## 3. Shared design foundation

- One stylesheet for every page: `src/public/ui/site.css`, served at `/ui/site.css`, holding the
  design tokens and components. One small script `src/public/ui/site.js` for the mobile menu,
  the destinations menu, photo fallbacks and the in-page camping filter.
- Tokens (from the request): ivory `#F5F1E7`, deep ocean `#123F4B`, coral `#C96748`, sand
  `#E8E2D3`, white, dark text `#25231E`, muted text `#77766F`. A slightly deeper coral
  `#A9502F` is used for button backgrounds so white button text stays readable (contrast).
- Type: the homepage's serif stack for headings (no web fonts, so nothing new is downloaded) and
  the system sans-serif for body text.
- Shared header (`src/views/shell.js`): logo, Advisor, Discover, Camping, Getaways,
  Destinations (menu with the six places), Cruise, My Trips, Quality & Test Center (admin only),
  Profile. Current page highlighted. On phones: a "Menu" button opens a stacked list, no
  sideways scrolling. A small chip shows the travel profile (home ZIP, travelers, airport).
  On deal-desk pages the links keep the chosen start date and preferences, as the old tab row
  did.
- Components: page hero, destination card, option card, search panel, chips, date fields,
  price and evidence labels, amenity icons, expandable details, source and booking links, empty
  state, notices, pagination, confirmation banner.

### Photos
- Source: Wikimedia Commons through the app's existing image service (free, no key, already
  approved, licenses checked, attribution stored). Each page and each destination is tied to a
  named Commons category for that place (for example "Beaches of Cancún"). Photos are labeled
  "Destination photo", never presented as a specific hotel, resort, ship or campsite. The only
  exact-subject photos are the cruise ships the Advisor already verified.
- Pages never wait for a photo: they show photos already in the app's cache. The server fills
  the cache in the background a few seconds after start (at most a few dozen free requests per
  month; turn off with `PAGE_PHOTOS=off`). With no photo, a designed color background is shown.
  A photo that fails to load is swapped for the fallback in the browser.
- No paid images, no keys, no AI images.

## 4. The two requested behavior changes

1. **Shared header everywhere, including the Test Center**, so you can always get back.
2. **Quality & Test Center is admin only.**
   - Before: anyone could open `/test-center` and `/api/test-center/summary` and `/status`;
     evidence and test data needed the admin password.
   - After: the page, the summary API and the status API need admin. Admin means either the
     existing admin password (`ADMIN_PASSWORD`, the browser's sign-in box, the same one the
     Profile uses) or a signed-in Advisor account whose role is admin (`ADMIN_EMAILS` at sign-up),
     which is the same rule the Advisor admin page already uses. Everyone else gets a "for the
     site owner only" page (401 with the sign-in box, or 403 when no admin password is set).
   - Unchanged: GitHub's test upload (`POST /api/test-center/ingest` with
     `TEST_CENTER_INGEST_TOKEN`), the evidence pages (already admin), the automatic acceptance run
     after a deploy, and all stored history.
   - The public homepage card linking to the Test Center is removed. The menu shows the Test
     Center only to a signed-in admin.

## 5. Delivery (one pull request, three reviewable commits; nothing merged without review)

The work could only be pushed to one branch, so instead of three stacked pull requests it is one
pull request with one commit per stage. Each commit keeps the app deployable and every test passing.

1. **Foundation**: tokens, shared stylesheet and script, shared header on every page (Advisor
   pages, deal desk, Test Center), Test Center admin only, homepage link removed, tests.
2. **Pages**: Discover, Camping, Getaways, the six destination pages, Cruise, Profile, plus the
   destination photo system.
3. **My Trips, Test Center look, refinement and UI regression tests**: browser tests at phone,
   tablet and desktop sizes with screenshots, recorded in the Test Center.

Tests: 305 at the start, 311 at the end, all passing. The new test cases are TC-REQ15-001 to 006
(requirement REQ-15) in `test/uiRedesign.test.js` and `test/uiRedesign.browser.test.js`. The
browser tests save screenshots (390, 768 and 1280 px; photo fallback; phone menu; camping details)
that the GitHub run uploads to the Test Center as evidence. If Chromium cannot start, those tests
are recorded as BLOCKED, never as passed.

## 6. Small technical changes the redesign needed (all presentation support)

- `src/views/requestContext.js` and one middleware line in `src/app.js`: lets the shared header
  know the current page and whether an admin is signed in, without changing any route.
- `/ui/site.css` and `/ui/site.js` are served as static files (`src/public/ui/`).
- `src/routes/dashboard.js`: the same query parameters, services, sign-in rule and `POST /profile`;
  only the HTML moved to `src/views/dealDeskViews.js`.
- `src/index.js`: background photo warm-up after start (`PAGE_PHOTOS=off` turns it off).
- Test Center access: see section 4. The ingest endpoint is unchanged.
- Test updates: the Discover profile summary is now checked in the header chip
  ("Home 55449 · 2 travelers") instead of the old "HOME: 55449 / TRAVELERS: 2 ADULTS" line;
  Test Center tests sign in as admin; the homepage test now checks there is no public Test Center
  link.
- Not touched: scoring, seasonal calculations, campground qualification, prices, providers, saved
  trips, profile data, authentication, rate and spending limits, test execution, URLs.
- Overlap with open PR #7 (TIA-005 fix): this work avoided the lines PR #7 edits in
  `src/views/intelligenceViews.js` and `src/testCenter/acceptance.js`; the Test Center run button
  is restyled from `render.js` instead.

## Layout update (approved 2026-12-02)

Requested after the first live review:

- **Menu:** two-row header. The main menu is horizontal on tablets and computers (it wraps if it must) and folds behind the Menu button only on phones (720px and narrower). The old "collapse to the menu on laptops" behavior is gone.
- **Name and research base, top right:** the Advisor account name (or "Site owner" / "Guest"), with "Base: N travelers · from AIRPORT". Selecting it opens a small panel; the site owner can change travelers, airport and home ZIP there. It posts to the existing `POST /profile`, so the same admin rule applies. Others get a link to the Profile page.
- **Everything starts closed:** every main section, table, card group and form is a collapsible section (`shell.section`) with a one-line summary and a count, plus Open all / Close all. Discover opens its results after you search, sort or page; Getaways opens results after a search; the camping filter opens the groups that have matches; Test Center sections open when a filter or search is used. Links to a section (for example `#ideas`) open it.
- Tests: TC-REQ15-007 (new), updated TC-REQ15-005/006 and TC-TQC-003/004/012/015 to open the section first.
