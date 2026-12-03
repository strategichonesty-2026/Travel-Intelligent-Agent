const { IMPLEMENTATION_STATUS: IMPL, REQUIREMENT_GROUP } = require('../statuses');

/**
 * Acceptance requirements (spec section 19C). IDs are STABLE: tests reference them by name tag
 * ("[REQ-06] ..."), so never renumber or reuse an ID. Add new requirements with new IDs.
 *
 * implementationStatus is what the build reports about the code. It never affects the test
 * status shown on the dashboard, which is derived only from stored test results.
 */

const ADVISOR_NOTE = 'Being built on the advisor branch (Phases 1 to 6). This field is not a test result.';

const REQUIREMENTS = [
  {
    id: 'REQ-01',
    number: 1,
    title: 'Customer can enter one natural-language travel request',
    description: 'A customer describes the vacation they want in ordinary English, in one search box, and the application extracts a structured trip profile without a long questionnaire.',
    acceptanceCriteria: [
      'One free-text search box on the main page accepts the request; no multi-step form is required.',
      'Origin, traveler counts, dates, budget (amount, currency, total vs per person), accommodation, vacation types, food and activity preferences are extracted.',
      'A clarification question is asked only when an essential detail is missing.',
      'The January 2027 MSP benchmark is understood: origin MSP, 2 adults, $2,000 total for two, January 2027, cruises and Cancun all-inclusive resorts.',
    ],
    priority: 'critical',
    module: 'Advisor: request understanding (Phase 1)',
    components: ['Advisor search page', 'Trip profile extraction'],
    phase: 'Phase 1',
  },
  {
    id: 'REQ-02',
    number: 2,
    title: 'Application researches multiple vacation options',
    description: 'The research planner picks the relevant categories (cruises, all-inclusive resorts, flight + hotel, other destinations) and returns several researched options rather than one category only.',
    acceptanceCriteria: [
      'A warm-vacation request is not answered with cruise-only results unless cruises were the only request.',
      'The benchmark returns at least three distinct options across at least two categories.',
      'Missing or failing providers degrade to UNVERIFIED or external-link results, never to invented availability.',
    ],
    priority: 'critical',
    module: 'Advisor: research planner and provider adapters (Phase 3)',
    components: ['Research planner', 'Flight, hotel, cruise and package adapters'],
    phase: 'Phase 3',
  },
  {
    id: 'REQ-03',
    number: 3,
    title: 'Customer can see relevant travel photographs',
    description: 'Each recommended option shows real, correctly associated photographs (ship, cabin, resort, room, beach) with source and attribution stored for every image.',
    acceptanceCriteria: [
      'Every image record stores URL, provider, source page, attribution, licence, associated entity, category, alt text, retrieval time and validity.',
      'A photo of one property is never shown as another property; AI-generated images are never used as evidence.',
      'Illustrative images are labelled; a missing or broken image never breaks the dashboard.',
      'Aim for 3 to 6 relevant photographs per recommended option where available.',
    ],
    priority: 'high',
    module: 'Advisor: image service and recommendation cards (Phase 2)',
    components: ['Image service', 'Recommendation cards'],
    phase: 'Phase 2',
  },
  {
    id: 'REQ-04',
    number: 4,
    title: 'Customer can compare cruises, resorts and hotels',
    description: 'A Compare Trips view puts cruises, resorts and hotel options side by side with total cost, nights, highlights, limitations and price status.',
    acceptanceCriteria: [
      'Compare Trips shows at least one cruise and one resort option for the benchmark when both were found.',
      'Each column shows total for the party, nights, highlights, limitations and price verification status.',
      'Switching dashboard tabs keeps the customer search context.',
    ],
    priority: 'high',
    module: 'Advisor: results dashboard (Phase 1)',
    components: ['Results dashboard tabs', 'Compare Trips'],
    phase: 'Phase 1',
  },
  {
    id: 'REQ-05',
    number: 5,
    title: 'Customer can compare ocean-view and balcony accommodation',
    description: 'For cruises and resorts, ocean-view and balcony categories are priced and compared, including the difference in total cost.',
    acceptanceCriteria: [
      'Each cruise option shows ocean-view and balcony totals for the party and the difference between them.',
      'A category that could not be found is shown as unavailable or unverified, never invented.',
    ],
    priority: 'high',
    module: 'Advisor: accommodation comparison (Phases 3 and 4)',
    components: ['Cabin and room category comparison'],
    phase: 'Phases 3 and 4',
  },
  {
    id: 'REQ-06',
    number: 6,
    title: 'Application calculates the complete vacation cost',
    description: 'A shared cost engine totals flights, fares, room or cabin, taxes, port fees, gratuities, bags, transfers, resort fees, activities and a spending allowance for the whole party.',
    acceptanceCriteria: [
      'Per-person and total pricing are converted correctly for the party size.',
      'Taxes, port fees and mandatory gratuities are included; items already in a package are not double counted.',
      'Currency is explicit and non-USD amounts are converted or flagged.',
      'A $2,000 total budget never gets a $2,000 base fare recommended without the other costs.',
    ],
    priority: 'critical',
    module: 'Advisor: cost engine (Phase 4)',
    components: ['Cost calculator'],
    phase: 'Phase 4',
  },
  {
    id: 'REQ-07',
    number: 7,
    title: 'Application distinguishes verified prices from estimates',
    description: 'Every price carries VERIFIED LIVE, ADVERTISED, ESTIMATED, UNVERIFIED or UNAVAILABLE plus provider, source URL, retrieval time and refresh requirement.',
    acceptanceCriteria: [
      'Every displayed price has exactly one of the five statuses.',
      'Estimates and test-mode provider data are never shown as VERIFIED LIVE.',
      'Stale prices are flagged and conflicting provider prices are shown as a discrepancy.',
    ],
    priority: 'critical',
    module: 'Advisor: evidence and price verification (Phase 4)',
    components: ['Price evidence model'],
    phase: 'Phase 4',
  },
  {
    id: 'REQ-08',
    number: 8,
    title: 'Application explains its personalized recommendation',
    description: 'Options are ranked on budget fit, weather, accommodation, preferences, food, convenience and price confidence, and the winner is explained with its compromises.',
    acceptanceCriteria: [
      'Ranking is not by price alone.',
      'The recommendation states why it wins and what compromises it involves.',
      'Affiliate commission or provider order never changes the ranking.',
    ],
    priority: 'high',
    module: 'Advisor: ranking and explanation (Phases 1 and 4)',
    components: ['Ranking engine', 'Recommendation explanation'],
    phase: 'Phases 1 and 4',
  },
  {
    id: 'REQ-09',
    number: 9,
    title: 'Customer can view a day-by-day itinerary and interactive map',
    description: 'Each option has a dated day-by-day plan and a map of real locations (airport, hotel or port, beaches, excursions).',
    acceptanceCriteria: [
      'Every night of the trip has a dated itinerary day with location and accommodation.',
      'The map uses real coordinates; travel times and routes are never invented.',
    ],
    priority: 'medium',
    module: 'Advisor: itinerary and maps (Phase 5)',
    components: ['Itinerary builder', 'Map view'],
    phase: 'Phase 5',
  },
  {
    id: 'REQ-10',
    number: 10,
    title: 'Customer can ask follow-up questions and update the plan',
    description: 'A conversational assistant inside the report changes dates, budget or preferences and updates the affected sections without restarting all research.',
    acceptanceCriteria: [
      'Changing the budget or dates conversationally updates the trip profile.',
      'Costs are recalculated correctly after a change and the changes are listed.',
      'Earlier decisions are kept unless the customer changes them.',
    ],
    priority: 'medium',
    module: 'Advisor: conversational updates (Phase 5)',
    components: ['Advisor chat', 'Plan diff'],
    phase: 'Phase 5',
  },
  {
    id: 'REQ-11',
    number: 11,
    title: 'Customer can save and share the completed trip report',
    description: 'A completed report can be saved, reopened unchanged and shared through a read-only link that contains no private data.',
    acceptanceCriteria: [
      'A saved report reloads with the same options, prices and statuses.',
      'A share link is read-only and exposes no personal data or credentials.',
    ],
    priority: 'medium',
    module: 'Advisor: saved trips and sharing (Phase 6)',
    components: ['Saved trips', 'Share links'],
    phase: 'Phase 6',
  },
  {
    id: 'REQ-12',
    number: 12,
    title: 'Application works securely, reliably and responsively',
    description: 'Protected APIs reject anonymous and cross-site requests, dependencies have no high or critical advisories, provider calls are capped and cached, schema changes are non-destructive, the existing regression suite passes, and pages work on mobile and desktop.',
    acceptanceCriteria: [
      'No high or critical advisories in production dependencies.',
      'Authenticated APIs reject anonymous and cross-site requests.',
      'Provider call caps and caching prevent excessive API cost and survive provider failure.',
      'Storage migrations are non-destructive and safe to re-run.',
      'The existing regression suite passes.',
      'Customer pages render at 390 px and 1280 px wide without horizontal scrolling.',
    ],
    priority: 'critical',
    module: 'Platform: security, reliability and responsive UI',
    components: ['src/app.js (helmet)', 'src/services/callBudget.js', 'src/services/liveDataCache.js', 'src/testCenter/migrations.js'],
    phase: 'All phases',
    implementationStatus: IMPL.PARTIAL,
    implementationNote: 'Provider call caps, caching and helmet exist today. Profile-edit authentication is in the Phase 1A pull request. Responsive checks for the advisor pages arrive with the advisor build.',
  },
  {
    id: 'REQ-13',
    number: 14,
    title: 'Unified Advisor homepage and shared intelligence',
    description: 'The Advisor is the homepage. One shared engine reads any request, routes it to one category, a compared Advisor report, a discovery, or one clarification question, carries every detail to the category page, and saves every search in the same trip report.',
    acceptanceCriteria: [
      'The homepage has a request box, Plan My Trip, examples, all nine categories and My trips. (Since 2026-12 the Quality & Test Center link appears only for the signed-in site owner, in the main menu.)',
      'Existing addresses such as /?tab=camping and /?tab=mexico keep working.',
      'A single-category request lands on that category with the request and every extracted detail shown, and a way back.',
      'Multi-category and discovery requests stay in the Advisor with the same travelers, dates and budget for every option.',
      'Category searches can be saved in the same trip report, which shows only sections with content.',
    ],
    priority: 'critical',
    module: 'Unified Advisor (src/intelligence, src/routes/home.js)',
    components: ['src/intelligence/', 'src/routes/home.js', 'src/views/intelligenceViews.js'],
    phase: 'Unified homepage, Phases B and C',
    implementationStatus: IMPL.IMPLEMENTED,
    implementationNote: 'Built on branch claude/project-thread-e4muol. This field is not a test result.',
  },
  {
    id: 'REQ-14',
    number: 15,
    title: 'Mandatory acceptance suite TIA-001 to TIA-012',
    description: 'The 12 traveler scenarios are run against the real application (homepage form and engine API). Each has its own input, expected behavior, actual behavior, checks and evidence, shown on this page.',
    acceptanceCriteria: [
      'All 12 scenarios have executed, each with a visible, expandable record.',
      'Each record shows the test data, expected result, actual result, every check and the evidence.',
      'Mocked and live provider data are labelled; a failed provider makes the test BLOCKED, never PASS.',
      'Every scenario shows PASS before the integration is accepted.',
    ],
    priority: 'critical',
    module: 'Acceptance suite (src/acceptance)',
    components: ['src/acceptance/cases.js', 'src/acceptance/runner.js', 'test/acceptance/tia.test.js'],
    phase: 'Unified homepage, Phase D',
    implementationStatus: IMPL.IMPLEMENTED,
    implementationNote: 'Cases and runner built on branch claude/project-thread-e4muol. This field is not a test result.',
  },
  {
    id: 'REQ-15',
    number: 16,
    title: 'Every page uses the redesigned look, and the Test Center is for the site owner only',
    description: 'All pages (Advisor, Discover, Camping, Getaways, the six destination pages, Cruise, Profile, My Trips and the Quality & Test Center) share one header, one navigation and one design system based on the Advisor homepage, with honest, attributed photos. Only the look changes: every existing control, address, form field, link and result keeps working. The Quality & Test Center is visible only to the signed-in site owner (requested 2026-12-02).',
    acceptanceCriteria: [
      'Every page shows the same main header with Home, Discover, Camping, Getaways, the six destinations, Cruise, My Trips and Profile; the current page is highlighted; the Test Center page has the header too, so you can always go back.',
      'The Quality & Test Center page and its summary and status APIs need the admin password or an Advisor admin account; visitors are refused; the GitHub upload with its token still works; the menu link shows only for the admin.',
      'Existing addresses, query parameters, form field names, sorting, pagination, filters, booking and source links, price and evidence labels keep working on the redesigned pages.',
      'Pages work at phone, tablet and desktop widths without sideways scrolling, and the phone menu does not scroll sideways.',
      'Photos are real, attributed and labeled; a destination photo is never shown as a specific hotel, resort, ship or campground; a missing photo shows a designed fallback.',
      'Expand and collapse, the phone menu, the destinations menu and the in-page filters work with a mouse, touch and keyboard.',
      'Layout update (approved 2026-12-02): the main menu is horizontal on tablets and computers and folds behind a Menu button only on phones; the top right shows a name and the research base (travelers and airport), which the site owner can change from there; every main section, table, card group and form starts closed with a one-line summary.',
    ],
    priority: 'high',
    module: 'UI redesign (2026-12)',
    components: ['src/public/ui/site.css', 'src/public/ui/site.js', 'src/views/shell.js', 'src/views/pagePhotos.js', 'src/routes/dashboard.js', 'src/testCenter/access.js'],
    phase: 'UI redesign',
    implementationStatus: IMPL.IMPLEMENTED,
    implementationNote: 'Built on branch claude/project-thread-w1muac in stacked pull requests. This field is not a test result.',
  },
  // 2026-12 pre-launch QA (PRE_LAUNCH_TEST_AUDIT.md). Scenarios: catalog/scenarios.js.
  // REQ-40 to REQ-49 are reserved for pre-launch and beta-readiness work, so they never collide
  // with the vacation-platform phases (REQ-16 onward).
  ...[
    ['REQ-40', 'Incomplete requests are understood without guessing', 'A customer who leaves out where, when, who or how much gets the right question; nothing missing is invented, and anything assumed is said in words.',
      ['30 incomplete-request scenarios (TC-INC-001 to 030) pass with code assertions.', 'No budget, traveler count, departure city, destination or trip type is invented.', 'Every assumption the advisor makes is shown to the customer.'], 'critical'],
    ['REQ-41', 'Ambiguous and contradictory requests are named, not silently chosen', 'When a request contradicts itself (adults-only with kids, cheap luxury, two budgets, more nights than days), the advisor names the problem in plain words instead of quietly picking one side.',
      ['20 ambiguous or contradictory scenarios (TC-AMB-001 to 020) pass with code assertions.', 'Every finding is shown as a "Please check:" line.'], 'high'],
    ['REQ-42', 'Impossible and boundary inputs are handled safely', 'Zero, negative, too-large, past and malformed inputs never crash the app or produce a fake plan; limits (20 travelers, 30 nights, $1,000,000) are accepted exactly at the edge.',
      ['20 negative and boundary scenarios (TC-NEG-001 to 020) pass.', 'Bad API input answers 400 or 413, never 500.', 'Script in a request is shown as text, never run.'], 'critical'],
    ['REQ-43', 'Provider failures never produce invented or mislabeled results', 'When photo, weather or flight providers fail, time out, or send junk, the plan still completes, the failure is labeled and logged, and nothing is shown as a live price that is not one.',
      ['20 provider-failure scenarios (TC-PRV-001 to 020) pass with MOCKED providers.', 'Only providers actually contacted are listed as contacted.', 'Stale, missing and foreign-currency prices are never shown as verified USD totals.'], 'critical'],
    ['REQ-44', 'The app recovers from crashes and bad data', 'A corrupted, empty, old or deleted data file, an interrupted write, many requests at once, a restart or a request flood never lose saved trips or take the app down.',
      ['15 crash and resilience scenarios (TC-CRS-001 to 015) pass on temporary storage only.', 'Unreadable data files are kept aside, never deleted.'], 'critical'],
    ['REQ-45', 'Each customer\'s data stays private and secure', 'One visitor or customer can never see another\'s trips, shared links never carry the customer\'s own words, admin pages refuse non-admins, and secrets never appear in pages.',
      ['15 security scenarios (TC-SEC-001 to 015) pass.', 'Cross-customer access returns 404 in every tested way.', 'Shared links hide the original request.'], 'critical'],
    ['REQ-46', 'The trip request form is easy to use on any device', 'The main request box is labeled, works with the keyboard alone, keeps what was typed, shows questions and errors in plain English and fits a phone screen.',
      ['10 usability scenarios (TC-USE-001 to 010) pass, browser checks in a real Chromium.'], 'high'],
  ].map(([id, title, description, acceptanceCriteria, priority], i) => ({
    id, number: 40 + i, title, description, acceptanceCriteria, priority,
    module: 'Pre-launch quality assurance (2026-12)',
    components: ['test/prelaunch/', 'src/testCenter/catalog/scenarios.js'],
    phase: 'Pre-launch QA',
    implementationStatus: IMPL.IMPLEMENTED,
    implementationNote: 'Scenarios added on branch claude/project-thread-u55xcz. This field is not a test result.',
  })),
  {
    id: 'TQC-01',
    number: 17,
    group: REQUIREMENT_GROUP.TEST_CENTER,
    title: 'Product Quality & Test Center works as specified',
    description: 'The Test Center itself (spec section 19J): requirements listed collapsed, expandable details, real results and history, filters, responsive layout, restricted evidence, derived counts and automatic updates.',
    acceptanceCriteria: [
      'All 15 Test Center acceptance checks in section 19J pass, plus TC-TQC-016 (WARNING status and per-result details).',
    ],
    priority: 'high',
    module: 'Product Quality & Test Center',
    components: ['src/testCenter/', 'scripts/run-test-report.js', 'scripts/ingest-test-report.js'],
    phase: 'Test Center',
    implementationStatus: IMPL.IMPLEMENTED,
    implementationNote: 'Built in the Test Center pull request.',
  },
];

for (const r of REQUIREMENTS) {
  if (!r.group) r.group = REQUIREMENT_GROUP.DEFINITION_OF_DONE;
  if (!r.implementationStatus) {
    r.implementationStatus = IMPL.IN_DEVELOPMENT;
    r.implementationNote = ADVISOR_NOTE;
  }
}

module.exports = { REQUIREMENTS };
