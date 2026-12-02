# Unified Advisor homepage and shared intelligence

The home page (`/`) is the Advisor: one box where a traveler describes a trip in their own words.

## How a request is handled

1. `src/intelligence/engine.js` reads the sentence with the existing Advisor rules
   (`src/advisor/intentParser.js`, no AI, so routing is free and repeatable) and fills the departure
   airport from the Profile when it is missing (and says so).
2. `src/intelligence/routing.js` picks one of four paths:
   * **SINGLE**: one category matches. The traveler is sent to `/?tab=<category>&q=<request>`, where a
     "Your request" panel shows everything understood, the tab's form is prefilled, and there is a
     way back.
   * **MULTI**: several categories. The request stays in the Advisor and becomes one compared trip
     report, with the same travelers, dates and budget for every option.
   * **DISCOVERY**: a general request (for example a budget only). The Advisor researches several
     kinds of trip and compares them.
   * **CLARIFY**: too vague. Exactly one question is asked and nothing is invented.
3. `src/intelligence/categoryResearch.js` calls the existing services for each category (camping,
   getaways, curated destinations, and the Advisor planner for Mexico, Florida and cruises). No
   scoring or AI logic is duplicated.

`POST /api/intelligence/plan` returns the whole answer with its evidence trace (services, providers
with LIVE/MOCKED/stored labels, sources). The traveler tests use it.

## Addresses that keep working

`/?tab=camping`, `/?tab=mexico`, the other category tabs, `/?filter=...` deal-desk links, `/advisor`
and every `/advisor/trips/<id>` report. Saved trips are listed at `/advisor/trips`; a category search
can be saved as a trip report from its tab.

## Prices

Every amount is labelled VERIFIED (a live provider answered), ADVERTISED (a published price with its
source and date), ESTIMATED (an app planning figure) or UNVERIFIED (no price found).

## Tests

* `test/intelligence.test.js`: reader, routing, engine and pages (REQ-13).
* `test/acceptance/tia.test.js`: the 12 traveler tests (REQ-14). See `docs/TEST_CENTER.md`.
