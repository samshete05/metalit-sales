import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import type { Saved } from '@/types/domain'

export const useLeads = () => useQuery({ queryKey: ['leads'], queryFn: () => api.get<Saved[]>('/leads') })
/** One saved hotel, event or magazine. Refreshes often, so a sent email or a reply shows up by itself. */
export const useRecord = (id: string) => useQuery({ queryKey: ['record', id], queryFn: () => api.get<Saved>(`/records/${id}`), refetchInterval: 5000 })
export const useApprove = () => useAction((id: string) => api.post(`/leads/${id}/approve`), 'Lead approved')
export const useReject = () => useAction(({ id, reason }: { id: string; reason: string }) => api.post(`/leads/${id}/reject`, { reason }), 'Lead rejected')
export const useAssign = () => useAction((v: { ids: string[]; ownerId: string | null }) => api.patch('/leads/assign', v), 'Owner changed')
export const useAddCall = () => useAction((recordId: string) => api.post('/calls', { recordId }), 'Added to the call list')
