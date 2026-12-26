import { beforeEach, describe, expect, it } from 'vitest'
import { toCsv, toIcs, totals } from '@/lib/utils'
import type { Filters, User } from '@/types/domain'
import type { Db } from './db'
import * as L from './logic'
import { seed } from './seed'
import { understand } from './understand'

const none: Filters = { region: null, terrain: null, climate: null, propertyType: null, outdoorOnly: false }
let db: Db
let admin: User
let sales: User
beforeEach(() => {
  db = seed(true)
  ;[admin, sales] = db.settings.users
})
const lead = (id = 'hotel-1') => db.records.find((r) => r.id === id)!
const later = (days = 0) => Date.now() + days * 864e5 + 10_000

describe('city matching', () => {
  const cities = (q: string, f = none) => understand(q, 'hotel', f).cities.map((c) => c.city)
  it('understands cities, words, names and unclear text', () => {
    expect(cities('Manali, luxury hotels')).toEqual(['Manali'])
    expect(cities('mountain')).toContain('Shimla')
    expect(cities('mountain resorts in Himachal')).toContain('Manali')
    expect(understand('Snow Pine Resort', 'hotel', none).interpretation).toBe('name')
    expect(understand('summer vacation', 'hotel', none).choices).toHaveLength(2)
    expect(understand('snow', 'hotel', { ...none, region: 'South' }).interpretation).toBe('unclear')
  })
})

describe('demo data', () => {
  it('has the promised amounts and scores that add up', () => {
    const of = (k: string) => db.records.filter((r) => r.kind === k).length
    expect([of('hotel'), of('event'), of('magazine')]).toEqual([15, 8, 4])
    expect([db.conversations.length, db.customers.length, db.quotes.length, db.orders.length, db.tickets.length]).toEqual([10, 5, 6, 5, 5])
    expect(db.reviews.length).toBeGreaterThanOrEqual(6)
    for (const r of db.records) expect(r.scoreReasons.reduce((s, x) => s + x.points, 0)).toBe(r.score)
    expect(lead().score).toBe(100)
  })
  it('starts empty in live mode', () => {
    const live = seed(false)
    expect([live.records.length, live.conversations.length, live.orders.length]).toEqual([0, 0, 0])
    expect(live.settings.users.length).toBe(3)
  })
})

describe('main flow', () => {
  it('goes from approval to a won order', () => {
    const r = lead()
    const d = L.draftFor(db, r.id, admin)
    expect(L.showDraft(db, d).blocked).toMatch(/Approve/)
    expect(() => L.sendDraft(db, d, admin)).toThrow(/Approve/)
    L.approve(r, admin)
    expect(() => L.sendDraft(db, d, sales)).toThrow(/admin/)
    L.sendDraft(db, d, admin)
    expect(() => L.sendDraft(db, d, admin)).toThrow(/already/)
    expect(r.stage).toBe('approved')
    L.tick(db, later())
    expect([r.stage, d.status]).toEqual(['contacted', 'sent'])
    const c = db.conversations.find((x) => x.recordId === r.id)!
    L.receive(db, c, 'human')
    const s = db.sequences.find((x) => x.recordId === r.id)!
    expect([s.status, s.steps.every((x) => x.status === 'cancelled')]).toEqual(['stopped', true])
    L.tick(db, later(30))
    expect(c.messages).toHaveLength(2)
    const q = { ...db.quotes[0], id: 'qx', recordId: r.id, customerId: null, customerName: r.name, email: c.address, status: 'draft' as const, orderId: null }
    db.quotes.push(q)
    expect(() => L.orderFromQuote(db, q, admin)).toThrow(/accepted/)
    L.setQuoteStatus(db, q, 'sent', admin)
    L.setQuoteStatus(db, q, 'accepted', admin)
    const o = L.orderFromQuote(db, q, admin)
    expect(() => L.orderFromQuote(db, q, admin)).toThrow(/already/)
    expect(r.stage).toBe('won')
    expect(db.customers.find((x) => x.id === o.customerId)?.name).toBe(r.name)
    expect(() => L.updateOrder({ ...o, status: 'dispatched' }, { status: 'confirmed' }, admin)).toThrow(/backwards/)
  })
})

describe('reply rules', () => {
  const start = () => {
    const r = lead('hotel-2')
    L.approve(r, admin)
    L.sendDraft(db, L.draftFor(db, r.id, admin), admin)
    L.tick(db, later())
    return { r, c: db.conversations.find((x) => x.recordId === r.id)!, s: db.sequences.find((x) => x.recordId === r.id)! }
  }
  it('sends follow-ups on time when nobody replies', () => {
    const { c, s } = start()
    L.tick(db, later(5))
    expect(c.messages).toHaveLength(2)
    L.tick(db, later(10))
    expect(s.status).toBe('finished')
  })
  it('pauses on an automatic reply', () => {
    const { c, s } = start()
    L.receive(db, c, 'auto_reply')
    L.tick(db, later(30))
    expect([s.status, c.messages.length]).toEqual(['paused', 2])
  })
  it('sends a failed address to Review and lowers the score', () => {
    const { r, c, s } = start()
    const before = r.score
    L.receive(db, c, 'delivery_failed')
    expect([s.status, r.contacts[0].status, r.score]).toEqual(['stopped', 'unverified', before - 20])
    expect(db.reviews.some((v) => v.recordId === r.id && v.status === 'open')).toBe(true)
  })
  it('blocks everything after an opt-out', () => {
    const { r, c } = start()
    L.receive(db, c, 'opt_out')
    expect(r.doNotContact).toBe(true)
    expect(() => L.reply(db, c, 'hello', admin)).toThrow(/not to be contacted/)
    expect(L.blockedReason(r, r.contacts[0].id)).toMatch(/not to be contacted/)
  })
})

describe('review and import', () => {
  it('accepting a doubtful fact raises the score, rejecting does not', () => {
    const r = lead('hotel-5')
    expect(r.score).toBe(60)
    const v = db.reviews.find((x) => x.recordId === r.id)!
    expect(() => L.decide(db, v.id, { action: 'reject' }, admin)).toThrow(/reason/)
    L.decide(db, v.id, { action: 'accept' }, admin)
    expect([r.score, r.outcome]).toEqual([90, 'suitable'])
    expect(() => L.decide(db, v.id, { action: 'accept' }, admin)).toThrow(/already/)
  })
  it('keeps the team’s work when a place is saved again', () => {
    const r = lead('hotel-4')
    const { stage: _s, timeline: _t, ownerId: _o, ...plain } = structuredClone(r)
    L.importRecords(db, [{ ...plain, checkedAt: new Date().toISOString() }])
    expect([lead('hotel-4').stage, lead('hotel-4').ownerId]).toEqual(['contacted', 'u2'])
  })
  it('runs the demo search to "32 found, 18 checked, 7 suitable"', () => {
    const s = L.demoSearch({ query: 'Manali, luxury hotels', kind: 'hotel', cities: ['Manali'], filters: none, limit: 7 }, null)
    const p = L.progress(s, Date.now() + 60_000)
    expect([p.status, p.counts.found, p.counts.checked, p.counts.suitable]).toEqual(['done', 32, 18, 7])
  })
})

describe('money and files', () => {
  it('adds up a quote', () => {
    expect(totals({ items: [{ product: 'x', quantity: 4, unitPrice: 25000 }], discountPct: 10, taxPct: 18, delivery: 4000 })).toEqual({
      subtotal: 100000, discount: 10000, taxable: 94000, tax: 16920, total: 110920,
    })
  })
  it('makes safe CSV and full-day calendar files', () => {
    expect(toCsv([['=1+1', 'a"b', 5]])).toContain(`"'=1+1","a""b","5"`)
    const ics = toIcs({ id: 'e', name: 'Fair, Delhi', start: '2027-03-12', end: '2027-03-14', place: 'Hall', url: null })
    expect(ics).toContain('DTSTART;VALUE=DATE:20270312')
    expect(ics).toContain('DTEND;VALUE=DATE:20270315')
    expect(ics).toContain('SUMMARY:Fair\\, Delhi')
  })
})
