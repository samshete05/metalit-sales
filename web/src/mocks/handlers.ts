import { delay, http, HttpResponse, type HttpHandler, type PathParams } from 'msw'
import { engineUrl, isLive } from '@/lib/config'
import { score } from '@/lib/score'
import type { CallOutcome, Hit, Priced, Role, SearchInput, User, Weights } from '@/types/domain'
import { iso, judge, uid } from './build'
import { db, persist, resetDb } from './db'
import {
  approve, decide, demoSearch, draftFor, editDraft, Fail, find, importRecords, log, orderFromQuote, progress, receive, reject, reply, resultsOf,
  sendDraft, setQuoteStatus, setStage, showDraft, stopFollowUps, submitDraft, summary, tick, updateOrder,
} from './logic'
import { understand } from './understand'

/** The fake API. It answers in the browser until Shreyash's backend is connected. */
export const DEMO_PASSWORD = 'demo1234'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = { p: Record<string, string>; q: URLSearchParams; body: any; user: User }
type Work = (c: Ctx) => unknown
const sales: Role[] = ['admin', 'sales']
const all: Role[] = ['admin', 'sales', 'support']
const admin: Role[] = ['admin']

function currentUser(req: Request): User {
  const id = /^Bearer demo\.(.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1]
  const user = db.settings.users.find((u) => u.id === id && u.active)
  if (!user) throw new Fail(401, 'Please sign in')
  return user
}

type Method = 'get' | 'post' | 'put' | 'patch'
function on(method: Method, path: string, roles: Role[] | null, work: Work, base = '/api'): HttpHandler {
  return http[method](base + path, async ({ request, params }) => {
    await delay(import.meta.env.MODE === 'test' ? 0 : 120)
    try {
      tick(db)
      const user = roles ? currentUser(request) : (null as unknown as User)
      if (roles && !roles.includes(user.role)) throw new Fail(403, 'Your role cannot do this')
      const body = method === 'get' ? {} : await request.json().catch(() => ({}))
      const p = Object.fromEntries(Object.entries(params as PathParams).map(([k, v]) => [k, String(v)]))
      const out = await work({ p, q: new URL(request.url).searchParams, body, user })
      persist()
      return HttpResponse.json((out ?? { ok: true }) as object)
    } catch (e) {
      if (e instanceof Fail) return HttpResponse.json({ detail: e.message }, { status: e.status })
      console.error(e)
      return HttpResponse.json({ detail: 'The fake API had a problem' }, { status: 500 })
    }
  })
}

const need = (v: unknown, message: string) => {
  const s = String(v ?? '').trim()
  if (!s) throw new Fail(422, message)
  return s
}
const priced = (b: Priced): Priced => {
  const items = (b.items ?? []).map((i) => ({ product: need(i.product, 'Name each product'), quantity: Number(i.quantity), unitPrice: Number(i.unitPrice) }))
  const range = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max
  if (!items.length || items.some((i) => !Number.isInteger(i.quantity) || i.quantity < 1 || !range(i.unitPrice, 1e9))) throw new Fail(422, 'Check the quantity and price of each product')
  const [discountPct, taxPct, delivery] = [Number(b.discountPct), Number(b.taxPct), Number(b.delivery)]
  if (!range(discountPct, 100) || !range(taxPct, 100) || !range(delivery, 1e8)) throw new Fail(422, 'Check the discount, tax and delivery charge')
  return { items, discountPct, taxPct, delivery }
}
const record = (id: string) => find(db.records, id, 'Record')
const owner = (id: string | null) => (id ? find(db.settings.users, id, 'User').name : 'nobody')

const backend: HttpHandler[] = [
  /* Login */
  on('post', '/auth/login', null, ({ body }) => {
    const u = db.settings.users.find((x) => x.email.toLowerCase() === String(body.email).trim().toLowerCase())
    if (!u || body.password !== DEMO_PASSWORD) throw new Fail(401, 'Wrong email or password')
    if (!u.active) throw new Fail(403, 'This account is switched off')
    return { token: `demo.${u.id}`, user: u }
  }),
  on('post', '/auth/reset-password', null, ({ body }) => void need(body.email, 'Type your email')),
  on('get', '/auth/me', all, ({ user }) => user),

  /* Home, search, notifications */
  on('get', '/summary', all, ({ user }) => summary(db, user)),
  on('get', '/team', all, () => db.settings.users.filter((u) => u.active).map(({ id, name, role }) => ({ id, name, role }))),
  on('get', '/notifications', all, () => db.notices),
  on('post', '/notifications/read', all, () => db.notices.forEach((n) => (n.read = true))),
  on('get', '/find', all, ({ q, user }) => {
    const text = (q.get('q') ?? '').trim().toLowerCase()
    if (text.length < 2) return []
    const has = (...v: (string | null)[]) => v.some((x) => x?.toLowerCase().includes(text))
    const hits: Hit[] = [
      ...(user.role === 'support' ? [] : db.records.filter((r) => has(r.name, r.city)).map((r) => ({
        type: { hotel: 'Lead', event: 'Event', magazine: 'Magazine' }[r.kind], label: r.name, detail: r.city ?? '', link: `/${r.kind === 'hotel' ? 'leads' : 'events'}/${r.id}`,
      }))),
      ...db.customers.filter((c) => has(c.name, c.city)).map((c) => ({ type: 'Customer', label: c.name, detail: c.city, link: `/customers/${c.id}` })),
      ...db.orders.filter((o) => has(o.number, o.customerName)).map((o) => ({ type: 'Order', label: o.number, detail: o.customerName, link: `/orders/${o.id}` })),
      ...db.tickets.filter((t) => has(t.number, t.subject)).map((t) => ({ type: 'Issue', label: t.subject, detail: t.customerName, link: `/support/${t.id}` })),
    ]
    return hits.slice(0, 8)
  }),

  /* Saved records */
  on('post', '/records/import', sales, ({ body }) => importRecords(db, body.records)),
  on('get', '/records/:id', sales, ({ p }) => record(p.id)),
  on('get', '/leads', sales, () => db.records.filter((r) => r.kind === 'hotel')),
  on('patch', '/leads/assign', sales, ({ body, user }) => {
    for (const id of body.ids as string[]) {
      const r = record(id)
      r.ownerId = body.ownerId || null
      log(r, 'note', `Assigned to ${owner(r.ownerId)}`, user.name)
    }
  }),
  on('post', '/leads/:id/approve', sales, ({ p, user }) => approve(record(p.id), user)),
  on('post', '/leads/:id/reject', sales, ({ p, body, user }) => reject(db, record(p.id), body.reason, user)),
  on('post', '/records/:id/notes', sales, ({ p, body, user }) => log(record(p.id), 'note', need(body.text, 'Write a note'), user.name)),
  on('get', '/events', sales, () => db.records.filter((r) => r.kind !== 'hotel')),
  on('patch', '/events/:id', sales, ({ p, body, user }) => {
    const r = record(p.id)
    if (body.listing === 'rejected') r.rejectedReason = need(body.reason, 'Give a reason')
    r.listing = body.listing
    log(r, 'stage', `Marked as ${body.listing}${body.reason ? `: ${body.reason}` : ''}`, user.name)
  }),

  /* Review */
  on('get', '/reviews', sales, () => db.reviews.filter((r) => r.status === 'open')),
  on('post', '/reviews/:id/decision', sales, ({ p, body, user }) => decide(db, p.id, body, user)),

  /* Outreach */
  on('get', '/drafts', sales, () => db.drafts.map((d) => showDraft(db, d))),
  on('get', '/records/:id/draft', sales, ({ p, user }) => showDraft(db, draftFor(db, p.id, user))),
  on('put', '/records/:id/draft', sales, ({ p, body, user }) => {
    const d = draftFor(db, p.id, user)
    editDraft(d, body)
    return showDraft(db, d)
  }),
  on('post', '/records/:id/draft/submit', sales, ({ p, user }) => submitDraft(db, draftFor(db, p.id, user), user)),
  on('post', '/records/:id/draft/send', admin, ({ p, body, user }) => sendDraft(db, draftFor(db, p.id, user), user, body.sendAt)),
  on('get', '/sequences', sales, () => db.sequences),
  on('patch', '/sequences/:id', sales, ({ p, body }) => {
    const s = find(db.sequences, p.id, 'Sequence')
    if (s.status !== 'active' && s.status !== 'paused') throw new Fail(409, 'This sequence has ended')
    Object.assign(s, body.status === 'paused' ? { status: 'paused', reason: 'Paused by the team' } : { status: 'active', reason: null })
  }),
  on('get', '/calls', sales, () => db.calls),
  on('post', '/calls', sales, ({ body }) => {
    const r = record(body.recordId)
    if (r.doNotContact) throw new Fail(409, 'They asked not to be contacted.')
    const c = r.contacts.find((x) => x.phone)
    if (!c?.phone) throw new Fail(409, 'No phone number was found')
    if (!db.calls.some((x) => x.recordId === r.id && x.nextCallAt))
      db.calls.unshift({ id: uid('cl'), recordId: r.id, recordName: r.name, contactName: c.name ?? c.role, phone: c.phone, nextCallAt: iso(), log: [] })
  }),
  on('post', '/calls/:id/outcome', sales, ({ p, body, user }) => {
    const c = find(db.calls, p.id, 'Call')
    const outcome = need(body.outcome, 'Choose what happened') as CallOutcome
    c.log.unshift({ at: iso(), by: user.name, outcome, note: String(body.note ?? '') })
    c.nextCallAt = body.nextCallAt || null
    const r = record(c.recordId!)
    log(r, 'call', `Call: ${outcome.replaceAll('_', ' ')}${body.note ? `. ${body.note}` : ''}`, user.name)
    if (outcome === 'interested' && r.kind === 'hotel' && r.stage !== 'won') setStage(r, 'interested', user.name)
    if (outcome === 'interested') stopFollowUps(db, r.id, 'Interested on a call')
  }),

  /* Inbox */
  on('get', '/conversations', all, () => [...db.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))),
  on('patch', '/conversations/:id', all, ({ p, body, user }) => {
    const c = find(db.conversations, p.id, 'Conversation')
    if (body.unread === false) c.unread = false
    if ('assigneeId' in body) c.assigneeId = body.assigneeId || null
    if (body.recordId) {
      const r = record(body.recordId)
      Object.assign(c, { recordId: r.id, recordName: r.name })
      if (c.optedOut) r.doNotContact = true
      if (c.messages.some((m) => m.direction === 'received')) stopFollowUps(db, r.id, 'Resort replied')
      log(r, 'reply', `Message from ${c.contactName} linked to this lead`, user.name)
    }
    if (body.interest) {
      c.interest = body.interest
      c.needsReply = c.needsReply && body.interest === 'interested'
      const r = db.records.find((x) => x.id === c.recordId)
      if (r?.kind === 'hotel' && r.stage !== 'won') setStage(r, body.interest === 'interested' ? 'interested' : 'lost', user.name, body.interest === 'interested' ? undefined : 'Not interested')
      if (body.interest === 'not_interested') stopFollowUps(db, c.recordId, 'Not interested')
    }
  }),
  on('post', '/conversations/:id/replies', all, ({ p, body, user }) => reply(db, find(db.conversations, p.id, 'Conversation'), body.text, user)),
  on('post', '/conversations/:id/notes', all, ({ p, body, user }) =>
    void find(db.conversations, p.id, 'Conversation').notes.push({ id: uid('nt'), text: need(body.text, 'Write a note'), by: user.name, at: iso() })),

  /* Customers, quotes, orders */
  on('get', '/customers', all, () => db.customers),
  on('get', '/customers/:id', all, ({ p }) => {
    const customer = find(db.customers, p.id, 'Customer')
    const mine = (x: { customerId: string | null }) => x.customerId === customer.id
    return {
      customer, orders: db.orders.filter(mine), tickets: db.tickets.filter(mine), quotes: db.quotes.filter(mine),
      conversations: db.conversations.filter((c) => mine(c) || (c.recordId && c.recordId === customer.recordId)),
    }
  }),
  on('patch', '/customers/:id', all, ({ p, body }) => {
    const c = find(db.customers, p.id, 'Customer')
    const { name, city, contactName, email, phone, address } = body
    Object.assign(c, { name: need(name, 'Type a name'), city, contactName, email: need(email, 'Type an email'), phone, address })
    for (const o of db.orders) if (o.customerId === c.id) o.customerName = c.name
    for (const t of db.tickets) if (t.customerId === c.id) t.customerName = c.name
  }),
  on('get', '/quotes/:id', sales, ({ p }) => find(db.quotes, p.id, 'Quote')),
  on('post', '/quotes', sales, ({ body, user }) => {
    if (!body.validUntil || body.validUntil < iso().slice(0, 10)) throw new Fail(422, 'Choose a date in the future')
    const quote = {
      ...priced(body), id: uid('q'), number: `Q-${db.counters.quote++}`, recordId: body.recordId || null, customerId: body.customerId || null,
      customerName: need(body.customerName, 'Type the customer name'), email: need(body.email, 'Type an email'), validUntil: body.validUntil,
      notes: String(body.notes ?? ''), status: 'draft' as const, orderId: null, createdAt: iso(),
    }
    db.quotes.unshift(quote)
    const r = db.records.find((x) => x.id === quote.recordId)
    if (r) log(r, 'note', `Quote ${quote.number} created`, user.name)
    return quote
  }),
  on('patch', '/quotes/:id', sales, ({ p, body, user }) => setQuoteStatus(db, find(db.quotes, p.id, 'Quote'), body.status, user)),
  on('post', '/quotes/:id/order', sales, ({ p, user }) => orderFromQuote(db, find(db.quotes, p.id, 'Quote'), user)),
  on('get', '/orders', all, () => db.orders),
  on('get', '/orders/:id', all, ({ p }) => {
    const order = find(db.orders, p.id, 'Order')
    return { order, customer: find(db.customers, order.customerId, 'Customer') }
  }),
  on('patch', '/orders/:id', all, ({ p, body, user }) => updateOrder(find(db.orders, p.id, 'Order'), body, user)),
  on('post', '/orders/:id/invoice', all, ({ p, user }) => {
    const o = find(db.orders, p.id, 'Order')
    if (o.status === 'cancelled') throw new Fail(409, 'A cancelled order cannot have an invoice')
    if (o.invoice) throw new Fail(409, 'This order already has an invoice')
    o.invoice = { number: `INV-${db.counters.invoice++}`, date: iso() }
    o.history.unshift({ text: `Invoice ${o.invoice.number} created`, by: user.name, at: iso() })
  }),

  /* Support */
  on('get', '/tickets', all, () => db.tickets),
  on('get', '/tickets/:id', all, ({ p }) => find(db.tickets, p.id, 'Issue')),
  on('post', '/tickets', all, ({ body }) => {
    const c = find(db.customers, body.customerId, 'Customer')
    const o = body.orderId ? find(db.orders, body.orderId, 'Order') : null
    const t = {
      id: uid('tk'), number: `S-${db.counters.ticket++}`, customerId: c.id, customerName: c.name, orderId: o?.id ?? null, orderNumber: o?.number ?? null,
      subject: need(body.subject, 'Type a subject'), priority: body.priority ?? 'normal', status: 'open' as const, assigneeId: null, createdAt: iso(),
      messages: [{ id: uid('tm'), from: 'customer' as const, author: c.contactName || c.name, text: need(body.text, 'Describe the problem'), at: iso() }],
    }
    db.tickets.unshift(t)
    return t
  }),
  on('patch', '/tickets/:id', all, ({ p, body }) => {
    const t = find(db.tickets, p.id, 'Issue')
    if (body.priority) t.priority = body.priority
    if (body.status) t.status = body.status
    if ('assigneeId' in body) t.assigneeId = body.assigneeId || null
  }),
  on('post', '/tickets/:id/replies', all, ({ p, body, user }) =>
    void find(db.tickets, p.id, 'Issue').messages.push({ id: uid('tm'), from: 'team', author: user.name, text: need(body.text, 'Write a reply'), at: iso() })),

  /* Settings */
  on('get', '/settings', admin, () => db.settings),
  on('post', '/users', admin, ({ body }) => {
    const email = need(body.email, 'Type an email').toLowerCase()
    if (db.settings.users.some((u) => u.email.toLowerCase() === email)) throw new Fail(409, 'This email already has an account')
    db.settings.users.push({ id: uid('u'), name: need(body.name, 'Type a name'), email, role: body.role, active: true })
  }),
  on('patch', '/users/:id', admin, ({ p, body, user }) => {
    const u = find(db.settings.users, p.id, 'User')
    if (u.id === user.id) throw new Fail(409, 'You cannot change your own access')
    if (body.role) u.role = body.role
    if (typeof body.active === 'boolean') u.active = body.active
  }),
  on('put', '/settings/templates/:kind', admin, ({ p, body }) => {
    const t = db.settings.templates.find((x) => x.kind === p.kind)
    if (!t) throw new Fail(404, 'Template not found')
    Object.assign(t, { subject: need(body.subject, 'Write a subject'), body: need(body.body, 'Write a message'), followUp: need(body.followUp, 'Write a follow-up') })
  }),
  on('put', '/settings/weights', admin, ({ body }) => {
    const w = body as Weights
    for (const [kind, rules] of Object.entries(w)) {
      const values = Object.values(rules)
      if (values.some((v) => !Number.isInteger(v) || v < 0) || values.reduce((a, b) => a + b, 0) !== 100) throw new Fail(422, `The ${kind} points must add up to 100`)
    }
    db.settings.weights = w
    for (const r of db.records) Object.assign(r, judge(score(r, w)))
  }),
]

/* The demo copy of the Python engine. In live mode the real engine answers instead. */
const searches: HttpHandler[] = [
  on('get', '/status', null, () => ({ ok: true, google: false, brave: false, llm: 'demo' }), engineUrl),
  on('post', '/searches/preview', null, ({ body }) => understand(body.query, body.kind, body.filters), engineUrl),
  on('get', '/searches', null, () => db.searches.map((s) => progress(s)), engineUrl),
  on('post', '/searches', null, ({ body }) => {
    const input = body as SearchInput
    const seen = understand(input.query, input.kind, input.filters)
    if (!input.cities.length && input.kind !== 'magazine' && seen.interpretation !== 'name') throw new Fail(422, 'Choose at least one city')
    const { query, kind, cities, filters, limit } = input
    const s = demoSearch({ query, kind, cities, filters, limit }, seen.interpretation === 'name' ? query : null)
    db.searches.unshift(s)
    return progress(s)
  }, engineUrl),
  on('get', '/searches/:id', null, ({ p }) => progress(find(db.searches, p.id, 'Search')), engineUrl),
  on('get', '/searches/:id/results', null, ({ p }) => resultsOf(find(db.searches, p.id, 'Search')), engineUrl),
  on('post', '/searches/:id/stop', null, ({ p }) => {
    const s = find(db.searches, p.id, 'Search')
    if (progress(s).status === 'running') s.stoppedAt = Date.now()
    return progress(s)
  }, engineUrl),
  on('post', '/records/:id/check-again', null, ({ p }) => {
    const { stage: _s, listing: _l, rejectedReason: _r, ownerId: _o, doNotContact: _d, timeline: _t, ...r } = record(p.id)
    const checkedAt = iso()
    return { ...r, checkedAt, facts: r.facts.map((f) => ({ ...f, checkedAt })), contacts: r.contacts.map((c) => ({ ...c, checkedAt })) }
  }, engineUrl),
]

/* Development tools. They are not part of a production build. */
const devTools: HttpHandler[] = [
  on('post', '/dev/login-as', null, ({ body }) => {
    const u = db.settings.users.find((x) => x.role === body.role && x.active)
    if (!u) throw new Fail(404, 'No active user has this role')
    return { token: `demo.${u.id}`, user: u }
  }),
  on('post', '/dev/simulate-reply', all, ({ body }) => {
    if (body.kind === 'unmatched') {
      const c = {
        id: uid('cv'), channel: 'email' as const, contactName: 'Unknown sender', address: `guest${db.conversations.length}@example.com`, subject: 'Enquiry', recordId: null,
        recordName: null, customerId: null, assigneeId: null, unread: true, needsReply: true, interest: null, optedOut: false, notes: [], messages: [], updatedAt: iso(),
      }
      db.conversations.unshift(c)
      return receive(db, c, 'human', 'Do you make fire pits for a rooftop?')
    }
    const c = db.conversations.find((x) => (body.conversationId ? x.id === body.conversationId : x.recordId === body.recordId && x.channel === 'email'))
    if (!c || !c.messages.some((m) => m.status !== 'scheduled')) throw new Fail(409, 'Send an email first')
    receive(db, c, body.kind)
  }),
  on('post', '/dev/reset', null, () => resetDb()),
]

export const handlers = [...backend, ...(isLive ? [] : searches), ...(import.meta.env.DEV ? devTools : [])]
