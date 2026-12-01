/**
 * Test fixtures (spec 19D "Test Data"). Fixtures are TEST DATA ONLY: they are kept apart from
 * customer data, contain no personal information or credentials, and every synthetic number is
 * labelled as synthetic. Nothing here is a real price, booking or availability.
 */

const FIXTURES = [
  {
    id: 'FX-MSP-JAN-2027',
    label: 'TEST FIXTURE: January 2027 MSP warm-vacation benchmark',
    kind: 'end_to_end_benchmark',
    description: 'The first end-to-end benchmark from spec section 16. Used by REQ-01 to REQ-11 test cases. Contains no customer personal data.',
    sanitized: true,
    data: {
      customerRequest: 'We are two adults from Minneapolis. We want a warm vacation in January 2027. Our maximum total budget is $2,000. We like spicy food, beaches and relaxation. We prefer ocean-view or balcony accommodation. We are first-time cruisers but are also interested in Cancun all-inclusive resorts.',
      travelers: { adults: 2, children: 0, notes: 'First-time cruisers' },
      originAirport: 'MSP (Minneapolis-Saint Paul International)',
      travelDates: { month: 'January 2027', flexible: true, notes: 'Any January 2027 dates; spec example card uses January 11 to 15, 2027.' },
      budget: { amount: 2000, currency: 'USD', scope: 'total_for_all_travelers', maximum: true },
      destinationPreferences: ['warm', 'beach', 'Caribbean or Bahamas cruise', 'Cancun all-inclusive resort'],
      expectedExtractedPreferences: {
        origin: 'MSP',
        travelers: { adults: 2, children: 0 },
        dates: { month: 'January 2027', flexible: true },
        budget: { amount: 2000, currency: 'USD', scope: 'total_for_all_travelers' },
        preferences: {
          weather: 'warm',
          vacation_types: ['cruise', 'all_inclusive_resort'],
          accommodation: ['ocean_view', 'balcony'],
          food: ['spicy'],
          activities: ['beach', 'relaxation'],
          experience: ['first_time_cruiser'],
        },
        clarificationQuestions: [],
      },
      expectedCostCalculations: {
        rules: [
          'Total covers both travelers: flights, fare or room, taxes, port fees, mandatory gratuities, bags, transfers, resort fees, excursions, meals not included, spending allowance.',
          'Items included in a package price add 0 (no double counting).',
          'Budget remaining = 2000 minus the complete total. A $2,000 base fare is over budget once any mandatory extra is added.',
          'Ocean-view and balcony totals are both shown, with the difference.',
        ],
        syntheticArithmeticChecks: [
          { label: 'SYNTHETIC NUMBERS, NOT A REAL PRICE: per-person fare x 2', perPerson: 500, travelers: 2, expectedTotal: 1000 },
          { label: 'SYNTHETIC NUMBERS, NOT A REAL PRICE: base fare at budget plus gratuities', baseFareTotal: 2000, mandatoryGratuitiesTotal: 64, budget: 2000, expectedRemaining: -64, expectedVerdict: 'over_budget' },
        ],
      },
      expectedImages: {
        perOption: '3 to 6 photographs where available',
        cruise: ['actual ship exterior', 'ocean-view cabin', 'balcony cabin', 'pool deck or dining', 'port or private island beach'],
        resort: ['actual resort exterior', 'beachfront', 'ocean-view or balcony room', 'pool', 'restaurant'],
        sourcePreference: ['official cruise line site', 'official resort site', 'official tourism site', 'licensed image API (for example Unsplash or Pexels) with attribution'],
        rules: ['Attribution and licence stored for every image', 'Illustrative images labelled', 'Never another property\'s photo'],
      },
      expectedBookingLinks: {
        rules: [
          'Every option links to the provider page where it can be booked or searched (https only).',
          'Links are external; the app takes no payment.',
          'Affiliate links are disclosed.',
        ],
      },
      providerResponses: {
        note: 'No provider responses are stored yet. Advisor tests attach sanitized, clearly labelled provider fixtures here when they are written. Live provider data is never stored as a fixture.',
        items: [],
      },
      personalVariant: {
        note: 'Project owner\'s own trip, kept for a later regression case: 2 people from MSP, warm trip in January 2027 weeks 2 to 3, about $1,500 total, cruise vs Mexico vs other warm spots.',
      },
    },
  },
];

module.exports = { FIXTURES };
