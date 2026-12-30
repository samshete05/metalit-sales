import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { api, ApiError, token } from '@/lib/apiClient'
import { read } from '@/lib/backend'
import { isConnected, isSimulated } from '@/lib/config'
import { auth } from '@/lib/supabase'
import type { Role, User } from '@/types/domain'

type Session = { token: string; user: User }
type Auth = {
  user: User | null
  ready: boolean
  problem: string | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => void
  /** Development only, and only without the real backend. */
  switchRole: ((role: Role) => Promise<void>) | null
}
const Context = createContext<Auth | null>(null)

/* ---------- The real login: Supabase, then GET /me ---------- */

const meSchema = z.object({ data: z.object({ id: z.string(), name: z.string().nullish(), role: z.enum(['ADMIN', 'MEMBER']) }) })

function BackendAuth({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const account = useRef<string | null>(null)

  const clear = useCallback(() => {
    account.current = null
    token.clear()
    qc.clear()
    setUser(null)
  }, [qc])

  const load = useCallback(async () => {
    const { data } = await auth().getSession()
    if (!data.session) return clear()
    const { data: me } = await read('/me', meSchema)
    account.current = data.session.user.id
    if (!isSimulated) token.clear()
    const role: Role = me.role === 'ADMIN' ? 'admin' : 'sales'
    const email = data.session.user.email ?? ''
    // The fake API needs its own user. It never receives the Supabase token.
    if (isSimulated) token.set(role === 'admin' ? 'demo.u1' : 'demo.u2')
    qc.clear()
    setProblem(null)
    setUser({ id: me.id, name: me.name || email, email, role, active: true })
  }, [clear, qc])

  useEffect(() => {
    load().catch((e: Error) => { if (!(e instanceof ApiError && e.status === 401)) setProblem(e.message) }).finally(() => setReady(true))
    const { data } = auth().onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') clear()
      // Another tab signed in with another account. Start again, so two accounts never mix.
      else if (session && account.current && session.user.id !== account.current) window.location.reload()
    })
    return () => data.subscription.unsubscribe()
  }, [load, clear])

  const value = useMemo<Auth>(
    () => ({
      user, ready, problem, switchRole: null,
      signIn: async (email, password) => {
        const { error } = await auth().signInWithPassword({ email, password })
        if (error) throw new Error(error.code === 'invalid_credentials' ? 'Wrong email or password' : error.message)
        try {
          await load()
        } catch (e) {
          await auth().signOut({ scope: 'local' })
          throw e
        }
      },
      signOut: () => { clear(); void auth().signOut({ scope: 'local' }) },
    }),
    [user, ready, problem, load, clear],
  )
  return <Context value={value}>{children}</Context>
}

/* ---------- The demo login ---------- */

function DemoAuth({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(!token.get())
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!token.get()) return
    api.get<User>('/auth/me').then(setUser, (e: ApiError) => (e.status === 401 ? token.clear() : setProblem(e.message))).finally(() => setReady(true))
  }, [])
  const start = useCallback((s: Session) => {
    token.set(s.token)
    qc.clear()
    setProblem(null)
    setUser(s.user)
  }, [qc])
  const value = useMemo<Auth>(
    () => ({
      user, ready, problem,
      signIn: async (email, password) => start(await api.post<Session>('/auth/login', { email, password })),
      switchRole: async (role) => start(await api.post<Session>('/dev/login-as', { role })),
      signOut: () => { token.clear(); qc.clear(); setUser(null) },
    }),
    [user, ready, problem, start, qc],
  )
  return <Context value={value}>{children}</Context>
}

export const AuthProvider = isConnected ? BackendAuth : DemoAuth

export function useAuth() {
  const a = use(Context)
  if (!a) throw new Error('useAuth needs AuthProvider')
  return a
}
/** The signed-in user. Only for pages behind the login. */
export const useUser = () => useAuth().user!
