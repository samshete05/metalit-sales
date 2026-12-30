import { backendUrl, engineUrl, isConnected, isLive, isSimulated } from './config'
import { auth } from './supabase'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const TOKEN = 'metalit-sales:token'
export const token = {
  get: () => sessionStorage.getItem(TOKEN),
  set: (v: string) => sessionStorage.setItem(TOKEN, v),
  clear: () => sessionStorage.removeItem(TOKEN),
}

/** Only the real engine and its office check the Supabase login. The demo engine and the demo API never receive that token. */
async function engineToken(refresh: boolean): Promise<string> {
  const { protocol, hostname } = new URL(engineUrl)
  if (protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(hostname)) throw new ApiError('The address of the research engine must start with https.', 0)
  const { data } = refresh ? await auth().refreshSession() : await auth().getSession()
  if (!data.session) throw new ApiError('Please sign in', 401)
  return data.session.access_token
}

async function request<T>(base: string, method: string, path: string, body?: unknown): Promise<T> {
  if (!base) throw new ApiError('This website does not know the address of the engine yet. Ask an admin to add it.', 0)
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const t = token.get()
  if (t && isSimulated && base === backendUrl) headers.Authorization = `Bearer ${t}`
  const locked = isConnected && (base === engineUrl ? isLive : !isSimulated)
  const send = async (login?: string) => {
    try {
      return await fetch(base + path, {
        method, headers: login ? { ...headers, Authorization: `Bearer ${login}` } : headers, body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(
        locked ? 'The engine did not answer. It may be starting. Try again in a minute.' : 'Could not reach the server. Try again.',
        0,
      )
    }
  }
  let res = await send(locked ? await engineToken(false) : undefined)
  // The session may be old. The engine did nothing yet, so asking once more is safe.
  if (locked && res.status === 401) res = await send(await engineToken(true))
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const d = data?.detail ?? data?.message
    throw new ApiError(typeof d === 'string' ? d : `Something went wrong (${res.status})`, res.status)
  }
  return data as T
}

const client = (base: string) => ({
  get: <T>(path: string) => request<T>(base, 'GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>(base, 'POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>(base, 'PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>(base, 'PATCH', path, body),
})

/** The office: leads, emails, calls, inbox, customers and orders. In the engine, or in the browser for the demo. */
export const api = client(backendUrl)
/** The Python research engine: searches and checks. */
export const engine = client(engineUrl)
