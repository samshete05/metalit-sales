import type { Fact, ResearchRecord } from '@/types/domain'

export type Suggestion = { id: string; title: string; why: string; check: string; proof: { text: string; url: string | null } | null }

/** Kinds of place, found in the hotel's own words. These are kinds of fire pit, not models: the project has no product list yet. */
const places = [
  { id: 'terrace', words: /roof ?top|terrace/i, title: 'Compact fire pit for the terrace or rooftop', why: 'The hotel has a terrace or rooftop where guests can sit in the evening.', check: 'Ask about wind, floor strength and fire rules.' },
  { id: 'lawn', words: /\blawns?\b|\bgardens?\b/i, title: 'Large fire pit for the lawn or garden', why: 'The hotel has a lawn or garden with room for a group to sit around a fire.', check: 'Ask how many guests should sit around it.' },
  { id: 'courtyard', words: /courtyard|\bpatio/i, title: 'Centrepiece fire pit for the courtyard', why: 'A courtyard is a natural meeting place, so one fire pit can be its centre.', check: 'Ask for the size, and if it is open to the sky.' },
]

/** What a salesperson can suggest to this hotel. Only confirmed facts count, and each suggestion shows its proof. */
export function suggest(r: ResearchRecord): { items: Suggestion[]; tips: string[] } {
  const yes = (key: string) => r.facts.find((f) => f.key === key && f.status === 'confirmed' && f.value === true && !/\b(missing|unavailable)\b/i.test(f.sourceSentence ?? ''))
  const proof = (f: Fact) => (f.sourceSentence ? { text: f.sourceSentence, url: f.sourceUrl } : null)
  const [dining, events, cold] = [yes('fire_dining'), yes('weddings'), r.facts.find((f) => f.key === 'cold_location' && f.status === 'confirmed')]
  const outdoor = [yes('open_space'), yes('outdoor_space'), dining].filter((f) => f !== undefined)
  const items: Suggestion[] = []

  if (dining) {
    items.push(/bonfire|camp ?fire|fire ?pit/i.test(dining.sourceSentence ?? '')
      ? { id: 'bonfire', title: 'Permanent fire pit for their bonfire evenings', why: 'The hotel already offers a fire to its guests, so it knows the value.', check: 'Ask what they use now, and what they would like to improve.', proof: proof(dining) }
      : { id: 'dining', title: 'Fire pit beside the outdoor dining area', why: 'Guests already eat or drink outside. A fire pit gives them a reason to stay longer.', check: 'Ask how much space there is between the tables.', proof: proof(dining) })
  }
  for (const { words, ...place } of places) {
    const f = outdoor.find((x) => words.test(x.sourceSentence ?? ''))
    if (f) items.push({ ...place, proof: proof(f) })
  }
  if (!items.length && outdoor[0]) items.push({ id: 'seating', title: 'Fire pit for the outdoor seating area', why: 'The hotel has outdoor space for its guests.', check: 'Ask what the space looks like and how they use it in the evening.', proof: proof(outdoor[0]) })
  // A wedding hall alone can be indoors, so this needs an outdoor place too.
  if (events && items.length) items.push({ id: 'events', title: 'Fire pits for weddings and events', why: 'The hotel hosts weddings, so it may need more than one.', check: 'Ask if events are held outside, and if the fire pits must be moved.', proof: proof(events) })

  const tips = [
    cold?.value === true && `Evenings are cold${r.city ? ` in ${r.city}` : ' there'}. Talk about warmth and using the outdoor space for more months.`,
    cold?.value === false && `Evenings are not cold${r.city ? ` in ${r.city}` : ' there'}. Talk about light and atmosphere, not about heat.`,
    yes('luxury') && 'It is a luxury property. Talk about design and guest experience before price.',
    yes('buying_signal') && 'It is new or renovating. Contact it soon, while plans can still change.',
  ].filter((x) => typeof x === 'string')
  return { items, tips }
}
