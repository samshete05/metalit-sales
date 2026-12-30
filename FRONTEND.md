# Handoff for Shreyash

## Message to send

> Hi Shreyash, my part of Metalit Sales is ready to connect.
>
> **What I built:** the full website (12 pages) and the Python research engine that finds hotels, events and magazines, reads their official websites and checks the contacts.
>
> **How:** React, Vite, TypeScript, Tailwind and TanStack Query for the website. Python and FastAPI for the engine.
>
> **What works now:** the website runs with demo data. The engine is tested with stand-in websites and still needs our Google and Brave keys.
>
> **What I need from you:** login, the database, saving leads, final scoring, sending and receiving email, follow-ups, Plivo and WhatsApp. Nobody owns orders, invoices and support yet, so let us decide that today.
>
> Every API the website calls is in `HANDOFF_SHREYASH.md`, with examples. The rules are in `web/src/mocks/logic.ts`, with tests. Can we agree on the lead format first?

## How the parts connect

```
Website (web/)  ── /searches ──►  Research engine (engine/)  ──►  Google, Brave, hotel websites
      │
      └────────── everything else ──►  Your backend  ──►  PostgreSQL, email, Plivo, WhatsApp
```

Today a fake API inside the browser (MSW) plays the part of your backend. To connect the real one, set these in `web/.env` and restart:

```
VITE_DATA_MODE=live
VITE_API_URL=https://your-backend
```

The fake API then switches off completely. The website sends your token as `Authorization: Bearer <token>`.

**The engine checks the login.** The website sends the Supabase token to the engine. The engine asks Supabase `/auth/v1/user` and your `GET /me` with that token. It opens only when `/me` answers 200 with the role `MEMBER` or `ADMIN`. Please do not change that answer without telling us. Later you can put the engine behind your backend.

## Where to look

| File | Why |
|---|---|
| `web/src/types/domain.ts` | The exact format of all data |
| `web/src/mocks/handlers.ts` | Every API, who may use it, and its checks |
| `web/src/mocks/logic.ts` | The business rules |
| `web/src/mocks/logic.test.ts` | The same rules as tests |
| `engine/app/score.py` | The current scoring, for you to replace |

## Your work

1. **PostgreSQL** for everything the fake API keeps in the browser.
2. **Login and roles.** Check the role on every request. Hiding a page in React is not security.
3. **Saving records** from the engine without losing the team's stage, owner and corrections.
4. **Final scoring.** Keep `scoreReasons`, so the page can explain the score.
5. **Sending email** at the planned time, with SPF, DKIM, DMARC and an unsubscribe link.
6. **Receiving email.** Match a reply to its conversation with the `In-Reply-To` and `References` headers. If nothing matches, leave `recordId` empty and it appears under "Unmatched".
7. **Follow-ups** as a background job, with the rules below.
8. **Plivo**, including KYC and a 140-series number for sales calls. Start this paperwork early.
9. **WhatsApp**, only for people who wrote first or agreed to messages.
10. **Hosting** on `admin.metalit.in`, with HTTPS and backups.
11. **Orders, invoices and support**, if we agree that they are yours.

## Rules the backend must follow

| Event | What must happen |
|---|---|
| Send email | Only an admin, only to a verified contact, only once, never after an opt-out |
| Draft changed after "Send for approval" | It goes back to draft |
| Email leaves | Stage changes from approved to contacted |
| Human reply | Stop follow-ups, mark as unread and needs reply |
| Automatic reply | Pause follow-ups |
| Email not delivered | Stop follow-ups, contact becomes unverified, add it to Review |
| "Do not contact me" | Block all messages and calls, for good |
| Lead rejected | Stop follow-ups, delete waiting drafts |
| Quote | draft → sent → accepted, declined or expired |
| Order | Only from an accepted quote, only once. The lead becomes won |

## Errors

Use a normal status code (401, 403, 404, 409, 422) and one sentence the user can read. The website shows it as written.

```json
{ "detail": "This contact is not verified. Check it in Review first." }
```

## APIs the website needs from you

"Sales" means admin and sales. "All" means every role. Unless a response is named, return `{ "ok": true }`. All times are UTC, such as `2026-12-26T09:00:00Z`.

### Login and Home

| API | Who | Send | Get back |
|---|---|---|---|
| `POST /auth/login` | Anyone | `email`, `password` | `token`, `user` |
| `POST /auth/reset-password` | Anyone | `email` | ok, also when the email is unknown |
| `GET /auth/me` | All | | `User` |
| `GET /summary` | All | | `Summary` |
| `GET /team` | All | | list of `id`, `name`, `role` |
| `GET /notifications`, `POST /notifications/read` | All | | list of `Notice` |
| `GET /find?q=` | All | | up to 8 `Hit` |

### Records, Review and Events

| API | Who | Send | Get back |
|---|---|---|---|
| `POST /records/import` | Sales | `records`: list from the engine | |
| `GET /records/:id` | Sales | | `Saved` |
| `POST /records/:id/notes` | Sales | `text` | |
| `GET /leads` | Sales | | list of `Saved` hotels |
| `POST /leads/:id/approve` | Sales | | |
| `POST /leads/:id/reject` | Sales | `reason` | |
| `PATCH /leads/assign` | Sales | `ids`, `ownerId` or null | |
| `GET /events` | Sales | | list of `Saved` events and magazines |
| `PATCH /events/:id` | Sales | `listing`, `reason` when rejected | |
| `GET /reviews` | Sales | | list of open `Review` |
| `POST /reviews/:id/decision` | Sales | `action`: accept, correct or reject, with `value` or `reason` | |

### Outreach

| API | Who | Send | Get back |
|---|---|---|---|
| `GET /drafts` | Sales | | list of `Draft` |
| `GET /records/:id/draft` | Sales | | `Draft`, made from the template the first time |
| `PUT /records/:id/draft` | Sales | `contactId`, `subject`, `body`, `followUps` | `Draft` |
| `POST /records/:id/draft/submit` | Sales | | |
| `POST /records/:id/draft/send` | Admin | `sendAt` or null for now | |
| `GET /sequences`, `PATCH /sequences/:id` | Sales | `status`: active or paused | list of `Sequence` |
| `GET /calls`, `POST /calls` | Sales | `recordId` | list of `Call` |
| `POST /calls/:id/outcome` | Sales | `outcome`, `note`, `nextCallAt` | |

### Inbox

| API | Who | Send | Get back |
|---|---|---|---|
| `GET /conversations` | All | | list of `Conversation`, newest first. Asked every 15 seconds |
| `PATCH /conversations/:id` | All | any of `unread`, `assigneeId`, `interest`, `recordId` | |
| `POST /conversations/:id/replies` | All | `text` | |
| `POST /conversations/:id/notes` | All | `text` | |

### Customers, quotes, orders, support

| API | Who | Send | Get back |
|---|---|---|---|
| `GET /customers`, `GET /customers/:id` | All | | list of `Customer`; one with `customer`, `orders`, `quotes`, `tickets`, `conversations` |
| `PATCH /customers/:id` | All | the customer's fields | |
| `POST /quotes`, `GET /quotes/:id` | Sales | see the example | `Quote` |
| `PATCH /quotes/:id` | Sales | `status` | |
| `POST /quotes/:id/order` | Sales | | `Order` |
| `GET /orders`, `GET /orders/:id` | All | | list of `Order`; one with `order`, `customer` |
| `PATCH /orders/:id` | All | any of `status`, `payment`, `courier` with `tracking` | |
| `POST /orders/:id/invoice` | All | | |
| `GET /tickets`, `GET /tickets/:id` | All | | `Ticket` |
| `POST /tickets` | All | `customerId`, `orderId`, `subject`, `priority`, `text` | `Ticket` |
| `PATCH /tickets/:id` | All | any of `priority`, `status`, `assigneeId` | |
| `POST /tickets/:id/replies` | All | `text` | |

### Settings

| API | Who | Send | Get back |
|---|---|---|---|
| `GET /settings` | Admin | | `Settings` |
| `POST /users`, `PATCH /users/:id` | Admin | `name`, `email`, `role`; or `role`, `active` | |
| `PUT /settings/templates/:kind` | Admin | `subject`, `body`, `followUp` | |
| `PUT /settings/weights` | Admin | points for each group, each adding up to 100 | |

## Examples

**Login:** `POST /auth/login`

```json
{ "token": "...", "user": { "id": "u1", "name": "Asha Mehta", "email": "admin@example.com", "role": "admin", "active": true } }
```

**A record from the engine**, sent in `POST /records/import`

```json
{
  "id": "hotel-1a2b3c4d5e6f",
  "kind": "hotel",
  "name": "Example Resort",
  "city": "Manali",
  "state": "Himachal Pradesh",
  "website": "https://example.com/",
  "placeId": "places-id-from-google",
  "facts": [
    {
      "key": "outdoor_space",
      "label": "Outdoor space",
      "value": true,
      "sourceUrl": "https://example.com/dining",
      "sourceSentence": "Evening bonfire in our garden.",
      "checkedAt": "2026-12-26T09:00:00Z",
      "status": "confirmed",
      "problem": null
    }
  ],
  "contacts": [
    {
      "id": "hotel-1a2b3c4d5e6f-c1",
      "name": null,
      "role": "Purchase",
      "email": "purchase@example.com",
      "phone": null,
      "status": "verified",
      "sourceUrl": "https://example.com/contact",
      "sourceSentences": ["Purchase department: purchase@example.com"],
      "confirmedByPerson": false,
      "checkedAt": "2026-12-26T09:00:00Z"
    }
  ],
  "score": 65,
  "scoreReasons": [
    { "label": "Bonfire or outdoor dining", "points": 20, "max": 20, "why": "Evening bonfire in our garden.", "sourceUrl": "https://example.com/dining" },
    { "label": "Lawn, terrace, rooftop or garden", "points": 25, "max": 25, "why": "Evening bonfire in our garden.", "sourceUrl": "https://example.com/dining" },
    { "label": "Cold location", "points": 0, "max": 10, "why": "Needs a check: The website does not mention Manali", "sourceUrl": null },
    { "label": "Contact on the official website", "points": 20, "max": 20, "why": "Purchase department: purchase@example.com", "sourceUrl": "https://example.com/contact" },
    { "label": "Luxury property", "points": 0, "max": 15, "why": "Not found on the website", "sourceUrl": null },
    { "label": "New or renovating", "points": 0, "max": 5, "why": "Not found on the website", "sourceUrl": null },
    { "label": "Hosts weddings", "points": 0, "max": 5, "why": "Not found on the website", "sourceUrl": null }
  ],
  "outcome": "suitable",
  "outcomeReason": null,
  "checkedAt": "2026-12-26T09:00:00Z"
}
```

`Saved` is the same record plus the team's work:

```json
{ "stage": "new", "listing": "new", "rejectedReason": null, "ownerId": null, "doNotContact": false, "timeline": [] }
```

**One conversation**, from `GET /conversations`

```json
{
  "id": "cv1", "channel": "email", "contactName": "Purchase", "address": "purchase@example.com",
  "subject": "Fire pits for Example Resort", "recordId": "hotel-1a2b3c4d5e6f", "recordName": "Example Resort",
  "customerId": null, "assigneeId": "u2", "unread": true, "needsReply": true, "interest": null, "optedOut": false, "notes": [],
  "updatedAt": "2026-12-27T05:30:00Z",
  "messages": [
    {
      "id": "m1", "direction": "received", "kind": "human", "from": "purchase@example.com", "to": "sales@metalit.in",
      "bodyText": "Thank you. Please share your prices for 4 fire pits.", "sentAt": "2026-12-27T05:30:00Z", "status": "received"
    }
  ]
}
```

`kind` is `human`, `auto_reply`, `delivery_failed` or `opt_out`. Send plain text in `bodyText`, never HTML.

**A new quote:** `POST /quotes`

```json
{
  "recordId": "hotel-1a2b3c4d5e6f", "customerId": null, "customerName": "Example Resort", "email": "purchase@example.com",
  "items": [{ "product": "Round fire pit", "quantity": 4, "unitPrice": 25000 }],
  "discountPct": 10, "taxPct": 18, "delivery": 4000, "validUntil": "2027-01-25", "notes": ""
}
```

Total: the discount comes off first, then delivery is added, then tax is worked out on both. This example is ₹1,10,920. Ask Metalit's accountant to confirm the tax rule.

## The engine's API

`GET /health` (open, says only that it runs), `GET /status` (limits and which searches are switched on), `POST /searches/preview`, `GET /searches`, `POST /searches`, `GET /searches/:id`, `GET /searches/:id/results`, `POST /searches/:id/stop`, `POST /records/:id/check-again`

Every address except `/health` needs `Authorization: Bearer <Supabase token>`. A search can have the status `queued`, and `ahead` says how many searches come first. With the engine running on your computer, http://localhost:8000/docs lists each one. It is switched off on Render.

```json
{ "query": "Manali, luxury hotels", "kind": "hotel", "cities": ["Manali"], "filters": {}, "limit": 7 }
```

The engine keeps Google's place ID but no other lasting Google content. The saved name is the one written on the hotel's own website, and contacts come only from there. Please keep that rule in your database, because of Google's terms.

## Decide together

1. Who builds orders, invoices and support?
2. Must an admin approve every first email, or can sales send alone?
3. Is the delivery charge taxed, and at what rate?
4. Which email address sends outreach, and who controls the domain?
5. Which cities come first, and who pays for the Google and Brave keys?
6. How long do we keep personal contact details? Ask Metalit to check the DPDP Act.
7. Do we use one Git repo with `web/`, `engine/` and `api/`?

## New: what the small website needs (list for Shreyash)

Found while building Properties. Until these exist, the website shows a note or "Not found".

| Need | Why |
|---|---|
| `GET /leads?q=&city=&priority=&status=&sort=` | Today the filters cover only the loaded rows |
| `meta.total` on lists | To show how many leads there are |
| `organization` inside each `GET /leads` row, if it is not there yet | Today the website may need extra requests to find the names |
| `GET /contacts?organizationId=` | Today the website reads the whole contact list to find one hotel's contacts |
| `sourceUrl` and `sourceSentences` (list of text) on contacts | To show where each contact was found |
| `belongsTo` (`hotel` or `group`) on contacts | Hotel groups list many hotels on one page. `group` means it is not this hotel's own contact |
| `confirmedByPerson` (yes or no), `confirmedBy` (user) and `confirmedAt` on contacts, with a route sales can use | To keep "a person confirmed it" apart from "found on the official website" (`status: verified` from the engine). An import must never set it to yes |
| Reasons in `GET /leads/:id/scores`, such as `[{ "label", "points", "max", "why", "sourceUrl" }]` | To explain the score |
| A `publication` type for organizations | The Publications page is empty without it |
| `POST /imports/research` switched on | To save Research results in Properties |
| A place for sender details: `brandName`, `senderName`, `phone`, `replyEmail`, `website` | Today they stay on one computer |
| On contacts: `whatsappConsentAt` (date), `whatsappConsentHow` (text), `whatsappConsentBy` (user), and a route sales can use to save them | "Open in WhatsApp" stays off without this record. Keep it apart from `consentStatus`, so it never unlocks email approval |
| On leads: `firstEmailAt` (date and time) and `followUpsDone` (0 to 3) in `GET /leads`, and a way to save them. The website already reads these two names | Without them no follow-up can be shown as due, and a finished step cannot be ticked off |
| Reply notes on a lead: `result`, `note`, `at`, `by` | To save what the hotel said. Today only status and priority are saved |
| `remindAt` (date) on leads | For "Not now". Today the user must use their own calendar |
| `GET /customers` and `GET /customers/:id`, made from leads with the status `WON`: `id`, `leadId`, `organization`, `mainContact`, `wonAt`, `owner` | The Customers page stays hidden without it |
| `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id`: `id`, `number`, `customerId`, `leadId`, `items` (`name`, `quantity`, `unitPrice`), `total`, `currency`, `status`, `payment`, `courier`, `trackingNumber`, `createdAt` | The Orders page stays hidden without it |
| A way for sales to report a bounced email | Today only an admin can mark an email as not valid |
| A way for sales to record "do not contact me" for one contact | "Not interested" only marks the lead as lost |
| A place to record an email sent by hand: `leadId`, `contactId`, `subject`, `body`, `sentAt` | Today only the lead status can change. This must not count as an approval or an opt-in |

Please also confirm the exact names of `verificationStatus` and its values in `GET /contacts`, and that a sales user (not only an admin) may `PATCH /leads/:id` with `status` and `priority`.

## New on 30 December 2026: the engine now saves the office data

Leads, emails, calls, inbox, customers, quotes, orders, support and settings are now in the engine, under `/office`. The website no longer waits for these routes from the backend, so the lists above for them are not urgent.

Needed from you:

| What | Why |
|---|---|
| Allow `https://admin.metalit.in` in the backend's CORS setting | Sign in fails at the new address without it |
| Add `https://admin.metalit.in` to Supabase, Authentication, URL Configuration | Password reset links need it |
| Decide together where the final data lives | Properties (your leads) and Leads (the engine) are two lists now |
