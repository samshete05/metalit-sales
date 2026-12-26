import type { ZodType } from 'zod'
import { ApiError } from './apiClient'
import { realBackend } from './config'
import { auth } from './supabase'

/** Shreyash's real backend. Read only for now: nothing here can change his data. See FRONTEND.md. */

const MESSAGES: Record<number, string> = {
  403: 'Your account cannot open this. Ask Shreyash to check your access.',
  404: 'The backend has no such record.',
  429: 'Too many requests. Wait a minute, then try again.',
}

async function send(path: string, accessToken: string) {
  try {
    return await fetch(realBackend.url + path, { headers: { Authorization: `Bearer ${accessToken}` } })
  } catch {
    throw new ApiError('Could not reach the backend. It may be starting, or it may not allow this website address yet. Try again in a minute.', 0)
  }
}

export async function read<T>(path: string, schema: ZodType<T>): Promise<T> {
  const { data } = await auth().getSession()
  if (!data.session) throw new ApiError('Please sign in', 401)
  let res = await send(path, data.session.access_token)
  if (res.status === 401) {
    // The session may be old. Refresh it once, and only once.
    const fresh = await auth().refreshSession()
    if (fresh.data.session) res = await send(path, fresh.data.session.access_token)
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
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.') || 'response'
    throw new ApiError(`The backend sent something unexpected in "${where}" of ${path.split('?')[0]}.`, res.status)
  }
  return parsed.data
}
