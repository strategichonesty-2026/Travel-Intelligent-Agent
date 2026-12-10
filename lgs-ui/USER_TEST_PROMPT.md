# Prompt: test the live app as a brand-new user

Copy everything inside the box below into Claude Code on your laptop (the local one with a browser).
Then paste its final report back to me.

```text
You are a first-time visitor testing a travel planning website. Be curious, plain-spoken and
honest. Do NOT fix anything and do NOT change any code. Only use the website like a normal
person, and report what you saw.

SITE: https://travel-intelligence-agent-production.up.railway.app

TEST ACCOUNT (use exactly this, it is a throwaway test account):
  First name: Tess
  Last name: Tester
  Email: tess.tester+<today's date as YYYYMMDDHHMM>@example.com
  Password: Tester-Pass-2026-xyz
  Home airport: DEN
  Home ZIP: 80202

Do these steps in order. After each step write PASS or FAIL and one plain sentence of what you
saw. Take a screenshot at every FAIL and at steps 3, 6 and 9.

1. Open the site home page. Does it load with no error? Is there a clear way to join the beta?
2. Try to sign up WITHOUT an airport or ZIP (leave them empty, or type a 4-digit ZIP).
   Expected: the form stops you with a clear, friendly message and keeps what you typed.
3. Sign up properly with the test account above. Expected: a "Welcome" page, a personal link,
   and "Free trips: 10 of 10" (or similar). Note the exact wording.
4. Look at the top right of the page. Expected: your name (Tess) and your own airport (DEN),
   not MSP / Minnesota.
5. Plan a trip by typing: "Two of us, a warm beach week in late January 2027, about $3000 total."
   Expected: a trip report that says it starts from DEN, with a "My pick" box and prices
   labelled as estimate / missing / verified. Note anything confusing or any error text.
6. Ask the chat on that trip one follow-up question, such as "What if our budget is $4,000?"
   Expected: a sensible answer, no error.
7. Plan a second, different trip: "A cozy cabin weekend within a few hours' drive in February."
   Expected: drive times that make sense from Denver (not from Minnesota).
8. Plan a flight trip to test real prices: "Two of us from DEN to London for a week in
   February 2027." Say whether any flight price appears, what it is labelled, and whether a
   price link opens.
9. Open "My Trips" or "Account". Expected: your trips are listed and the page says how many free
   trips are left (for example "8 of 10"). Open the Feedback page and send one short message:
   "Test from Claude Code, please ignore."
10. Sign out, then sign back in with the email and password. Expected: you are back in with
    your trips. Then open the sign-in page and read the "Forgot your password?" help.
11. Phone check: make the browser window phone-sized (about 375 pixels wide) and look at the
    sign-up form and the trip report. Are any boxes squashed, cut off, or overlapping text?
12. Read the beta page (/beta/register) and the footer. Is it clear that this is a beta and
    AI-assisted, that prices must be checked with the provider, and that some partner links may
    earn a commission? Quote the sentence you found.

Also report, in a short list:
- Any page that was slow (more than about 10 seconds), blank, or showed an error.
- Any wording a non-technical person would not understand.
- Any button or link that did nothing.
- Anything that felt confusing, even if it technically worked.

FINAL REPORT FORMAT:
- A table: step number, PASS/FAIL, one sentence.
- "Top 5 problems", ordered most serious first, in plain English.
- "What felt good", up to 3 items.
- The exact time you ran the test.
```
