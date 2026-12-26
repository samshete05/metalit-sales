import { score } from '@/lib/score'
import type { Contact, Fact, Kind, ResearchRecord, Saved } from '@/types/domain'
import { findCity } from './understand'

/** Helpers that make invented records. No real hotel, event or person is used. */
export const DAY = 864e5
export const iso = (days = 0) => new Date(Date.now() + days * DAY).toISOString()
export const day = (days: number) => iso(days).slice(0, 10)
let n = 0
export const uid = (p: string) => `${p}-${Date.now().toString(36)}${(n++).toString(36)}`

const LABELS: Record<Kind, Record<string, string>> = {
  hotel: { outdoor_space: 'Outdoor space', cold_location: 'Cold location', luxury: 'Luxury property', buying_signal: 'Buying signal' },
  event: {
    start_date: 'Start date', end_date: 'End date', venue: 'Venue', cost: 'Stall cost', deadline: 'Booking deadline',
    audience_fit: 'Audience fit', buyers: 'Buyers expected', target_city: 'Target city',
  },
  magazine: { reader_fit: 'Reader fit', issue_date: 'Issue date', cost: 'Advertising cost' },
}
/** value, sentence, and a problem when the fact is doubtful */
export type FactIn = [value: string | boolean, sentence: string, problem?: string]
export type RecordIn = {
  id: string
  kind: Kind
  name: string
  city?: string
  facts: Record<string, FactIn>
  contacts: Partial<Contact>[]
  checkedDaysAgo?: number
}

export function makeRecord(o: RecordIn): ResearchRecord {
  const slug = o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const website = `https://${slug}.example.com`
  const checkedAt = iso(-(o.checkedDaysAgo ?? 1))
  const place = o.city ? findCity(o.city) : undefined
  const facts = Object.entries(LABELS[o.kind]).map(([key, label]): Fact => {
    if (key === 'cold_location' && place)
      return {
        key, label, value: place.coldEvenings, status: 'confirmed', sourceUrl: null, checkedAt, problem: null,
        sourceSentence: "From Metalit's destinations list",
      }
    const f = o.facts[key]
    return {
      key, label, checkedAt, value: f?.[0] ?? null, sourceSentence: f?.[1] ?? null, problem: f?.[2] ?? null,
      sourceUrl: f ? `${website}/${key === 'outdoor_space' ? 'dining' : 'about'}` : null,
      status: !f ? 'not_found' : f[2] ? 'doubtful' : 'confirmed',
    }
  })
  const contacts = o.contacts.map((c, i): Contact => ({
    id: `${o.id}-c${i + 1}`, name: null, role: 'General contact', email: `info@${slug}.example.com`, phone: null, status: 'verified',
    sourceUrl: `${website}/contact`, checkedAt, ...c,
  }))
  const r = score({
    id: o.id, kind: o.kind, name: o.name, city: o.city ?? null, state: place?.state ?? null, website, placeId: null, facts, contacts,
    score: 0, scoreReasons: [], outcome: 'suitable', outcomeReason: null, checkedAt,
  } as ResearchRecord)
  return judge(r)
}

export function judge(r: ResearchRecord): ResearchRecord {
  const doubtful = r.facts.filter((f) => f.status === 'doubtful')
  const reason = !r.contacts.some((c) => c.status === 'verified')
    ? 'No verified contact'
    : doubtful.length ? `Check: ${doubtful.map((f) => f.label.toLowerCase()).join(', ')}` : r.score < 50 ? 'Low score' : null
  return { ...r, outcome: reason ? 'review' : 'suitable', outcomeReason: reason }
}

export const save = (r: ResearchRecord, extra: Partial<Saved> = {}): Saved => ({
  ...r, stage: 'new', listing: 'new', rejectedReason: null, ownerId: null, doNotContact: false,
  timeline: [{ id: uid('t'), type: 'check', text: `Found and checked. Score ${r.score}.`, by: 'Research engine', at: r.checkedAt }],
  ...extra,
})

const FIRST = ['Cedar', 'Amber', 'Silver', 'Quiet', 'Maple', 'Lantern', 'Copper', 'Willow', 'Falcon', 'Juniper', 'Marble', 'Saffron']
const LAST = ['Ridge Resort', 'Valley Retreat', 'Terrace Hotel', 'Lodge and Spa', 'Crest Villas', 'Court Hotel', 'Grove Resort', 'View Retreat']
const OUTDOOR = [
  'Guests can enjoy evening tea in our garden.', 'Our open terrace seats forty guests for dinner.',
  'A bonfire is arranged on the lawn every evening.', 'Private courtyards are attached to all suites.',
]

/** Invented results for a demo search. The same search always gives the same results. */
export function demoResults(searchId: string, kind: Kind, cities: string[], limit: number, name: string | null): ResearchRecord[] {
  const phone = (i: number) => `+91 00000 ${String(10000 + i * 37).slice(-5)}`
  const places = cities.length ? cities : [undefined]
  const out = places.flatMap((city, ci) =>
    Array.from({ length: name ? 1 : Math.min(limit, kind === 'magazine' ? 4 : limit) }, (_, i) => {
      const k = ci * 7 + i * 5 + (city?.length ?? 3)
      const id = `${kind}-${searchId}-${ci}-${i}`
      const label = `${FIRST[(k * 3 + i) % FIRST.length]} ${LAST[(k + ci) % LAST.length]}`
      if (kind === 'event')
        return makeRecord({
          id, kind, city, name: `${FIRST[(k + i) % FIRST.length]} ${i % 2 ? 'Home and Garden Expo' : 'Hospitality Fair'} ${city}`,
          facts: {
            start_date: [day(40 + k), 'Dates announced by the organiser.'], end_date: [day(42 + k), 'Dates announced by the organiser.'],
            venue: ['City Exhibition Centre', 'The show takes place at City Exhibition Centre.'], target_city: [true, `The show is in ${city}.`],
            audience_fit: [true, 'Meet hotel owners, architects and interior designers.'],
            ...(i % 3 ? { buyers: [true, 'Trade buyers attend on all days.'] as FactIn } : {}),
            ...(i % 2 ? { cost: ['₹1,40,000', 'A standard stall costs ₹1,40,000.'] as FactIn } : {}),
          },
          contacts: [{ role: 'Exhibitor desk', phone: phone(k) }], checkedDaysAgo: 0,
        })
      if (kind === 'magazine')
        return makeRecord({
          id, kind, name: `${FIRST[(k + i) % FIRST.length]} ${['Hotelier', 'Living', 'Interiors', 'Escapes'][i % 4]}`,
          facts: {
            reader_fit: [true, 'Read by hoteliers and interior designers across India.'],
            ...(i % 2 ? { issue_date: ['Next quarter issue', 'Next quarter issue closes soon.'] as FactIn } : {}),
          },
          contacts: [{ role: 'Advertising' }], checkedDaysAgo: 0,
        })
      return makeRecord({
        id, kind, city, name: name ?? label,
        facts: {
          outdoor_space: [true, OUTDOOR[k % OUTDOOR.length]],
          ...(i % 3 !== 2 ? { luxury: [true, 'A luxury stay with personal service.'] as FactIn } : {}),
          ...(i % 4 === 1 ? { buying_signal: [true, 'Our newly opened wing welcomes guests.'] as FactIn } : {}),
        },
        contacts: [{ role: i % 2 ? 'Purchase' : 'General manager', name: null, phone: phone(k) }], checkedDaysAgo: 0,
      })
    }),
  )
  return out.sort((a, b) => b.score - a.score)
}
