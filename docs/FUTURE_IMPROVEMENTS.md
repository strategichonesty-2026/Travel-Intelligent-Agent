# Future improvements (beta feedback backlog)

Planned development is stopped. Ideas from beta testers are collected here. Only serious security, privacy, data or core problems are fixed now.

## 1. Coach-style questions before planning (from tester Ravi, 2026-12-06)
Tester typed: "Two of us from Minnesota plan to go to Oregon in Feb. 1st weekend. Coastal area." The advisor read the dates and people but not the place, and showed Mexico and cruise options.
Owner decision (2026-12-06): if the first request does not answer all 8 items below, ask for the missing ones in a very friendly way, one at a time, so the research is as exact as possible. Then plan. The advisor should act as a guide, coach and mentor.
Key information to ask for (skip any the person already gave):
1. When: month or dates, and how flexible.
2. Where from, and how many people (ages of children).
3. Purpose or mood: relax, warm beach, adventure, romance, family, city, nature.
4. Budget: total for the trip, and how firm.
5. How to travel: fly, drive, cruise, or no preference. Maximum drive or flight time.
6. Place: a named place, a region (such as the coast), or "surprise me".
7. Stay and special needs: hotel, cabin, camping; mobility, pets, passport.
8. How long: weekend, a week, longer.
Also needed: understand US states and regions ("Oregon", "coastal"); turn on the AI parser (needs owner approval because of the $5/month cap).
Test case: Ravi's sentence above.

## 2. Show tester requests to the owner
Stored for 90 days but not shown on Beta testers. Needs a privacy-text check first.

## 3. Know US states and regions, such as the Oregon coast (from tester Ravi, 2026-12-06)
The advisor does not know Oregon, so it now asks "Where would you like to go?" instead of guessing. Tested 2026-12-06: describing it as "a quiet beach getaway on the coast" still gives Mexico and Caribbean cruises, because no US West Coast places exist in the engine.
Idea: add US states and regions (West Coast, Pacific Northwest, and others) as places the advisor understands, with the right trip types for each. This changes the frozen engine, so it needs owner approval.

## 4. Warm-beach report follow-ups (2026-12-07)
Live flight prices need a paid service (not added). Ask for real dates instead of pricing the first days of the month, and warn about holiday weekends (MLK weekend Jan 16-18, 2027). Researched options for Punta Cana, Jamaica, Puerto Vallarta and San Diego (today: search links only; frozen engine data). Hotel prices for Miami Beach and the second Cancún resort. Hand-picked destination photos (captions are the only check today).

## 5. Colorado winter mountain trip follow-ups (2026-12-07)
Done: real towns (Estes Park, Winter Park, Glenwood Springs, Breckenridge), budget tables, optional lift tickets, example midweek dates with a Presidents' Day warning, ski-or-scenery question. Still open: flight and hotel figures are rough advertised estimates (Dec 2026) and need re-checking each season; no rental car price source (link only); no other mountain regions (Utah, Montana, Tahoe); the ski-or-scenery answer and chosen town are not saved with the trip; food uses the frozen $25 per person per day figure; Google Hotels links have no dates.

## 6. North Shore camping follow-ups (2026-12-07)
Done: Gooseberry Falls, Tettegouche, Temperance River, Cascade River, Judge C. R. Magney and Split Rock re-checked on the Minnesota DNR park pages (sites, season, nightly rate, own ReserveMN booking link) and shown as best matches; "When to book" box (120 days ahead, 8 a.m. Central); trip cost table; July tips; tent trips no longer judged against the saved RV style; "Places named: minnesota" and the Shell Lake list removed when a region is named. Still open: Temperance River's exact season dates are not published (June-August counted open); cart-in and backpack site prices not stored; firewood price Missing; no live free-site check (ReserveMN has no public API); Burlington Bay and Grand Marais have no nightly rate; other camping regions (Black Hills, Boundary Waters, Wisconsin) have no "when to book" rules; the year-round vs daily permit choice is not saved with the trip.

## 7. Cruise sailings: what to refresh and how (2026-12-07)
Done: the Cruise page shows only sailings that match the month and number of nights asked (owner query: 10 checked 7-night Caribbean sailings in March 2027 from Galveston, Miami and Port Canaveral), a budget table per sailing (fare Advertised; taxes and port fees Missing; flights, transfers, hotel the night before, gratuities, light extras Estimate; "fits your budget if ..."), traps and timing tips, and one question at a time (cabin, then port).

What lasts with no change (src/views/cruiseTrip.js): month and nights matching for any year; past sailings hidden; Easter, spring break season, Monday holidays, Thanksgiving and Christmas worked out from the calendar; "fly in the day before" and the usual final-payment date from the sailing date; a fare older than 14 days shown as "Fare may have changed: check live price" and left out of the total; when nothing matches, a plain message and official search links.

What goes out of date (one file, src/data/cruiseSailings.js):
- Sailings and fares: refresh about every 6 weeks, and always before the months people ask about (we only have March 2027 now). About 10 minutes:
  1. Run `npm run data:cruise-check`. It lists past sailings, fares older than 14 days (with their source links) and whether the file is due.
  2. Open each source link, copy the lowest inside, ocean view and balcony fare per person, and set `checked` to today. Remove past sailings. Add new ones by copying a row (Gangwaze sailing pages list ports and fares by cabin).
  3. Set DATA_CHECKED to today and run `npm test`. The test "data freshness" prints a WARNING when the file is older than 45 days or no future sailings are left; it never blocks a deploy.
- Flight figures (FLIGHT_ESTIMATES, Kayak route pages): once or twice a year. Only MSP routes are stored; other home airports show "Missing" with a Google Flights link.
- Gratuity rates and the drink package range: once a year, or when a line announces a change.

Still open: taxes and port fees are always Missing (the fare listing does not show them); only Caribbean sailings from three ports; no Norwegian or Disney sailings yet; no automatic fare refresh (it would need a paid data service).
