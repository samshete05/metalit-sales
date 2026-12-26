import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError, token } from '@/lib/apiClient'
import type { Role, User } from '@/types/domain'

type Session = { token: string; user: User }
type Auth = {
  user: User | null
  ready: boolean
  problem: string | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => void
  /** Development only. */
  switchRole: (role: Role) => Promise<void>
}
const Context = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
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
export function useAuth() {
  const a = use(Context)
  if (!a) throw new Error('useAuth needs AuthProvider')
  return a
}
/** The signed-in user. Only for pages behind the login. */
export const useUser = () => useAuth().user!
