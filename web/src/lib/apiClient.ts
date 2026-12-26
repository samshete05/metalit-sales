import { backendUrl, engineUrl } from './config'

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

async function request<T>(base: string, method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const t = token.get()
  // The login token belongs to the backend. The engine never receives it.
  if (t && base === backendUrl) headers.Authorization = `Bearer ${t}`
  let res: Response
  try {
    res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(
      base === engineUrl ? 'The research engine is not running. Start it, then try again.' : 'Could not reach the server. Try again.',
      0,
    )
  }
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

/** Shreyash's backend: leads, messages, customers, orders, login. */
export const api = client(backendUrl)
/** The Python research engine: searches and checks. */
export const engine = client(engineUrl)
