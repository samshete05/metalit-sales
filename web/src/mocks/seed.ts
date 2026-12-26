import { defaultWeights } from '@/lib/score'
import type { Conversation, Customer, Message, Order, Priced, Quote, Saved, Stage, Ticket, User } from '@/types/domain'
import { day, iso, makeRecord, save, uid, type FactIn, type RecordIn } from './build'
import type { Db } from './db'
import { reviewsFor } from './logic'

const users: User[] = [
  { id: 'u1', name: 'Asha Mehta', email: 'admin@example.com', role: 'admin', active: true },
  { id: 'u2', name: 'Rohan Das', email: 'sales@example.com', role: 'sales', active: true },
  { id: 'u3', name: 'Nisha Iyer', email: 'support@example.com', role: 'support', active: true },
]

const templates = [
  {
    kind: 'hotel' as const, subject: 'Fire pits for the outdoor space at {{name}}',
    body: 'Hello,\n\nI am {{sender}} from Metalit. We make fire pits and outdoor products in India.\n\n{{fact}} A fire pit could keep that space in use on cold evenings in {{city}}.\n\nMay I send you our catalogue and prices?\n\nRegards,\n{{sender}}\nMetalit\n\nIf you do not want emails from us, reply "stop".',
    followUp: 'Hello,\n\nI am writing again about fire pits for {{name}}. Shall I send photos and prices?\n\nRegards,\n{{sender}}, Metalit',
  },
  {
    kind: 'event' as const, subject: 'Stall enquiry for {{name}}',
    body: 'Hello,\n\nI am {{sender}} from Metalit. We make fire pits and outdoor products and would like to exhibit at {{name}}.\n\nPlease share stall sizes, prices, the floor plan and the last booking date.\n\nRegards,\n{{sender}}\nMetalit',
    followUp: 'Hello,\n\nCould you please share the stall prices for {{name}}?\n\nRegards,\n{{sender}}, Metalit',
  },
  {
    kind: 'magazine' as const, subject: 'Advertising in {{name}}',
    body: 'Hello,\n\nI am {{sender}} from Metalit. We make fire pits for hotels and homes, and are interested in advertising in {{name}}.\n\nPlease share your media kit, rates and the next closing date.\n\nRegards,\n{{sender}}\nMetalit',
    followUp: 'Hello,\n\nCould you please share the media kit for {{name}}?\n\nRegards,\n{{sender}}, Metalit',
  },
]

const O: FactIn[] = [
  [true, 'A bonfire is arranged on the lawn every evening.'], [true, 'Dinner is served on our open terrace.'],
  [true, 'The garden has seating for sixty guests.'], [true, 'Each suite opens to a private courtyard.'],
]
const L: FactIn = [true, 'A luxury retreat with twenty suites.']
const B: FactIn = [true, 'Our newly opened wing is now taking bookings.']
type H = [string, string, Record<string, FactIn>, RecordIn['contacts'][number], Stage, string | null, number]
const ph = (i: number) => `+91 00000 000${String(i).padStart(2, '0')}`
const hotels: H[] = [
  ['Snow Lantern Resort', 'Manali', { outdoor_space: O[0], luxury: L, buying_signal: B }, { name: 'Vikram Sood', role: 'General manager', phone: ph(1) }, 'new', null, 1],
  ['Cedar Hush Retreat', 'Manali', { outdoor_space: O[1], luxury: L }, { role: 'Purchase', phone: ph(2) }, 'new', 'u2', 1],
  ['Birch and Stone Hotel', 'Manali', { outdoor_space: O[2] }, { role: 'Sales', phone: ph(3) }, 'approved', 'u2', 3],
  ['Pinecone Ridge Villas', 'Shimla', { outdoor_space: O[3], luxury: L }, { name: 'Meera Kapoor', role: 'Owner', phone: ph(4) }, 'contacted', 'u2', 5],
  ['Old Bell House', 'Shimla', { outdoor_space: [true, 'Ask us about garden parties nearby.', 'The garden may not belong to the hotel'], luxury: L }, { role: 'Reservations', phone: ph(5) }, 'new', null, 2],
  ['Amber Oak Lodge', 'Shimla', { luxury: L }, { role: 'General contact', status: 'likely' }, 'new', null, 2],
  ['Mistveil Resort', 'Mussoorie', { outdoor_space: O[0], luxury: L }, { name: 'Dev Rawat', role: 'General manager', phone: ph(7) }, 'interested', 'u1', 8],
  ['Juniper Hollow Hotel', 'Mussoorie', { outdoor_space: O[1], buying_signal: B }, { role: 'Purchase', phone: ph(8) }, 'new', 'u2', 1],
  ['Terrace Nine', 'Mussoorie', { outdoor_space: O[1], luxury: [true, 'Voted best stay by our friends.', 'The sentence does not show that it is a luxury property'] }, { role: 'Sales', phone: ph(9) }, 'new', null, 4],
  ['White Fir Chalets', 'Gulmarg', { outdoor_space: O[2], luxury: L, buying_signal: B }, { role: 'Purchase', phone: ph(10) }, 'won', 'u1', 30],
  ['Frostline Inn', 'Gulmarg', { outdoor_space: O[0] }, { role: 'Reservations', phone: ph(11) }, 'contacted', 'u2', 6],
  ['Silver Meadow Retreat', 'Gulmarg', { outdoor_space: O[3], luxury: L }, { name: 'Sana Lone', role: 'Owner', phone: ph(12) }, 'approved', 'u1', 2],
  ['Dune Lantern Camp', 'Jaisalmer', { outdoor_space: O[0], luxury: L }, { role: 'General manager', phone: ph(13) }, 'new', null, 1],
  ['Sandstone Court', 'Jaisalmer', { outdoor_space: O[3] }, { role: 'General contact', status: 'likely' }, 'lost', 'u2', 40],
  ['Golden Fort View', 'Jaisalmer', { luxury: L }, { role: 'Sales', phone: ph(15) }, 'new', null, 3],
]
type E = [string, string, number, string | null, string | null, Saved['listing'], boolean]
const events: E[] = [
  ['Northern Hotel Supply Fair', 'New Delhi', 48, '₹1,80,000', '20', 'new', true],
  ['Open Air Living Expo', 'Mumbai', 62, '₹1,50,000', '30', 'shortlisted', true],
  ['Garden and Terrace Show', 'Bengaluru', 75, null, null, 'new', true],
  ['Luxury Interiors Week', 'New Delhi', 90, '₹3,20,000', '45', 'new', true],
  ['Hill Resort Owners Meet', 'Shimla', 34, '₹60,000', '12', 'booked', true],
  ['Craft and Metal Bazaar', 'Jaipur', 55, '₹45,000', '25', 'new', false],
  ['Hospitality Design Forum', 'Hyderabad', 110, null, '70', 'new', true],
  ['Winter Lawn Pop-up', 'Chennai', 28, '₹90,000', null, 'rejected', false],
]
const magazines: [string, string | null, string | null][] = [
  ['The Quiet Hotelier', 'March issue', '₹75,000'], ['Verandah Living', 'April issue', null],
  ['Stone and Timber Interiors', null, null], ['Hill Escapes Quarterly', 'Spring issue', '₹40,000'],
]

const msg = (direction: Message['direction'], bodyText: string, daysAgo: number, address: string, kind: Message['kind'] = 'human'): Message => ({
  id: uid('m'), direction, kind, bodyText, sentAt: iso(-daysAgo), status: direction === 'sent' ? 'sent' : 'received',
  from: direction === 'sent' ? 'sales@metalit.example.com' : address, to: direction === 'sent' ? address : 'sales@metalit.example.com',
})

export function seed(demo: boolean): Db {
  const settings: Db['settings'] = {
    users, templates, weights: structuredClone(defaultWeights),
    integrations: [
      { name: 'Google Places', connected: false, note: 'Finds hotels. The key belongs in engine/.env.' },
      { name: 'Brave Search', connected: false, note: 'Finds events and magazines. The key belongs in engine/.env.' },
      { name: 'Email', connected: false, note: 'Simulated until the backend is ready.' },
      { name: 'Plivo calls', connected: false, note: 'Simulated until the backend is ready.' },
      { name: 'WhatsApp', connected: false, note: 'Simulated until the backend is ready.' },
    ],
  }
  const empty: Db = {
    settings, records: [], reviews: [], drafts: [], sequences: [], calls: [], conversations: [], customers: [], quotes: [], orders: [],
    tickets: [], notices: [], searches: [], counters: { quote: 1, order: 1, invoice: 1, ticket: 1 },
  }
  if (!demo) return structuredClone(empty)

  const leads = hotels.map(([name, city, facts, contact, stage, ownerId, checkedDaysAgo], i) =>
    save(makeRecord({ id: `hotel-${i + 1}`, kind: 'hotel', name, city, facts, contacts: [contact], checkedDaysAgo }), { stage, ownerId }),
  )
  const shows = events.map(([name, city, start, cost, deadline, listing, fit], i) =>
    save(
      makeRecord({
        id: `event-${i + 1}`, kind: 'event', name, city, checkedDaysAgo: 1,
        facts: {
          start_date: [day(start), `The show opens in ${city} on the dates listed here.`],
          end_date: [day(start + 2), `The show opens in ${city} on the dates listed here.`],
          venue: [`${city} Exhibition Centre`, `Join us at ${city} Exhibition Centre.`], target_city: [true, `The show is held in ${city}.`],
          ...(cost ? { cost: [cost, `A standard stall costs ${cost}.`] as FactIn } : {}),
          ...(deadline ? { deadline: [day(Number(deadline)), 'Stall booking closes on this date.'] as FactIn } : {}),
          ...(fit ? { audience_fit: [true, 'Visitors are hotel owners, architects and interior designers.'] as FactIn } : {}),
          ...(i % 2 === 0 ? { buyers: [true, 'Trade buyers attend on all three days.'] as FactIn } : {}),
        },
        contacts: [{ role: 'Exhibitor desk', phone: ph(30 + i), ...(i === 5 ? { status: 'likely' as const } : {}) }],
      }),
      { listing },
    ),
  )
  const mags = magazines.map(([name, issue, cost], i) =>
    save(
      makeRecord({
        id: `magazine-${i + 1}`, kind: 'magazine', name, checkedDaysAgo: 2,
        facts: {
          reader_fit: i === 2
            ? [true, 'For everyone who loves nice things.', 'The sentence does not say who the readers are']
            : [true, 'Read by hoteliers and interior designers.'],
          ...(issue ? { issue_date: [issue, `The ${issue} closes soon.`] as FactIn } : {}),
          ...(cost ? { cost: [cost, `A full page costs ${cost}.`] as FactIn } : {}),
        },
        contacts: [{ role: 'Advertising' }],
      }),
    ),
  )
  const records = [...leads, ...shows, ...mags]
  const rec = (id: string) => records.find((r) => r.id === id)!
  const note = (id: string, type: Saved['timeline'][number]['type'], text: string, by: string, daysAgo: number) =>
    rec(id).timeline.unshift({ id: uid('t'), type, text, by, at: iso(-daysAgo) })

  const conv = (id: string, o: Partial<Conversation> & Pick<Conversation, 'contactName' | 'address' | 'subject' | 'messages'>): Conversation => ({
    id, channel: 'email', recordId: null, recordName: o.recordId ? rec(o.recordId).name : null, customerId: null, assigneeId: null,
    unread: false, needsReply: false, interest: null, optedOut: false, notes: [], updatedAt: o.messages.at(-1)!.sentAt, ...o,
  })
  const mail = (id: string) => rec(id).contacts[0].email!
  const conversations: Conversation[] = [
    conv('cv1', { recordId: 'hotel-7', contactName: 'Dev Rawat', address: mail('hotel-7'), subject: 'Fire pits for the outdoor space at Mistveil Resort', unread: true, needsReply: true, interest: 'interested', assigneeId: 'u1',
      messages: [msg('sent', 'Hello, may I send you our catalogue and prices for fire pits?', 4, mail('hotel-7')), msg('received', 'Thank you. Please share your prices for 4 fire pits.', 0.1, mail('hotel-7'))] }),
    conv('cv2', { recordId: 'hotel-4', contactName: 'Meera Kapoor', address: mail('hotel-4'), subject: 'Fire pits for the outdoor space at Pinecone Ridge Villas', assigneeId: 'u2',
      messages: [msg('sent', 'Hello, may I send you our catalogue and prices for fire pits?', 2, mail('hotel-4'))] }),
    conv('cv3', { recordId: 'hotel-11', contactName: 'Reservations', address: mail('hotel-11'), subject: 'Fire pits for the outdoor space at Frostline Inn',
      messages: [msg('sent', 'Hello, may I send you our catalogue and prices for fire pits?', 3, mail('hotel-11')), msg('received', 'I am out of office until Monday.', 2.9, mail('hotel-11'), 'auto_reply')] }),
    conv('cv4', { recordId: 'event-2', contactName: 'Exhibitor desk', address: mail('event-2'), subject: 'Stall enquiry for Open Air Living Expo', needsReply: true, unread: true,
      messages: [msg('sent', 'Please share stall sizes and prices.', 3, mail('event-2')), msg('received', 'A corner stall is still free. Shall we hold it for you?', 1, mail('event-2'))] }),
    conv('cv5', { recordId: 'magazine-1', contactName: 'Advertising', address: mail('magazine-1'), subject: 'Advertising in The Quiet Hotelier',
      messages: [msg('sent', 'Please share your media kit.', 6, mail('magazine-1')), msg('received', 'The media kit is on our website. A full page is ₹75,000.', 5, mail('magazine-1')), msg('sent', 'Thank you. We will reply this week.', 4.5, mail('magazine-1'))] }),
    conv('cv6', { channel: 'whatsapp', recordId: 'hotel-10', customerId: 'cu1', contactName: 'White Fir Chalets', address: ph(10), subject: 'WhatsApp chat', needsReply: true, unread: true,
      messages: [msg('received', 'Hi, when will the second fire pit arrive?', 0.3, ph(10))] }),
    conv('cv7', { channel: 'whatsapp', customerId: 'cu3', contactName: 'Lakeside Pavilion', address: ph(43), subject: 'WhatsApp chat',
      messages: [msg('received', 'Do you also make garden benches?', 7, ph(43)), msg('sent', 'Yes, I will share photos today.', 6.9, ph(43))] }),
    conv('cv8', { channel: 'instagram', contactName: 'terrace.dreams', address: '@terrace.dreams', subject: 'Instagram message', needsReply: true, unread: true,
      messages: [msg('received', 'Love the round fire pit. Do you deliver to Pune?', 0.5, '@terrace.dreams')] }),
    conv('cv9', { contactName: 'Unknown sender', address: 'owner@hillside-stay.example.com', subject: 'Enquiry', needsReply: true, unread: true,
      messages: [msg('received', 'We saw your email. Can your fire pits be used on a wooden deck?', 0.8, 'owner@hillside-stay.example.com')] }),
    conv('cv10', { recordId: 'hotel-14', contactName: 'Sandstone Court', address: mail('hotel-14'), subject: 'Fire pits for the outdoor space at Sandstone Court', interest: 'not_interested',
      messages: [msg('sent', 'Hello, may I send you our catalogue?', 35, mail('hotel-14')), msg('received', 'We are not buying this year.', 34, mail('hotel-14'))] }),
  ]
  for (const c of conversations.filter((x) => x.recordId)) {
    const id = c.recordId!
    if (c.channel === 'email') note(id, 'email', `Email sent to ${c.address}`, 'Rohan Das', 5)
    if (c.messages.some((m) => m.direction === 'received')) note(id, 'reply', `Reply received from ${c.contactName}`, c.contactName, 1)
  }
  const fu = (record: string, conversationId: string, status: 'active' | 'paused' | 'stopped', reason: string | null) => ({
    id: `sq-${record}`, recordId: record, recordName: rec(record).name, conversationId, status, reason,
    steps: [2, 7].map((d, i) => ({
      id: uid('st'), dueAt: iso(d), status: status === 'stopped' ? ('cancelled' as const) : ('waiting' as const),
      body: i ? 'Hello, this is my last message about fire pits. Shall I close this?' : 'Hello, shall I send photos and prices?',
    })),
  })

  const customer = (id: string, name: string, city: string, contactName: string, i: number, recordId: string | null = null): Customer => ({
    id, name, city, contactName, recordId, phone: ph(40 + i), address: `${i} Example Road, ${city}`, createdAt: iso(-60 + i * 5),
    email: `accounts@${name.toLowerCase().replaceAll(' ', '-')}.example.com`,
  })
  const customers = [
    customer('cu1', 'White Fir Chalets', 'Gulmarg', 'Imran Dar', 1, 'hotel-10'), customer('cu2', 'Orchard Lane Hotel', 'Nainital', 'Pooja Bisht', 2),
    customer('cu3', 'Lakeside Pavilion', 'Udaipur', 'Karan Ranawat', 3), customer('cu4', 'Tea Hill Bungalow', 'Darjeeling', 'Rita Lama', 4),
    customer('cu5', 'Palm Court Residency', 'Goa', 'Neil Dsouza', 5),
  ]
  const price = (product: string, quantity: number, unitPrice: number, discountPct = 0): Priced => ({
    items: [{ product, quantity, unitPrice }], discountPct, taxPct: 18, delivery: 4000,
  })
  const quoteFor = (i: number, c: Customer, p: Priced, status: Quote['status'], orderId: string | null): Quote => ({
    ...p, id: `q${i}`, number: `Q-${1000 + i}`, recordId: c.recordId, customerId: c.id, customerName: c.name, email: c.email,
    validUntil: day(status === 'expired' ? -5 : 25), notes: '', status, orderId, createdAt: iso(-50 + i * 4),
  })
  const quotes = [
    quoteFor(1, customers[0], price('Round fire pit, 90 cm', 2, 28000, 5), 'accepted', 'o1'), quoteFor(2, customers[1], price('Square fire pit, 75 cm', 1, 24000), 'accepted', 'o2'),
    quoteFor(3, customers[2], price('Fire table', 3, 52000, 8), 'accepted', 'o3'), quoteFor(4, customers[3], price('Round fire pit, 60 cm', 4, 18000), 'accepted', 'o4'),
    quoteFor(5, customers[4], price('Fire bowl with grill', 2, 15000), 'accepted', 'o5'), quoteFor(6, customers[2], price('Garden bench', 6, 9000), 'sent', null),
  ]
  const orderFor = (i: number, o: Partial<Order>): Order => {
    const q = quotes[i - 1]
    return {
      items: q.items, discountPct: q.discountPct, taxPct: q.taxPct, delivery: q.delivery, id: `o${i}`, number: `O-${2000 + i}`, quoteId: q.id,
      quoteNumber: q.number, customerId: q.customerId!, customerName: q.customerName, status: 'confirmed', payment: 'unpaid', invoice: null,
      courier: '', tracking: '', createdAt: iso(-40 + i * 4), history: [{ text: `Order created from ${q.number}`, by: 'Asha Mehta', at: iso(-40 + i * 4) }], ...o,
    }
  }
  const orders = [
    orderFor(1, { status: 'dispatched', payment: 'partly_paid', invoice: { number: 'INV-3001', date: iso(-20) }, courier: 'Sample Couriers', tracking: 'SAMPLE-1001' }),
    orderFor(2, { status: 'delivered', payment: 'paid', invoice: { number: 'INV-3002', date: iso(-18) }, courier: 'Sample Couriers', tracking: 'SAMPLE-1002' }),
    orderFor(3, { status: 'in_production', payment: 'partly_paid' }), orderFor(4, {}), orderFor(5, { status: 'cancelled' }),
  ]
  const ticket = (i: number, c: Customer, subject: string, text: string, o: Partial<Ticket> = {}): Ticket => {
    const order = orders.find((x) => x.customerId === c.id) ?? null
    return {
      id: `tk${i}`, number: `S-${400 + i}`, customerId: c.id, customerName: c.name, orderId: order?.id ?? null, orderNumber: order?.number ?? null,
      subject, priority: 'normal', status: 'open', assigneeId: null, createdAt: iso(-i),
      messages: [{ id: uid('tm'), from: 'customer', author: c.contactName, text, at: iso(-i) }], ...o,
    }
  }
  const tickets = [
    ticket(1, customers[0], 'Second fire pit not delivered', 'Only one of the two fire pits has arrived.', { priority: 'high', assigneeId: 'u3' }),
    ticket(2, customers[1], 'How to clean the bowl', 'Which cleaner is safe for the steel bowl?', { priority: 'low' }),
    ticket(3, customers[2], 'Change delivery address', 'Please deliver to the back gate.'),
    ticket(4, customers[3], 'Need a copy of the quote', 'Please send the quote again.', { status: 'closed', assigneeId: 'u3' }),
    ticket(5, customers[4], 'Refund for cancelled order', 'When will the advance be returned?', { priority: 'high' }),
  ]
  return structuredClone({
    ...empty, records, reviews: records.flatMap(reviewsFor), conversations, customers, quotes, orders, tickets,
    sequences: [fu('hotel-4', 'cv2', 'active', null), fu('hotel-11', 'cv3', 'paused', 'Automatic reply received'), fu('hotel-7', 'cv1', 'stopped', 'Resort replied')],
    calls: [
      { id: 'cl1', recordId: 'hotel-4', recordName: rec('hotel-4').name, contactName: 'Meera Kapoor', phone: ph(4), nextCallAt: iso(0), log: [{ at: iso(-1), by: 'Rohan Das', outcome: 'no_answer' as const, note: 'Try after 4 pm' }] },
      { id: 'cl2', recordId: 'hotel-11', recordName: rec('hotel-11').name, contactName: 'Reservations', phone: ph(11), nextCallAt: iso(2), log: [] },
    ],
    notices: [
      { id: 'n1', text: 'Mistveil Resort replied', link: '/inbox?id=cv1', at: iso(-0.1), read: false },
      { id: 'n2', text: 'Unmatched message needs a lead', link: '/inbox?filter=unmatched', at: iso(-0.8), read: false },
    ],
    counters: { quote: 1007, order: 2006, invoice: 3003, ticket: 406 },
  })
}
