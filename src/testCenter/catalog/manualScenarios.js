/**
 * Manual Test Center scenarios (vacation platform Phase 1 + 2 release candidate, 2026-12-03).
 * Each scenario is something the site owner checks by hand on the real website. The automated
 * tests listed under `automated` cover the same behavior with MOCKED providers; they never replace
 * the owner's own check.
 *
 * `products` says which provider types the scenario depends on, so the page can show which data
 * is LIVE, SANDBOX, MOCKED or ESTIMATED on the server being tested.
 */

const SCENARIOS = [
  {
    id: 'A',
    title: 'Ask for a 5-day vacation and get complete options',
    request: 'Find a 5-day vacation for two adults departing Minneapolis, with a total budget of $2,000.',
    steps: [
      'Open the Advisor home page.',
      'Type the request exactly as shown under Test data and press the plan button.',
      'If the Advisor says a detail is missing (for example "Roughly when do you want to travel?"), go back to the home page, add it to the same request, for example "In January 2027.", and press the button again.',
      'Open the Overview, Compare Trips, Budget and Research & Sources tabs.',
    ],
    expected: [
      'It understands 2 adults, Minneapolis (MSP), about 5 days (4 nights) and $2,000 total.',
      'It asks only what it cannot guess (the travel month). It does not ask again for travelers, airport, length or budget.',
      'It shows several complete options (cruise, all-inclusive resort, flight + hotel) with a total for both travelers.',
      'Every cost line has a label: VERIFIED_LIVE, ADVERTISED, ESTIMATED, UNVERIFIED or UNAVAILABLE. Nothing estimated or cached is called live.',
      'Research & Sources lists which providers were checked for each option and which were off.',
    ],
    testData: 'Request text above. Answer for the date question: "in January 2027".',
    products: ['flights', 'hotels', 'resorts', 'cruises', 'activities', 'weather'],
    automated: ['TC-REQ01-004', 'TC-REQ16-008', 'TC-REQ16-002'],
  },
  {
    id: 'B',
    title: 'Compare several options side by side',
    steps: [
      'On the trip from scenario A, open Compare Trips.',
      'Tick two or three options in "Compare:" and press Show.',
      'Read down each column.',
    ],
    expected: [
      'Only the ticked options are shown.',
      'Rows show: total, flights, hotel or cabin, taxes and fees, transfers, activities, what is included, missing costs, potential range and price reliability.',
      'Each price keeps its label and source; missing prices say "not priced" instead of a number.',
    ],
    testData: 'The trip from scenario A.',
    products: ['flights', 'hotels', 'resorts', 'cruises', 'activities'],
    automated: ['TC-REQ17-005', 'TC-REQ04-001'],
  },
  {
    id: 'C',
    title: 'Shortlist two options and reject one',
    steps: [
      'On the same trip, open the My Trip tab.',
      'Press Shortlist on two options.',
      'On a third option press Reject, type a reason (for example "Too far over budget") and confirm.',
      'Go to My Trips and open the trip again.',
    ],
    expected: [
      'The two options show "Shortlisted"; the third shows "Rejected" with your reason.',
      'The trip stage changes to Shortlisted. Each decision appears in "Decisions and changes".',
      'After returning, everything is still there. A "Compare my shortlist side by side" button appears.',
    ],
    testData: 'Reason: "Too far over budget".',
    products: [],
    automated: ['TC-REQ17-001', 'TC-REQ17-011'],
  },
  {
    id: 'D',
    title: 'Change the budget, dates or preferences',
    steps: [
      'On My Trip, open "Change trip details".',
      'Change the budget to 2600 and press "Update my trip".',
      'Open it again, change the latest return date one week later, press "Update my trip".',
    ],
    expected: [
      'The budget change re-prices the trip without a new search; the date change searches again.',
      'Your shortlist, rejected options, quotes and proposals are all still there.',
      '"What changed in the last update" shows the new totals and the reason for each change.',
      'Fields you did not change stay as they were.',
    ],
    testData: 'Budget 2600; latest return one week later than shown.',
    products: ['flights', 'hotels', 'resorts', 'cruises'],
    automated: ['TC-REQ17-002'],
  },
  {
    id: 'E',
    title: 'Refresh a saved trip',
    steps: [
      'On My Trip press "Refresh prices".',
      'Read the "What changed in the last update" box at the top.',
    ],
    expected: [
      'Each option is marked Changed, No change, New option, No longer offered or Unavailable for these dates.',
      'Price changes show before, now and the difference.',
      'The History tab says for each changed cost item whether its price is newer or older and why (for example "The source reported a different price").',
      'Note: a guest has 3 searches a month and a free account 5; a refresh counts as one. When none are left it says so and changes nothing.',
    ],
    testData: 'Any saved Advisor trip.',
    products: ['flights', 'hotels', 'resorts', 'activities'],
    automated: ['TC-REQ17-003', 'TC-REQ17-004'],
  },
  {
    id: 'F',
    title: 'Compare earlier results with refreshed results',
    steps: [
      'Open the History tab.',
      'Pick the first snapshot as "Earlier" and the latest as "Later", press "Compare these two".',
      'Open a "cost items changed" line to see the detail.',
    ],
    expected: [
      'Every earlier snapshot is still listed with its date and reason; none was overwritten.',
      'The comparison shows trip detail changes, price changes per option and the reason for each.',
    ],
    testData: 'A trip refreshed or changed at least once.',
    products: [],
    automated: ['TC-REQ17-003', 'TC-REQ17-004'],
  },
  {
    id: 'G',
    title: 'Enter a travel advisor quote (for example from Linda) and compare',
    steps: [
      'Open the Advisor Quotes tab.',
      'Open "Add a travel advisor proposal". Fill in: name, "Linda (travel agent)", the matching TIA option, price, what it includes, cancellation terms, the proposal date.',
      'Press "Compare this proposal".',
    ],
    expected: [
      'The proposal appears next to TIA\'s research for the same trip, using the same cost rules.',
      'It shows costs TIA adds (for example flights or transfers not included), what still needs a price, cancellation terms (or "Not stated"), the price status (ADVERTISED, a quote) and a fair total.',
      'Nothing is ranked by commission. The proposal is visible only to you, never on a share link.',
    ],
    testData: 'Example: "Carnival Breeze balcony", Linda (travel agent), $2,300 total, includes port taxes and gratuities, cancellation "Refundable until Oct 12".',
    products: ['flights', 'cruises'],
    automated: ['TC-REQ16-013', 'TC-REQ16-014', 'TC-REQ16-007'],
  },
  {
    id: 'H',
    title: 'Save, leave and come back',
    steps: [
      'Sign in (or create a free account) and press "Save trip".',
      'Close the browser tab. Later, open the site again and go to My Trips.',
      'Open the trip. Check My Trip and History. Optionally tick two trips under "Compare saved trips", or press "Export trip (file)".',
    ],
    expected: [
      'The trip, shortlist, rejected options with reasons, chosen option, stage, decisions and history are all there.',
      'Compare saved trips shows the trips side by side. The export file holds everything and no private key.',
    ],
    testData: 'Your own advisor account.',
    products: [],
    automated: ['TC-REQ17-011', 'TC-REQ17-006', 'TC-REQ17-008', 'TC-REQ11-001'],
  },
  {
    id: 'I',
    title: 'Customer Test 1 retest: warm January trip with a pasted cruise quote',
    request: 'I am evaluating a trip to warm place on Jan 2nd and 3rd week, what shall I do cruise or trip to mexico. if cruise what are the best rated cruise like norwegen or carnival, how about mexico trip cancun or more? my budget is around $1500 for two person, I am in Minnesota',
    steps: [
      'Open the Advisor home page, paste the request shown under Test data and press the plan button.',
      'Read the Overview: the "choices at a glance" table and the badges.',
      'Open Advisor Quotes, open "Add a travel advisor proposal", paste the quote into "Paste the quote", type "Linda (travel agent)" as the name and press "Compare this proposal".',
      'Open My Trip, change the budget to 1800 and press "Update my trip". Go back to Advisor Quotes.',
    ],
    expected: [
      'Cruise and warm beach or resort options are shown first. No camping, Minnesota cabins or cold places (Colorado, Niagara).',
      'A short table shows the main choices; other options are folded under "More options".',
      'If an option has no hotel or cabin price it says "not priced — total vacation cost unknown", shows "Known so far", and is never "Best overall".',
      'Every price shows its label (ADVERTISED, ESTIMATED, UNVERIFIED). Nothing is called live unless it is.',
      'The quote is read: ship, cabin, nights, date, price, what is included and what is missing (flights, transfers). It is labelled "Customer-provided · unverified".',
      'After the budget change, Linda\'s quote is still there.',
    ],
    testData: 'Request above. Quote: "Carnival Breeze, 5-night Western Caribbean from Galveston, sailing January 11, 2027. Balcony stateroom for 2 guests. Cruise fare: $1,640 total. Taxes and port fees: $310. Gratuities are included. Flights and transfers are not included. Deposit $200 per person. Fully refundable until October 12, then penalties apply."',
    products: ['flights', 'hotels', 'resorts', 'cruises'],
    automated: ['TC-REQ18-001', 'TC-REQ18-003', 'TC-REQ18-005', 'TC-REQ18-006', 'TC-REQ18-007', 'TC-REQ18-009'],
  },
  {
    id: 'J',
    title: 'Personal assistant: talk naturally, answer one question at a time, see honest budget choices',
    request: 'I am evaluating a trip to warm place on Jan 2nd and 3rd week, what shall I do cruise or trip to mexico. if cruise what are the best rated cruise like norwegen or carnival, how about mexico trip cancun or more? my budget is around $1500 for two person, I am in Minnesota',
    steps: [
      'On the Advisor home page, type the request in your own words (or paste the one under Test data) and press the plan button.',
      'Read "Your trip" and "Your next step". Answer the question with a button, by typing, or press Skip.',
      'Open "See all options and the full report": read "What I understood", "Your choices at a glance" and "My recommendation". Open "Ways to stay within your budget", "Optional upgrades and extras" and "Cruise lines you asked about".',
      'In "Ask your advisor", type "No cruises", then "add cruises". Then try "what if our budget is $2,000, that is the max".',
    ],
    expected: [
      'It understood 2 adults from Minneapolis (MSP), January weeks 2 to 3, $1,500 for everyone ($750 each), cruise or Mexico, and the cruise lines you named (spelling mistakes are fine).',
      'Only one question at a time. A question you answered or skipped does not come back. Your other details stay the same after each answer.',
      'Options within budget come first. Nothing over your budget, or without its main price, is called "Best overall". If nothing fits, it says so and shows the closest option and how much over it is.',
      'Each option shows nights, the total for everyone, per person, and how much is left or over.',
      'Upgrades (for example a balcony) show what they add and what they cost, and are marked optional. There is no pressure to book or spend more.',
      'Norwegian is explained simply as not researched (not silently missing, no invented price), with how to add a quote; Carnival as researched. Ratings say "not available" and "How well this matches your preferences" is "not a customer rating".',
    ],
    testData: 'Request above. Then: "No cruises", "add cruises", "what if our budget is $2,000, that is the max".',
    products: ['flights', 'hotels', 'resorts', 'cruises'],
    automated: ['TC-REQ19-001', 'TC-REQ19-006', 'TC-REQ19-010', 'TC-REQ19-014', 'TC-REQ19-017', 'TC-REQ19-018', 'TC-REQ19-021'],
  },
  {
    id: 'K',
    title: 'Test 5.1: a short, friendly first screen with exact prices',
    request: 'We are two people from Minnesota. We want somewhere warm in January. Maybe a cruise or Mexico. Our budget is around $1,500.',
    steps: [
      'On the Advisor home page, paste the request under Test data and press the plan button.',
      'Without scrolling far, read "Your trip": the summary, the budget, the 2 or 3 options and "Your next step". Time yourself: it should take less than a minute.',
      'On one cruise option, open "View price details". Check the gratuities line, for example "$18.50 per person per night × 2 people × 7 nights = $259" on a Royal Caribbean cruise.',
      'Open "What\'s included?", "What is not included?", "Where did these prices come from?" and "Why did you recommend this option?".',
      'Open "See all options and the full report" and the Research & Sources tab, and check nothing is missing.',
    ],
    expected: [
      'It says what you asked for and your budget ($1,500 for both of you) in one or two short sentences.',
      'It shows 2 or 3 options, each with the total for both of you, whether it is within or above $1,500, and one or two reasons.',
      'If nothing fits, it says "We haven\'t found a complete vacation within $1,500 yet. But we have a few ideas we can explore." and labels the cheapest priced option "Closest to your budget". "Best fit for your budget" only appears on an option that fits.',
      'Missing prices are still shown, for example "Still needs a price: Taxes and port fees" or "We still need the hotel price to calculate the full cost".',
      'Every price line adds up exactly: unit price × what it counts = amount, and the lines add up to the total.',
      'The words are simple: "Price not confirmed", "Our estimate", "Advertised price". The site is called Let\'s Go Somewhere, and the score says "How well this matches your preferences", not a customer rating.',
      'The full report, sources, links and dates are all still there, one click away.',
    ],
    testData: 'We are two people from Minnesota. We want somewhere warm in January. Maybe a cruise or Mexico. Our budget is around $1,500.',
    products: ['flights', 'hotels', 'resorts', 'cruises'],
    automated: ['TC-REQ20-001', 'TC-REQ20-002', 'TC-REQ20-003', 'TC-REQ20-004', 'TC-REQ20-005', 'TC-REQ20-006', 'TC-REQ20-007'],
  },
];

const RESULT_STATUSES = ['pass', 'fail', 'blocked'];

module.exports = { SCENARIOS, RESULT_STATUSES };
