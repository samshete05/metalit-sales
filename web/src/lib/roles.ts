import {
  Building2, CalendarDays, ClipboardCheck, Headset, Hotel, Inbox, LayoutDashboard, MessageSquareReply, Package, Search, Send, Settings, SquarePen, Users,
  type LucideIcon,
} from 'lucide-react'
import type { Role, Summary } from '@/types/domain'
import { isConnected, isRealId } from './config'

export type NavItem = { path: string; label: string; icon: LucideIcon; badge?: keyof Summary['badges']; roles: Role[] }
type Group = { group: string | null; items: NavItem[] }
const sales: Role[] = ['admin', 'sales']
const all: Role[] = ['admin', 'sales', 'support']

/** The first page after login. */
export const FIRST_PAGE = '/'

const main: Group[] = [
  { group: null, items: [{ path: '/', label: 'Home', icon: LayoutDashboard, roles: all }] },
  {
    group: 'Find',
    items: [
      { path: '/research', label: 'Research', icon: Search, roles: sales },
      { path: '/review', label: 'Review', icon: ClipboardCheck, badge: 'review', roles: sales },
      { path: '/leads', label: 'Leads', icon: Hotel, badge: 'leads', roles: sales },
      { path: '/events', label: 'Events and magazines', icon: CalendarDays, roles: sales },
    ],
  },
  {
    group: 'Talk',
    items: [
      { path: '/outreach', label: 'Outreach', icon: Send, badge: 'outreach', roles: sales },
      { path: '/inbox', label: 'Inbox', icon: Inbox, badge: 'inbox', roles: all },
    ],
  },
  {
    group: 'Customers',
    items: [
      { path: '/customers', label: 'Customers', icon: Users, roles: all },
      { path: '/orders', label: 'Orders', icon: Package, roles: all },
      { path: '/support', label: 'Support', icon: Headset, badge: 'support', roles: all },
      { path: '/settings', label: 'Settings', icon: Settings, roles: ['admin'] },
    ],
  },
]
/** Pages that read Shreyash's backend. */
const shared: Group = {
  group: 'Shared backend',
  items: [
    { path: '/properties', label: 'Properties', icon: Building2, roles: all },
    { path: '/messages', label: 'Messages', icon: SquarePen, roles: all },
    { path: '/replies', label: 'Replies', icon: MessageSquareReply, roles: all },
  ],
}
export const nav = isConnected ? [...main, shared] : main

const under = (path: string, base: string) => path === base || (base !== '/' && path.startsWith(base + '/'))

/** Where an old link must go instead, or null when the page may open. */
export function redirectOf(path: string): string | null {
  const lead = /^\/leads\/([^/]+)/.exec(path)?.[1]
  if (lead && isRealId(lead)) return `/properties/${lead}`
  return under(path, '/publications') ? '/events?tab=magazine' : null
}

const every = [...main, shared].flatMap((g) => g.items)
export function canOpen(role: Role, path: string) {
  if (path.startsWith('/quotes')) return sales.includes(role)
  const item = every.find((i) => under(path, i.path))
  return item ? item.roles.includes(role) : true
}
