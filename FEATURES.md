# Features

| Mark | Meaning |
|---|---|
| **Working** | Finished and tested |
| **Needs a key** | Finished and tested with stand-in websites, but never with a real key |
| **Simulated** | The screen and its rules work, but the data stays in your browser. Needs Shreyash's backend |

No feature is marked "Live", because no real key was available when it was built.

## Research engine

| Feature | State |
|---|---|
| Understand a hotel name, city or word such as "mountain" (45 places) | Working |
| Ask when a search is unclear, such as "summer vacation" | Working |
| Find hotels with Google Places | Needs a key |
| Find events and magazines with Brave Search | Needs a key |
| Read up to 8 pages of each official website, following `robots.txt` | Needs a key |
| Read emails, phones, dates, prices and clear words with rules | Needs a key |
| Read sentences with a language model (optional) | Needs a key |
| Check each fact against the exact sentence on the page | Working |
| Check names, cities, email domains, phone numbers and dates | Working |
| Score, rank and keep the best results for each city | Working |
| Progress, stop, daily limits, clear errors | Working |

## Website

| Page | What you can do | State |
|---|---|---|
| Login | Sign in, reset password | Simulated |
| Home | Approvals, replies, follow-ups, running searches, top 5 events, leads by stage | Simulated |
| Research | Search, filter, preview cities, start, stop, retry, run again, ranked results | Demo: Working. Live: Needs a key |
| Review | Compare a fact with its source, accept, correct, reject | Simulated |
| Leads | Search, filter, sort, approve, reject, assign, bulk assign, export CSV | Simulated |
| Lead details | Proof, score reasons, contacts, timeline, notes, check again | Simulated. "Check again" live: Needs a key |
| Events and magazines | Shortlist, reject, restore, calendar file, mark as booked | Simulated |
| Outreach: emails | Edit, preview, save, send for approval, approve, send now or later | Simulated |
| Outreach: sequences | Planned follow-ups, pause, resume | Simulated |
| Outreach: calls | Phone link, outcome, note, next call | Simulated. The phone link opens your own phone app |
| Inbox | Email, WhatsApp and Instagram in one list, reply, assign, note, interest, link to a lead | Simulated |
| Customers | Details, edit, orders, quotes, conversations, issues | Simulated |
| Quotes | Several products, discount, tax, delivery, total, status, turn into order | Simulated |
| Orders | Status, payment, courier, tracking, printable sample invoice | Simulated |
| Support | Create, assign, reply, priority, close, reopen | Simulated |
| Settings | Users, roles, templates, scoring, connections | Simulated |

## Rules that are built in

- Only a verified contact can be emailed, and only an admin can send a first email.
- An email cannot be sent twice. Changing it after "Send for approval" means it must be approved again.
- A human reply stops follow-ups. An automatic reply pauses them. A failed email goes to Review. "Do not contact me" blocks everything.
- Only an accepted quote becomes an order, and only once.
- A detail that was not found says "Not found". It is never guessed.

## Known limits

- **Accuracy on real websites is not measured yet.** Check 10 Manali hotels by hand and compare them before anyone sends an email.
- The built-in rules look for words such as "garden". They can miss a fact or misread a sentence, so a person must still approve each lead.
- "Verified" means the detail is on the official website and its format and email domain are valid. It does not prove that someone reads that inbox.
- Many hotels do not publish a purchase manager, and many events do not publish stall prices.
- A price for one square metre earns no "Cost within budget" points, because the stall size is unknown.
- "Cold location" comes from `engine/destinations.json`, which was written by hand. Ask Metalit to check it.
- The invoice is a sample. It is not a tax invoice.

## Tests that were run

- Website: type check, build, 13 tests of the rules, and a browser walk through every page and the full flow.
- All pages checked at 375 px and 1440 px wide, with no sideways scrolling.
- Engine: 30 tests, with stand-in websites.
- Website and engine together in live mode, with stand-in websites, a stopped engine and a missing key.
