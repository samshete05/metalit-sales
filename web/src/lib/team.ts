import { useQuery } from '@tanstack/react-query'
import type { User } from '@/types/domain'
import { api } from './apiClient'

/** Names of the active team members, for "assign" menus. */
export function useTeam() {
  const q = useQuery({ queryKey: ['team'], queryFn: () => api.get<Pick<User, 'id' | 'name' | 'role'>[]>('/team'), staleTime: 60_000 })
  const team = q.data ?? []
  return { team, nameOf: (id: string | null) => team.find((u) => u.id === id)?.name ?? 'Nobody' }
}
