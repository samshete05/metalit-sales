import { z } from 'zod'

/* ---------- Data that the Python engine sends. Checked when it arrives. ---------- */

export const kindSchema = z.enum(['hotel', 'event', 'magazine'])
export const factSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.boolean()]).nullable(),
  sourceUrl: z.string().nullable(),
  sourceSentence: z.string().nullable(),
  checkedAt: z.string(),
  status: z.enum(['confirmed', 'doubtful', 'not_found']),
  problem: z.string().nullable(),
})
export const contactSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  role: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  // Whose contact it is. Missing in older searches, which never checked it
  belongsTo: z.enum(['hotel', 'group']).nullish(),
  status: z.enum(['verified', 'likely', 'unverified']),
  sourceUrl: z.string().nullable(),
  // Missing in searches that were saved by an older engine
  sourceSentences: z.array(z.string()).optional(),
  confirmedByPerson: z.boolean().optional(),
  checkedAt: z.string(),
})
export const recordSchema = z.object({
  id: z.string(),
  kind: kindSchema,
  name: z.string(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  website: z.string().nullable(),
  placeId: z.string().nullable(),
  facts: z.array(factSchema),
  contacts: z.array(contactSchema),
  score: z.number(),
  scoreReasons: z.array(z.object({ label: z.string(), points: z.number(), max: z.number(), why: z.string().nullish(), sourceUrl: z.string().nullish() })),
  outcome: z.enum(['suitable', 'review', 'rejected']),
  outcomeReason: z.string().nullable(),
  checkedAt: z.string(),
})
export const filtersSchema = z.object({
  region: z.string().nullable(),
  terrain: z.string().nullable(),
  climate: z.string().nullable(),
  propertyType: z.string().nullable(),
  outdoorOnly: z.boolean(),
})
export const previewSchema = z.object({
  query: z.string(),
  kind: kindSchema,
  interpretation: z.enum(['place', 'tag', 'name', 'unclear']),
  message: z.string(),
  cities: z.array(z.object({ city: z.string(), state: z.string() })),
  choices: z.array(z.object({ label: z.string(), query: z.string() })),
  filters: filtersSchema,
})
export const searchSchema = z.object({
  id: z.string(),
  query: z.string(),
  kind: kindSchema,
  cities: z.array(z.string()),
  filters: filtersSchema,
  limit: z.number(),
  status: z.enum(['queued', 'running', 'done', 'stopped', 'failed']),
  step: z.enum(['finding', 'reading', 'checking', 'ranking', 'finished']),
  counts: z.object({ found: z.number(), checked: z.number(), skipped: z.number(), suitable: z.number(), review: z.number() }),
  error: z.string().nullable(),
  notes: z.array(z.string()),
  // While queued: how many searches must finish first
  ahead: z.number().optional(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
})

export type Kind = z.infer<typeof kindSchema>
export type Fact = z.infer<typeof factSchema>
export type Contact = z.infer<typeof contactSchema>
export type ResearchRecord = z.infer<typeof recordSchema>
export type Filters = z.infer<typeof filtersSchema>
export type Preview = z.infer<typeof previewSchema>
export type Search = z.infer<typeof searchSchema>
export type SearchInput = { query: string; kind: Kind; cities: string[]; filters: Filters; limit: number }

/* ---------- The office: data that the engine keeps for the team. The demo sends the same. ---------- */

export type Role = 'admin' | 'sales' | 'support'
export type User = { id: string; name: string; email: string; role: Role; active: boolean }

export type Stage = 'new' | 'approved' | 'contacted' | 'interested' | 'won' | 'lost'
export type ListingStatus = 'new' | 'shortlisted' | 'booked' | 'rejected'
export type TimelineItem = { id: string; type: 'stage' | 'email' | 'call' | 'reply' | 'note' | 'check'; text: string; by: string; at: string }

/** A hotel, event or magazine that the team has saved. Hotels use `stage`; events and magazines use `listing`. */
export type Saved = ResearchRecord & {
  stage: Stage
  listing: ListingStatus
  rejectedReason: string | null
  ownerId: string | null
  doNotContact: boolean
  timeline: TimelineItem[]
}

export type Review = {
  id: string
  recordId: string
  recordName: string
  kind: Kind
  city: string | null
  target: { type: 'fact' | 'contact'; key: string }
  label: string
  value: string
  sentence: string | null
  sourceUrl: string | null
  checkedAt: string
  problem: string
  status: 'open' | 'accepted' | 'corrected' | 'rejected'
}

export type FollowUp = { id: string; day: number; body: string }
export type Draft = {
  id: string
  recordId: string
  recordName: string
  kind: Kind
  contactId: string | null
  subject: string
  body: string
  followUps: FollowUp[]
  status: 'draft' | 'waiting' | 'scheduled' | 'sent'
  sendAt: string | null
  author: string
  updatedAt: string
  /** Why this email cannot be sent, or null when it can. */
  blocked: string | null
}
export type Sequence = {
  id: string
  recordId: string
  recordName: string
  conversationId: string
  status: 'active' | 'paused' | 'stopped' | 'finished'
  reason: string | null
  steps: { id: string; body: string; dueAt: string; status: 'waiting' | 'sent' | 'cancelled' }[]
}
export type CallOutcome = 'no_answer' | 'call_back' | 'interested' | 'not_interested' | 'wrong_number'
export type Call = {
  id: string
  /** Null when an unknown number called Metalit. */
  recordId: string | null
  recordName: string
  contactName: string
  phone: string
  nextCallAt: string | null
  /** Why it is in the list, such as a missed call. */
  reason?: string
  /** The last call through Plivo. */
  last?: { at: string; by: string; status: 'ringing' | 'connecting' | 'talked' | 'no_answer' | 'team_no_answer' | 'failed' } | null
  log: { at: string; by: string; outcome: CallOutcome; note: string }[]
}

export type Channel = 'email' | 'whatsapp' | 'instagram'
export type ReplyKind = 'human' | 'auto_reply' | 'delivery_failed' | 'opt_out'
export type Message = {
  id: string
  direction: 'sent' | 'received'
  kind: ReplyKind
  from: string
  to: string
  bodyText: string
  sentAt: string
  status: 'scheduled' | 'sending' | 'sent' | 'received' | 'failed' | 'cancelled'
  /** Why it was not delivered. */
  problem?: string | null
  /** Written by the website itself. */
  auto?: boolean
}
export type Conversation = {
  id: string
  channel: Channel
  contactName: string
  address: string
  subject: string
  recordId: string | null
  recordName: string | null
  customerId: string | null
  assigneeId: string | null
  unread: boolean
  needsReply: boolean
  interest: 'interested' | 'not_interested' | null
  optedOut: boolean
  notes: { id: string; text: string; by: string; at: string }[]
  messages: Message[]
  updatedAt: string
}

export type Customer = {
  id: string
  name: string
  city: string
  contactName: string
  email: string
  phone: string
  address: string
  gstin?: string
  recordId: string | null
  createdAt: string
}
export type LineItem = { product: string; quantity: number; unitPrice: number }
export type Priced = { items: LineItem[]; discountPct: number; taxPct: number; delivery: number }
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'expired'
export type Quote = Priced & {
  id: string
  number: string
  recordId: string | null
  customerId: string | null
  customerName: string
  email: string
  validUntil: string
  notes: string
  status: QuoteStatus
  orderId: string | null
  createdAt: string
}
export type OrderStatus = 'confirmed' | 'in_production' | 'dispatched' | 'delivered' | 'cancelled'
export type PaymentStatus = 'unpaid' | 'partly_paid' | 'paid'
export type Order = Priced & {
  id: string
  number: string
  quoteId: string
  quoteNumber: string
  customerId: string
  customerName: string
  status: OrderStatus
  payment: PaymentStatus
  /** The demo's sample invoice has no seller and no buyer. */
  invoice: { number: string; date: string; seller?: Company; buyer?: Pick<Customer, 'name' | 'contactName' | 'address' | 'email' | 'gstin'> } | null
  courier: string
  tracking: string
  createdAt: string
  history: { text: string; by: string; at: string }[]
}
export type Priority = 'low' | 'normal' | 'high'
export type Ticket = {
  id: string
  number: string
  customerId: string
  customerName: string
  orderId: string | null
  orderNumber: string | null
  subject: string
  priority: Priority
  status: 'open' | 'closed'
  assigneeId: string | null
  createdAt: string
  messages: { id: string; from: 'customer' | 'team'; author: string; text: string; at: string; emailed?: boolean }[]
}

export type Template = { kind: Kind; subject: string; body: string; followUp: string }
export type Weights = Record<Kind, Record<string, number>>
export type Company = { name: string; address: string; gstin: string; phone: string; email: string; bank: string }
export type Product = { name: string; price: number }
export type Automation = {
  leads: boolean
  leadCities: string[]
  citiesPerDay: number
  events: boolean
  eventCities: string[]
  followUps: boolean
  autoReply: boolean
  orderUpdates: boolean
}
export type Connections = Record<'email' | 'whatsapp' | 'instagram' | 'plivo' | 'brave' | 'google', boolean> & { mailProblem: string | null; mailReadAt: string | null; automation: Automation }
/** The parts that only the real engine has. */
export type LiveSettings = { company: Company; automation: Automation; products: Product[]; cities: string[]; hooks: { meta: string; plivo: string } | null }
export type Settings = Partial<LiveSettings> & {
  users: User[]
  templates: Template[]
  weights: Weights
  integrations: { name: string; connected: boolean; note: string }[]
}
export type Notice = { id: string; text: string; link: string; at: string; read: boolean }
export type Summary = {
  badges: { review: number; leads: number; outreach: number; inbox: number; support: number }
  followUpsDue: number
  stages: { stage: Stage; count: number }[]
  topEvents: Saved[]
  attention: { id: string; text: string; detail: string; link: string; action: string }[]
}
export type Hit = { type: string; label: string; detail: string; link: string }
