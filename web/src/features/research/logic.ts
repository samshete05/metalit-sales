import type { Person } from '@/features/messages/logic'
import type { ResearchRecord } from '@/types/domain'

/** Older searches never checked which hotel of a group a contact belongs to, so those contacts can be wrong. */
export const needsCheck = (r: ResearchRecord) => r.kind === 'hotel' && r.contacts.some((c) => !c.belongsTo)

/** The engine's contacts, in the form that the email page uses. */
export const toPeople = (r: ResearchRecord): (Person & { sourceUrl: string | null })[] =>
  r.contacts.map((c) => ({
    id: c.id, name: c.name, designation: c.role, email: c.email, phone: c.phone, sourceUrl: c.sourceUrl,
    verificationStatus: { verified: 'on_website', likely: 'email_not_checked', unverified: 'needs_check' }[c.status], ofGroup: c.belongsTo === 'group',
  }))
