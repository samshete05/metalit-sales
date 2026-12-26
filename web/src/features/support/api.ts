import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import type { Ticket } from '@/types/domain'

export const useTickets = () => useQuery({ queryKey: ['tickets'], queryFn: () => api.get<Ticket[]>('/tickets') })
export const useTicket = (id: string) => useQuery({ queryKey: ['ticket', id], queryFn: () => api.get<Ticket>(`/tickets/${id}`), refetchInterval: 15_000 })
export const priorities = ['high', 'normal', 'low'] as const
