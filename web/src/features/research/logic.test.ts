import { describe, expect, it } from 'vitest'
import { makeDraft, rankContacts, noSender } from '@/features/messages/logic'
import type { Contact, ResearchRecord } from '@/types/domain'
import { needsCheck, toPeople } from './logic'

const contact = (id: string, more: Partial<Contact>): Contact => ({ id, name: null, role: 'General contact', email: `${id}@example.com`, phone: null, status: 'verified', sourceUrl: null, checkedAt: '2026-12-29T00:00:00Z', belongsTo: 'hotel', ...more })
const record = (...contacts: Contact[]) => ({ id: 'r', kind: 'hotel', name: 'Made-up Pines', city: 'Testville', contacts }) as unknown as ResearchRecord

describe('an email from a research result', () => {
  it('asks for a new check when the hotel of a contact was never checked', () => {
    expect(needsCheck(record(contact('a', { belongsTo: undefined })))).toBe(true)
    expect(needsCheck(record(contact('a', { belongsTo: null })))).toBe(true)
    expect(needsCheck(record(contact('a', {}), contact('b', { belongsTo: 'group' })))).toBe(false)
    expect(needsCheck(record())).toBe(false)
  })
  it("puts the hotel's own contact before a better role in the group", () => {
    const people = toPeople(record(contact('boss', { role: 'General manager', belongsTo: 'group' }), contact('desk', {})))
    expect(rankContacts(people).map((p) => p.id)).toEqual(['desk', 'boss'])
  })
  it('tells the group which hotel the email is about, and asks for the right person', () => {
    const [group] = toPeople(record(contact('office', { belongsTo: 'group' })))
    const { body } = makeDraft({ name: 'Made-up Pines', city: 'Testville' }, group, noSender)
    expect(body).toContain('Please could you tell me who looks after this at Made-up Pines in Testville')
    expect(body).not.toContain('If someone else looks after this')
  })
})
