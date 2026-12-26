import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import type { Conversation, Customer, Order, Quote, Ticket } from '@/types/domain'

export type CustomerFile = { customer: Customer; orders: Order[]; quotes: Quote[]; tickets: Ticket[]; conversations: Conversation[] }
export const useCustomers = () => useQuery({ queryKey: ['customers'], queryFn: () => api.get<Customer[]>('/customers') })
export const useCustomer = (id: string) => useQuery({ queryKey: ['customer', id], queryFn: () => api.get<CustomerFile>(`/customers/${id}`), enabled: !!id })
