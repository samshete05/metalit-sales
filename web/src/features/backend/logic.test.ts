import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { loadPage, mayReload } from '@/lib/reload'
import { canOpen, redirectOf } from '@/lib/roles'
import { citiesOf, filterRows, fitReasons, goodRows, NOT_SET, type RowFilter } from './logic'

const none: RowFilter = { text: '', city: '', priority: '', status: '' }
const rows = [
  { id: 1, status: 'NEW', priority: 'HOT', organization: { name: 'Made-up Pines', city: 'Testville', type: 'resort' } },
  { id: 2, status: 'IN_DISCUSSION', priority: null, organization: { name: 'Sample Villa', city: 'testville ', type: 'villa' } },
  { id: 3, status: 'NEW', priority: 'LOW', organization: null },
]
const ids = (f: Partial<RowFilter>) => filterRows(rows, { ...none, ...f }).map((r) => r.id)

describe('properties', () => {
  it('skips and counts only the bad rows', () => {
    const { good, bad } = goodRows([{ score: 5 }, { score: 'x' }, null, { score: 7 }], z.object({ score: z.number() }))
    expect(good).toEqual([{ score: 5 }, { score: 7 }])
    expect(bad).toBe(2)
  })
  it('searches and filters', () => {
    expect(ids({})).toEqual([1, 2, 3])
    expect(ids({ text: 'PINES testville' })).toEqual([1])
    expect(ids({ city: 'Testville' })).toEqual([1, 2])
    expect(ids({ priority: NOT_SET })).toEqual([2])
    expect(ids({ priority: 'HOT', status: 'NEW' })).toEqual([1])
    expect(ids({ status: 'IN_DISCUSSION' })).toEqual([2])
  })
  it('lists each city once', () => expect(citiesOf(rows)).toEqual(['Testville']))
  it('gives only reasons that the data has', () => {
    expect(fitReasons(null)).toEqual([])
    expect(fitReasons({ type: 'architect', isLuxury: false, hasOutdoorSpace: null, starCategory: 3 })).toEqual([])
    expect(fitReasons({ type: 'resort', hasOutdoorSpace: true })).toHaveLength(2)
  })
})

describe('old links and roles', () => {
  it('sends old links to the right page', () => {
    expect(redirectOf('/leads/b0000000-1')).toBe('/properties/b0000000-1')
    expect(redirectOf('/publications')).toBe('/events?tab=magazine')
  })
  it('leaves every other page alone', () => {
    for (const p of ['/', '/inbox', '/orders/o1/invoice', '/leads', '/leads/hotel-1', '/properties/x', '/research/s1', '/no-such-page']) expect(redirectOf(p), p).toBeNull()
  })
  it('keeps settings for admins, and leads away from support', () => {
    expect([canOpen('admin', '/settings'), canOpen('sales', '/settings'), canOpen('support', '/settings')]).toEqual([true, false, false])
    expect([canOpen('sales', '/leads/hotel-1'), canOpen('support', '/leads/hotel-1'), canOpen('support', '/quotes/new'), canOpen('support', '/')]).toEqual([true, false, false, true])
  })
})

describe('missing page file', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } }
  it('reloads once, then not again for a minute', () => {
    const s = store()
    expect(mayReload(s, 1e12)).toBe(true)
    expect(mayReload(s, 1e12 + 5000)).toBe(false)
    expect(mayReload(s, 1e12 + 61_000)).toBe(true)
  })
  it('shows the error when the file is still missing after the reload', async () => {
    const reload = vi.fn()
    vi.stubGlobal('window', { location: { reload } })
    vi.stubGlobal('sessionStorage', store())
    const load = loadPage(() => Promise.reject(new Error('missing')))
    void load()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await expect(load()).rejects.toThrow('missing')
    expect(reload).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
