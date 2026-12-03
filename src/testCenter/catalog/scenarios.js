/**
 * Pre-launch customer-reality and resilience scenarios (2026-12, PRE_LAUNCH_TEST_AUDIT.md).
 *
 * DEFINITIONS ONLY. Each scenario says what a customer does and what must happen. Results come
 * from the real tests in test/prelaunch/*.test.js, which are named with the scenario ID.
 *
 * Request scenarios (INC, AMB, NEG with `spec`) are checked by test/prelaunch/requests.test.js
 * with plain code assertions against the request reader. No AI decides a PASS.
 *
 * spec fields (all optional; a field that is present is asserted exactly):
 *   mode        routing mode: SINGLE | MULTI | DISCOVERY | CLARIFY
 *   categories  routed category ids
 *   asks        clarification fields that must be asked (subset)
 *   notAsks     clarification fields that must NOT be asked
 *   oneQuestion true = exactly one question in total
 *   conflicts   finding codes that must be present (requestChecks.js); [] = none at all
 *   adults, children, budget (amount), scope, nights, origin (airport), month, year,
 *   earliest, latest, destinations (subset), notDestinations, types (subset), weather,
 *   nightlyBudget, departureRegion, assumption (regex source that some assumption must match)
 *
 * knownGap: the checks pass, but a documented limitation remains. The result is recorded as
 * WARNING (never PASS) until the gap is closed and the knownGap line removed.
 */

const TODAY_ISO = '2026-12-02T12:00:00Z';

const s = (id, name, input, expected, spec, extra = {}) => ({ id, name, input, expected, spec, ...extra });

// 30 incomplete requests: nothing missing is invented; the right question is asked.
const INCOMPLETE = [
  s('TC-INC-001', 'Only "somewhere warm"', 'somewhere warm', 'Compares warm trip types; asks when; invents no budget, travelers or departure city.', { mode: 'DISCOVERY', asks: ['dates'], adults: null, budget: null, origin: null, weather: 'warm' }),
  s('TC-INC-002', 'Only a month', 'January', 'Reads January 2027 and says the year was assumed; asks how many travelers; invents no budget.', { mode: 'DISCOVERY', asks: ['travelers'], month: 'January', year: 2027, budget: null, adults: null, assumption: 'No year given' }),
  s('TC-INC-003', 'Only the number of people', '2 people', 'Keeps 2 travelers and asks one question about what kind of trip and when.', { mode: 'CLARIFY', oneQuestion: true, adults: 2 }),
  s('TC-INC-004', 'Only a budget', '$1500', 'Keeps $1,500 as the total budget and asks when; invents no travelers.', { mode: 'DISCOVERY', asks: ['dates'], budget: 1500, scope: 'total_for_all_travelers', adults: null }),
  s('TC-INC-005', 'Just "help"', 'help', 'Asks one friendly question instead of guessing a trip.', { mode: 'CLARIFY', oneQuestion: true, conflicts: [] }),
  s('TC-INC-006', 'Vague wish', 'I want a vacation', 'Asks one question; no destination or trip type is invented.', { mode: 'CLARIFY', oneQuestion: true, destinations: [], types: [] }),
  s('TC-INC-007', 'One word: beach', 'beach', 'Treated as a warm trip; asks when.', { mode: 'DISCOVERY', asks: ['dates'], weather: 'warm' }),
  s('TC-INC-008', 'One word: cruise', 'cruise', 'Goes to cruises; asks when; invents no travelers.', { mode: 'SINGLE', categories: ['cruise'], asks: ['dates'], adults: null }),
  s('TC-INC-009', 'Only a departure city', 'from Minneapolis', 'Keeps MSP as the departure airport and asks one question about the trip.', { mode: 'CLARIFY', oneQuestion: true, origin: 'MSP', destinations: [] }),
  s('TC-INC-010', '"Next month"', 'next month', 'Reads the month after today (January 2027) and says so.', { month: 'January', year: 2027, assumption: 'Next month' }),
  s('TC-INC-011', 'Only a length', 'a week', 'Keeps 7 nights and asks one question about the trip.', { mode: 'CLARIFY', oneQuestion: true, nights: 7 }),
  s('TC-INC-012', '"Something cheap"', 'something cheap', 'Asks one question; never invents a dollar amount.', { mode: 'CLARIFY', budget: null }, { knownGap: '"Cheap" is not yet kept as a price preference for ranking; only a dollar amount is.' }),
  s('TC-INC-013', 'Only a country', 'Mexico', 'Goes to Mexico; asks when.', { mode: 'SINGLE', categories: ['mexico'], asks: ['dates'], destinations: ['mexico'] }),
  s('TC-INC-014', 'Only a mood', 'we want to relax', 'Compares trip types for relaxing; asks when.', { mode: 'DISCOVERY', asks: ['dates'] }),
  s('TC-INC-015', '"For 2" with a month and budget', 'warm trip for 2 in January under $1500 from MSP', 'Reads 2 travelers, January 2027, $1,500, from MSP; does not ask how many people.', { mode: 'DISCOVERY', adults: 2, month: 'January', budget: 1500, origin: 'MSP', notAsks: ['travelers'], assumption: 'For 2' }),
  s('TC-INC-016', '"Two of us" in March', 'two of us, March, beach', 'Reads 2 adults and March 2027.', { adults: 2, month: 'March', year: 2027, weather: 'warm' }),
  s('TC-INC-017', 'Family of four', 'family of 4 to Florida', 'Reads 2 adults and 2 children and says that was an assumption.', { adults: 2, children: 2, destinations: ['florida'], assumption: 'Family of 4' }),
  s('TC-INC-018', 'Cruise length only', 'cruise for 4 nights', 'Keeps 4 nights; asks when.', { mode: 'SINGLE', nights: 4, asks: ['dates'] }),
  s('TC-INC-019', 'Resort and month, no party size', 'Cancun all-inclusive in February', 'Reads February 2027 and Cancun; asks how many travelers; no budget invented.', { month: 'February', destinations: ['cancun'], asks: ['travelers'], budget: null }),
  s('TC-INC-020', 'Budget for two, no dates', 'under $2000 for two', 'Reads $2,000 and 2 travelers; asks when.', { adults: 2, budget: 2000, asks: ['dates'] }),
  s('TC-INC-021', 'Weeks of a month', 'weeks 2 or 3 of January', 'Searches January 8 to 28, 2027; asks how many travelers.', { earliest: '2027-01-08', latest: '2027-01-28', asks: ['travelers'] }),
  s('TC-INC-022', 'Long weekend', 'long weekend somewhere warm', 'Reads 3 nights, warm weather.', { nights: 3, weather: 'warm' }),
  s('TC-INC-023', 'Departure city is not the destination', 'from Chicago to somewhere warm', 'Chicago (ORD) is where the trip starts, not a destination.', { origin: 'ORD', weather: 'warm', notDestinations: ['florida'] }),
  s('TC-INC-024', 'Solo traveler', 'solo trip to Hawaii', 'Reads 1 adult and Hawaii.', { adults: 1, destinations: ['hawaii'] }),
  s('TC-INC-025', 'Honeymoon', 'honeymoon in Jamaica', 'Reads 2 adults and Jamaica.', { adults: 2, destinations: ['jamaica'] }),
  s('TC-INC-026', 'Nightly limit, not a trip total', '$200 per night hotel in Florida', 'Reads $200 as a per-night limit; the trip budget stays empty.', { nightlyBudget: 200, budget: null, destinations: ['florida'] }),
  s('TC-INC-027', 'Road trip region', 'Colorado road trip', 'Goes to the Colorado page.', { mode: 'SINGLE', categories: ['colorado'] }),
  s('TC-INC-028', 'Camping, nothing else', 'camping', 'Goes to the camping page; invents no dates.', { mode: 'SINGLE', categories: ['camping'], earliest: null }),
  s('TC-INC-029', '"With kids" but no number', 'beach trip with kids', 'Does not invent how many children or adults.', { adults: null, children: 0, weather: 'warm' }, { knownGap: 'The advisor does not yet ask how many children when "kids" is mentioned without a number.' }),
  s('TC-INC-030', 'Party and city but no trip', '2 adults and 2 kids from MSP', 'Keeps 2 adults, 2 children and MSP, then asks one question about the trip.', { mode: 'CLARIFY', oneQuestion: true, adults: 2, children: 2, origin: 'MSP' }),
];

// 20 ambiguous or contradictory requests: the conflict is named, nothing is silently chosen.
const AMBIGUOUS = [
  s('TC-AMB-001', 'Budget far too low for the party and length', '$500 for 6 people for 2 weeks in Hawaii', 'Reads 6 travelers and 14 nights and warns the budget is very low.', { adults: 6, nights: 14, budget: 500, conflicts: ['BUDGET_TOO_LOW'] }),
  s('TC-AMB-002', 'Cheap and luxury', 'cheap luxury cruise', 'Names the conflict between cheap and luxury.', { conflicts: ['CHEAP_AND_LUXURY'] }),
  s('TC-AMB-003', 'Adults-only with children', 'adults-only resort with our 3 kids', 'Explains adults-only resorts do not accept children.', { children: 3, conflicts: ['ADULTS_ONLY_WITH_CHILDREN'] }),
  s('TC-AMB-004', 'More nights than days', '10 nights in a 3 day trip', 'Names the nights and days conflict.', { conflicts: ['NIGHTS_DAYS_CONFLICT'] }),
  s('TC-AMB-005', 'Rules out and asks for a cruise', 'we hate cruises but want a cruise', 'Asks whether cruises should be included.', { conflicts: ['CRUISE_YES_AND_NO'] }),
  s('TC-AMB-006', 'Ski trip to a beach', 'ski trip to Cancun in July', 'Says there is no skiing at the beach destination.', { conflicts: ['SKI_AT_BEACH'] }),
  s('TC-AMB-007', 'No passport, flying abroad', 'no passport, flying to Cancun', 'Reads Cancun as the destination and warns a passport is needed.', { destinations: ['cancun'], conflicts: ['PASSPORT_NEEDED'] }),
  s('TC-AMB-008', 'Two budgets', '$1500 or $3000 for a beach trip', 'Uses the first amount and asks to confirm.', { budget: 1500, conflicts: ['BUDGET_CONFLICT'] }),
  s('TC-AMB-009', 'Two traveler counts', '2 adults to Mexico, actually 3 adults', 'Uses the first number and asks to confirm.', { adults: 2, conflicts: ['TRAVELERS_CONFLICT'] }),
  s('TC-AMB-010', 'Two months', 'January or March to Florida', 'Uses the first month and asks to confirm.', { month: 'January', conflicts: ['MONTHS_CONFLICT'] }),
  s('TC-AMB-011', 'Two currencies', '$2000 or €1500 for Mexico', 'Names the mixed currencies.', { conflicts: ['CURRENCY_CONFLICT'] }),
  s('TC-AMB-012', 'Dates that end before they start', 'March 20-10 in Florida', 'Searches the whole month and asks to check the dates.', { month: 'March', conflicts: ['DATE_RANGE_REVERSED'] }),
  s('TC-AMB-013', 'Cruise and resort in one request', 'a cruise or a resort in Cancun in January for 2', 'Compares cruises and Mexico resorts together; no conflict.', { mode: 'MULTI', types: ['cruise', 'all_inclusive_resort'], conflicts: [] }),
  s('TC-AMB-014', 'Two destinations', 'Mexico or the Caribbean in January for 2', 'Keeps both destinations to compare; no conflict.', { destinations: ['mexico', 'caribbean'], conflicts: [] }),
  s('TC-AMB-015', 'Per-person budget', '$2000 each for two people to Cancun', 'Reads $2,000 per person for 2 people; no conflict.', { budget: 2000, scope: 'per_person', adults: 2, conflicts: [] }),
  s('TC-AMB-016', 'Warm and snowy', 'warm beach but we also want snow', 'Asks which trip comes first.', { conflicts: ['WARM_AND_COLD'] }),
  s('TC-AMB-017', 'Departure port is not the destination', 'cruise departing from Florida to Mexico', 'Florida is where the cruise leaves from; Mexico is the destination.', { departureRegion: 'florida', destinations: ['mexico'], notDestinations: ['florida'] }),
  s('TC-AMB-018', '"Flying to" names the destination', 'flying to Cancun from Chicago in March', 'Cancun is the destination and Chicago (ORD) the departure.', { origin: 'ORD', destinations: ['cancun'] }),
  s('TC-AMB-019', 'Per person or total, unclear', 'budget $3000 per person or total, not sure', 'Asks whether the budget is per person or total.', { budget: 3000, conflicts: ['BUDGET_SCOPE_UNCLEAR'] }),
  s('TC-AMB-020', 'Contradictory traveler count with zero', '2 adults, 0 adults to Florida', 'Names the conflicting numbers.', { conflicts: ['TRAVELERS_CONFLICT'] }),
];

// 20 negative and boundary cases. Request-reader cases use `spec`; API cases use `api`.
const NEGATIVE = [
  s('TC-NEG-001', 'Zero budget', '$0 trip to Cancun', 'Clears the $0 budget and says a budget is needed.', { budget: null, conflicts: ['BUDGET_ZERO'] }),
  s('TC-NEG-002', 'Absurdly high budget', '$10,000,000 cruise', 'Clears the budget as a likely typo.', { budget: null, conflicts: ['BUDGET_TOO_HIGH'] }),
  s('TC-NEG-003', '99 travelers', '99 people to Cancun', 'Does not plan for 99 people; explains the limit.', { adults: null, conflicts: ['TRAVELERS_TOO_MANY'] }),
  s('TC-NEG-004', 'Zero travelers', '0 people to Cancun', 'Clears 0 travelers and asks how many.', { adults: null, conflicts: ['TRAVELERS_ZERO'] }),
  s('TC-NEG-005', 'Negative travelers', '-5 adults to Florida', 'Does not read -5 as 5 travelers.', { adults: null, conflicts: ['NEGATIVE_NUMBER'] }),
  s('TC-NEG-006', 'Dates in the past', 'a cruise in July 2020', 'Clears the past dates and asks when.', { month: null, earliest: null, latest: null, asks: ['dates'], conflicts: ['DATES_IN_PAST'] }),
  s('TC-NEG-007', 'Trip too long', '40 nights in Florida', 'Does not plan 40 nights; explains the limit.', { nights: null, conflicts: ['NIGHTS_TOO_LONG'] }),
  s('TC-NEG-008', 'Budget too small for the nights', '4 nights for $20', 'Warns the budget is very low.', { budget: 20, nights: 4, conflicts: ['BUDGET_TOO_LOW'] }),
  s('TC-NEG-009', 'Keyboard mash', 'asdfghjkl', 'Asks one question; extracts nothing.', { mode: 'CLARIFY', oneQuestion: true, adults: null, budget: null, destinations: [] }),
  s('TC-NEG-010', 'Only emoji', '🌴🌴🌴 ☀️', 'Asks one question; does not crash.', { mode: 'CLARIFY', oneQuestion: true }),
  s('TC-NEG-011', 'Largest allowed party', '20 adults to Cancun in January from MSP', 'Accepts 20 travelers (the upper limit).', { adults: 20, conflicts: [] }),
  s('TC-NEG-012', 'One over the party limit', '21 adults to Cancun in January from MSP', 'Refuses 21 and explains the limit.', { adults: null, conflicts: ['TRAVELERS_TOO_MANY'] }),
  s('TC-NEG-013', 'Longest allowed trip', '30 nights in Florida in February for 2 with $9000', 'Accepts 30 nights (the upper limit).', { nights: 30, conflicts: [] }),
  s('TC-NEG-014', 'Largest allowed budget', '$1,000,000 cruise for 2 in March', 'Accepts $1,000,000 (the upper limit).', { budget: 1000000, conflicts: [] }),
  s('TC-NEG-015', 'This month is not in the past', 'December 2026 cruise for 2', 'Accepts December 2026 and never starts before today.', { month: 'December', earliest: '2026-12-02', conflicts: [] }),
  s('TC-NEG-016', 'Request too short', 'API POST /api/advisor/plan with "Cancun" (6 characters)', 'Answers 400 with a plain message; nothing is saved.', null, { api: 'short' }),
  s('TC-NEG-017', 'Request too long', 'API POST /api/advisor/plan with 2,001 characters', 'Answers 400 with a plain message; nothing is saved.', null, { api: 'long' }),
  s('TC-NEG-018', 'Request is not text', 'API POST /api/advisor/plan with request = a number, an array and an object', 'Answers 400 for each, never 500.', null, { api: 'types' }),
  s('TC-NEG-019', 'Empty or broken body', 'API POST /api/advisor/plan with no body and with broken JSON', 'Answers 400, never 500 and never a stack trace.', null, { api: 'body' }),
  s('TC-NEG-020', 'Script in the request', 'Plan page with <script>alert(1)</script> in the request', 'The script is shown as text, never run: no raw <script>alert(1) in the page.', null, { api: 'script' }),
];

// 20 provider or internal failures (MOCKED providers; see test/prelaunch/providers.test.js).
const PROVIDER = [
  ['Photo provider unreachable', 'Plan completes; photos say unavailable; no crash.'],
  ['Photo provider returns nothing', 'Plan completes; no stand-in photo is shown as the real place.'],
  ['Photo provider returns HTTP 500', 'Plan completes; the error is logged for the admin.'],
  ['Photo provider returns broken JSON', 'Plan completes; no crash.'],
  ['Photo with a license that does not allow commercial use', 'That photo is rejected.'],
  ['Weather provider returns HTTP 503', 'Weather says unavailable with a reason; plan completes.'],
  ['Weather provider returns a body without data', 'Weather says unavailable; no NaN or made-up temperature.'],
  ['Weather provider returns text and nulls instead of numbers', 'Bad values are ignored; no NaN.'],
  ['Weather provider never answers', 'Times out after the provider time limit with a labeled fallback; plan completes.'],
  ['Photo provider never answers', 'Times out with a labeled fallback; plan completes.'],
  ['Every provider fails at once', 'Plan still lists options; no price is labeled verified live.'],
  ['Provider failures are recorded for the admin', 'The provider error log has an entry with the provider name.'],
  ['Flight provider network error', 'Returns no flights and the real error; never a made-up flight.'],
  ['Flight offer missing its price', 'The offer has no price (null), never $0.'],
  ['Flight offer in another currency', 'The currency is kept as given, never relabeled as USD.'],
  ['Stale live price', 'A live price older than its freshness window is shown as Advertised, not Verified live.'],
  ['Missing price', 'A price with no amount is Unverified, never a number.'],
  ['Providers listed are only the ones actually contacted', 'The provider list never claims a provider that was not called.'],
  ['Two providers disagree on a price', 'The higher price is used for the budget and the disagreement is shown.'],
  ['Weekly provider call limit reached', 'No further call is made once the limit is used up.'],
].map(([name, expected], i) => s(`TC-PRV-${String(i + 1).padStart(3, '0')}`, name, 'MOCKED provider stand-ins (TEST DATA)', expected, null));

// 15 crash and resilience cases (test/prelaunch/resilience.test.js). Temporary storage only.
const RESILIENCE = [
  ['Corrupted data file at start', 'The unreadable file is kept aside (never deleted) and the app starts with empty data.'],
  ['Data file deleted while running', 'The next save recreates it; no crash.'],
  ['Empty data file', 'Treated as new storage; no crash.'],
  ['Data file from an older version', 'Upgraded in place and a backup copy of the old file is written first.'],
  ['Write interrupted halfway', 'Saves use a temporary file and a rename, so the real file is never half written.'],
  ['20 trip plans at the same time', 'All 20 plans are saved; none overwrites another.'],
  ['Same request sent twice quickly', 'The second returns the first trip instead of a duplicate.'],
  ['App restarted between saving and reopening', 'The trip opens again after a restart on the same storage.'],
  ['A failing research step', 'The other steps still run and the failure is listed as a warning.'],
  ['Unknown page', 'Answers 404 with the normal page, not a crash.'],
  ['Error inside a page', 'Answers 500 with a plain message and no stack trace or file paths.'],
  ['Very large request body', 'Refused with 413 before it is read; the app keeps working.'],
  ['Health check while busy', 'The health check answers during a running plan.'],
  ['Request flood from one address', 'Rate limited with 429 and a plain message.'],
  ['Test Center storage missing', 'The Test Center recreates its tables; history from other runs is not touched.'],
].map(([name, expected], i) => s(`TC-CRS-${String(i + 1).padStart(3, '0')}`, name, 'Temporary storage and the app started by the test (TEST DATA)', expected, null));

// 15 security cases (test/prelaunch/security.test.js).
const SECURITY = [
  ['Another visitor cannot open my trip', 'A different visitor gets 404 for my trip page and API.'],
  ['Guessing trip IDs finds nothing', '200 random trip IDs all return 404.'],
  ['A signed-in customer cannot open another customer\'s trip', 'Customer B gets 404 for customer A\'s trip.'],
  ['My trips list shows only my trips', 'Customer B\'s list never includes customer A\'s trips.'],
  ['Shared link hides the original request', 'The shared page does not contain the words the customer typed.'],
  ['Turned-off share link stops working', 'After "turn off sharing" the link returns 404.'],
  ['Made-up share link finds nothing', 'Random share tokens return 404.'],
  ['Changing data from another website is refused', 'A POST with a foreign Origin is refused (403).'],
  ['Admin pages refuse visitors and customers', 'Advisor admin and Test Center answer 401 or 403 to non-admins.'],
  ['Session cookie is protected', 'The session cookie is HttpOnly and SameSite=Lax.'],
  ['Signing out ends the session', 'The old session cookie no longer works after sign out.'],
  ['Wrong password gives the same message as an unknown email', 'Both give the same message, so emails cannot be discovered.'],
  ['Passwords are never stored in plain text', 'The data file contains no password, only a salted hash.'],
  ['Security headers are sent', 'Content-Security-Policy, X-Content-Type-Options and frame protection are present.'],
  ['Secrets never appear in errors or pages', 'Configured keys never appear in any page or API answer.'],
].map(([name, expected], i) => s(`TC-SEC-${String(i + 1).padStart(3, '0')}`, name, 'Two test visitors and two test accounts (TEST DATA)', expected, null));

// 10 questionnaire usability cases (test/prelaunch/usability.browser.test.js).
const USABILITY = [
  ['The request box has a visible label', 'The main request box has a label or aria-label a screen reader can read.'],
  ['The request box works with the keyboard only', 'Tab reaches the box and the submit button; Enter submits.'],
  ['The question asked is readable', 'A clarification question appears in plain text near the box.'],
  ['The typed request is kept after a question', 'After a clarification question the box still holds what was typed.'],
  ['Error messages are plain English', 'A too-short request shows a plain message, not a code.'],
  ['Phone width has no sideways scrolling', 'At 390 px the page has no horizontal scroll.'],
  ['Buttons are big enough to tap', 'The main submit button is at least 40 px tall on a phone.'],
  ['The page has one main heading', 'Exactly one h1 on the home page.'],
  ['Images have text descriptions', 'Every image on the home page has an alt attribute.'],
  ['Assumptions are shown to the customer', 'When the advisor assumes something, the customer sees it on the results.'],
].map(([name, expected], i) => s(`TC-USE-${String(i + 1).padStart(3, '0')}`, name, 'Home page in a real browser (Chromium) or server-rendered HTML', expected, null));

// 18 privacy and data-rights cases (test/prelaunch/privacy.test.js).
const PRIVACY = [
  s('TC-PRI-001', 'Privacy page is public and linked from every page', 'GET /privacy, the home page and the deal desk page as a new visitor', '/privacy leads to a 200 page that explains what is stored and how long; every page footer links to it', null),
  s('TC-PRI-002', 'The request box asks customers to leave out personal details', 'GET / and /advisor', 'A note under the request box says not to include names, phone numbers, booking numbers or health details', null),
  s('TC-PRI-003', 'Export my trip gives the owner a complete JSON copy', 'Plan a trip, then GET /advisor/trips/:id/export as the same visitor', 'JSON download (attachment, no-store) with the request, profile, report and any My Trips fields (quotes, shortlist, decisions, snapshots); no internal owner key or raw provider data', null),
  s('TC-PRI-004', 'Nobody else can export or see the controls for my trip', 'Visitor B and signed-in customer C try to export visitor A\'s trip', '404 for both; the shared page has no export or delete controls', null),
  s('TC-PRI-005', 'Download my data includes everything and no password', 'Sign up, plan a trip, share it, send feedback, then GET /advisor/account/data', 'JSON with account, trips, search history, share links and feedback; no password, salt or session token hash', null),
  s('TC-PRI-006', 'Download my data needs a signed-in account', 'GET /advisor/account/data as a guest', 'Redirect to sign in; no data', null),
  s('TC-PRI-007', 'Deleting a trip removes it, its share links and its search entry', 'Plan, share, then POST /advisor/trips/:id/delete with confirm=yes', 'Trip page 404, share link 404, search history no longer lists it', null),
  s('TC-PRI-008', 'Deleting a trip needs the confirmation box', 'POST /advisor/trips/:id/delete without confirm', 'Nothing deleted; the customer is asked to confirm', null),
  s('TC-PRI-009', 'Nobody else can delete my trip', 'Visitor B and customer C POST delete for visitor A\'s trip', '404; the trip is still there', null),
  s('TC-PRI-010', 'Delete and download refuse requests from other websites', 'POST delete trip and delete account with Origin https://evil.example', '403; nothing deleted', null),
  s('TC-PRI-011', 'Deleting an account needs the right password and confirmation', 'POST /advisor/account/delete with a wrong password, then with no confirmation', 'Account kept both times; plain message shown', null),
  s('TC-PRI-012', 'Deleting an account removes all its data and nobody else\'s', 'Customer A (trip, share, search, feedback, 2 sessions) deletes the account; customer B has their own trip', 'A\'s user, sessions, trips, shares, searches and feedback are gone and the old cookie no longer works; B is untouched', null),
  s('TC-PRI-013', 'A deleted email can sign up again with a fresh account', 'Delete an account, then sign up with the same email', 'Sign up works; the new account has no trips or history', null),
  s('TC-PRI-014', 'Search text older than 90 days is deleted', 'Searches dated 91, 89 and 1 days before 2027-06-01; run retention', 'Only the 91-day-old search is removed', null),
  s('TC-PRI-015', 'Old unsaved guest trips are deleted after 180 days; saved and account trips are kept', 'Trips last changed 181 days ago: guest unsaved, guest saved, account; plus a guest trip from 10 days ago', 'Only the old unsaved guest trip (and its share link) is removed', null),
  s('TC-PRI-016', 'Usage statistics choice is saved and browser privacy signals are honored', 'Choose "Do not allow" on /privacy; separately send Sec-GPC: 1', 'Opt-out cookie set for a year and statistics off; with Sec-GPC statistics are off and the choice cannot be switched on', null),
  s('TC-PRI-017', 'Shared links leave out the conversation and private trip details', 'Chat with the advisor on a trip, then open its share link', 'The shared page shows the report but no chat message, no request text and no account email', null),
  s('TC-PRI-018', 'Data file holds no password in plain text after export and delete', 'After all privacy tests, read the data file', 'The test password never appears', null),
];

// 10 backup and recovery cases (test/prelaunch/backup.test.js).
const BACKUP = [
  s('TC-BAK-001', 'A daily backup is a checked copy and only the newest 7 are kept', 'Plan a trip, then take 9 snapshots on 9 different days', 'Each snapshot is identical to the data file; 7 remain, the 2 oldest are removed', null),
  s('TC-BAK-002', 'A broken data file is never copied over good backups', 'Damage the data file on disk, then take a snapshot', 'Snapshot refused with a plain reason; existing backups unchanged', null),
  s('TC-BAK-003', 'A corrupted data file is recovered from the newest good backup at start-up', 'Snapshot, then overwrite the data file with junk and restart the store', 'Trips come back from the backup; the junk file is kept aside, never deleted; the admin page reports the recovery', null),
  s('TC-BAK-004', 'A lost data file is restored from the newest backup', 'Snapshot, delete the data file, run restore()', 'All accounts and trips are back; app pages work again', null),
  s('TC-BAK-005', 'Restore refuses a broken backup and changes nothing', 'restore({ from: a file holding broken JSON }) and a JSON file missing the trips collection', 'Both refused with a plain reason; data file unchanged', null),
  s('TC-BAK-006', 'Restore keeps the current file aside instead of deleting it', 'Take a snapshot, plan one more trip, restore the snapshot', 'The newer trip is gone from the live file but kept in advisor.local.json.before-restore-<time>', null),
  s('TC-BAK-007', 'The restore command lists and restores backups', 'npm run data:backups and npm run data:restore against a temporary DATA_DIR', 'Lists the copies; restores the newest and prints what came back; exit 1 with a plain message when there is nothing to restore', null),
  s('TC-BAK-008', 'Only the owner can download a backup', 'GET /advisor/admin/backup as a visitor, a customer and the admin', 'Visitor and customer refused (401/403); admin gets the data file as a no-store attachment', null),
  s('TC-BAK-009', 'Every backup download is logged without secrets', 'Admin downloads a backup', 'admin-access.jsonl gains a line with time, who and action; the admin password never appears; the admin page lists it', null),
  s('TC-BAK-010', 'With no backup at all, a corrupted file is kept aside and the app still starts', 'Remove all backups, corrupt the data file, restart the store, open the home page', 'App answers 200 with an empty store; the damaged file is kept aside for manual repair', null),
];

const GROUPS = [
  { requirementId: 'REQ-40', category: 'incomplete', items: INCOMPLETE },
  { requirementId: 'REQ-41', category: 'ambiguous', items: AMBIGUOUS },
  { requirementId: 'REQ-42', category: 'negative', items: NEGATIVE },
  { requirementId: 'REQ-43', category: 'provider_failure', items: PROVIDER },
  { requirementId: 'REQ-44', category: 'resilience', items: RESILIENCE },
  { requirementId: 'REQ-45', category: 'security', items: SECURITY },
  { requirementId: 'REQ-46', category: 'usability', items: USABILITY },
  { requirementId: 'REQ-47', category: 'privacy', items: PRIVACY },
  { requirementId: 'REQ-48', category: 'backup', items: BACKUP },
];

const SCENARIOS = GROUPS.flatMap((g) => g.items.map((x) => ({ ...x, requirementIds: [g.requirementId], category: g.category })));

module.exports = { SCENARIOS, GROUPS, INCOMPLETE, AMBIGUOUS, NEGATIVE, PROVIDER, RESILIENCE, SECURITY, USABILITY, PRIVACY, BACKUP, TODAY_ISO };
