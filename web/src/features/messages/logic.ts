import { z } from 'zod'

/** Who sends the messages. All of it must be filled in before an email can open. */
export const senderSchema = z.object({
  brand: z.string().trim().min(1, 'Type the brand name'),
  name: z.string().trim().min(1, 'Type your name'),
  phone: z.string().trim().regex(/^\+?[\d ()-]{8,20}$/, 'Type a full phone number'),
  email: z.string().trim().pipe(z.email('Type a full email')),
  website: z.string().trim().pipe(z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Type the full address, such as https://example.com' })),
})
export type Sender = z.infer<typeof senderSchema>
export const noSender: Sender = { brand: '', name: '', phone: '', email: '', website: '' }

export type Person = {
  id: string; name?: string | null; designation?: string | null; email?: string | null; phone?: string | null; verificationStatus?: string | null; consentStatus?: string | null
  /** The office of a hotel group, not this hotel's own contact */
  ofGroup?: boolean
}
const plain = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/* ---------- Which contact comes first ---------- */

const ROLES = ['General Manager', 'Owner', 'Purchase', 'Sales', 'General', 'Other'] as const
const GENERAL = /^(info|contact|hello|enquir\w*|inquir\w*|reception|front ?(desk|office)|office|general|admin|mail|stay)\b/

/** The place in the order General Manager, owner, purchase, sales, general. The email name helps when no role is saved. */
export function roleOf(c: Person): (typeof ROLES)[number] {
  const role = plain(c.designation).replace(/[._-]+/g, ' ')
  const text = role || plain(c.email).split('@')[0].replace(/[._-]+/g, ' ')
  if (/\b(assistant|asst|deputy)\b/.test(text)) return 'Other'
  if (/\bgeneral manager\b|\bgm\b/.test(text)) return 'General Manager'
  if (/\b(co ?)?(owners?|founders?|proprietor|promoter)\b/.test(text)) return 'Owner'
  if (/\b(purchas\w*|procurement|buyer)\b/.test(text)) return 'Purchase'
  if (/\bsales\b/.test(text)) return 'Sales'
  return GENERAL.test(text) ? 'General' : 'Other'
}

/** Why this contact must not get an email, or null when it may. */
export function blockedReason(c: Person): string | null {
  if (plain(c.consentStatus) === 'opted_out') return 'This contact asked not to be contacted.'
  if (!plain(c.email)) return 'Email not found.'
  if (!z.email().safeParse(c.email!.trim()).success) return 'The email address is not complete.'
  if (['invalid', 'bounced'].includes(plain(c.verificationStatus))) return 'This email address was marked as not valid.'
  return null
}
const isVerified = (c: Person) => plain(c.verificationStatus) === 'verified'

/** Best contact first. Contacts that cannot get an email come last. */
export function rankContacts<T extends Person>(contacts: T[]): T[] {
  const place = (c: T) => (blockedReason(c) ? 100 : 0) + (c.ofGroup ? 50 : 0) + ROLES.indexOf(roleOf(c)) * 2 + (isVerified(c) ? 0 : 1)
  return contacts.toSorted((a, b) => place(a) - place(b))
}

/** The best contact with a phone number, in the same order. The state of the email does not matter for a call. */
export const bestToCall = <T extends Person>(contacts: T[]): T | undefined =>
  contacts.filter((c) => plain(c.phone) && plain(c.consentStatus) !== 'opted_out').toSorted((a, b) => ROLES.indexOf(roleOf(a)) - ROLES.indexOf(roleOf(b)))[0]

/* ---------- The draft ---------- */

type Property = { name?: string | null; city?: string | null; hasOutdoorSpace?: boolean | null }
export type Draft = { subject: string; body: string }
/** The first email, the follow-up on day 7, or the last email on day 14. */
export type Kind = 'first' | 'email' | 'last'
export const kindOf = (v: string | null): Kind => (v === 'email' || v === 'last' ? v : 'first')

/** Uses only what the backend knows. A feature that is not saved is never mentioned. */
export function makeDraft(property: Property | null | undefined, contact: Person, sender: Sender, kind: Kind = 'first'): Draft {
  const name = property?.name?.trim() || 'your property'
  const city = property?.city?.trim()
  const from = { brand: sender.brand || '[brand name]', name: sender.name || '[your name]' }
  const signature = [from.name, from.brand, sender.phone || '[your phone]', sender.email || '[your email]', sender.website || '[your website]']
  const greeting = `Dear ${contact.name?.trim() || 'Sir or Madam'},`
  const end = ['If you do not want emails from us, please reply and tell me. I will not write again.', `Kind regards,\n${signature.join('\n')}`]
  if (kind !== 'first')
    return {
      subject: kind === 'last' ? `My last email about fire pits for ${name}` : `Following up: fire pits for ${name}`,
      body: [
        greeting,
        `My name is ${from.name}, from ${from.brand}. I wrote to you before about fire pits for ${name}.`,
        kind === 'last' ? 'I have not heard from you, so this is my last email about it. If it is useful later, you can reply at any time.' : 'Would you like to see some photos and details? If someone else looks after this, please tell me who I should write to.',
        ...end,
      ].join('\n\n'),
    }
  return {
    subject: `Fire pits for ${name}`,
    body: [
      greeting,
      `My name is ${from.name}, and I am writing from ${from.brand}. We make fire pits for luxury hotels, resorts and villas.`,
      property?.hasOutdoorSpace === true
        ? `I understand that ${name}${city ? ` in ${city}` : ''} has outdoor space. A fire pit could give your guests a warm place to sit together in the evening.`
        : `I would like to ask if a fire pit could be useful for your guests at ${name}${city ? ` in ${city}` : ''}.`,
      contact.ofGroup
        ? `Please could you tell me who looks after this at ${name}${city ? ` in ${city}` : ''}, with their email? I would like to send them some photos and details.`
        : 'May I send you some photos and details? If someone else looks after this, please tell me who I should write to.',
      ...end,
    ].join('\n\n'),
  }
}
/** Puts saved sender details into a draft that the user already changed. */
export const fillSender = (d: Draft, s: Sender): Draft => {
  const words: [string, string][] = [['[brand name]', s.brand], ['[your name]', s.name], ['[your phone]', s.phone], ['[your email]', s.email], ['[your website]', s.website]]
  const fill = (t: string) => words.reduce((x, [from, to]) => (to ? x.replaceAll(from, () => to) : x), t)
  return { subject: fill(d.subject), body: fill(d.body) }
}
const PLACEHOLDER = /\[(brand name|your (name|phone|email|website))\]/i

/* ---------- Opening the email app ---------- */

/** Windows and some email apps cut a longer link, and then a part of the message is lost. */
const MAX_LINK = 2000
export function mailLink(to: string, d: Draft): string {
  const address = encodeURIComponent(to.trim()).replaceAll('%40', '@')
  return `mailto:${address}?subject=${encodeURIComponent(d.subject.trim())}&body=${encodeURIComponent(d.body.trim().replace(/\r?\n/g, '\r\n'))}`
}
export const copyText = (to: string, d: Draft) => `To: ${to.trim()}\nSubject: ${d.subject.trim()}\n\n${d.body.trim()}`

/** Everything that must be fixed before the message may leave. An empty list means it is ready for the tick. */
export function problemsOf(v: { contact: Person; draft: Draft; sender: Sender; status: string }): string[] {
  const blocked = blockedReason(v.contact)
  const known = senderSchema.safeParse(v.sender).success
  return [
    plain(v.status) === 'lost' && 'This property is marked as lost, so it must not get more messages.',
    blocked,
    !known && 'Fill in the sender details first.',
    !v.draft.subject.trim() && 'Write a subject.',
    !v.draft.body.trim() && 'Write a message.',
    known && PLACEHOLDER.test(v.draft.subject + v.draft.body) && 'Replace the words in [brackets].',
  ].filter((x) => typeof x === 'string')
}
export const tooLong = (to: string, d: Draft) => mailLink(to, d).length > MAX_LINK

/** Only a lead that nobody contacted yet moves to "Contacted". A later status is never moved back. */
export const movesToContacted = (status: string) => ['new', 'qualified'].includes(plain(status))
