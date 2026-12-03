/**
 * Acceptance test cases. Each entry is a DEFINITION (what must be proven and what result is
 * expected), not a result. Results only come from real test runs ingested through the reporter
 * or the ingest API.
 *
 * How a real test is linked to a test case:
 *   1. Put the case ID in the test name: test('[REQ-06][TC-REQ06-001] per-person vs total', ...)
 *   2. Or a `match` rule here: { file: 'test/callBudget.test.js' } claims every test in that file,
 *      and { untagged: true } claims every test that no other rule or tag claimed (the existing
 *      regression suite). A case matched by several tests passes only when all of them pass.
 *
 * `automated: false` means the case has no test in the repository yet; it shows NOT RUN until a
 * real result arrives. Never flip a case to automated without adding the test.
 */

const MSP = 'FX-MSP-JAN-2027';

const c = (id, requirementIds, name, category, purpose, expected, extra = {}) => ({
  id,
  requirementIds,
  name,
  category,
  purpose,
  expected,
  required: true,
  automation: 'automated',
  automated: false,
  fixtureId: null,
  input: null,
  match: null,
  ...extra,
});

const TEST_CASES = [
  // REQ-01 natural-language request
  c('TC-REQ01-001', ['REQ-01'], 'Benchmark request is parsed into a structured trip profile', 'unit',
    'Proves the advisor extracts every key detail from one sentence.',
    'origin MSP; adults 2, children 0; budget 2000 USD scope total_for_all_travelers; month January 2027; vacation types include cruise and all_inclusive_resort; accommodation ocean_view and balcony; food includes spicy; activities include beach and relaxation.',
    { fixtureId: MSP, input: 'Fixture customer request text' }),
  c('TC-REQ01-002', ['REQ-01'], 'No clarification question when essential details are present', 'unit',
    'Proves the advisor does not interrogate the customer unnecessarily.',
    'Clarification list is empty for the benchmark request.', { fixtureId: MSP }),
  c('TC-REQ01-003', ['REQ-01'], 'One clarification question when the departure city is missing', 'unit',
    'Proves the advisor asks only for essential missing details.',
    'Exactly one clarification question, about origin, for the benchmark request with "from Minneapolis" removed.',
    { fixtureId: MSP }),
  c('TC-REQ01-004', ['REQ-01'], 'Request can be submitted from the main page without a long form', 'e2e',
    'Proves the customer journey starts with one search box.',
    'Typing the benchmark request and submitting opens the results dashboard; no other required field.',
    { fixtureId: MSP }),

  // REQ-02 multiple options
  c('TC-REQ02-001', ['REQ-02'], 'Research planner selects several vacation categories', 'unit',
    'Proves a warm-vacation request is not answered with one category only.',
    'Planned categories include cruise and all_inclusive_resort (and flight + hotel where relevant).',
    { fixtureId: MSP }),
  c('TC-REQ02-002', ['REQ-02'], 'Benchmark returns at least three options across two categories', 'integration',
    'Proves the research step produces real alternatives (providers mocked only with labelled fixtures).',
    '3 or more distinct options; 2 or more categories; every option has a price status and source.',
    { fixtureId: MSP }),
  c('TC-REQ02-003', ['REQ-02', 'REQ-12'], 'Missing or failing provider results degrade gracefully', 'integration',
    'Proves a provider outage never invents availability or crashes the dashboard.',
    'Provider timeout or empty response yields UNVERIFIED or external-link results and a visible notice; HTTP 200 page.'),

  // REQ-03 photographs
  c('TC-REQ03-001', ['REQ-03'], 'Every image record carries source and attribution metadata', 'image',
    'Proves image provenance is stored.',
    'URL, provider, source page, attribution, licence, entity, category, alt text, retrieval time and validity present on every image.'),
  c('TC-REQ03-002', ['REQ-03'], 'Images are associated with the correct property', 'image',
    'Proves one resort or ship is never shown with another one\'s photo.',
    'Each image entity ID equals the option entity ID; mismatched images are rejected.'),
  c('TC-REQ03-003', ['REQ-03'], 'Missing or broken images fall back without breaking the card', 'image',
    'Proves resilience to image failures.',
    'Broken image URL renders a labelled fallback; card still shows price and booking link.'),
  c('TC-REQ03-004', ['REQ-03'], 'Benchmark recommendation cards show 3 to 6 relevant photos where available', 'e2e',
    'Proves the image-first experience on the real benchmark.',
    'Each recommended option card shows between 3 and 6 photos, each with attribution, or a labelled reason why fewer exist.',
    { fixtureId: MSP }),

  // REQ-04 compare
  c('TC-REQ04-001', ['REQ-04'], 'Compare Trips shows cruise and resort options side by side', 'e2e',
    'Proves customers can compare categories visually.',
    'Compare view lists at least one cruise and one resort with total, nights, highlights, limitations and price status.',
    { fixtureId: MSP }),
  c('TC-REQ04-002', ['REQ-04'], 'Switching tabs preserves the search context', 'e2e',
    'Proves tab navigation does not lose the request.',
    'After visiting every tab, the original request and selected option are unchanged.'),

  // REQ-05 ocean view vs balcony
  c('TC-REQ05-001', ['REQ-05'], 'Ocean-view and balcony totals and difference are shown for cruises', 'unit',
    'Proves the cabin comparison the customer asked for.',
    'For each cruise option: ocean-view total, balcony total and difference for 2 travelers, each with a price status.',
    { fixtureId: MSP }),
  c('TC-REQ05-002', ['REQ-05', 'REQ-07'], 'Missing accommodation categories are marked, not invented', 'unit',
    'Proves no invented availability.',
    'A category absent from provider data is shown UNAVAILABLE or UNVERIFIED with no price.'),

  // REQ-06 cost
  c('TC-REQ06-001', ['REQ-06'], 'Per-person versus total pricing', 'unit',
    'Proves party-size conversion.',
    'A per-person fare of X for 2 travelers totals 2X; a total price is not multiplied again.'),
  c('TC-REQ06-002', ['REQ-06'], 'Taxes, port fees and mandatory gratuities are included', 'unit',
    'Proves mandatory charges are part of the total.',
    'Total equals fare + taxes + port fees + gratuities for all travelers; each line itemized.'),
  c('TC-REQ06-003', ['REQ-06'], 'Items included in a package are not double counted', 'unit',
    'Proves no duplicate charges.',
    'Meals included in an all-inclusive price add 0 to the meals line.'),
  c('TC-REQ06-004', ['REQ-06'], 'Currency handling', 'unit',
    'Proves amounts in other currencies are converted or flagged.',
    'Non-USD amounts carry currency and are converted with a dated rate or flagged as not comparable.'),
  c('TC-REQ06-005', ['REQ-06'], 'Budget check uses the complete cost, not the base fare', 'unit',
    'Proves a $2,000 base fare is never shown as within a $2,000 total budget.',
    'Base fare 2000 plus mandatory extras is reported over budget with the remaining amount negative.',
    { fixtureId: MSP }),

  // REQ-07 verification
  c('TC-REQ07-001', ['REQ-07'], 'Every price carries exactly one verification status', 'unit',
    'Proves the five-status model.',
    'Each price has one of VERIFIED LIVE, ADVERTISED, ESTIMATED, UNVERIFIED, UNAVAILABLE plus provider, source and retrieval time.'),
  c('TC-REQ07-002', ['REQ-07'], 'Estimates and test-mode data are never shown as VERIFIED LIVE', 'unit',
    'Proves the app does not overstate certainty.',
    'Estimated prices and Duffel test-mode offers are never labelled VERIFIED LIVE.'),
  c('TC-REQ07-003', ['REQ-07'], 'Stale prices are flagged', 'unit',
    'Proves prices past their refresh window are not presented as current.',
    'A price older than its refresh requirement is shown as stale and is not VERIFIED LIVE.'),
  c('TC-REQ07-004', ['REQ-07'], 'Conflicting provider prices are shown as a discrepancy', 'unit',
    'Proves disagreements are surfaced.',
    'Two providers with different prices for the same product produce a visible discrepancy with both amounts.'),

  // REQ-08 recommendation
  c('TC-REQ08-001', ['REQ-08'], 'Ranking is not by price alone', 'unit',
    'Proves the multi-factor ranking.',
    'A cheaper option that misses preferences ranks below a slightly dearer option that fits them.'),
  c('TC-REQ08-002', ['REQ-08'], 'Recommendation explains why it wins and its compromises', 'unit',
    'Proves explainability.',
    'Explanation text names budget fit, at least one matched preference and at least one compromise.',
    { fixtureId: MSP }),
  c('TC-REQ08-003', ['REQ-08'], 'Affiliate commission does not change the ranking', 'unit',
    'Proves recommendation independence.',
    'Changing affiliate commission values leaves the ranking identical.'),

  // REQ-09 itinerary & map
  c('TC-REQ09-001', ['REQ-09'], 'Day-by-day itinerary covers every night', 'unit',
    'Proves a complete itinerary.',
    'One dated day per night with location and accommodation; first day includes the outbound flight.',
    { fixtureId: MSP }),
  c('TC-REQ09-002', ['REQ-09'], 'Map uses real coordinates and no invented travel times', 'unit',
    'Proves map honesty.',
    'Every map point has coordinates from a source; travel times come from a routing provider or are omitted.'),

  // REQ-10 follow-up
  c('TC-REQ10-001', ['REQ-10', 'REQ-06'], 'Budget change to $2,300 recalculates without restarting research', 'integration',
    'Proves conversational updates and cost recalculation.',
    'Profile budget becomes 2300; remaining budget per option rises by 300; no new provider searches; change list shows the budget change.',
    { fixtureId: MSP }),
  c('TC-REQ10-002', ['REQ-10'], 'Travelling one week later shifts dates and lists what changed', 'integration',
    'Proves date changes update the plan.',
    'Dates move by 7 days; affected prices are re-checked or marked stale; change list shows the date change.',
    { fixtureId: MSP }),

  // REQ-11 save & share
  c('TC-REQ11-001', ['REQ-11'], 'Saved trip report reloads unchanged', 'integration',
    'Proves persistence.',
    'Saving then reopening returns the same options, totals and price statuses.'),
  c('TC-REQ11-002', ['REQ-11', 'REQ-12'], 'Share link is read-only and has no private data', 'security',
    'Proves safe sharing.',
    'Share link cannot modify the trip and contains no email, credentials or provider keys.'),

  // REQ-12 security, reliability, responsive
  c('TC-REQ12-001', ['REQ-12'], 'No high or critical advisories in production dependencies', 'security',
    'Proves dependency hygiene with npm audit.',
    'npm audit --omit=dev reports 0 high and 0 critical advisories. BLOCKED if the registry cannot be reached.',
    { automated: true, match: { file: 'test/testCenter/securityAudit.test.js' } }),
  c('TC-REQ12-002', ['REQ-12'], 'Authenticated APIs reject anonymous and cross-site requests', 'security',
    'Proves protected routes stay protected.',
    'Profile changes without the admin password get 401 or 403; cross-site requests get 403.'),
  c('TC-REQ12-003', ['REQ-12'], 'Provider call caps and cache prevent excessive API cost', 'integration',
    'Proves search limits and provider-failure handling (existing tests).',
    'All tests in callBudget.test.js and liveDataCache.test.js pass.',
    { automated: true, match: { files: ['test/callBudget.test.js', 'test/liveDataCache.test.js'] } }),
  c('TC-REQ12-004', ['REQ-12'], 'Customer pages work at 390 px and 1280 px wide', 'responsive',
    'Proves mobile and desktop layouts for the advisor pages.',
    'No horizontal scrolling at either width; primary actions visible.'),
  c('TC-REQ12-005', ['REQ-12'], 'Storage migrations are non-destructive and safe to re-run', 'database',
    'Proves database migrations keep existing records.',
    'Re-running migrations keeps every existing run and result; applied migrations are recorded once.',
    { automated: true }),
  c('TC-REQ12-006', ['REQ-12'], 'Existing application regression suite passes', 'regression',
    'Proves new work did not break existing features. Covers every test not claimed by another case.',
    'Every untagged existing test passes.',
    { automated: true, match: { untagged: true } }),

  // REQ-13 unified homepage and shared intelligence
  c('TC-REQ13-001', ['REQ-13'], 'Homepage, routing, carried context and shared trip reports', 'integration',
    'Proves the unified homepage and engine work through the real app (providers replaced by labelled test fixtures).',
    'Every test in test/intelligence.test.js passes.',
    { automated: true, match: { files: ['test/intelligence.test.js'] } }),

  // REQ-14 mandatory acceptance suite (definitions with input, checks and expected output live in src/acceptance/cases.js)
  ...require('../../acceptance/cases').CASES.map((tc) => c(tc.id, ['REQ-14'], tc.name, 'e2e',
    `Acceptance scenario: expected routing ${tc.expectedRouting.text}.`,
    tc.expectedOutput.join(' '),
    { automated: true, input: tc.request })),

  // REQ-15 UI redesign and admin-only Test Center (2026-12). Tests live in test/uiRedesign.test.js
  // (HTTP checks) and test/uiRedesign.browser.test.js (real browser, screenshots as evidence).
  c('TC-REQ15-001', ['REQ-15'], 'One shared header and navigation on every page', 'integration',
    'Proves every page, including the Test Center, has the same main header, so the traveler can always go back.',
    'Each page returns the shared header with all main links; the current page is marked; deal-desk links keep the chosen date and preferences.',
    { automated: true }),
  c('TC-REQ15-002', ['REQ-15'], 'Quality & Test Center is for the site owner only', 'security',
    'Proves visitors cannot open the Test Center while the owner and the GitHub upload still can.',
    'Visitors get 401 (403 with no admin password); the admin password and an Advisor admin account open it; a customer account is refused; the ingest token still uploads; the menu link shows only for the admin; the homepage has no public link.',
    { automated: true }),
  c('TC-REQ15-003', ['REQ-15'], 'Redesigned pages keep every control, address and result', 'regression',
    'Proves the redesign changed only the look: same form fields, query parameters, sort and page links, booking and source links, price and evidence labels.',
    'Every original form field name, link URL and label is still present on the redesigned pages, and the profile form still posts to /profile.',
    { automated: true }),
  c('TC-REQ15-004', ['REQ-15'], 'Pages fit phone, tablet and desktop screens', 'responsive',
    'Proves every page works at 390 px, 768 px and 1280 px wide.',
    'No page scrolls sideways at any of the three widths; screenshots are kept as evidence.',
    { automated: true }),
  c('TC-REQ15-005', ['REQ-15'], 'Photos are honest, attributed and have a fallback', 'integration',
    'Proves destination photos come from the free Commons service with author and license, are labeled as destination photos, and fall back to a designed panel.',
    'Cached photos show with label and credit; with no photo the page shows the fallback; a broken photo is swapped in the browser.',
    { automated: true }),
  c('TC-REQ15-006', ['REQ-15'], 'Menus, filters and expandable details work by mouse and keyboard', 'e2e',
    'Proves the interactive parts of the redesign work in a real browser.',
    'The phone menu opens and closes, the destinations menu opens, the camping filter narrows the cards, details expand and collapse.',
    { automated: true }),
  c('TC-REQ15-007', ['REQ-15'], 'Horizontal menu on tablet and desktop, name and research base top right, every main section starts closed', 'e2e',
    'Proves the approved layout update: the menu stays horizontal except on phones, the research base can be changed from the header, and pages open with every section closed.',
    'At 768 and 1280 px the menu links are visible with no Menu button; at 390 px only the Menu button shows. The header shows a name and "Base: N travelers · from AIRPORT"; saving the quick form changes the profile. On each page every main section is closed at load and Open all opens them.',
    { automated: true }),

  // REQ-16 vacation platform Phase 1 (2026-12-03). Tests in test/phase1Research.test.js (MOCKED providers).
  c('TC-REQ16-001', ['REQ-16'], 'Provider list shows every source with its state, access, cost and terms date', 'unit',
    'Proves the customer and owner can see which providers exist and which are really used.',
    'Duffel, Travelpayouts, LiteAPI, Viator, catalog, customer quotes, cruise feeds and Booking.com are listed; new providers are OFF without keys, CONNECTED or SANDBOX with keys; no key value appears.',
    { automated: true }),
  c('TC-REQ16-002', ['REQ-16'], 'Recent flight fares are advertised, per traveler and matched to the dates', 'integration',
    'Proves cached fares are never shown as live prices and the right date is used.',
    'Flight line status ADVERTISED (never VERIFIED_LIVE), per person, the fare on the travel date (not a cheaper one months away), an Aviasales link; the token goes in a header.',
    { automated: true }),
  c('TC-REQ16-003', ['REQ-16'], 'Tours are listed with links and price the optional excursions', 'integration',
    'Proves activities come from the provider with links and stay optional.',
    'Three tours with viator.com links; excursions line ADVERTISED at the middle price for two travelers; not in the total.',
    { automated: true }),
  c('TC-REQ16-004', ['REQ-16'], 'Sandbox hotel rates are never prices; a production key gives a verified price', 'integration',
    'Proves test data cannot leak into a total.',
    'Sandbox: provider check SANDBOX_ONLY and the room price keeps its catalog source. Production: VERIFIED_LIVE whole-stay total from the cheapest room. Cruises are never searched as hotels.',
    { automated: true }),
  c('TC-REQ16-005', ['REQ-16'], 'Provider failures and spent limits never break the plan', 'resilience',
    'Proves the plan completes and nothing is invented when providers fail.',
    'All providers return 503: plan still has its options, each check says ERROR with the reason, flights fall back to the labeled estimate; with the weekly limit spent no call is made.',
    { automated: true }),
  c('TC-REQ16-006', ['REQ-16'], 'Cost engine adds optional extras and a low-to-high range', 'unit',
    'Proves the fuller trip cost from the directive.',
    'Cruise: seats, Wi-Fi, drinks; Miami stay: seats, rental car, fuel; resort: no car or Wi-Fi. Choosing the car adds car and fuel per day. Range low equals the total; the top is unknown while an essential has no price.',
    { automated: true }),
  c('TC-REQ16-007', ['REQ-16'], 'Customer quotes are checked, used for the trip and kept private', 'integration',
    'Proves a quote from a travel agent can be entered, changes the cost, can be removed, and is only visible to the owner.',
    'Bad quotes are refused; a saved quote makes the room line ADVERTISED from "Your quote from ..."; removing it restores the earlier price; a stranger gets 404; the share link shows neither the quote list nor the private note.',
    { automated: true }),
  c('TC-REQ16-008', ['REQ-16'], 'The report says which providers were checked for each option', 'integration',
    'Proves provider coverage transparency.',
    "Data sources lists flights, hotels, cruises and activities coverage; the Sources tab shows each option's provider checks; re-pricing stored research makes no provider call.",
    { automated: true }),

  // TQC-01 — section 19J, the Test Center's own acceptance checks
  ...[
    ['All 16 acceptance requirements appear', 'The page lists REQ-01 to REQ-16, each once.', 'api'],
    ['All rows are collapsed on initial page load', 'No requirement row is expanded when the page loads.', 'e2e'],
    ['Clicking a row expands its details', 'After one click the clicked row shows its details underneath it.', 'e2e'],
    ['Clicking again collapses it', 'A second click hides the details again.', 'e2e'],
    ['Each requirement shows its associated test cases', 'Every catalogued test case appears under each of its requirements.', 'api'],
    ['Test input and expected output are visible', 'Expected results and fixture input are shown for test cases.', 'api'],
    ['Actual test output is visible where available', 'The actual value recorded by a test run is shown for the admin.', 'api'],
    ['Execution status and timestamp are accurate', 'Shown status and time equal the stored result of the latest run.', 'api'],
    ['Historical test runs are preserved', 'A second run is added; the first run and its results remain.', 'database'],
    ['Failed tests remain visible after new deployments', 'A failure stays listed in history after a newer run and after restarting the app on the same storage.', 'database'],
    ['Filters work correctly', 'Each status filter and the search box show only matching requirements.', 'api'],
    ['The dashboard works on desktop and mobile', 'No horizontal scrolling at 1280 px and 390 px; rows stay one line.', 'responsive'],
    ['Unauthorized users cannot view restricted evidence', 'Evidence, fixtures, actual output and ingest require the admin password or ingest token.', 'security'],
    ['Counts and completion percentages are derived from actual records', 'Header counts change only when stored results change; empty storage shows all NOT RUN and 0%.', 'api'],
    ['A new test execution updates the dashboard automatically', 'After a new run is ingested, an open page shows it without a manual reload.', 'e2e'],
  ].map(([name, expected, category], i) => {
    const n = String(i + 1).padStart(3, '0');
    return c(`TC-TQC-${n}`, ['TQC-01'], name, category,
      `Section 19J check ${i + 1}.`, expected, { automated: true, input: 'Temporary Test Center storage with sample runs created by the test itself (labelled TEST DATA)' });
  }),
];

module.exports = { TEST_CASES, BENCHMARK_FIXTURE_ID: MSP };
