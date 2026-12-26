# Metalit Sales frontend integration

For Samiksha · Backend release `f2be611` · 26 December 2026

Start with **login → profile → dashboard**. Keep imports hidden while disabled. Approval records a decision only. There is no send action.

## 1. Connect the frontend

| Setting | Value |
| --- | --- |
| Allowed production origin | https://metalit-sales.vercel.app |
| API base | https://metalitos.onrender.com/api/v1 |
| Supabase project URL | https://ghkxtbakroqoatpuqius.supabase.co |
| Supabase publishable key | Request the project's public browser key from Shreyash |

Install `npm install @supabase/supabase-js`. Set the three values below in the frontend environment and Vercel project. Replace the placeholder before building. The example uses Vite. For Next.js use `NEXT_PUBLIC_` names and direct `process.env.NEXT_PUBLIC_...` references in the browser module.

```dotenv
VITE_API_BASE=https://metalitos.onrender.com/api/v1
VITE_SUPABASE_URL=https://ghkxtbakroqoatpuqius.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<public browser key>
```

Localhost and preview URLs are separate origins. Give Shreyash the exact scheme, host and port for any additional development origin. Use an isolated test backend and matching Supabase project for write tests. Keep database credentials, service-role keys and research keys out of the frontend.

## 2. Sign in and load the dashboard

Save as `api.js`. Use one Supabase client across the app. Supabase handles login and session refresh. Send its current access token to the backend for each request. Use the role from `/me` to decide which controls to show.

```js
import { createClient } from '@supabase/supabase-js'

const base = import.meta.env.VITE_API_BASE
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
)

export async function api(path, { method = 'GET', body, key } = {}) {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session) throw Object.assign(new Error('Sign in required'), { status: 401 })
  const headers = { Authorization: 'Bearer ' + data.session.access_token }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (key) headers['Idempotency-Key'] = key
  const res = await fetch(base + path, { method, headers, body: JSON.stringify(body) })
  if (res.status === 204) return null
  const json = await res.json().catch(() => null)
  if (!res.ok || !json) {
    const e = json?.error
    throw Object.assign(new Error(e?.message || e?.code || 'API request failed'), {
      status: res.status, code: e?.code,
      requestId: res.headers.get('X-Request-Id') || e?.requestId,
      retryAfter: res.headers.get('Retry-After')
    })
  }
  return json
}

export async function login(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  return loadDashboard()
}

export async function loadDashboard() {
  const { data: user } = await api('/me')
  const [summary, ranked, pending] = await Promise.all([
    api('/dashboard/summary'),
    api('/dashboard/ranked-leads?limit=25&offset=0'),
    user.role === 'ADMIN' ? api('/dashboard/pending-approvals') : null
  ])
  return { user, summary, ranked, pending }
}
```

Call `login(email, password)` from the sign-in form. On reload with a session, call `loadDashboard()`. On logout await `supabase.auth.signOut()` and clear cached user and dashboard data. Never log passwords, tokens or request headers.

### Map responses to the UI

All paths below are relative to the API base. Both MEMBER and ADMIN can use member routes. IDs are UUIDs. Here is an illustrative `GET /me` response.

```json
{"data":{"id":"00000000-0000-4000-8000-000000000001","name":"Example User","role":"MEMBER"},"meta":{}}
```

| GET route | UI fields |
| --- | --- |
| `/dashboard/summary` | Cards use `summary.data.organizations`, `contacts`, `leads`, `pendingApprovals`. Chart maps are `leadsByStatus`, `leadsByBand` (includes UNSCORED) and `organizationsByType`. `summary.meta.sendingEnabled` is false. |
| `/dashboard/ranked-leads` | Render `ranked.data` in server order. Rows include id, organization.{id,name,type,city}, score, scoreBand, priority, status, completeness and lastScoredAt. Only scored open leads appear, highest score first. |
| `/dashboard/pending-approvals` | ADMIN only. Rows include id, leadId, contactId, subject, revision and submittedAt. Fetch the full draft before reviewing. Members can see the summary count. |

Dashboard lists and record lists take `?limit=25&offset=0` (limit 1–100, offset 0–100000). Read `meta.limit` and `meta.offset`. No total is supplied. Stop paging on a short page. An empty ranked list can coexist with a positive lead count.

## 3. Records and scoring

For each collection below, members can GET the list, POST a new record, GET `/:id` and PATCH `/:id`. Only ADMIN can DELETE `/:id` (archive, 204 empty). POST returns 201 with the created record in `data`. Send only supported fields and omit unknown optional values.

| Collection | Create fields | Editable fields |
| --- | --- | --- |
| `/organizations` | Required name, city, type. Optional state, website, starCategory (1–5), isLuxury, roomCount, propertyCount, hasOutdoorSpace | Any create field |
| `/contacts` | organizationId and at least one of name, email, phone (E.164). Optional designation | name, designation, phone |
| `/leads` | organizationId, optional priority | priority, status |

Types are `hotel`, `resort`, `villa`, `architect`, `interior_designer`, `hospitality_group`, `property_developer`, `other`. Priorities are LOW, MEDIUM, HIGH, HOT. Lead statuses are NEW, QUALIFIED, CONTACTED, IN_DISCUSSION, WON, LOST.

**Synthetic example for the test environment only.** Save returned IDs for the next step. Manual leads can be scored explicitly.

```js
const post = (path, body) => api(path, { method: 'POST', body })
const { data: org } = await post('/organizations', {
  name: 'Example Stay', city: 'Test City', type: 'hotel', isLuxury: true
})
const organizationId = org.id
const { data: contact } = await post('/contacts', {
  organizationId, name: 'Example Contact', email: 'contact@example.invalid'
})
const { data: lead } = await post('/leads', { organizationId })
const leadId = lead.id
const contactId = contact.id
await post('/lead-contacts', { organizationId, leadId, contactId, isPrimary: true })
await post('/leads/' + leadId + '/rescore')
```

- `POST /lead-contacts` links records belonging to the same organization. isPrimary is optional.
- `GET /leads/:id/scores` returns up to 50 scores, newest first. Refresh rankings after rescoring.
- `POST /leads/rescore` is ADMIN only and accepts `{"ids":["<lead UUID>"]}` with 1–50 IDs.

## 4. Draft and review

Use the linked contact with an email. Generate one key per create action and keep it for retries with the same payload. Disable double clicks while a request is pending.

```js
const key = crypto.randomUUID()
const { data: draft } = await api('/outreach', {
  method: 'POST', key, body: { leadId, contactId }
})
const path = '/outreach/' + draft.id
const { data: edited } = await api(path, {
  method: 'PATCH',
  body: { revision: draft.revision, subject: 'Example subject', body: 'Example draft' }
})
// Run only when the user chooses Submit for review.
async function submitForReview() {
  if (edited.status === 'DRAFT') return api(path + '/submit', { method: 'POST' })
}
```

| Route | Access and behavior |
| --- | --- |
| `GET /outreach?status=DRAFT&offset=0` | Member. Optional status filter, 50 per page, most recently updated first. |
| `GET /outreach/:id` | Member. Read body, status and revision before editing or reviewing. |
| `POST /outreach` | Member. Requires Idempotency-Key (1–128 characters), leadId and contactId. |
| `PATCH /outreach/:id` | Member. Supply revision, single-line subject (1–250) and body (1–10000). Editing increments revision and returns to DRAFT, clearing approval. |
| `POST /outreach/:id/submit` | Member. DRAFT → PENDING_APPROVAL. No body required. |
| `POST /outreach/:id/approve` | ADMIN. Send `{"revision":2}` using the reviewed revision. Result is APPROVED. |
| `POST /outreach/:id/reject` | ADMIN. Send revision and reason (1–500 characters). Result is REJECTED. |

Approval requires an unchanged, verified, unsuppressed email and documented opt-in. Show the reason for a blocked approval. Never infer consent from a public listing. The following controls are ADMIN only.

- `PATCH /contacts/:id/verification` takes email, verificationMethod and verificationStatus (`verified` or `invalid`).
- `PATCH /contacts/:id/basis` takes contactBasis and consentStatus (`OPTED_IN` or `OPTED_OUT`).
- `POST /suppressions` takes email and reason. Returns 204. Refresh affected drafts.

## 5. Imports are gated

Keep import controls hidden until the backend owner confirms enablement. Disabled routes return 404. The research engine runs server-side. Never put its key in the browser.

- `POST /imports/research` accepts ADMIN bearer auth or server-side research credentials. JSON only, Idempotency-Key required. Use the separate research data contract. Reuse the same key and payload on retries. Imported leads are scored automatically.
- `GET /imports/review?offset=0` lists unresolved rows for ADMIN, 50 at a time.
- `POST /imports/review/:id/resolve` takes `{"action":"skip"}`, `{"action":"create"}` or `{"action":"merge","targetId":"<UUID>"}` for ADMIN.

## 6. Handle failures and verify the connection

Read `error.code` first. Some routes return only that field. Example for an expired or missing session

```json
{"error":{"code":"UNAUTHORIZED","message":"Authentication required","details":[],"requestId":"example-request"}}
```

| Result | Frontend action |
| --- | --- |
| 400, 413, 415 | Check field names and UUIDs, keep JSON under 2 MB and set Content-Type to application/json. |
| 401 | Refresh the session once or prompt for login. Avoid retry loops. |
| 403 | Check the role and account activation. Hide restricted controls. |
| 404 | Check the route, record and feature availability. |
| 409 | Read the conflict code. For STALE_REVISION, reload and review changes before retrying. |
| 429 | Respect Retry-After. Avoid aggressive polling. |
| 500, 503 or network failure | Keep unsaved edits. Offer a retry and report the route, status and request ID. Avoid automatic write retries. |

**Browser acceptance check** on the deployed frontend

1. Sign in as MEMBER. Confirm GET /me, summary and ranked leads return 200 in Network. No pending-approvals request should fire.
2. Reload and verify the same account appears. Empty responses should show a clear empty state. Sign out and confirm cached rows disappear.
3. Have an ADMIN verify the separate approval queue. Exercise record creation through approval only with synthetic data in the test environment. Confirm no message is sent.
4. For connection problems, check public GET `/health` and `/health/db` at the backend root, outside `/api/v1`. Verify the browser Origin matches the allowlist and preflight permits Authorization.

The live health and CORS checks passed. Signed-in browser behavior remains to be verified with the frontend.
