import { score } from '@/lib/score'
import { totals } from '@/lib/utils'
import type {
  Conversation, Draft, Message, Order, Quote, QuoteStatus, ReplyKind, ResearchRecord, Review, Saved, Search, SearchInput, Summary, User,
} from '@/types/domain'
import { DAY, demoResults, iso, judge, save, uid } from './build'
import type { Db } from './db'

/** The rules that Shreyash's backend must follow. They are plain functions, so the tests can run them. */
export class Fail extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const SENDER = 'sales@metalit.example.com'
/** Time between "Approve and send" and the email leaving, so a mistake can still be seen. */
export const SEND_DELAY = 4000

export function find<T extends { id: string }>(list: T[], id: string | null | undefined, what: string): T {
  const x = list.find((i) => i.id === id)
  if (!x) throw new Fail(404, `${what} not found`)
  return x
}
export const log = (r: Saved, type: Saved['timeline'][number]['type'], text: string, by: string, at = iso()) =>
  void r.timeline.unshift({ id: uid('t'), type, text, by, at })
const notify = (db: Db, text: string, link: string) => {
  db.notices.unshift({ id: uid('n'), text, link, at: iso(), read: false })
  db.notices.length = Math.min(db.notices.length, 30)
}

/* ---------- Records and review ---------- */

export function reviewsFor(r: ResearchRecord): Review[] {
  const base = { recordId: r.id, recordName: r.name, kind: r.kind, city: r.city, status: 'open' as const }
  return [
    ...r.facts.filter((f) => f.status === 'doubtful').map((f) => ({
      ...base, id: `rv-${r.id}-${f.key}`, target: { type: 'fact' as const, key: f.key }, label: f.label,
      value: f.value === true ? 'Yes' : f.value === false ? 'No' : String(f.value ?? ''), sentence: f.sourceSentence, sourceUrl: f.sourceUrl,
      checkedAt: f.checkedAt, problem: f.problem ?? 'Needs a person to check it',
    })),
    ...r.contacts.filter((c) => c.status === 'likely').map((c) => ({
      ...base, id: `rv-${c.id}`, target: { type: 'contact' as const, key: c.id }, label: 'Contact', value: c.email ?? c.phone ?? '',
      sentence: null, sourceUrl: c.sourceUrl, checkedAt: c.checkedAt, problem: 'The contact could not be fully confirmed',
    })),
  ]
}

/** Save engine results. Saving the same place again refreshes its facts and keeps the team's own work. */
export function importRecords(db: Db, incoming: ResearchRecord[]) {
  for (const raw of incoming) {
    const old = db.records.find((x) => x.id === raw.id)
    // A new check must not undo what a person already decided in Review.
    const decided = (key: string) => db.reviews.some((v) => v.recordId === raw.id && v.status !== 'open' && v.target.key === key)
    const facts = raw.facts.map((f) => (f.status === 'doubtful' && decided(f.key) && old?.facts.find((x) => x.key === f.key)) || f)
    const contacts = raw.contacts.map((c) => (c.status === 'likely' && decided(c.id) && old?.contacts.find((x) => x.id === c.id && x.email === c.email)) || c)
    const r = judge(score({ ...raw, facts, contacts }, db.settings.weights))
    if (old) {
      if (old.checkedAt === r.checkedAt) continue
      Object.assign(old, r)
      log(old, 'check', `Checked again. Score ${r.score}.`, 'Research engine')
    } else db.records.unshift(save(r))
    db.reviews = [...db.reviews.filter((v) => v.recordId !== r.id || v.status !== 'open'), ...reviewsFor(r)]
  }
}

export function decide(db: Db, id: string, d: { action: 'accept' | 'correct' | 'reject'; value?: string; reason?: string }, user: User) {
  const v = find(db.reviews, id, 'Review item')
  if (v.status !== 'open') throw new Fail(409, 'Someone has already checked this')
  const r = find(db.records, v.recordId, 'Record')
  const value = d.value?.trim() ?? ''
  if (d.action === 'correct' && !value) throw new Fail(422, 'Type the correct value')
  if (d.action === 'reject' && !d.reason?.trim()) throw new Fail(422, 'Give a reason')
  if (v.target.type === 'fact') {
    const f = r.facts.find((x) => x.key === v.target.key)!
    const yesNo = typeof f.value === 'boolean'
    if (d.action === 'reject') Object.assign(f, { status: 'not_found', value: null })
    else Object.assign(f, { status: 'confirmed', ...(d.action === 'correct' ? { value: yesNo ? /^y/i.test(value) : value } : {}) })
    f.problem = null
  } else {
    const c = r.contacts.find((x) => x.id === v.target.key)!
    if (d.action === 'reject') c.status = 'unverified'
    else {
      if (d.action === 'correct') {
        const mail = value.includes('@')
        if (mail ? !/^\S+@\S+\.\S+$/.test(value) : value.replace(/\D/g, '').length < 10) throw new Fail(422, 'Type a full email address or phone number')
        c[mail ? 'email' : 'phone'] = value
      }
      c.status = 'verified'
    }
  }
  v.status = d.action === 'accept' ? 'accepted' : d.action === 'correct' ? 'corrected' : 'rejected'
  Object.assign(r, judge(score(r, db.settings.weights)))
  const did = { accept: 'accepted', correct: `corrected to "${value}"`, reject: `rejected: ${d.reason}` }[d.action]
  log(r, 'check', `${v.label} ${did}. Score ${r.score}.`, user.name)
}

export function setStage(r: Saved, stage: Saved['stage'], by: string, reason?: string) {
  if (r.stage === stage) return
  r.stage = stage
  if (reason) r.rejectedReason = reason
  log(r, 'stage', `Stage changed to ${stage}${reason ? `: ${reason}` : ''}`, by)
}
export function approve(r: Saved, user: User) {
  if (r.stage !== 'new' && r.stage !== 'lost') throw new Fail(409, 'This lead is already approved')
  r.rejectedReason = null
  setStage(r, 'approved', user.name)
}
export function reject(db: Db, r: Saved, reason: string, user: User) {
  if (!reason?.trim()) throw new Fail(422, 'Give a reason')
  if (r.stage === 'won') throw new Fail(409, 'This lead is already a customer')
  setStage(r, 'lost', user.name, reason)
  stopFollowUps(db, r.id, 'Lead rejected')
  // A rejected lead must not be emailed by an old draft.
  db.drafts = db.drafts.filter((d) => d.recordId !== r.id || d.status === 'sent')
}

/* ---------- Outreach ---------- */

export function blockedReason(r: Saved, contactId: string | null): string | null {
  if (r.doNotContact) return 'They asked not to be contacted.'
  if (r.kind === 'hotel' && r.stage === 'lost') return 'This lead was rejected.'
  if (r.kind === 'hotel' && r.stage === 'new') return 'Approve the lead first.'
  const c = r.contacts.find((x) => x.id === contactId)
  if (!c?.email) return 'Choose a contact with an email address.'
  if (c.status !== 'verified') return 'This contact is not verified. Check it in Review first.'
  return null
}
export const showDraft = (db: Db, d: Draft): Draft => {
  const r = find(db.records, d.recordId, 'Record')
  return { ...d, recordName: r.name, blocked: d.status === 'draft' || d.status === 'waiting' ? blockedReason(r, d.contactId) : null }
}
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k] ?? '')

export function draftFor(db: Db, recordId: string, user: User): Draft {
  const old = db.drafts.find((d) => d.recordId === recordId)
  if (old) return old
  const r = find(db.records, recordId, 'Record')
  const t = db.settings.templates.find((x) => x.kind === r.kind)!
  const outdoor = r.facts.find((f) => f.key === 'outdoor_space' && f.status === 'confirmed' && f.value === true)
  const values = {
    name: r.name, city: r.city ?? '', sender: user.name,
    fact: outdoor?.sourceSentence ? `On your website we read: "${outdoor.sourceSentence}"` : 'We saw your property online.',
  }
  const contact = r.contacts.find((c) => c.status === 'verified' && c.email) ?? r.contacts.find((c) => c.email)
  const draft: Draft = {
    id: uid('d'), recordId, recordName: r.name, kind: r.kind, contactId: contact?.id ?? null, subject: fill(t.subject, values),
    body: fill(t.body, values), followUps: [4, 9].map((day) => ({ id: uid('f'), day, body: fill(t.followUp, values) })), status: 'draft',
    sendAt: null, author: user.name, updatedAt: iso(), blocked: null,
  }
  db.drafts.unshift(draft)
  return draft
}

export function editDraft(d: Draft, change: Partial<Draft>) {
  if (d.status === 'scheduled' || d.status === 'sent') throw new Fail(409, 'This email has already been sent or scheduled')
  const { contactId = d.contactId, subject = d.subject, body = d.body, followUps = d.followUps } = change
  if (!subject.trim() || !body.trim()) throw new Fail(422, 'Write a subject and a message')
  // An edit after "Send for approval" must be approved again.
  Object.assign(d, { contactId, subject, body, followUps, status: 'draft', updatedAt: iso() })
}
export function submitDraft(db: Db, d: Draft, user: User) {
  const r = find(db.records, d.recordId, 'Record')
  const why = blockedReason(r, d.contactId)
  if (why) throw new Fail(409, why)
  if (d.status !== 'draft') throw new Fail(409, 'This email is not a draft')
  d.status = 'waiting'
  log(r, 'email', 'Email sent for approval', user.name)
  notify(db, `Email to ${r.name} needs approval`, `/outreach?draft=${d.recordId}`)
}
export function sendDraft(db: Db, d: Draft, user: User, sendAt?: string | null) {
  if (user.role !== 'admin') throw new Fail(403, 'An admin must approve this email')
  if (d.status === 'scheduled' || d.status === 'sent') throw new Fail(409, 'This email has already been sent or scheduled')
  const r = find(db.records, d.recordId, 'Record')
  const why = blockedReason(r, d.contactId)
  if (why) throw new Fail(409, why)
  const contact = r.contacts.find((c) => c.id === d.contactId)!
  const at = sendAt ? Date.parse(sendAt) : Date.now() + SEND_DELAY
  if (!Number.isFinite(at) || at < Date.now()) throw new Fail(422, 'Choose a time in the future')
  const when = new Date(at).toISOString()
  Object.assign(d, { status: 'scheduled', sendAt: when })
  const c: Conversation = {
    id: uid('cv'), channel: 'email', contactName: contact.name ?? contact.role, address: contact.email!, subject: d.subject, recordId: r.id,
    recordName: r.name, customerId: null, assigneeId: r.ownerId ?? user.id, unread: false, needsReply: false, interest: null, optedOut: false,
    notes: [], updatedAt: iso(),
    messages: [{ id: uid('m'), direction: 'sent', kind: 'human', from: SENDER, to: contact.email!, bodyText: d.body, sentAt: when, status: 'scheduled' }],
  }
  db.conversations.unshift(c)
  if (d.followUps.length)
    db.sequences.unshift({
      id: uid('sq'), recordId: r.id, recordName: r.name, conversationId: c.id, status: 'active', reason: null,
      steps: d.followUps.map((f) => ({ id: f.id, body: f.body, dueAt: new Date(at + f.day * DAY).toISOString(), status: 'waiting' })),
    })
  log(r, 'email', `Email to ${contact.email} scheduled`, user.name)
}

export function stopFollowUps(db: Db, recordId: string | null, reason: string) {
  for (const s of db.sequences)
    if (s.recordId === recordId && (s.status === 'active' || s.status === 'paused')) {
      s.status = 'stopped'
      s.reason = reason
      for (const x of s.steps) if (x.status === 'waiting') x.status = 'cancelled'
    }
}

/** Does the work that a backend job would do: sends emails whose time has come. */
export function tick(db: Db, now = Date.now()) {
  for (const c of db.conversations)
    for (const m of c.messages)
      if (m.status === 'scheduled' && Date.parse(m.sentAt) <= now) {
        m.status = 'sent'
        c.updatedAt = m.sentAt
        const r = db.records.find((x) => x.id === c.recordId)
        const d = db.drafts.find((x) => x.recordId === c.recordId && x.status === 'scheduled')
        if (d) d.status = 'sent'
        if (r) {
          log(r, 'email', `Email sent to ${m.to}`, 'System', m.sentAt)
          if (r.stage === 'approved') setStage(r, 'contacted', 'System')
        }
      }
  for (const s of db.sequences) {
    if (s.status !== 'active') continue
    const c = db.conversations.find((x) => x.id === s.conversationId)
    for (const x of s.steps)
      if (c && x.status === 'waiting' && Date.parse(x.dueAt) <= now) {
        x.status = 'sent'
        c.messages.push({ id: uid('m'), direction: 'sent', kind: 'human', from: SENDER, to: c.address, bodyText: x.body, sentAt: x.dueAt, status: 'sent' })
        c.updatedAt = x.dueAt
        const r = db.records.find((y) => y.id === s.recordId)
        if (r) log(r, 'email', `Follow-up sent to ${c.address}`, 'System', x.dueAt)
      }
    if (s.steps.every((x) => x.status === 'sent')) Object.assign(s, { status: 'finished', reason: 'All follow-ups sent' })
  }
}

const SAMPLE: Record<ReplyKind, string> = {
  human: 'Thank you. Please share your prices for 4 fire pits.',
  auto_reply: 'I am out of office until Monday.',
  delivery_failed: 'Your message could not be delivered. The mailbox does not exist.',
  opt_out: 'Please do not contact us again.',
}
/** What happens when a message comes in. The backend must follow the same rules. */
export function receive(db: Db, c: Conversation, kind: ReplyKind, text = SAMPLE[kind]) {
  const m: Message = { id: uid('m'), direction: 'received', kind, from: c.address, to: SENDER, bodyText: text, sentAt: iso(), status: 'received' }
  c.messages.push(m)
  Object.assign(c, { updatedAt: m.sentAt, unread: true, needsReply: kind === 'human' })
  const r = db.records.find((x) => x.id === c.recordId)
  const name = c.recordName ?? c.contactName
  if (kind === 'human') {
    stopFollowUps(db, c.recordId, 'Resort replied')
    if (r) log(r, 'reply', `Reply received from ${c.contactName}. Follow-ups stopped.`, c.contactName)
    notify(db, `${name} replied`, `/inbox?id=${c.id}`)
  } else if (kind === 'auto_reply') {
    for (const s of db.sequences) if (s.recordId === c.recordId && s.status === 'active') Object.assign(s, { status: 'paused', reason: 'Automatic reply received' })
    if (r) log(r, 'reply', 'Automatic reply received. Follow-ups paused.', c.contactName)
  } else if (kind === 'delivery_failed') {
    stopFollowUps(db, c.recordId, 'Email not delivered')
    const contact = r?.contacts.find((x) => x.email === c.address)
    if (r && contact) {
      contact.status = 'unverified'
      Object.assign(r, judge(score(r, db.settings.weights)))
      const id = `rv-${contact.id}`
      db.reviews = db.reviews.filter((v) => v.id !== id)
      db.reviews.unshift({
        id, recordId: r.id, recordName: r.name, kind: r.kind, city: r.city, target: { type: 'contact', key: contact.id }, label: 'Contact',
        value: contact.email!, sentence: text, sourceUrl: contact.sourceUrl, checkedAt: iso(), problem: 'The email was not delivered', status: 'open',
      })
      log(r, 'reply', 'Email not delivered. The contact was sent to Review.', 'System')
    }
    notify(db, `Email to ${name} was not delivered`, '/review')
  } else {
    c.optedOut = true
    stopFollowUps(db, c.recordId, 'They asked not to be contacted')
    if (r) {
      r.doNotContact = true
      db.drafts = db.drafts.filter((d) => d.recordId !== r.id || d.status === 'sent')
      log(r, 'reply', 'They asked not to be contacted. All outreach is blocked.', c.contactName)
    }
    notify(db, `${name} asked not to be contacted`, `/inbox?id=${c.id}`)
  }
}
export function reply(db: Db, c: Conversation, text: string, user: User) {
  if (!text?.trim()) throw new Fail(422, 'Write a message')
  if (c.optedOut) throw new Fail(409, 'They asked not to be contacted.')
  c.messages.push({ id: uid('m'), direction: 'sent', kind: 'human', from: SENDER, to: c.address, bodyText: text, sentAt: iso(), status: 'sent' })
  Object.assign(c, { updatedAt: iso(), unread: false, needsReply: false })
  const r = db.records.find((x) => x.id === c.recordId)
  if (r) log(r, 'email', `${c.channel === 'email' ? 'Email' : 'Message'} sent to ${c.contactName}`, user.name)
}

/* ---------- Quotes and orders ---------- */

const NEXT: Record<QuoteStatus, QuoteStatus[]> = {
  draft: ['sent'], sent: ['accepted', 'declined', 'expired'], accepted: [], declined: [], expired: [],
}
export function setQuoteStatus(db: Db, q: Quote, status: QuoteStatus, user: User) {
  if (!NEXT[q.status].includes(status)) throw new Fail(409, `A quote that is ${q.status} cannot become ${status}`)
  q.status = status
  const r = db.records.find((x) => x.id === q.recordId)
  if (r) log(r, 'note', `Quote ${q.number} ${status}`, user.name)
}
export function orderFromQuote(db: Db, q: Quote, user: User): Order {
  if (q.status !== 'accepted') throw new Fail(409, 'Only an accepted quote can become an order')
  if (q.orderId) throw new Fail(409, 'This quote already has an order')
  const r = db.records.find((x) => x.id === q.recordId)
  let c = db.customers.find((x) => x.id === q.customerId || (q.recordId && x.recordId === q.recordId))
  if (!c) {
    const contact = r?.contacts.find((x) => x.email === q.email) ?? r?.contacts[0]
    c = {
      id: uid('cu'), name: q.customerName, city: r?.city ?? '', contactName: contact?.name ?? contact?.role ?? '', email: q.email,
      phone: contact?.phone ?? '', address: '', recordId: q.recordId, createdAt: iso(),
    }
    db.customers.unshift(c)
  }
  q.customerId = c.id
  for (const v of db.conversations) if (v.recordId && v.recordId === q.recordId) v.customerId = c.id
  const number = `O-${db.counters.order++}`
  const order: Order = {
    id: uid('o'), number, quoteId: q.id, quoteNumber: q.number, customerId: c.id, customerName: c.name, items: structuredClone(q.items),
    discountPct: q.discountPct, taxPct: q.taxPct, delivery: q.delivery, status: 'confirmed', payment: 'unpaid', invoice: null, courier: '',
    tracking: '', createdAt: iso(), history: [{ text: `Order created from ${q.number}`, by: user.name, at: iso() }],
  }
  db.orders.unshift(order)
  q.orderId = order.id
  if (r) {
    setStage(r, 'won', user.name)
    log(r, 'note', `Order ${number} created. Total ₹${totals(order).total.toLocaleString('en-IN')}.`, user.name)
  }
  return order
}
const LADDER: Order['status'][] = ['confirmed', 'in_production', 'dispatched', 'delivered']
export function updateOrder(o: Order, change: Partial<Order>, user: User) {
  const note = (text: string) => o.history.unshift({ text, by: user.name, at: iso() })
  if (change.status && change.status !== o.status) {
    if (o.status === 'cancelled' || o.status === 'delivered') throw new Fail(409, `This order is already ${o.status}`)
    if (change.status !== 'cancelled' && LADDER.indexOf(change.status) < LADDER.indexOf(o.status)) throw new Fail(409, 'An order cannot move backwards')
    o.status = change.status
    note(`Status changed to ${change.status.replaceAll('_', ' ')}`)
  }
  if (change.payment && change.payment !== o.payment) {
    o.payment = change.payment
    note(`Payment changed to ${change.payment.replaceAll('_', ' ')}`)
  }
  if (change.courier !== undefined && (change.courier !== o.courier || change.tracking !== o.tracking)) {
    o.courier = change.courier
    o.tracking = change.tracking ?? ''
    note(`Tracking added: ${o.courier} ${o.tracking}`)
  }
}

/* ---------- Home ---------- */

export function summary(db: Db, user: User): Summary {
  const leads = db.records.filter((r) => r.kind === 'hotel')
  const waiting = db.drafts.filter((d) => d.status === 'waiting')
  const inbox = db.conversations.filter((c) => c.needsReply)
  const reviews = db.reviews.filter((r) => r.status === 'open')
  const fresh = leads.filter((r) => r.stage === 'new').sort((a, b) => b.score - a.score)
  const tickets = db.tickets.filter((t) => t.status === 'open')
  const high = tickets.filter((t) => t.priority === 'high')
  const limit = Date.now() + DAY
  const calls = db.calls.filter((c) => c.nextCallAt && Date.parse(c.nextCallAt) <= limit)
  const followUps = db.sequences.filter((s) => s.status === 'active').flatMap((s) => s.steps.filter((x) => x.status === 'waiting' && Date.parse(x.dueAt) <= limit))
  const today = iso().slice(0, 10)
  const starts = (r: Saved) => String(r.facts.find((f) => f.key === 'start_date' && f.status === 'confirmed')?.value ?? '')
  const finding = user.role !== 'support'
  return {
    badges: { review: reviews.length, leads: fresh.length, outreach: waiting.length, inbox: inbox.length, support: tickets.length },
    followUpsDue: followUps.length + calls.length,
    stages: (['new', 'approved', 'contacted', 'interested', 'won', 'lost'] as const).map((stage) => ({ stage, count: leads.filter((l) => l.stage === stage).length })),
    topEvents: finding
      ? db.records.filter((r) => r.kind === 'event' && r.listing !== 'rejected' && starts(r) >= today).sort((a, b) => b.score - a.score).slice(0, 5)
      : [],
    attention: [
      ...inbox.map((c) => ({ id: c.id, text: `${c.recordName ?? c.contactName} is waiting for a reply`, detail: c.messages.at(-1)!.bodyText, link: `/inbox?id=${c.id}`, action: 'Reply' })).slice(0, 2),
      ...(finding ? waiting.map((d) => ({ id: d.id, text: `Email to ${d.recordName}`, detail: `Written by ${d.author}`, link: `/outreach?draft=${d.recordId}`, action: 'Check email' })).slice(0, 2) : []),
      ...(finding ? fresh.map((r) => ({ id: r.id, text: `${r.name}, ${r.city ?? 'India'}`, detail: `Score ${r.score}, waiting for approval`, link: `/leads/${r.id}`, action: 'Open lead' })).slice(0, 2) : []),
      ...high.map((t) => ({ id: t.id, text: t.subject, detail: `${t.customerName}, high priority`, link: `/support/${t.id}`, action: 'Open issue' })).slice(0, finding ? 1 : 3),
    ].slice(0, 5),
  }
}

/* ---------- Demo searches (live searches use the Python engine) ---------- */

const RUN = 9000
export function demoSearch(input: SearchInput, name: string | null): Db['searches'][number] {
  return {
    id: uid('s'), ...input, status: 'running', step: 'finding', error: null, notes: [], createdAt: iso(), finishedAt: null, name, stoppedAt: null,
    counts: { found: 0, checked: 0, skipped: 0, suitable: 0, review: 0 },
  }
}
/** Works out how far a demo search is from the time that has passed. */
export function progress(s: Db['searches'][number], now = Date.now()): Search {
  const { name: _name, stoppedAt, ...rest } = s
  const passed = Math.min(1, ((stoppedAt ?? now) - Date.parse(s.createdAt)) / RUN)
  const all = demoResults(s.id, s.kind, s.cities, s.limit, s.name)
  const places = Math.max(1, s.cities.length)
  const found = s.name ? places : 32 * places
  const check = s.name ? places : Math.max(18 * places, all.length)
  const part = Math.max(0, Math.min(1, (passed - 0.15) / 0.75))
  const checked = Math.floor(check * part)
  const finished = passed >= 1 || stoppedAt !== null
  const skipped = Math.floor((found - check) * part)
  return {
    ...rest,
    status: stoppedAt !== null && passed < 1 ? 'stopped' : finished ? 'done' : 'running',
    step: finished ? 'finished' : passed < 0.15 ? 'finding' : passed < 0.45 ? 'reading' : passed < 0.9 ? 'checking' : 'ranking',
    counts: { found: passed < 0.1 ? 0 : found, checked, skipped, suitable: Math.floor(all.length * part), review: 0 },
    notes: finished && skipped > 0 ? [`${skipped} skipped: no website, or not a match`] : [],
    finishedAt: finished ? new Date(stoppedAt ?? Date.parse(s.createdAt) + RUN).toISOString() : null,
  }
}
export function resultsOf(s: Db['searches'][number]): ResearchRecord[] {
  const p = progress(s)
  if (p.status === 'running') return []
  // A stopped search keeps only what it had already checked.
  return demoResults(s.id, s.kind, s.cities, s.limit, s.name).slice(0, p.counts.suitable).map((r) => ({ ...r, checkedAt: p.finishedAt! }))
}
