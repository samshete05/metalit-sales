import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSession = vi.fn()
const refreshSession = vi.fn()
const session = (t: string) => ({ data: { session: { access_token: t } } })
vi.mock('./supabase', () => ({ auth: () => ({ getSession, refreshSession }) }))

const calls = () => vi.mocked(fetch).mock.calls.map(([url, o]) => [url, (o?.headers as Record<string, string>).Authorization])
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })

async function load(more: Record<string, string>) {
  vi.resetModules()
  vi.unstubAllEnvs()
  const base = { VITE_SHOW_ALL_PAGES: 'false', VITE_DATA_MODE: 'demo', VITE_ENGINE_URL: 'https://engine.test', VITE_API_URL: 'https://api.test', VITE_SUPABASE_URL: 'https://auth.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }
  for (const [k, v] of Object.entries({ ...base, ...more })) vi.stubEnv(k, v)
  return import('./apiClient')
}

describe('who receives the login token', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('fetch', vi.fn(async () => reply(200)))
    getSession.mockReset().mockResolvedValue(session('one'))
    refreshSession.mockReset().mockResolvedValue(session('two'))
  })

  it('gives it to the real engine and its office', async () => {
    const { api, engine } = await load({})
    await engine.get('/searches')
    await api.get('/leads')
    expect(calls()).toEqual([['https://engine.test/searches', 'Bearer one'], ['https://engine.test/office/leads', 'Bearer one']])
  })

  it('says so when the website has no engine address', async () => {
    await expect((await load({ VITE_ENGINE_URL: '', DEV: '' })).api.get('/leads')).rejects.toThrow('does not know the address')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never gives it to the demo API, also when Research is live', async () => {
    await (await load({ VITE_SHOW_ALL_PAGES: 'true', VITE_DATA_MODE: 'live' })).api.get('/summary')
    expect(calls()).toEqual([['/api/summary', undefined]])
  })

  it('never gives it to the demo API or the demo engine', async () => {
    const { api, engine } = await load({ VITE_SHOW_ALL_PAGES: 'true' })
    await api.get('/summary')
    await engine.get('/searches')
    expect(calls()).toEqual([['/api/summary', undefined], ['/engine/searches', undefined]])
    expect(getSession).not.toHaveBeenCalled()
  })

  it('never sends it over an open connection, except on this computer', async () => {
    await expect((await load({ VITE_ENGINE_URL: 'http://engine.test' })).engine.get('/searches')).rejects.toThrow('https')
    expect(fetch).not.toHaveBeenCalled()
    await (await load({ VITE_ENGINE_URL: 'http://localhost:8000' })).engine.get('/searches')
    expect(calls()).toEqual([['http://localhost:8000/searches', 'Bearer one']])
  })

  it('refreshes an old login once, and only once', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(401, { detail: 'Your login has ended. Sign in again.' }))
    await expect((await load({})).engine.get('/searches')).rejects.toThrow('Sign in again')
    expect(calls().map((c) => c[1])).toEqual(['Bearer one', 'Bearer two'])
  })

  it('does not ask the engine when nobody is signed in', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    await expect((await load({})).engine.get('/searches')).rejects.toThrow('Please sign in')
    expect(fetch).not.toHaveBeenCalled()
  })
})
