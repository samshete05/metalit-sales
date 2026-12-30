import type { ZodType } from 'zod'
import { ApiError } from './apiClient'
import { canWrite, realBackend } from './config'
import { auth } from './supabase'

/** Shreyash's real backend. Only write() can change his data, and it is off by default. See BACKEND.md. */

const MESSAGES: Record<number, string> = {
  403: 'Your account cannot open this. Ask Shreyash to check your access.',
  404: 'The backend has no such record.',
  429: 'Too many requests. Wait a minute, then try again.',
}

type Change = { method: 'PATCH'; body: unknown }

async function send(path: string, accessToken: string, change?: Change) {
  try {
    return await fetch(realBackend.url + path, {
      method: change?.method,
      headers: { Authorization: `Bearer ${accessToken}`, ...(change && { 'Content-Type': 'application/json' }) },
      body: change && JSON.stringify(change.body),
    })
  } catch {
    throw new ApiError('Could not reach the backend. It may be starting, or it may not allow this website address yet. Try again in a minute.', 0)
  }
}

/** Sends one request and returns the raw answer, or throws a message the user can read. */
async function ask(path: string, change?: Change): Promise<unknown> {
  const { data } = await auth().getSession()
  if (!data.session) throw new ApiError('Please sign in', 401)
  let res = await send(path, data.session.access_token, change)
  if (res.status === 401) {
    // The session may be old. Refresh it once, and only once.
    const fresh = await auth().refreshSession()
    if (fresh.data.session) res = await send(path, fresh.data.session.access_token, change)
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const e = (body as { error?: { message?: string; code?: string; requestId?: string } } | null)?.error
    if (res.status === 401) {
      await auth().signOut({ scope: 'local' })
      throw new ApiError('The backend did not accept your login. Sign in again.', 401)
    }
    const id = res.headers.get('X-Request-Id') ?? e?.requestId
    const text = MESSAGES[res.status] ?? `The backend had a problem (${res.status}). Try again.`
    throw new ApiError(id && res.status >= 500 ? `${text} Request id: ${id}` : text, res.status)
  }
  return body
}

/** The only way to change something in the backend. It never repeats a request by itself. */
export async function write(path: string, body: unknown): Promise<void> {
  if (!canWrite) throw new ApiError('Saving is switched off on this website.', 0)
  await ask(path, { method: 'PATCH', body })
}

export async function read<T>(path: string, schema: ZodType<T>): Promise<T> {
  const body = await ask(path)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.') || 'response'
    throw new ApiError(`The backend sent something unexpected in "${where}" of ${path.split('?')[0]}.`, 200)
  }
  return parsed.data
}
