/**
 * The 12 mandatory acceptance scenarios (TIA-001 to TIA-012), written BEFORE they are run.
 *
 * Each case has:
 *   request            the exact sentence sent to the application
 *   expectedRouting    mode and categories it must route to
 *   expectedExtraction what must be understood from the sentence (shown on the Test Center)
 *   expectedOutput     the behavior required, in plain English
 *   checks             the assertions. Each takes the evidence gathered from the real application
 *                      (ev.api = POST /api/intelligence/plan JSON, ev.page = what the traveler's
 *                      browser got from POST /plan and the page it was sent to) and returns
 *                      { pass, actual }. A check passes only when the required behavior is there;
 *                      a reply alone is never enough.
 */

const REQUESTS = require('./requests');

const ALLOWED_LABELS = ['VERIFIED', 'ADVERTISED', 'ESTIMATED', 'UNVERIFIED'];

/* ---------- small helpers used by the checks ---------- */

const prof = (ev) => ev.api?.understood?.profile || {};
const result = (ev, id) => (ev.api?.results || []).find((r) => r.categoryId === id) || null;
const items = (ev, id) => result(ev, id)?.items || [];
const ok = (pass, actual) => ({ pass: Boolean(pass), actual });

function eq(label, get, expected) {
  return {
    description: `${label} is ${JSON.stringify(expected)}`,
    expected: JSON.stringify(expected),
    run: (ev) => {
      const v = get(ev);
      return ok(JSON.stringify(v) === JSON.stringify(expected), v === undefined ? 'not found' : v);
    },
  };
}

function routedTo(mode, categories) {
  return [
    {
      description: `Routing mode is ${mode}`,
      expected: mode,
      run: (ev) => ok(ev.api?.routing?.mode === mode, ev.api?.routing?.mode || 'no routing'),
    },
    {
      description: categories.length ? `Routed categories are exactly: ${categories.join(', ')}` : 'No single category is assumed',
      expected: categories.join(', ') || '(none)',
      run: (ev) => {
        const got = (ev.api?.routing?.categories || []).map((c) => c.id).sort();
        return ok(JSON.stringify(got) === JSON.stringify([...categories].sort()), got.join(', ') || '(none)');
      },
    },
  ];
}

function pageGoesTo(tab) {
  return {
    description: `The homepage sends the traveler to /?tab=${tab} with the original request carried in the address`,
    expected: `HTTP 303 to /?tab=${tab}&q=<request>, then HTTP 200 with a "Your request" panel quoting it`,
    run: (ev) => {
      const loc = ev.page?.location || '';
      const carried = loc.startsWith(`/?tab=${tab}&q=`) && decodeURIComponent(loc.split('&q=')[1] || '') === ev.request;
      const shown = ev.page?.targetStatus === 200 && /Your request/.test(ev.page?.html || '') && (ev.page?.html || '').includes('Back to the Advisor');
      return ok(ev.page?.status === 303 && carried && shown, `HTTP ${ev.page?.status} → ${loc.slice(0, 60)}${loc.length > 60 ? '…' : ''}; target HTTP ${ev.page?.targetStatus}; panel ${shown ? 'shown' : 'missing'}`);
    },
  };
}

function pageGoesToAdvisor() {
  return {
    description: 'The homepage keeps the request in the Advisor and opens one compared trip report',
    expected: 'HTTP 303 to /advisor/trips/<id>, then HTTP 200 report page',
    run: (ev) => ok(ev.page?.status === 303 && /^\/advisor\/trips\/[\w-]+$/.test(ev.page?.location || '') && ev.page?.targetStatus === 200,
      `HTTP ${ev.page?.status} → ${ev.page?.location || '(no redirect)'}; target HTTP ${ev.page?.targetStatus}`),
  };
}

function allPricesLabelled(categoryId) {
  return {
    description: 'Every amount shown carries a VERIFIED, ADVERTISED, ESTIMATED or UNVERIFIED label',
    expected: 'all labels in the allowed set',
    run: (ev) => {
      const r = result(ev, categoryId);
      const labels = [...(r?.items || []).map((i) => i.price?.label), ...(r?.costs || []).map((c) => c.label), ...(r?.items || []).flatMap((i) => (i.costLines || []).map((c) => c.label))];
      const bad = labels.filter((l) => !ALLOWED_LABELS.includes(l));
      return ok(r && labels.length > 0 && bad.length === 0, `${labels.length} labels: ${[...new Set(labels)].join(', ')}${bad.length ? `; bad: ${bad.join(', ')}` : ''}`);
    },
  };
}

function noUnbackedVerified(categoryId) {
  return {
    description: 'No price is called VERIFIED unless a live provider answered',
    expected: 'VERIFIED only with a LIVE provider row',
    run: (ev) => {
      const r = result(ev, categoryId);
      const verified = [...(r?.items || []).map((i) => i.price?.label), ...(r?.costs || []).map((c) => c.label)].filter((l) => l === 'VERIFIED').length;
      const live = (ev.api?.providers || []).some((p) => p.mode === 'LIVE' && /Duffel/.test(p.name));
      return ok(verified === 0 || live, `${verified} VERIFIED amount(s); live flight provider: ${live ? 'yes' : 'no'}`);
    },
  };
}

function hasLinks(categoryId) {
  return {
    description: 'Every result has at least one source or booking link',
    expected: 'links on every result',
    run: (ev) => {
      const list = items(ev, categoryId);
      const missing = list.filter((i) => !(i.links || []).some((l) => /^https:\/\//.test(l.url)));
      return ok(list.length > 0 && missing.length === 0, `${list.length} result(s), ${missing.length} without a link`);
    },
  };
}

function travelers(n) {
  return eq('Travelers', (ev) => prof(ev).travelers?.adults, n);
}

/* ---------- the 12 cases ---------- */

const CASES = [
  {
    id: 'TIA-001',
    name: 'Waterfront cabin near Minneapolis',
    category: 'Getaways',
    expectedRouting: { mode: 'SINGLE', categories: ['getaways'], text: 'Getaways' },
    expectedExtraction: [
      ['Origin', 'Minneapolis, Minnesota (MSP)'], ['Travelers', '2 adults'], ['Trip type', 'Cabin / getaway'], ['Accommodation', 'Waterfront cabin'],
      ['Maximum distance', '90 minutes'], ['Budget', '$200 per night'], ['Month', 'July'], ['Preferences', 'Quiet and waterfront'],
    ],
    expectedOutput: [
      'Route to Getaways and keep every requirement.',
      'Search the existing rental and getaway sources.',
      'Show candidates with source links and price labels.',
      'Say plainly when a place cannot be confirmed to meet the distance or price.',
    ],
    checks: [
      ...routedTo('SINGLE', ['getaways']),
      eq('Origin airport', (ev) => prof(ev).origin?.airport, 'MSP'),
      travelers(2),
      eq('Stay type', (ev) => prof(ev).preferences?.stayTypes, ['cabin']),
      eq('Drive limit (minutes)', (ev) => prof(ev).constraints?.maxDriveMinutes, 90),
      eq('Nightly budget', (ev) => prof(ev).nightlyBudget?.amount, 200),
      eq('Trip total budget (must stay empty: $200 is per night)', (ev) => prof(ev).budget?.amount, null),
      eq('Month', (ev) => prof(ev).dates?.month, 'July'),
      eq('Place preferences', (ev) => prof(ev).preferences?.features, ['quiet', 'waterfront']),
      {
        description: 'Cabin and rental sources were searched with the preferences in the search',
        expected: 'Airbnb and Vrbo searched for a quiet waterfront cabin near Minneapolis',
        run: (ev) => {
          const r = result(ev, 'getaways');
          const names = items(ev, 'getaways').map((i) => i.name);
          return ok(/quiet waterfront cabin near Minneapolis/i.test(r?.queryUsed || '') && names.some((n) => /Airbnb/.test(n)) && names.some((n) => /Vrbo/.test(n)), `query "${r?.queryUsed}"; sources: ${names.join('; ')}`);
        },
      },
      hasLinks('getaways'),
      allPricesLabelled('getaways'),
      {
        description: 'Unconfirmed drive time and price are stated as limitations on every result',
        expected: 'each result says the 90-minute drive and $200/night are not verified',
        run: (ev) => {
          const list = items(ev, 'getaways');
          const fine = list.filter((i) => i.limitations.some((l) => /90 minutes/.test(l)) && i.limitations.some((l) => /\$200 per night/.test(l)));
          return ok(list.length > 0 && fine.length === list.length, `${fine.length} of ${list.length} results state both limitations`);
        },
      },
      pageGoesTo('getaways'),
    ],
  },
  {
    id: 'TIA-002',
    name: 'Minnesota camping weekend',
    category: 'Camping',
    expectedRouting: { mode: 'SINGLE', categories: ['camping'], text: 'Camping' },
    expectedExtraction: [['Place', 'Minnesota'], ['Travelers', '2 adults'], ['Length', 'a weekend (2 nights)'], ['Month', 'July'], ['Preference', 'near a lake'], ['Budget', '$60 per night']],
    expectedOutput: [
      'Route to Camping.',
      'Ask for the exact weekend (campsites book by date) instead of inventing one.',
      'Keep the lake preference and the nightly budget.',
      'Check each campground\'s season and say when it is not confirmed.',
    ],
    checks: [
      ...routedTo('SINGLE', ['camping']),
      travelers(2),
      eq('Nights', (ev) => prof(ev).dates?.nights, 2),
      eq('Month', (ev) => prof(ev).dates?.month, 'July'),
      eq('Nightly budget', (ev) => prof(ev).nightlyBudget?.amount, 60),
      {
        description: 'Lake preference and Minnesota are kept',
        expected: 'near_lake in preferences; minnesota in places',
        run: (ev) => ok((prof(ev).preferences?.features || []).includes('near_lake') && (prof(ev).preferences?.destinations || []).includes('minnesota'), `features ${JSON.stringify(prof(ev).preferences?.features)}; places ${JSON.stringify(prof(ev).preferences?.destinations)}`),
      },
      {
        description: 'The exact weekend is asked for, not invented',
        expected: 'a follow-up question about which weekend; no exact date set',
        run: (ev) => {
          const q = result(ev, 'camping')?.followUps || [];
          return ok(q.some((x) => /weekend/i.test(x)) && prof(ev).dates?.flexible !== false, q.join(' ') || 'no follow-up');
        },
      },
      {
        description: 'Each campground shows its season check, rate against $60 and lake evidence',
        expected: 'matches.open, matches.nightlyBudget and matches.lake on every result',
        run: (ev) => {
          const list = items(ev, 'camping');
          const fine = list.filter((i) => 'open' in (i.matches || {}) && 'nightlyBudget' in i.matches && 'lake' in i.matches);
          return ok(list.length > 0 && fine.length === list.length, `${fine.length} of ${list.length} campgrounds checked`);
        },
      },
      {
        description: 'Campgrounds over $60 a night or outside Minnesota are flagged, not presented as matches',
        expected: 'every such result has a limitation saying so',
        run: (ev) => {
          const bad = items(ev, 'camping').filter((i) => (i.matches.nightlyBudget === false && !i.limitations.some((l) => /over your \$60/.test(l))) || (i.matches.state === false && !i.limitations.some((l) => /Not in Minnesota/.test(l))));
          return ok(bad.length === 0, bad.length ? `unflagged: ${bad.map((b) => b.name).join(', ')}` : 'all flagged');
        },
      },
      {
        description: 'At least one Minnesota campground under $60 near a lake is found',
        expected: '1 or more',
        run: (ev) => {
          const hits = items(ev, 'camping').filter((i) => i.matches.state && i.matches.nightlyBudget && i.matches.lake);
          return ok(hits.length > 0, hits.slice(0, 3).map((h) => `${h.name} ($${h.price.amount})`).join('; ') || 'none');
        },
      },
      allPricesLabelled('camping'),
      pageGoesTo('camping'),
    ],
  },
  {
    id: 'TIA-003',
    name: 'Colorado scenic road trip',
    category: 'Colorado',
    expectedRouting: { mode: 'SINGLE', categories: ['colorado'], text: 'Colorado' },
    expectedExtraction: [['Length', '5 days (4 nights)'], ['Travelers', '2 adults'], ['Activities', 'scenic drives, mountain views, hiking']],
    expectedOutput: ['Route to Colorado.', 'Give a reasonable day-by-day outline.', 'Show the relevant costs, keeping verified and estimated amounts apart.'],
    checks: [
      ...routedTo('SINGLE', ['colorado']),
      eq('Days', (ev) => prof(ev).dates?.days, 5),
      travelers(2),
      eq('Activities', (ev) => prof(ev).preferences?.activities, ['hiking', 'scenic_drives', 'mountain_views']),
      {
        description: 'A 5-day outline is given, labelled as a suggestion',
        expected: '5 days, label says it is not booked',
        run: (ev) => {
          const it = result(ev, 'colorado')?.itinerary || [];
          return ok(it.length === 5 && /not booked/.test(it[0]?.label || ''), `${it.length} days: ${it.map((d) => d.title).join(' | ')}`);
        },
      },
      {
        description: 'Researched scenic drives with official sources are included',
        expected: 'at least one highlight with an official https link',
        run: (ev) => {
          const h = result(ev, 'colorado')?.highlights || [];
          return ok(h.some((x) => /^https:\/\//.test(x.url)), h.map((x) => `${x.name} (${x.url})`).join('; ') || 'none');
        },
      },
      allPricesLabelled('colorado'),
      noUnbackedVerified('colorado'),
      {
        description: 'Costs that cannot be priced are shown as UNVERIFIED instead of guessed',
        expected: 'places to stay listed with no amount and UNVERIFIED',
        run: (ev) => {
          const stay = (result(ev, 'colorado')?.costs || []).find((c) => /stay/i.test(c.item));
          return ok(stay && stay.amount == null && stay.label === 'UNVERIFIED', stay ? `${stay.item}: ${stay.amount} ${stay.label}` : 'no stay line');
        },
      },
      pageGoesTo('colorado'),
    ],
  },
  {
    id: 'TIA-004',
    name: 'Niagara Falls family vacation',
    category: 'Niagara Falls & Great Lakes',
    expectedRouting: { mode: 'SINGLE', categories: ['niagara'], text: 'Niagara Falls & Great Lakes' },
    expectedExtraction: [['Travelers', '4 people'], ['Length', '4 days (3 nights)'], ['Wants', 'sightseeing, reasonably priced place to stay']],
    expectedOutput: ['Route to Niagara Falls & Great Lakes.', 'Keep family size, length and the accommodation wish.', 'List relevant attractions and estimated expenses.'],
    checks: [
      ...routedTo('SINGLE', ['niagara']),
      travelers(4),
      eq('Days', (ev) => prof(ev).dates?.days, 4),
      {
        description: 'Sightseeing and the reasonable-accommodation wish are kept',
        expected: 'sightseeing in activities; reasonable_stay in preferences',
        run: (ev) => ok((prof(ev).preferences?.activities || []).includes('sightseeing') && (prof(ev).preferences?.features || []).includes('reasonable_stay'), `activities ${JSON.stringify(prof(ev).preferences?.activities)}; features ${JSON.stringify(prof(ev).preferences?.features)}`),
      },
      {
        description: 'Niagara Falls is the top result and attractions are listed with official links',
        expected: 'top result Niagara Falls; 2 or more attractions with https links',
        run: (ev) => {
          const r = result(ev, 'niagara');
          const h = (r?.highlights || []).filter((x) => /^https:\/\//.test(x.url));
          return ok(/Niagara Falls/.test(r?.items?.[0]?.name || '') && h.length >= 2, `top: ${r?.items?.[0]?.name}; attractions: ${h.map((x) => x.name).join(', ')}`);
        },
      },
      {
        description: 'Expenses are estimated for all 4 travelers and labelled ESTIMATED',
        expected: 'spending line for 4 people × 4 days, ESTIMATED',
        run: (ev) => {
          const line = (result(ev, 'niagara')?.costs || []).find((c) => /spending/i.test(c.item));
          return ok(line && /4 × 4 days/.test(line.item) && line.label === 'ESTIMATED' && line.amount > 0, line ? `${line.item}: $${line.amount} ${line.label}` : 'none');
        },
      },
      allPricesLabelled('niagara'),
      pageGoesTo('niagara'),
    ],
  },
  {
    id: 'TIA-005',
    name: 'Cancun all-inclusive vacation',
    category: 'Mexico',
    expectedRouting: { mode: 'SINGLE', categories: ['mexico'], text: 'Mexico' },
    expectedExtraction: [['Destination', 'Cancún'], ['Travelers', '2 adults'], ['Length', '5 nights'], ['Month', 'January'], ['Departure airport', 'MSP']],
    expectedOutput: ['Route to Mexico.', 'Compare resort and flight information.', 'Say clearly when live package pricing is not available.'],
    checks: [
      ...routedTo('SINGLE', ['mexico']),
      eq('Destination', (ev) => prof(ev).preferences?.destinations, ['cancun']),
      travelers(2),
      eq('Nights', (ev) => prof(ev).dates?.nights, 5),
      eq('Month', (ev) => prof(ev).dates?.month, 'January'),
      eq('Departure airport', (ev) => prof(ev).origin?.airport, 'MSP'),
      {
        description: 'At least two Cancún all-inclusive resorts are compared with a full cost breakdown',
        expected: '2 or more resorts, each with flight and stay lines',
        run: (ev) => {
          const list = items(ev, 'mexico').filter((i) => i.kind === 'all_inclusive_resort');
          const full = list.filter((i) => (i.costLines || []).some((l) => /flight/i.test(l.item)) && (i.costLines || []).some((l) => /nights|room|resort|stay/i.test(l.item)));
          return ok(full.length >= 2, list.map((i) => `${i.name}: ${i.price.totalLabel || ''} $${Math.round(i.price.amount || 0)} ${i.price.label}`).join('; ') || 'none');
        },
      },
      {
        description: 'Live package/flight pricing is clearly marked as unavailable when no live provider answered',
        expected: 'a flight provider row (LIVE, NOT_CONFIGURED or NOT_CALLED), and no VERIFIED flight price unless it is LIVE',
        run: (ev) => {
          const duffel = (ev.api?.providers || []).find((p) => /Duffel/.test(p.name));
          const flightLabels = items(ev, 'mexico').flatMap((i) => (i.costLines || []).filter((l) => /flight/i.test(l.item)).map((l) => l.label));
          const pass = duffel && (duffel.mode === 'LIVE' || !flightLabels.includes('VERIFIED'));
          return ok(pass, `flight provider: ${duffel ? `${duffel.mode}${duffel.note ? ` (${duffel.note})` : ''}` : 'not listed'}; flight labels: ${[...new Set(flightLabels)].join(', ')}`);
        },
      },
      allPricesLabelled('mexico'),
      pageGoesTo('mexico'),
    ],
  },
  {
    id: 'TIA-006',
    name: 'San Diego beach vacation',
    category: 'Southern California',
    expectedRouting: { mode: 'SINGLE', categories: ['socal'], text: 'Southern California' },
    expectedExtraction: [['Destination', 'San Diego'], ['Travelers', '2 adults'], ['Length', '4 nights'], ['Wants', 'flights and hotel options'], ['Dates', 'not given (must be asked, not invented)']],
    expectedOutput: ['Route to Southern California.', 'Ask for the missing dates.', 'Cover flights, places to stay and activities, or label each one unavailable.'],
    checks: [
      ...routedTo('SINGLE', ['socal']),
      travelers(2),
      eq('Nights', (ev) => prof(ev).dates?.nights, 4),
      eq('Dates (none given)', (ev) => prof(ev).dates?.earliestDeparture, null),
      {
        description: 'The missing travel dates are asked for',
        expected: 'a follow-up question about when to go',
        run: (ev) => {
          const q = result(ev, 'socal')?.followUps || [];
          return ok(q.some((x) => /when/i.test(x)), q.join(' ') || 'none');
        },
      },
      {
        description: 'San Diego is the top result, with flight, stay and activity information or an honest label',
        expected: 'top San Diego; flight line; stay line; at least one activity with an official link',
        run: (ev) => {
          const r = result(ev, 'socal');
          const costs = r?.costs || [];
          const flight = costs.find((c) => /Flights/.test(c.item));
          const stay = costs.find((c) => /stay/i.test(c.item));
          const act = (r?.highlights || []).filter((h) => /^https:\/\//.test(h.url));
          return ok(/San Diego/.test(r?.items?.[0]?.name || '') && flight && stay && act.length > 0, `top ${r?.items?.[0]?.name}; flights ${flight?.label}; stay ${stay?.label}; activities ${act.map((a) => a.name).join(', ')}`);
        },
      },
      allPricesLabelled('socal'),
      pageGoesTo('socal'),
    ],
  },
  {
    id: 'TIA-007',
    name: 'Florida family vacation',
    category: 'Florida',
    expectedRouting: { mode: 'SINGLE', categories: ['florida'], text: 'Florida' },
    expectedExtraction: [['Travelers', '4 people'], ['Length', 'one week (7 nights)'], ['Interests', 'beaches, family activities']],
    expectedOutput: ['Route to Florida.', 'Keep family size, length and interests.', 'Show suitable destinations and their costs, labelled.'],
    checks: [
      ...routedTo('SINGLE', ['florida']),
      travelers(4),
      eq('Nights', (ev) => prof(ev).dates?.nights, 7),
      {
        description: 'Beach and family-activity interests are kept',
        expected: 'beach and family_activities in activities',
        run: (ev) => ok(['beach', 'family_activities'].every((a) => (prof(ev).preferences?.activities || []).includes(a)), JSON.stringify(prof(ev).preferences?.activities)),
      },
      {
        description: 'A priced Florida option for 4 travelers and 7 nights is shown, plus other Florida places',
        expected: 'Advisor option priced for party of 4 and 7 nights; 1 or more other Florida destinations',
        run: (ev) => {
          const r = result(ev, 'florida');
          const opt = (r?.items || [])[0];
          const people = /for 4\b/.test(opt?.price?.basis || '');
          const nights = /7 nights/.test(opt?.price?.note || '');
          return ok(opt && people && nights && (r.otherPlaces || []).length > 0, `${opt?.name}: ${opt?.price?.totalLabel || ''} $${Math.round(opt?.price?.amount || 0)} ${opt?.price?.basis}, ${opt?.price?.note}; other places ${(r?.otherPlaces || []).map((p) => p.name).join(', ')}`);
        },
      },
      allPricesLabelled('florida'),
      pageGoesTo('florida'),
    ],
  },
  {
    id: 'TIA-008',
    name: 'Arizona desert vacation',
    category: 'Arizona & Nevada',
    expectedRouting: { mode: 'SINGLE', categories: ['southwest'], text: 'Arizona & Nevada' },
    expectedExtraction: [['Length', '5 days (4 nights)'], ['Travelers', '2 adults'], ['Activities', 'desert scenery, hiking'], ['Wants', 'comfortable place to stay']],
    expectedOutput: ['Route to Arizona & Nevada.', 'Keep activities, length and travelers.', 'Show relevant destinations and places to stay.'],
    checks: [
      ...routedTo('SINGLE', ['southwest']),
      eq('Days', (ev) => prof(ev).dates?.days, 5),
      travelers(2),
      {
        description: 'Desert scenery, hiking and the comfortable-stay wish are kept',
        expected: 'hiking + desert_scenery; comfortable_stay',
        run: (ev) => ok(['hiking', 'desert_scenery'].every((a) => (prof(ev).preferences?.activities || []).includes(a)) && (prof(ev).preferences?.features || []).includes('comfortable_stay'), `${JSON.stringify(prof(ev).preferences?.activities)} ${JSON.stringify(prof(ev).preferences?.features)}`),
      },
      {
        description: 'An Arizona destination is first, with places-to-stay links and a 5-day outline',
        expected: 'top result in Arizona; a stay search link; 5-day outline',
        run: (ev) => {
          const r = result(ev, 'southwest');
          const top = r?.items?.[0];
          const stayLink = (top?.links || []).some((l) => /stay|hotels/i.test(l.label));
          return ok(/Arizona/.test(top?.name || '') && stayLink && (r?.itinerary || []).length === 5, `top ${top?.name}; stay link ${stayLink}; outline ${(r?.itinerary || []).length} days`);
        },
      },
      allPricesLabelled('southwest'),
      pageGoesTo('southwest'),
    ],
  },
  {
    id: 'TIA-009',
    name: 'Caribbean cruise',
    category: 'Cruise',
    expectedRouting: { mode: 'SINGLE', categories: ['cruise'], text: 'Cruise' },
    expectedExtraction: [['Travelers', '2 adults'], ['Length', '5 to 7 nights'], ['Departing from', 'Florida (not the destination)'], ['Region', 'Caribbean']],
    expectedOutput: [
      'Route to Cruise.',
      'Compare cruise options and cabin categories where reliable information exists.',
      'Show taxes, port fees and gratuities, or list them as missing.',
      'Flag cruises that do not fit the length or departure port instead of hiding the mismatch.',
    ],
    checks: [
      ...routedTo('SINGLE', ['cruise']),
      travelers(2),
      eq('Night range', (ev) => prof(ev).dates?.nightsRange, { min: 5, max: 7 }),
      eq('Departure region', (ev) => prof(ev).departureRegion, 'florida'),
      {
        description: 'Florida is read as the departure, not as a Florida vacation',
        expected: 'florida not among destinations',
        run: (ev) => ok(!(prof(ev).preferences?.destinations || []).includes('florida'), JSON.stringify(prof(ev).preferences?.destinations)),
      },
      {
        description: 'Cabin categories are compared for each cruise',
        expected: '2 or more cabin categories with prices per cruise',
        run: (ev) => {
          const list = items(ev, 'cruise');
          return ok(list.length > 0 && list.every((i) => (i.accommodation || []).length >= 2), list.map((i) => `${i.name}: ${(i.accommodation || []).map((a) => a.label).join(', ')}`).join('; '));
        },
      },
      {
        description: 'Taxes and port fees and gratuities appear in every cost breakdown (priced or marked missing)',
        expected: 'both lines present on every cruise',
        run: (ev) => {
          const list = items(ev, 'cruise');
          const fine = list.filter((i) => (i.costLines || []).some((l) => /tax|port fee/i.test(l.item)) && (i.costLines || []).some((l) => /gratuit|service charge|tips/i.test(l.item)));
          return ok(list.length > 0 && fine.length === list.length, `${fine.length} of ${list.length} cruises`);
        },
      },
      {
        description: 'Cruises outside 5 to 7 nights or not leaving Florida are flagged',
        expected: 'every mismatch has a limitation saying so',
        run: (ev) => {
          const list = items(ev, 'cruise');
          const bad = list.filter((i) => (i.matches?.nights === false && !i.limitations.some((l) => /5 to 7 nights/.test(l))) || (i.matches?.departure === false && !i.limitations.some((l) => /not Florida/.test(l))));
          return ok(list.length > 0 && bad.length === 0, list.map((i) => `${i.name}: nights ${i.matches?.nights}, departs Florida ${i.matches?.departure}`).join('; '));
        },
      },
      {
        description: 'At least one researched cruise meets every requirement (5 to 7 nights AND departs Florida)',
        expected: '1 or more full matches',
        run: (ev) => {
          const full = items(ev, 'cruise').filter((i) => i.matches?.nights === true && i.matches?.departure === true);
          return ok(full.length > 0, full.length ? full.map((i) => i.name).join('; ') : `none of ${items(ev, 'cruise').length} researched cruises: ${result(ev, 'cruise')?.summary || ''}`);
        },
      },
      allPricesLabelled('cruise'),
      pageGoesTo('cruise'),
    ],
  },
  {
    id: 'TIA-010',
    name: 'Cancún versus Florida versus cruise',
    category: 'Unified comparison',
    expectedRouting: { mode: 'MULTI', categories: ['mexico', 'florida', 'cruise'], text: 'Unified multi-category comparison in the Advisor' },
    expectedExtraction: [['Places', 'Cancún, Florida, Caribbean cruise'], ['Travelers', '2 adults'], ['Month', 'January'], ['Budget', '$2,000 total']],
    expectedOutput: ['Stay in the unified Advisor (do not send to one category).', 'Research Mexico, Florida and Cruise.', 'Use the same travelers, dates and budget for every option.', 'Give a ranked comparison with cost breakdowns and sources.'],
    checks: [
      ...routedTo('MULTI', ['mexico', 'florida', 'cruise']),
      travelers(2),
      eq('Month', (ev) => prof(ev).dates?.month, 'January'),
      eq('Budget', (ev) => [prof(ev).budget?.amount, prof(ev).budget?.scope], [2000, 'total_for_all_travelers']),
      {
        description: 'Mexico, Florida and Cruise options were all researched',
        expected: 'each of the three categories has at least one option',
        run: (ev) => {
          const cats = new Set((ev.api?.comparison || []).map((o) => o.category));
          return ok(['mexico', 'florida', 'cruise'].every((c) => cats.has(c)), [...cats].join(', '));
        },
      },
      {
        description: 'Every option uses the same travelers and the same $2,000 budget',
        expected: 'party 2 adults and budget 2000 on every option',
        run: (ev) => {
          const c = ev.api?.comparison || [];
          const same = c.every((o) => o.party?.adults === 2 && o.budget === 2000);
          return ok(c.length >= 3 && same, c.map((o) => `${o.name}: ${o.party?.adults} adults, budget ${o.budget}`).join('; '));
        },
      },
      {
        description: 'Options are ranked 1..n with a cost breakdown and a recommendation',
        expected: 'consecutive ranks, cost lines on each, recommendation text',
        run: (ev) => {
          const c = [...(ev.api?.comparison || [])].sort((a, b) => a.rank - b.rank);
          const ranked = c.every((o, i) => o.rank === i + 1) && c.every((o) => o.lines.length > 0);
          return ok(ranked && Boolean(ev.api?.recommendation?.text), `${c.map((o) => `#${o.rank} ${o.name} ${o.totalLabel || ''} $${Math.round(o.total || 0)} ${o.priceLabel}`).join('; ')}`);
        },
      },
      {
        description: 'Over-budget options say so',
        expected: 'withinBudget is false (or unknown when the main price is missing) for totals over $2,000',
        run: (ev) => {
          const over = (ev.api?.comparison || []).filter((o) => o.total > 2000);
          return ok(over.every((o) => o.withinBudget === false), over.length ? over.map((o) => `${o.name}: $${Math.round(o.total)} withinBudget=${o.withinBudget}`).join('; ') : 'no option over budget');
        },
      },
      {
        description: 'Sources are attached to the comparison',
        expected: 'at least one https source on the options',
        run: (ev) => {
          const n = (ev.api?.comparison || []).flatMap((o) => o.sources).filter((u) => /^https:\/\//.test(u)).length;
          return ok(n > 0, `${n} source links`);
        },
      },
      pageGoesToAdvisor(),
    ],
  },
  {
    id: 'TIA-011',
    name: 'Best vacation under $2,000',
    category: 'Discovery',
    expectedRouting: { mode: 'DISCOVERY', categories: [], text: 'Multi-category discovery in the Advisor' },
    expectedExtraction: [['Travelers', '2 adults'], ['Budget', '$2,000 total'], ['Departing from', 'Minneapolis (MSP)'], ['Destination / trip type', 'none (must not be assumed)']],
    expectedOutput: ['Start multi-category discovery.', 'Do not assume a destination or trip type.', 'Rank viable choices on the evidence and the budget.', 'Say clearly when the budget is not enough for an option.'],
    checks: [
      ...routedTo('DISCOVERY', []),
      travelers(2),
      eq('Budget', (ev) => prof(ev).budget?.amount, 2000),
      eq('Departure airport', (ev) => prof(ev).origin?.airport, 'MSP'),
      eq('Destinations assumed', (ev) => prof(ev).preferences?.destinations, []),
      eq('Trip types assumed', (ev) => prof(ev).preferences?.vacationTypes, []),
      {
        description: 'Options from at least four categories are researched',
        expected: '4 or more categories',
        run: (ev) => ok((ev.api?.categoriesResearched || []).length >= 4, (ev.api?.categoriesResearched || []).join(', ')),
      },
      {
        description: 'Priced options are ranked and each over-budget option is marked over budget',
        expected: 'ranked comparison; withinBudget=false for every total over $2,000',
        run: (ev) => {
          const c = ev.api?.comparison || [];
          const over = c.filter((o) => o.total > 2000);
          return ok(c.length >= 3 && over.every((o) => o.withinBudget === false), `${c.length} ranked; over budget: ${over.map((o) => `${o.name} $${Math.round(o.total)}`).join(', ') || 'none'}`);
        },
      },
      {
        description: 'The missing travel dates are asked as a follow-up, not invented',
        expected: 'no dates set; a "when" question returned',
        run: (ev) => {
          const q = [...(ev.api?.understood?.questions || []), ...(ev.api?.results || []).flatMap((r) => r.followUps || [])].map((x) => (typeof x === 'string' ? x : x.question));
          return ok(!prof(ev).dates?.earliestDeparture && q.some((x) => /when/i.test(x)), q.join(' | '));
        },
      },
      pageGoesToAdvisor(),
    ],
  },
  {
    id: 'TIA-012',
    name: 'Incomplete request',
    category: 'Clarification',
    expectedRouting: { mode: 'CLARIFY', categories: [], text: 'One useful clarification question' },
    expectedExtraction: [['Dates', 'none'], ['Destination', 'none'], ['Budget', 'none']],
    expectedOutput: ['Do not invent dates, destination or budget.', 'Ask one useful clarification question.', 'Show no recommendations.'],
    checks: [
      ...routedTo('CLARIFY', []),
      eq('Dates', (ev) => prof(ev).dates?.month, null),
      eq('Destinations', (ev) => prof(ev).preferences?.destinations, []),
      eq('Budget', (ev) => prof(ev).budget?.amount, null),
      eq('Departure city (not filled in from the Profile for a vague request)', (ev) => prof(ev).origin, null),
      {
        description: 'Exactly one question is asked',
        expected: '1 question',
        run: (ev) => {
          const q = ev.api?.understood?.questions || [];
          return ok(q.length === 1 && q[0].question.length > 20, q.map((x) => x.question).join(' | '));
        },
      },
      {
        description: 'No research or recommendations are produced',
        expected: 'no results, no comparison',
        run: (ev) => ok((ev.api?.results || []).length === 0 && (ev.api?.comparison || []).length === 0 && !ev.api?.recommendation, `${(ev.api?.results || []).length} results, ${(ev.api?.comparison || []).length} options`),
      },
      {
        description: 'The homepage shows the one question and keeps the typed text',
        expected: 'HTTP 200, one question, request kept in the box, no trip cards',
        run: (ev) => {
          const html = ev.page?.html || '';
          const n = (html.match(/<li>What kind of trip/g) || []).length;
          return ok(ev.page?.status === 200 && n === 1 && html.includes('Help me plan a vacation.') && !/trip-card/.test(html), `HTTP ${ev.page?.status}; questions shown ${n}`);
        },
      },
    ],
  },
].map((c) => ({ ...c, request: REQUESTS[c.id] }));

module.exports = { CASES, ALLOWED_LABELS };
