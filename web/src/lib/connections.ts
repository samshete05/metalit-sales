import { useQuery } from '@tanstack/react-query'
import type { Connections, Product } from '@/types/domain'
import { api } from './apiClient'
import { isSimulated } from './config'

/** What the engine can really use now. The demo has no real connections, so it never asks. */
export const useConnections = () => useQuery({ queryKey: ['connections'], enabled: !isSimulated, queryFn: () => api.get<Connections>('/connections'), staleTime: 60_000 }).data
export const useProducts = () => useQuery({ queryKey: ['products'], enabled: !isSimulated, queryFn: () => api.get<Product[]>('/products') }).data ?? []
