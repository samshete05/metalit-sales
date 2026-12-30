import { describe, expect, it } from 'vitest'
import type { Fact, ResearchRecord } from '@/types/domain'
import { suggest } from './suggest'

const fact = (key: string, sourceSentence: string | null = null, more: Partial<Fact> = {}): Fact => ({ key, label: key, value: true, sourceUrl: 'https://hotel.example.com/', sourceSentence, checkedAt: '2026-12-30T00:00:00Z', status: 'confirmed', problem: null, ...more })
const hotel = (...facts: Fact[]) => ({ id: 'r', kind: 'hotel', name: 'Made-up Pines', city: 'Testville', facts, contacts: [] }) as unknown as ResearchRecord
const ids = (...facts: Fact[]) => suggest(hotel(...facts)).items.map((x) => x.id)

describe('what to suggest to a hotel', () => {
  it('gives different hotels different suggestions', () => {
    expect(ids(fact('open_space', 'Banquets & Lawns'), fact('fire_dining', 'Ideal for al fresco dining'), fact('weddings', 'Weddings'))).toEqual(['dining', 'lawn', 'events'])
    expect(ids(fact('open_space', 'Our rooftop looks over the sea'))).toEqual(['terrace'])
    expect(ids(fact('open_space', 'Rooms around an open courtyard'))).toEqual(['courtyard'])
  })
  it('knows a hotel that already has bonfire evenings', () => {
    expect(ids(fact('fire_dining', 'Join us for a bonfire on the lawn'))).toEqual(['bonfire', 'lawn'])
  })
  it('does not read a complaint as an offer', () => {
    expect(ids(fact('fire_dining', 'And the bonfire was missing'), fact('open_space', 'Big lawn'))).toEqual(['lawn'])
  })
  it('shows the exact line of the website as the reason', () => {
    const [first] = suggest(hotel(fact('open_space', 'Banquets & Lawns'))).items
    expect(first.proof).toEqual({ text: 'Banquets & Lawns', url: 'https://hotel.example.com/' })
  })
  it('suggests nothing without a confirmed outdoor space, also when it hosts weddings', () => {
    expect(ids(fact('weddings', 'Weddings'), fact('luxury', 'A luxury hotel'))).toEqual([])
    expect(ids(fact('open_space', 'Our lawns', { status: 'doubtful' }))).toEqual([])
    expect(ids(fact('open_space', null, { value: false }))).toEqual([])
  })
  it('still suggests something for an outdoor place it has no word for', () => {
    expect(ids(fact('outdoor_space', 'Outdoor seating for 40 guests'))).toEqual(['seating'])
  })
  it('talks about warmth only in a cold place', () => {
    const tips = (value: boolean, status: Fact['status'] = 'confirmed') => suggest(hotel(fact('open_space', 'Our lawns'), fact('cold_location', null, { value, status }))).tips.join(' ')
    expect(tips(true)).toContain('Evenings are cold in Testville')
    expect(tips(false)).toContain('not about heat')
    expect(tips(true, 'doubtful')).toBe('')
  })
})
