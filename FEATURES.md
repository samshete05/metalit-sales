# Features

| Mark | Meaning |
|---|---|
| **Working** | Finished and tested |
| **Needs a key** | Finished and tested with stand-ins, but never with the real service |

No real email, call or message was sent while this was built. Try each part once with your own address or phone before you use it with hotels.

## Research engine

| Feature | State |
|---|---|
| Understand a hotel name, city or word such as "mountain" (45 places) | Working |
| Ask when a search is unclear, such as "summer vacation" | Working |
| Correct common spelling mistakes such as "Mussorie", and say so before the search starts | Working |
| Find hotels with Google Places | Needs a key |
| Find events and magazines with Brave Search | Needs a key |
| Read up to 8 pages of each official website, following `robots.txt` | Needs a key |
| Read emails, phones, dates, prices and clear words with rules | Needs a key |
| Contacts in this order: General Manager, owner, purchase, sales, general, each with its page and exact lines | Needs a key |
| Each contact is matched to the right hotel of a group. Contacts of a group or sister hotel are marked, come last and earn no points | Tried without saving on websites of saved hotels |
| Write email from a Research result, with the best contact already chosen. Nothing is saved after sending | Tested with made-up websites |
| "What to suggest to this hotel": the kinds of fire pit that fit, each with its proof. The rules are in `web/src/features/research/suggest.ts` | Rules tried on saved real results |
| Try a failed website once more, and keep finished results if the search stops | Working |
| Read sentences with a language model (optional) | Needs a key |
| Check each fact against the exact sentence on the page | Working |
| Check names, cities, email domains, phone numbers and dates | Working |
| Score with the reason for every point, rank and keep the best results for each city | Working |
| Progress, stop, daily limits, clear errors | Working |
| Login: only active team members can use the engine | Tested with a fake Supabase and backend, not yet with a real login |
| Limits for each user, and a queue that continues after a restart | Working |
| Files to host it on Render (`render.yaml`) | Written, never deployed |

## Leads, contact and customers

| Part | What it does | State |
|---|---|---|
| Login | Email and password. Admins approve first emails and change settings | Tested with a fake login |
| Home | What needs attention, the best 5 events, leads by stage | Working |
| Daily hotel search | A few cities each day, straight into Leads. Off until an admin starts it | Needs a key (Google) |
| Daily event search, magazines each Monday | Starts when the Brave key is added | Needs a key (Brave) |
| Leads and lead details | Proof, score, contacts, product suggestions, approve, reject, assign, notes | Working |
| First email | Written from the hotel's own words. An admin approves it | Needs a key (mailbox) |
| Follow-up emails | Leave alone, and stop at a reply or "stop" | Needs a key (mailbox) |
| Calls | The team's phone rings first, then the hotel's. Calls to the Metalit number reach the team | Needs a key (Plivo) |
| Inbox | Email, WhatsApp and Instagram in one list | Needs a key (mailbox, Meta) |
| Automatic answers | Order status, and an issue for a problem. A person answers everything else | Needs a key (Meta) |
| Metalit's number for the owner | A phone in `OWNER_PHONES` can ask for a summary on WhatsApp | Needs a key (Meta) |
| Customers, quotes, orders, support | Create, change, email, close | Working. Emailing needs the mailbox |
| Invoices | With Metalit's address and GST number, print or email | Working. See the limits below |
| Delivery | Courier and tracking number, typed by hand. The customer can get an email at each step | Working |
| Settings | Automation, business details, products, templates, scoring, connections | Working |

## Shreyash's backend

Properties, Messages and Replies read his data. Saving there is off (`VITE_ALLOW_WRITES`). Tested with a fake backend, not yet with a real login.

## Rules that are built in

- Only a verified contact can be emailed, and only an admin can send a first email.
- An email cannot be sent twice. Changing it after "Send for approval" means it must be approved again.
- A human reply stops follow-ups. An automatic reply pauses them. A failed email goes to Review. "Do not contact me" blocks everything.
- Only an accepted quote becomes an order, and only once.
- A detail that was not found says "Not found". It is never guessed.

## Known limits

- **Accuracy on real websites is not measured yet.** Check 10 Manali hotels by hand and compare them before anyone sends an email.
- The built-in rules look for words such as "garden". They can miss a fact or misread a sentence, so a person must still approve each lead.
- "Found on official website" means code found the detail there, and its format and email domain are valid. "Confirmed by a person" is separate, and stays "Not confirmed" because nothing can save it yet.
- Spelling is corrected only for the 45 places in the list, their states, and mountain words. Short names such as "Goa" are not corrected.
- Searches saved before 29 December 2026 keep their old scores and have no contact sentences. Run them again to get the new ones.
- Contacts in those searches may belong to another hotel of the same group. Open a result and press **Find the right contacts** (no Google search), or run the search again.
- Product suggestions are kinds of fire pit, not models. They use the one line saved for each fact, so a second outdoor area can be missed.
- Many hotels publish no person's name. The website then shows "Name not found" and never guesses. Emails that a page hides from robots are not read.
- The matching follows city names, hotel names and page addresses, so it can still make a mistake. Every contact links to the page it came from.
- Many hotels do not publish a purchase manager, and many events do not publish stall prices.
- A price for one square metre earns no "Cost within budget" points, because the stall size is unknown.
- "Cold location" comes from `engine/destinations.json`, which was written by hand. Ask Metalit to check it.
- Leads, customers and orders are saved in the engine, not in Shreyash's backend. The two lists are not joined yet.
- WhatsApp and Instagram allow a reply only within 24 hours of the customer's last message. Starting a WhatsApp chat needs a template that Meta approves, and that is not built.
- Facebook Messenger and other social media are not connected.
- Tracking does not come from the courier. A person types it.
- After a sudden stop in the middle of sending, the website asks you to check whether that one email left. It does not send it twice.
- The engine must run as one copy only, because its queue is in memory.
- After a user is removed from the team, the engine can still accept them for up to one minute.
- **Ask an accountant to check the invoice before you use it.** It shows one tax line, without HSN codes or a CGST and SGST split.

## Tests that were run

- Website: type check, build and 65 tests.
- In a browser with made-up data: lead, approval, email, reply, stopped follow-ups, call, quote, order, invoice, WhatsApp reply and support email.
- The same website with nothing connected, at 375 px wide, with no sideways scrolling. The demo pages open too.
- The website with the security headers of `web/vercel.json`: sign in, Properties and Research, at 375 px and 1366 px.
- Engine: 189 tests, with stand-ins. No test uses Google, a mailbox, Meta or Plivo.
- Website and engine together in live mode, with stand-in websites, a stopped engine and a missing key.
