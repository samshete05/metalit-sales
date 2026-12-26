import { useQuery } from '@tanstack/react-query'
import { Bell, ChevronsLeft, ChevronsRight, KeyRound, LogOut, Menu as MenuIcon, Plus, RotateCcw, Search as SearchIcon, UserCog } from 'lucide-react'
import { Tooltip } from 'radix-ui'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Loading } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuLine, MenuTrigger } from '@/components/ui/menu'
import { useAuth, useUser } from '@/features/auth/auth'
import { useNotices, useSummary } from '@/features/home/api'
import { api } from '@/lib/apiClient'
import { isConnected, sourceOf } from '@/lib/config'
import { useAction } from '@/lib/hooks'
import { canOpen, nav, settingsItem, type NavItem } from '@/lib/roles'
import { cn, dateTime } from '@/lib/utils'
import type { Hit, Role } from '@/types/domain'

function Item({ item, count, small, onOpen }: { item: NavItem; count: number; small: boolean; onOpen?: () => void }) {
  const Icon = item.icon
  const link = (
    <NavLink
      to={item.path} end={item.path === '/'} onClick={onOpen} aria-label={count ? `${item.label}, ${count} need action` : item.label}
      className={({ isActive }) => cn(
        'relative flex h-9 items-center gap-3 rounded-md px-3 text-sidebar-text outline-sidebar-text transition-colors',
        isActive ? 'bg-primary font-medium text-white' : 'hover:bg-white/10', small && 'justify-center px-0',
      )}
    >
      <Icon className="size-[18px] shrink-0" aria-hidden />
      {!small && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {count > 0 && (small
        ? <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-white" aria-hidden />
        : <span className="rounded bg-white/15 px-1.5 text-xs tabular-nums" aria-hidden>{count}</span>)}
    </NavLink>
  )
  if (!small) return link
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={8} className="z-50 rounded-md bg-foreground px-2.5 py-1.5 text-[13px] text-white">{item.label}</Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function Sidebar({ small = false, onOpen }: { small?: boolean; onOpen?: () => void }) {
  const { role } = useUser()
  const badges = useSummary().data?.badges
  const show = (items: NavItem[]) => items.filter((i) => i.roles.includes(role))
  const item = (i: NavItem) => <li key={i.path}><Item item={i} small={small} onOpen={onOpen} count={(!isConnected && i.badge && badges?.[i.badge]) || 0} /></li>
  return (
    <nav aria-label="Main menu" className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sidebar-text">
      <Link to="/" onClick={onOpen} className={cn('flex h-9 items-center gap-2.5 px-1.5 font-semibold text-white outline-sidebar-text', small && 'justify-center')}>
        <img src="/favicon.svg" alt="" className="size-7" /> {small ? <span className="sr-only">Metalit Sales</span> : 'Metalit Sales'}
      </Link>
      {nav.map((g, n) => show(g.items).length > 0 && (
        <div key={n}>
          {g.group && <p className={cn('mb-1 px-3 text-xs text-sidebar-text/70', small && 'sr-only')}>{g.group}</p>}
          <ul className="space-y-0.5">{show(g.items).map(item)}</ul>
        </div>
      ))}
      {settingsItem.roles.includes(role) && <ul className="mt-auto">{item(settingsItem)}</ul>}
    </nav>
  )
}

function Find({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const go = useNavigate()
  const q = useQuery({ queryKey: ['find', text], queryFn: () => api.get<Hit[]>(`/find?q=${encodeURIComponent(text)}`), enabled: text.trim().length > 1 })
  const pick = (h: Hit) => { setText(''); setOpen(false); onDone?.(); void go(h.link) }
  return (
    <div
      ref={box} className="relative w-full" onBlur={(e) => !box.current?.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      <SearchIcon className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
      <Input
        type="search" aria-label="Search hotels, events, customers and orders" placeholder="Search saved hotels, events, orders" className="pl-9" value={text} autoFocus={autoFocus}
        onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true) }}
      />
      {open && text.trim().length > 1 && q.data && (
        <ul className="absolute inset-x-0 top-11 z-30 max-h-80 overflow-y-auto rounded-md border bg-card p-1">
          {q.data.length ? q.data.map((h) => (
            <li key={h.link}>
              <button type="button" className="flex w-full items-center justify-between gap-3 rounded px-2.5 py-2 text-left hover:bg-primary-soft" onClick={() => pick(h)}>
                <span className="min-w-0"><span className="block truncate font-medium">{h.label}</span><span className="text-[13px] text-muted-foreground">{h.detail}</span></span>
                <Badge>{h.type}</Badge>
              </button>
            </li>
          )) : <li className="px-2.5 py-2 text-muted-foreground">Nothing saved matches. Use New search to look on the web.</li>}
        </ul>
      )}
    </div>
  )
}

function Notices() {
  const { data = [] } = useNotices()
  const read = useAction(() => api.post('/notifications/read'))
  const go = useNavigate()
  const { role } = useUser()
  const mine = data.filter((n) => canOpen(role, n.link.split('?')[0]))
  const fresh = mine.filter((n) => !n.read).length
  return (
    <Menu onOpenChange={(o) => !o && fresh > 0 && read.mutate(undefined)}>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={fresh ? `Notifications, ${fresh} new` : 'Notifications'} className="relative">
          <Bell />{fresh > 0 && <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-white">{fresh}</span>}
        </Button>
      </MenuTrigger>
      <MenuContent className="w-80">
        <MenuLabel>Notifications</MenuLabel>
        {mine.length ? mine.slice(0, 8).map((n) => (
          <MenuItem key={n.id} onSelect={() => void go(n.link)}>
            <span className={cn('mt-0.5 size-2 shrink-0 self-start rounded-full', n.read ? 'bg-transparent' : 'bg-primary')} aria-hidden />
            <span><span className="block">{n.text}</span><span className="text-[13px] text-muted-foreground">{dateTime(n.at)}</span></span>
          </MenuItem>
        )) : <p className="px-2.5 py-4 text-muted-foreground">Nothing new</p>}
      </MenuContent>
    </Menu>
  )
}

const roleNames: Record<Role, string> = { admin: 'Admin', sales: 'Sales', support: 'Support' }
function UserMenu() {
  const { signOut, switchRole } = useAuth()
  const user = useUser()
  const go = useNavigate()
  const change = (role: Role) => void switchRole?.(role).then(() => go('/'), (e: Error) => toast.error(e.message))
  const reset = () => void api.post('/dev/reset').then(() => location.assign('/'))
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" className="px-1.5" aria-label={`Account menu, ${user.name}`}>
          <span className="flex size-7 items-center justify-center rounded-full bg-sidebar text-xs text-sidebar-text" aria-hidden>{user.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
        </Button>
      </MenuTrigger>
      <MenuContent>
        <div className="px-2.5 py-2"><p className="font-medium">{user.name}</p><p className="text-[13px] text-muted-foreground">{user.email}</p><p className="text-[13px] text-muted-foreground">{roleNames[user.role]}</p></div>
        {import.meta.env.DEV && (
          <>
            <MenuLine /><MenuLabel>Development only</MenuLabel>
            {switchRole && (Object.keys(roleNames) as Role[]).filter((r) => r !== user.role).map((r) => <MenuItem key={r} onSelect={() => change(r)}><UserCog /> Switch to {roleNames[r]}</MenuItem>)}
            <MenuItem onSelect={reset}><RotateCcw /> Reset simulated data</MenuItem>
          </>
        )}
        <MenuLine />
        {isConnected && <MenuItem onSelect={() => void go('/set-password')}><KeyRound /> Change password</MenuItem>}
        <MenuItem onSelect={signOut}><LogOut /> Log out</MenuItem>
      </MenuContent>
    </Menu>
  )
}

export function Layout() {
  const { role } = useUser()
  const { pathname } = useLocation()
  const [small, setSmall] = useState(() => localStorage.getItem('metalit-sales:small') === '1')
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState(false)
  useEffect(() => { localStorage.setItem('metalit-sales:small', small ? '1' : '0') }, [small])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  const source = sourceOf(pathname)
  const title = [...nav.flatMap((g) => g.items), settingsItem].find((i) => i.path !== '/' && pathname.startsWith(i.path))?.label ?? (pathname.startsWith('/quotes') ? 'Quotes' : 'Home')
  return (
    <Tooltip.Provider delayDuration={200}>
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <aside className={cn('no-print fixed inset-y-0 left-0 z-20 hidden bg-sidebar lg:block', small ? 'w-16' : 'w-60')}><Sidebar small={small} /></aside>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent title="Menu" side><Sidebar onOpen={() => setOpen(false)} /></DialogContent></Dialog>
      <Dialog open={find} onOpenChange={setFind}><DialogContent title="Search saved records"><div className="min-h-64"><Find autoFocus onDone={() => setFind(false)} /></div></DialogContent></Dialog>
      <div className={cn('flex min-h-dvh flex-col print:pl-0', small ? 'lg:pl-16' : 'lg:pl-60')}>
        <header className="no-print sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-card px-3 sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><MenuIcon /></Button>
          <Button variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label={small ? 'Show menu names' : 'Hide menu names'} onClick={() => setSmall(!small)}>{small ? <ChevronsRight /> : <ChevronsLeft />}</Button>
          <span className="truncate font-medium">{title}</span>
          <Badge tone={source === 'demo' ? 'info' : 'success'} className="shrink-0">{{ backend: 'Real data', engine: 'Live research', demo: 'Demo data' }[source]}</Badge>
          {/* Search and notifications know only demo data, so they stay hidden beside real data. */}
          {!isConnected && <div className="mx-auto hidden w-full max-w-md px-3 md:block"><Find /></div>}
          <div className={cn('ml-auto flex items-center gap-1', !isConnected && 'md:ml-0')}>
            {!isConnected && <Button variant="ghost" size="icon" className="md:hidden" aria-label="Search saved records" onClick={() => setFind(true)}><SearchIcon /></Button>}
            {role !== 'support' && <Button variant="primary" asChild className="max-sm:hidden"><Link to="/research"><Plus aria-hidden /> New search</Link></Button>}
            {!isConnected && <Notices />}<UserMenu />
          </div>
        </header>
        <main id="content" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[1400px] flex-1 p-4 outline-none sm:p-6"><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
      </div>
    </Tooltip.Provider>
  )
}
