import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import type { Customer, Order } from '@/types/domain'

export const useOrders = () => useQuery({ queryKey: ['orders'], queryFn: () => api.get<Order[]>('/orders') })
export const useOrder = (id: string) => useQuery({ queryKey: ['order', id], queryFn: () => api.get<{ order: Order; customer: Customer }>(`/orders/${id}`) })
export const orderStatuses = ['confirmed', 'in_production', 'dispatched', 'delivered', 'cancelled'] as const
export const paymentStatuses = ['unpaid', 'partly_paid', 'paid'] as const
