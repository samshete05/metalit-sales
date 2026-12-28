import { lazy, type ComponentType } from 'react'
import { createBrowserRouter, Link, Navigate, Outlet, useLocation, useParams } from 'react-router'
import { Empty, Loading, Problem } from '@/components/shared/states'
import { Button } from '@/components/ui/button'
import { useAuth, useUser } from '@/features/auth/auth'
import { LoginPage, ResetPage, SetPasswordPage } from '@/features/auth/pages'
import { isConnected, isRealId } from '@/lib/config'
import { canOpen } from '@/lib/roles'
import { Layout } from './Layout'

function Protected() {
  const { user, ready, problem } = useAuth()
  const { pathname, search } = useLocation()
  if (!ready) return <Loading />
  if (problem) return <Problem text={problem} retry={() => location.reload()} />
  return user ? <Layout /> : <Navigate to="/login" replace state={{ from: pathname + search }} />
}
/** Hides pages the role cannot use. The backend must check the role as well. */
function RoleGate() {
  const { role } = useUser()
  const { pathname } = useLocation()
  if (canOpen(role, pathname)) return <Outlet />
  return <Empty title="No access" text="Your role cannot open this page. Ask an admin if you need it." action={<Button asChild><Link to="/">Go to Home</Link></Button>} />
}
const NotFound = () => <Empty title="Page not found" text="The address may be wrong." action={<Button asChild><Link to="/">Go to Home</Link></Button>} />
const Crash = () => <Problem text="This page had a problem." retry={() => location.reload()} />

const page = (load: () => Promise<{ default: ComponentType }>) => {
  const Page = lazy(load)
  return <Page />
}

const DemoLead = lazy(() => import('@/features/leads/LeadPage'))
const RealLead = lazy(() => import('@/features/backend/LeadPage'))
/** Demo pages such as Inbox still link to demo leads, so the id decides which page opens. */
function AnyLead() {
  const { id = '' } = useParams()
  return isConnected && isRealId(id) ? <RealLead key={id} /> : <DemoLead />
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <Crash /> },
  { path: '/reset-password', element: <ResetPage /> },
  { path: '/set-password', element: <SetPasswordPage /> },
  {
    element: <Protected />, errorElement: <Crash />,
    children: [{
      element: <RoleGate />, errorElement: <Crash />,
      children: [
        { path: '/', element: page(() => (isConnected ? import('@/features/backend/HomePage') : import('@/features/home/HomePage'))) },
        { path: '/research', element: page(() => import('@/features/research/ResearchPage')) },
        { path: '/research/:id', element: page(() => import('@/features/research/SearchPage')) },
        { path: '/review', element: page(() => import('@/features/review/ReviewPage')) },
        { path: '/leads', element: page(() => (isConnected ? import('@/features/backend/LeadsPage') : import('@/features/leads/LeadsPage'))) },
        { path: '/leads/:id', element: <AnyLead /> },
        { path: '/events', element: page(() => import('@/features/events/EventsPage')) },
        { path: '/events/:id', element: page(() => import('@/features/events/EventPage')) },
        { path: '/outreach', element: page(() => import('@/features/outreach/OutreachPage')) },
        { path: '/inbox', element: page(() => import('@/features/inbox/InboxPage')) },
        { path: '/customers', element: page(() => import('@/features/customers/CustomersPage')) },
        { path: '/customers/:id', element: page(() => import('@/features/customers/CustomerPage')) },
        { path: '/quotes/new', element: page(() => import('@/features/quotes/NewQuotePage')) },
        { path: '/quotes/:id', element: page(() => import('@/features/quotes/QuotePage')) },
        { path: '/orders', element: page(() => import('@/features/orders/OrdersPage')) },
        { path: '/orders/:id', element: page(() => import('@/features/orders/OrderPage')) },
        { path: '/orders/:id/invoice', element: page(() => import('@/features/orders/InvoicePage')) },
        { path: '/support', element: page(() => import('@/features/support/SupportPage')) },
        { path: '/support/:id', element: page(() => import('@/features/support/TicketPage')) },
        { path: '/settings', element: page(() => import('@/features/settings/SettingsPage')) },
        { path: '*', element: <NotFound /> },
      ],
    }],
  },
])
