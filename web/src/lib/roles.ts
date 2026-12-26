import {
  Building2, CalendarDays, ClipboardCheck, Headset, Inbox, LayoutDashboard, Package, Search, Send, Settings, Users,
  type LucideIcon,
} from 'lucide-react'
import type { Role, Summary } from '@/types/domain'

export type NavItem = { path: string; label: string; icon: LucideIcon; badge?: keyof Summary['badges']; roles: Role[] }
const sales: Role[] = ['admin', 'sales']
const all: Role[] = ['admin', 'sales', 'support']

export const nav: { group: string | null; items: NavItem[] }[] = [
  { group: null, items: [{ path: '/', label: 'Home', icon: LayoutDashboard, roles: all }] },
  {
    group: 'Find',
    items: [
      { path: '/research', label: 'Research', icon: Search, roles: sales },
      { path: '/review', label: 'Review', icon: ClipboardCheck, badge: 'review', roles: sales },
      { path: '/leads', label: 'Leads', icon: Building2, badge: 'leads', roles: sales },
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
    group: 'Sell',
    items: [
      { path: '/customers', label: 'Customers', icon: Users, roles: all },
      { path: '/orders', label: 'Orders', icon: Package, roles: all },
      { path: '/support', label: 'Support', icon: Headset, badge: 'support', roles: all },
    ],
  },
]
export const settingsItem: NavItem = { path: '/settings', label: 'Settings', icon: Settings, roles: ['admin'] }

const every = [...nav.flatMap((g) => g.items), settingsItem]
export function canOpen(role: Role, path: string) {
  if (path.startsWith('/quotes')) return sales.includes(role)
  const item = every.find((i) => (i.path === '/' ? path === '/' : path === i.path || path.startsWith(i.path + '/')))
  return item ? item.roles.includes(role) : true
}
