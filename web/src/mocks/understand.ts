import type { Filters, Kind, Preview } from '@/types/domain'
import destinations from './destinations.json'

/** A short copy of engine/app/understand.py, so the demo behaves like the real engine. */
type Destination = (typeof destinations)[number]
const TERRAIN: Record<string, string> = {
  mountain: 'mountain', mountains: 'mountain', himalaya: 'mountain', himalayas: 'mountain', himalayan: 'mountain', snow: 'snow',
  snowy: 'snow', ski: 'snow', hill: 'hill', hills: 'hill', beach: 'beach', beaches: 'beach', sea: 'beach', coast: 'beach',
  desert: 'desert', dunes: 'desert', lake: 'lake', lakes: 'lake', forest: 'forest', jungle: 'forest', river: 'river', city: 'city',
}
const CLIMATE: Record<string, string> = { cold: 'cold', winter: 'cold', cool: 'cold', hot: 'hot', warm: 'hot', mild: 'mild' }
const PROPERTY: Record<string, string> = {
  luxury: 'luxury', boutique: 'boutique', villa: 'villa', villas: 'villa', heritage: 'heritage', resort: 'resort', resorts: 'resort',
}
const VAGUE = new Set(['summer', 'vacation', 'holiday', 'holidays', 'tourist', 'travel', 'season'])
const FILLER = new Set(
  ('hotel hotels in at near the and for with of a an only area areas place places india best top station stations event events exhibition ' +
    'exhibitions expo expos magazine magazines find search outdoor garden property properties region home decor hospitality design trade show fair').split(' '),
)
const STATES: Record<string, string> = {
  himachal: 'Himachal Pradesh', kashmir: 'Jammu and Kashmir', jammu: 'Jammu and Kashmir', bengal: 'West Bengal', arunachal: 'Arunachal Pradesh',
}
export const MAX_CITIES = 6
export const findCity = (name: string) => {
  const n = name.toLowerCase()
  return destinations.find((d) => d.city.toLowerCase() === n || (d.aliases as string[]).includes(n))
}

export function understand(query: string, kind: Kind, given: Filters): Preview {
  const text = query.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
  const words = text.split(/\s+/).filter(Boolean)
  const has = (phrase: string) => ` ${words.join(' ')} `.includes(` ${phrase.toLowerCase()} `)
  const filters = { ...given, propertyType: given.propertyType ?? words.map((w) => PROPERTY[w]).find(Boolean) ?? null }
  const keep = (d: Destination) =>
    (!filters.region || filters.region === d.region) &&
    (!filters.terrain || d.terrain.includes(filters.terrain)) &&
    (!filters.climate || filters.climate === d.climate)
  const answer = (
    interpretation: Preview['interpretation'], message: string, found: Destination[] = [], choices: Preview['choices'] = [],
  ): Preview => ({
    query, kind, interpretation, message, choices, filters,
    cities: found.slice(0, MAX_CITIES).map((d) => ({ city: d.city, state: d.state })),
  })
  const list = (d: Destination[]) => d.slice(0, MAX_CITIES).map((x) => x.city).join(', ')

  const terrain = words.map((w) => TERRAIN[w]).filter(Boolean)
  const climate = words.map((w) => CLIMATE[w]).filter(Boolean)
  let named = destinations.filter((d) => [d.city, ...(d.aliases as string[])].some(has))
  if (!named.length) {
    const states = words.map((w) => STATES[w]).filter(Boolean)
    const inState = destinations.filter((d) => (has(d.state) || states.includes(d.state)) && keep(d))
    const fitting = inState.filter((d) => terrain.every((t) => d.terrain.includes(t)))
    named = fitting.length ? fitting : inState
  }
  const known = new Set([
    ...Object.keys(TERRAIN), ...Object.keys(CLIMATE), ...Object.keys(PROPERTY), ...Object.keys(STATES), ...VAGUE, ...FILLER,
    ...named.flatMap((d) => [d.city, d.state, ...(d.aliases as string[])].flatMap((n) => n.toLowerCase().split(' '))),
  ])
  const hint = [...new Set([...terrain, ...climate])].join(' ')

  if (kind === 'hotel' && words.some((w) => !known.has(w) && !/^\d+$/.test(w)))
    return answer(
      'name', `Looking for a property called "${query}"${named.length ? ` in ${named[0].city}` : ''}.`, named,
      hint && !named.length ? [{ label: `Search ${hint} areas instead`, query: hint }] : [],
    )
  if (named.length) return answer('place', `Searching ${list(named)}.`, named)
  if (hint || filters.terrain || filters.climate || filters.region) {
    const found = destinations.filter(
      (d) => terrain.every((t) => d.terrain.includes(t)) && climate.every((c) => c === d.climate) && keep(d),
    )
    return found.length
      ? answer('tag', `Searching ${hint || 'matching'} areas: ${list(found)}.`, found)
      : answer('unclear', 'No place in the list matches all of these choices. Remove a filter or type a city.')
  }
  if (words.some((w) => VAGUE.has(w)))
    return answer('unclear', 'This could mean cool hills or warm beaches. Which one do you want?', [], [
      { label: 'Cool hill stations', query: 'cold hill' },
      { label: 'Warm beaches', query: 'hot beach' },
    ])
  if (kind !== 'hotel')
    return answer('place', 'No city given, so searching New Delhi, Mumbai and Bengaluru.', ['New Delhi', 'Mumbai', 'Bengaluru'].map((c) => findCity(c)!))
  return answer('unclear', 'Type a hotel name, a city, or a word such as "mountain" or "beach".')
}
