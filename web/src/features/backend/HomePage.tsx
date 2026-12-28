import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Card, Panel } from '@/components/ui/card'
import { useUser } from '@/features/auth/auth'
import { dateTime } from '@/lib/utils'
import { usePending, useRanked, useSummary } from './api'

function Tile({ label, value, to }: { label: string; value: number; to?: string }) {
  const body: ReactNode = <><p className="text-2xl font-semibold tabular-nums">{value.toLocaleString('en-IN')}</p><p className="text-muted-foreground">{label}</p></>
  return to ? <Link to={to} className="rounded-md border bg-card p-4 hover:border-primary">{body}</Link> : <Card className="p-4">{body}</Card>
}

const ORDER = ['NEW', 'QUALIFIED', 'CONTACTED', 'IN_DISCUSSION', 'WON', 'LOST']
function Bars({ title, values, none }: { title: string; values: Record<string, number>; none: string }) {
  const place = (k: string) => (ORDER.includes(k) ? ORDER.indexOf(k) : 99)
  const rows = Object.entries(values).sort(([a, x], [b, y]) => place(a) - place(b) || y - x)
  const max = Math.max(1, ...rows.map(([, n]) => n))
  return (
    <Panel title={title}>
      {rows.some(([, n]) => n) ? (
        <ul className="space-y-2.5">
          {rows.map(([k, n]) => (
            <li key={k} className="grid grid-cols-[8.5rem_1fr_2.5rem] items-center gap-3">
              <span className="truncate text-muted-foreground">{words(k)}</span>
              <span className="h-4" aria-hidden><span className="block h-full rounded-r bg-info" style={{ width: `${(n / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums">{n}</span>
            </li>
          ))}
        </ul>
      ) : <Empty title={none} />}
    </Panel>
  )
}

function Ranked() {
  return (
    <Panel title="Best leads" action={<Link className="link" to="/leads">All leads</Link>}>
      <Load query={useRanked()}>
        {(rows) => rows.length ? (
          <ol className="divide-y">
            {rows.map((r) => (
              <li key={r.id}>
                <Link to={`/leads/${r.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-primary">
                  <span className="min-w-0"><span className="block truncate font-medium">{r.organization?.name ?? 'Name not found'}</span><span className="text-[13px] text-muted-foreground">{[r.organization?.city, r.organization?.type && words(r.organization.type)].filter(Boolean).join(', ')}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><Status value={r.status} />{r.score != null && <Score value={r.score} />}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : <Empty title="No scored leads yet" text="Leads appear here after the backend has scored them." />}
      </Load>
    </Panel>
  )
}

function Pending() {
  return (
    <Panel title="Emails waiting for approval">
      <Load query={usePending(true)}>
        {(rows) => rows.length ? (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="py-2.5">
                {r.leadId ? <Link className="font-medium hover:text-primary" to={`/leads/${r.leadId}`}>{r.subject || 'No subject'}</Link> : <p className="font-medium">{r.subject || 'No subject'}</p>}
                {r.submittedAt && <p className="text-[13px] text-muted-foreground">Sent for review {dateTime(r.submittedAt)}</p>}
              </li>
            ))}
          </ul>
        ) : <Empty title="Nothing to approve" />}
      </Load>
    </Panel>
  )
}

export default function BackendHomePage() {
  const user = useUser()
  const isAdmin = user.role === 'admin'
  return (
    <>
      <PageHead title={`Hello, ${user.name.split(/[\s@]/)[0]}`} text="Numbers from the Metalit backend." />
      <Load query={useSummary()}>
        {({ data: s, meta }) => (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="Leads" value={s.leads} to="/leads" /><Tile label="Organisations" value={s.organizations} />
              <Tile label="Contacts" value={s.contacts} /><Tile label="Emails to approve" value={s.pendingApprovals} />
            </div>
            {meta?.sendingEnabled === false && <p className="text-muted-foreground">Email sending is switched off in the backend.</p>}
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <div className="min-w-0 space-y-5">{isAdmin && <Pending />}<Ranked /></div>
              <div className="min-w-0 space-y-5">
                <Bars title="Leads by status" values={s.leadsByStatus} none="No leads yet" />
                <Bars title="Leads by score band" values={s.leadsByBand} none="No leads yet" />
                <Bars title="Organisations by type" values={s.organizationsByType} none="No organisations yet" />
              </div>
            </div>
          </div>
        )}
      </Load>
    </>
  )
}
