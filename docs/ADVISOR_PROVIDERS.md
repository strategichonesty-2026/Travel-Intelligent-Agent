# Advisor providers and credentials

| Provider | Used for | Status | Cost | Credential |
|---|---|---|---|---|
| Wikimedia Commons API | Ship, resort and destination photos | **On.** No key needed. Only licenses that allow commercial use (CC BY, CC BY-SA, CC0, public domain) are accepted, with attribution stored. | Free | none (`PUBLIC_SITE_URL` goes in the User-Agent) |
| Open-Meteo archive and marine APIs | Historical weather and sea temperature for the travel dates | **On.** No key needed. | Free for non-commercial use. Commercial use needs their paid plan. | none |
| OpenStreetMap tiles + Leaflet 1.9.4 | Maps | **On.** Leaflet is served from `node_modules`. | Free under the tile usage policy | none |
| US State Dept advisories, CBP documents | Safety and document notes | Static, cited links in the catalog | Free | none |
| Duffel | Flights | Existing adapter. **Test mode only.** The live key is on hold. | Per booking, not per search | `DUFFEL_ACCESS_TOKEN` |
| Anthropic Claude | Optional request parsing and free-form answers | Off until a key is added. Hard cap of `AI_MONTHLY_CAP_USD` (default $5). | Pay per token | `ANTHROPIC_API_KEY` |
| Unsplash | Optional illustrative photos | Off until a key is added. Download tracking is implemented as their API terms require. | Free tier | `UNSPLASH_ACCESS_KEY` |
| Pexels | Optional illustrative photos | Off until a key is added | Free | `PEXELS_API_KEY` |
| Expedia Rapid / EPS | Live hotel and all-inclusive prices | **Not built.** Needs partner approval. | Commission model | partner credentials |
| Cruise pricing (line or consolidator feeds) | Live cabin fares, taxes and port fees | **Not built.** No self-service free API exists. | Partner terms | partner credentials |

## Rules every adapter follows

- No scraping, no AI-generated images, and no hotlinking from hosts outside the CSP `img-src` list
  (`upload.wikimedia.org`, `images.unsplash.com`, `images.pexels.com`, `tile.openstreetmap.org`).
- Every price is stored as an observation with an amount, currency, basis, status, provider, source
  URL and time observed. See `src/advisor/evidence.js`.
- Results are cached: photos for 30 days (6 hours after a failure), weather by location and dates,
  flights through the existing `liveDataCache` and weekly `callBudget`. Each plan makes at most 4
  flight searches.
- A provider failure degrades to a labeled placeholder or "unavailable". The plan still completes.
