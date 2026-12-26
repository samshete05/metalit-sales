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

**Later, put the engine behind your backend.** The website now calls the engine directly, and the engine has no login. That is fine on one computer only. Before going online, add the `/searches` addresses to your backend and let it call the engine.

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
      "checkedAt": "2026-12-26T09:00:00Z"
    }
  ],
  "score": 50,
  "scoreReasons": [
    { "label": "Outdoor space", "points": 30, "max": 30 },
    { "label": "Cold location", "points": 0, "max": 20 },
    { "label": "Luxury property", "points": 0, "max": 20 },
    { "label": "Verified contact", "points": 20, "max": 20 },
    { "label": "Buying signal", "points": 0, "max": 10 }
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

`GET /health`, `POST /searches/preview`, `GET /searches`, `POST /searches`, `GET /searches/:id`, `GET /searches/:id/results`, `POST /searches/:id/stop`, `POST /records/:id/check-again`

With the engine running, open http://localhost:8000/docs to see and try each one.

```json
{ "query": "Manali, luxury hotels", "kind": "hotel", "cities": ["Manali"], "filters": {}, "limit": 7 }
```

The engine keeps Google's place ID but no other lasting Google content. Names are confirmed on the hotel's own website, and contacts come only from there. Please keep that rule in your database, because of Google's terms.

## Decide together

1. Who builds orders, invoices and support?
2. Must an admin approve every first email, or can sales send alone?
3. Is the delivery charge taxed, and at what rate?
4. Which email address sends outreach, and who controls the domain?
5. Which cities come first, and who pays for the Google and Brave keys?
6. How long do we keep personal contact details? Ask Metalit to check the DPDP Act.
7. Do we use one Git repo with `web/`, `engine/` and `api/`?
