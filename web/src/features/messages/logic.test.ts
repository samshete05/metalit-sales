import { describe, expect, it } from 'vitest'
import { bestToCall, blockedReason, copyText, fillSender, mailLink, makeDraft, movesToContacted, problemsOf, rankContacts, roleOf, senderSchema, tooLong, type Person, type Sender } from './logic'

const sender: Sender = { brand: 'Test Brand', name: 'Test Sender', phone: '+91 00000 00000', email: 'sender@example.com', website: 'https://example.com' }
const person = (id: string, designation: string | null, more: Partial<Person> = {}): Person => ({ id, designation, email: `${id}@example.com`, verificationStatus: 'verified', ...more })
const gm = person('p1', 'General Manager', { name: 'Test Person' })
const hotel = { name: 'Made-up Pines', city: 'Testville', hasOutdoorSpace: null }

describe('best contact', () => {
  it('follows General Manager, owner, purchase, sales, general', () => {
    const list = [person('a', 'Chef'), person('b', 'Reception'), person('c', 'Sales Manager'), person('d', 'Purchase Head'), person('e', 'Owner'), person('f', 'General Manager')]
    expect(rankContacts(list).map((c) => c.id)).toEqual(['f', 'e', 'd', 'c', 'b', 'a'])
  })
  it('uses the email name only when no role is saved', () => {
    expect(roleOf(person('x', null, { email: 'purchase.dept@example.com' }))).toBe('Purchase')
    expect(roleOf(person('x', null, { email: 'info@example.com' }))).toBe('General')
    expect(roleOf(person('x', 'Chef', { email: 'gm@example.com' }))).toBe('Other')
    expect(roleOf(person('x', 'Assistant General Manager'))).toBe('Other')
  })
  it('prefers a verified email within one role, and puts blocked contacts last', () => {
    const list = [person('a', 'General Manager', { email: null }), person('b', 'Owner', { verificationStatus: null }), person('c', 'Owner'), person('d', 'General Manager', { consentStatus: 'OPTED_OUT' })]
    expect(rankContacts(list).map((c) => c.id).slice(0, 2)).toEqual(['c', 'b'])
  })
  it('finds who to call, even without an email', () => {
    const list = [person('a', 'Sales', { phone: '1' }), person('b', 'Owner', { phone: '2', email: null }), person('c', 'General Manager'), person('d', 'General Manager', { phone: '3', consentStatus: 'OPTED_OUT' })]
    expect(bestToCall(list)?.id).toBe('b')
    expect(bestToCall([])).toBeUndefined()
  })
  it('blocks people who said no and addresses that do not work', () => {
    expect(blockedReason(gm)).toBeNull()
    expect(blockedReason({ ...gm, consentStatus: 'OPTED_OUT' })).toMatch(/not to be contacted/)
    expect(blockedReason({ ...gm, verificationStatus: 'invalid' })).toMatch(/not valid/)
    expect(blockedReason({ ...gm, email: 'gm at hotel' })).toMatch(/not complete/)
  })
})

describe('draft', () => {
  it('mentions outdoor space only when the data has it', () => {
    expect(makeDraft(hotel, gm, sender).body).not.toMatch(/outdoor/i)
    expect(makeDraft({ ...hotel, hasOutdoorSpace: false }, gm, sender).body).not.toMatch(/outdoor/i)
    expect(makeDraft({ ...hotel, hasOutdoorSpace: true }, gm, sender).body).toMatch(/Made-up Pines in Testville has outdoor space/)
  })
  it('greets by name, or politely without one', () => {
    expect(makeDraft(hotel, gm, sender).body).toMatch(/^Dear Test Person,/)
    expect(makeDraft(null, person('x', null), sender).body).toMatch(/^Dear Sir or Madam,/)
  })
  it('fills in the sender later and keeps the changes', () => {
    const early = makeDraft(hotel, gm, { brand: '', name: '', phone: '', email: '', website: '' })
    const done = fillSender({ ...early, body: `${early.body}\nMy own line` }, sender)
    expect(done.body).toMatch(/My name is Test Sender.*Test Brand[^]*My own line$/)
    expect(done.body).not.toContain('[')
  })
  it('has its own words for a follow-up and the last email', () => {
    const [second, last] = (['email', 'last'] as const).map((k) => makeDraft({ ...hotel, hasOutdoorSpace: true }, gm, sender, k))
    expect(second.subject).toBe('Following up: fire pits for Made-up Pines')
    expect(last.body).toMatch(/this is my last email/)
    for (const d of [second, last]) expect(d.body).toMatch(/^Dear Test Person,[^]*I wrote to you before[^]*do not want emails[^]*Test Sender\nTest Brand/)
  })
  it('fits in an email link', () => expect(tooLong(gm.email!, makeDraft({ ...hotel, hasOutdoorSpace: true }, gm, sender))).toBe(false))
})

describe('before it opens', () => {
  const ok = { contact: gm, draft: makeDraft(hotel, gm, sender), sender, status: 'NEW' }
  it('is ready only when everything is filled in', () => {
    expect(problemsOf(ok)).toEqual([])
    for (const key of Object.keys(sender) as (keyof Sender)[]) expect(problemsOf({ ...ok, sender: { ...sender, [key]: ' ' } }), key).toHaveLength(1)
    expect(problemsOf({ ...ok, draft: makeDraft(hotel, gm, { ...sender, phone: '' }) })).toEqual(['Replace the words in [brackets].'])
    expect(problemsOf({ ...ok, draft: { subject: ' ', body: '' } })).toHaveLength(2)
    expect(problemsOf({ ...ok, status: 'LOST' })).toHaveLength(1)
  })
  it('refuses a website that is not a web address', () => {
    for (const website of ['example.com', 'javascript:alert(1)', 'https://']) expect(senderSchema.safeParse({ ...sender, website }).success, website).toBe(false)
  })
  it('keeps special characters inside the right field', () => {
    const link = mailLink('a?bcc=x@example.com', { subject: 'A & B?', body: 'One\nTwo & #3' })
    expect(link).toBe('mailto:a%3Fbcc%3Dx@example.com?subject=A%20%26%20B%3F&body=One%0D%0ATwo%20%26%20%233')
    expect(copyText('a@example.com', { subject: 'S', body: 'B' })).toBe('To: a@example.com\nSubject: S\n\nB')
  })
  it('never moves a later status back', () => {
    expect(['NEW', 'QUALIFIED', 'CONTACTED', 'IN_DISCUSSION', 'WON', 'LOST'].filter(movesToContacted)).toEqual(['NEW', 'QUALIFIED'])
  })
})
