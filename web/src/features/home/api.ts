import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import type { Notice, Summary } from '@/types/domain'

export const useSummary = () => useQuery({ queryKey: ['summary'], queryFn: () => api.get<Summary>('/summary'), refetchInterval: 15_000 })
export const useNotices = () => useQuery({ queryKey: ['notifications'], queryFn: () => api.get<Notice[]>('/notifications'), refetchInterval: 15_000 })
