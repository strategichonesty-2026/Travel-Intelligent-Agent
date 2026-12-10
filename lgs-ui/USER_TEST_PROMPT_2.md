# Prompt 2: test the live app with the terminal only (no browser, no sign-in conflicts)

Copy everything inside the box into Claude Code on your laptop. It needs no browser and does not
touch your signed-in Chrome. Paste its final report back to me.

```text
You are testing a live website as a brand-new visitor, using ONLY the terminal (curl).
Do NOT open any browser. Do NOT change any code or files in any project. Report only.

Use a fresh cookie file each run so you are signed out at the start:

  BASE=https://travel-intelligence-agent-production.up.railway.app
  JAR=$(mktemp)
  STAMP=$(date +%Y%m%d%H%M%S)
  EMAIL="tess.$STAMP@example.com"
  PASS='Tester-Pass-2026-xyz'

Rules for every request: add  -s -L --max-time 60 -b "$JAR" -c "$JAR"  and, for every POST,
also add  -H "Origin: $BASE"  and  -H "Content-Type: application/x-www-form-urlencoded".
To read a page as plain text, pipe the HTML through:  sed -e 's/<[^>]*>/ /g' | tr -s ' \n'

For each step write PASS or FAIL, the HTTP status, how many seconds it took, and one plain
sentence. If a step FAILS, show the 3 lines of text around the problem.

1. GET $BASE/beta/register
   Expect: 200, text contains "Home airport" and "Home ZIP", and "AI-assisted" and "commission".
2. POST $BASE/beta/register with firstName=Tess, email=$EMAIL, password=$PASS and NO airport/ZIP.
   Expect: status 400 and a friendly message mentioning the home airport and ZIP.
3. POST $BASE/beta/register with the same fields plus homeAirport=DEN, homeZip=80202.
   Expect: redirect to /beta/welcome (use -L), and the welcome text contains "Free trips" and
   a number like "10 of 10". Quote the exact sentence.
4. GET $BASE/  Expect: text contains "Base: 2 travelers · from DEN" and "80202" (NOT "MSP").
5. POST $BASE/plan with request="Two of us, a warm beach week in late January 2027, about \$3000 total."
   Expect: ends on a /advisor/trips/<id> page. Text contains "From DEN" and "My pick".
   Save that trip path as TRIP. Quote the "My pick" line.
6. POST $BASE$TRIP/messages with message="What if our budget is \$4,000?"
   Expect: 200 and the page now says the budget is around $4,000.
7. GET "$BASE/?tab=getaways&q=A%20cozy%20cabin%20weekend%20within%20a%20few%20hours%20drive%20in%20February%202027."
   Expect: the page mentions 80202 as the starting point and does NOT contain 55449.
   (If it contains 55449, that is a FAIL: it means the site is using the wrong home ZIP.)
8. POST $BASE/plan with request="Two of us from DEN to London for a week in February 2027."
   Say what happens, in plain words. A polite "I don't have reliable prices for London yet" is
   fine; an error page, blank page or crash is a FAIL.
9. GET $BASE/advisor/account  Expect: text contains "free trips left" with a number like "9 of 10".
10. POST $BASE/advisor/feedback with rating=4 and message="Terminal test, please ignore."
    Expect: "Thank you".
11. POST $BASE/advisor/signout. Then GET $BASE/ and confirm you are signed out.
    Then POST $BASE/advisor/signin with email=$EMAIL and password=$PASS.
    Expect: you land on /advisor/account and your trip from step 5 is listed.
12. GET $BASE/privacy and GET $BASE/advisor/signin. Quote the affiliate/commission sentence from
    the page footer, and the "Forgot your password?" help text on the sign-in page.
13. Speed check: GET $BASE/ five times and report each time in seconds. Anything over 5 seconds
    is worth noting.
14. Health: GET $BASE/health (or /healthz if that 404s) and say what it returns.

FINAL REPORT FORMAT:
- A table: step number, PASS/FAIL, HTTP status, seconds, one sentence.
- "Top 5 problems", most serious first, in plain English a non-technical person understands.
- "What worked well", up to 3 items.
- The exact date and time you ran it, and the email you used (so the site owner can delete that
  test account).
```
