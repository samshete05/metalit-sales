import { describe, expect, it } from 'vitest'
import { followUp, isClosed, RESULTS, sections, type Followed } from './logic'

const change = (id: string) => RESULTS.find((r) => r.id === id)!.change
const day = (n: number, hour = 9) => new Date(2026, 11, 1 + n, hour)
const sent = (done: number | null, more: Partial<Followed> = {}): Followed => ({ status: 'CONTACTED', firstEmailAt: day(0, 18).toISOString(), followUpsDone: done, ...more })

describe('results', () => {
  it('saves exactly what each answer means', () => {
    expect(change('price')).toEqual({ status: 'IN_DISCUSSION', priority: 'HOT' })
    expect(change('refused')).toEqual({ status: 'LOST' })
    expect(change('order')).toEqual({ status: 'WON' })
    for (const id of ['question', 'contact', 'later']) expect(change(id)?.status, id).toBe('IN_DISCUSSION')
    expect([change('silence'), change('bounced')]).toEqual([null, null])
    expect(RESULTS).toHaveLength(8)
  })
  it('says that nothing is saved when nothing is saved', () => {
    for (const r of RESULTS) expect(/^Nothing is saved/.test(r.effect), r.id).toBe(r.change === null)
  })
  it('stops the plan after every answer', () => {
    for (const r of RESULTS) if (r.change) expect(followUp({ ...sent(0), ...r.change }, day(30)).state, r.id).toBe('stopped')
  })
  it('knows a closed property', () => expect(['WON', 'lost', 'CONTACTED', 'IN_DISCUSSION'].map(isClosed)).toEqual([true, true, false, false]))
})

describe('follow-up plan', () => {
  it('is due on day 7, 10 and 14, from the morning', () => {
    for (const [done, d, kind] of [[0, 7, 'email'], [1, 10, 'call'], [2, 14, 'last']] as const) {
      expect(followUp(sent(done), day(d - 1, 23)), kind).toMatchObject({ state: 'later' })
      expect(followUp(sent(done), day(d, 0)), kind).toMatchObject({ state: 'due', step: { kind } })
    }
  })
  it('ends after the last email', () => expect(followUp(sent(3), day(60)).state).toBe('finished'))
  it('never guesses a date', () => {
    expect(followUp(sent(0, { firstEmailAt: null }), day(60)).state).toBe('unknown')
    expect(followUp(sent(0, { firstEmailAt: 'soon' }), day(60)).state).toBe('unknown')
    expect(followUp(sent(null), day(60)).state).toBe('unknown')
  })
})

it('puts each property in one place, the most urgent first', () => {
  const rows = [
    { id: 'new', status: 'NEW' }, { id: 'won', status: 'WON', priority: 'HOT' }, { id: 'lost', status: 'LOST' },
    { id: 'low', status: 'IN_DISCUSSION', priority: 'LOW', score: 99 }, { id: 'talk', status: 'IN_DISCUSSION', priority: 'HIGH', score: 5 },
    { id: 'hot1', status: 'IN_DISCUSSION', priority: 'HOT', score: null }, { id: 'hot2', status: 'IN_DISCUSSION', priority: 'HOT', score: 50 },
    { id: 'due1', ...sent(0) }, { id: 'due2', ...sent(0, { firstEmailAt: day(-3).toISOString() }) }, { id: 'nodate', status: 'CONTACTED', score: 3 }, { id: 'done', ...sent(3), score: 9 },
  ]
  const s = sections(rows, day(8))
  expect(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.map((r) => r.id)]))).toEqual({ callToday: ['hot2', 'hot1'], due: ['due2', 'due1'], talking: ['talk', 'low'], waiting: ['done', 'nodate'] })
})
