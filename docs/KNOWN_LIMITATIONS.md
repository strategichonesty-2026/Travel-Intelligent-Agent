# Known limitations (engine frozen 2026-12-03; UI items added with the Stages 2–5 build)

On 2026-12-03 the product owner (Gopu) accepted Test 6 as "good enough" and **froze the travel
engine**: the recommendation, ranking and pricing logic (`src/advisor/`, `src/intelligence/`,
`src/domain/`, provider adapters). During the Let's Go Somewhere UI build these files are not
changed, unless a critical defect is found. A critical defect is reported to the owner first.

## Known limitations (accepted for the private beta)

| # | Limitation | Customer impact | Status |
|---|---|---|---|
| 1 | Test 6 issues | Owner's list to be added here | Awaiting Gopu's list |
| 2 | No free live cruise prices. Cruise fares are advertised prices from the catalog, labelled ADVERTISED. | Final cruise price can differ. Labelled on every card. | Accepted |
| 3 | No source of real cruise or hotel customer ratings. The app shows only its own match score ("How well this matches your preferences"). | No star ratings. | Accepted |
| 4 | Norwegian (NCL) cruises cannot be searched; the app explains this and offers to add a pasted quote. | Customer must paste a quote. | Accepted |
| 5 | Royal Caribbean gratuity rate ($18.50 per person per night) dates from Nov 2024. | Gratuity estimate may be slightly off. | Accepted |
| 6 | Live flight prices (Duffel) are on hold until pricing is approved. Flights are estimates. | Flight cost labelled ESTIMATED. | Accepted |
| 7 | The advisor can rank an option with an unpriced hotel as the cheapest. | Price shown as incomplete, but ranking can mislead. | Accepted (engine frozen) |
| 8 | The "Need a hand?" helper matches words to 25 written help topics. It is not AI, so unusual wording can get the "I'm not sure" answer. | Customer may need the Help page. | Accepted (no paid AI) |
| 9 | Customer Insights counts saved trips only. Page-by-page analytics (where people leave, time on page) is not built. | Owner sees totals, not page paths. | Open (release item 4) |
| 10 | Provider Monitoring shows status, calls and errors. Response times are not recorded. | No speed alerts. | Accepted |
| 11 | Travel Companion shows the plan and provider links; it does not store booking confirmations or the customer's own notes (own tasks can be used for notes). Tasks can be ticked, added and removed, not renamed. | Customer keeps confirmations in the provider's email or app. | Accepted |
| 12 | Browser checks ran in Chromium (desktop, tablet and phone sizes). Safari, Firefox, real phones and screen readers were not tested. | Small layout differences possible. | Not verified |

## Release requirements still open before inviting beta testers

These stay visible in the Test Center beta gate (`src/testCenter/releaseGate.js`).

1. Photo loading: on live, 19 of 26 destination photos fail to load.
2. Privacy review: owner reads the privacy page and signs off.
3. Plan limits: set `TRIP_LIMITS=on` in Railway (paused during testing).
4. Customer analytics: in-app, privacy-first (Phase C), not built yet.
5. Final live regression test after the UI build.
