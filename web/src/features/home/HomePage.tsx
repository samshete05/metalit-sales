import { ArrowRight, CalendarDays } from 'lucide-react'
import { Link } from 'react-router'
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { factOf, showValue } from '@/components/record/parts'
import { Notice } from '@/components/shared/notice'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { useUser } from '@/features/auth/auth'
import { useSearches } from '@/features/research/api'
import { ProgressBar, stepText } from '@/features/research/parts'
import { useConnections } from '@/lib/connections'
import { useSummary } from './api'

function Tile({ label, value, to }: { label: string; value: number; to: string }) {
  return (
    <Link to={to} className="group rounded-md border bg-card p-4 hover:border-primary">
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="flex items-center justify-between gap-2 text-muted-foreground">{label}<ArrowRight className="size-4 shrink-0 group-hover:text-primary" aria-hidden /></p>
    </Link>
  )
}

function Running() {
  const q = useSearches()
  const running = q.data?.filter((s) => s.status === 'running') ?? []
  return (
    <Panel title="Running searches" action={<Link className="link" to="/research">All searches</Link>}>
      {q.isError ? <p className="text-danger">{q.error.message}</p> : running.length ? (
        <ul className="space-y-4">
          {running.map((s) => (
            <li key={s.id}>
              <Link to={`/research/${s.id}`} className="font-medium hover:text-primary">{s.query}</Link>
              <p className="mb-1.5 text-[13px] text-muted-foreground">{stepText(s)}</p>
              <ProgressBar search={s} />
            </li>
          ))}
        </ul>
      ) : <Empty title="No search is running" action={<Button asChild><Link to="/research">Start a search</Link></Button>} />}
    </Panel>
  )
}

export default function HomePage() {
  const user = useUser()
  const finding = user.role !== 'support'
  const on = useConnections()
  const missing = on ? ([['email', 'Email'], ['plivo', 'Calls'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['brave', 'Event search (Brave key)']] as const).filter(([k]) => !on[k]).map(([, name]) => name) : []
  return (
    <>
      <PageHead title={`Hello, ${user.name.split(/[\s@]/)[0]}`} text="Here is what needs your attention." simulated />
      {missing.length > 0 && <div className="mb-5"><Notice>Not connected yet: {missing.join(', ')}.{user.role === 'admin' && <> <Link className="link" to="/settings?tab=connections">See connections</Link></>}</Notice></div>}
      <Load query={useSummary()}>
        {(s) => (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {finding && <Tile label="Leads to approve" value={s.badges.leads} to="/leads?stage=new" />}
              {finding && <Tile label="Emails to approve" value={s.badges.outreach} to="/outreach" />}
              {finding && <Tile label="Records to review" value={s.badges.review} to="/review" />}
              <Tile label="Replies waiting" value={s.badges.inbox} to="/inbox?filter=needs_reply" />
              {finding ? <Tile label="Follow-ups due" value={s.followUpsDue} to="/outreach?tab=calls" /> : <Tile label="Open issues" value={s.badges.support} to="/support?status=open" />}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Needs your attention">
                {s.attention.length ? (
                  <ul className="divide-y">
                    {s.attention.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0"><p className="truncate font-medium">{a.text}</p><p className="truncate text-[13px] text-muted-foreground">{a.detail}</p></div>
                        <Button size="sm" asChild><Link to={a.link} aria-label={`${a.action}: ${a.text}`}>{a.action}</Link></Button>
                      </li>
                    ))}
                  </ul>
                ) : <Empty title="All done" text="Nothing needs you right now." />}
              </Panel>
              {finding && (
                <Panel title="Best 5 events" action={<Link className="link" to="/events">All events</Link>}>
                  {s.topEvents.length ? (
                    <ul className="divide-y">
                      {s.topEvents.map((e) => (
                        <li key={e.id}>
                          <Link to={`/events/${e.id}`} className="flex items-center gap-3 py-2.5 hover:text-primary">
                            <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.name}</span><span className="text-[13px] text-muted-foreground">{e.city}, {showValue(factOf(e, 'start_date')!)}</span></span>
                            <Score value={e.score} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : on?.brave === false ? <Empty title="Waiting for the Brave key" text="The search for events and magazines starts after the key is added to the engine." />
                    : <Empty title="No events yet" text="Search for events to see the best ones here." action={<Button asChild><Link to="/research?kind=event">Find events</Link></Button>} />}
                </Panel>
              )}
              {finding && <Running />}
              {finding && (
                <Panel title="Leads by stage">
                  {s.stages.some((x) => x.count) ? (
                    <>
                      <div className="h-56" aria-hidden>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart accessibilityLayer={false} data={s.stages.map((x) => ({ ...x, name: words(x.stage) }))} layout="vertical" margin={{ left: 0, right: 28, top: 0, bottom: 0 }}>
                            <XAxis type="number" hide />
                            <YAxis type="category" dataKey="name" width={78} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 13 }} />
                            <Bar dataKey="count" fill="var(--info)" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
                              <LabelList dataKey="count" position="right" fill="var(--foreground)" fontSize={13} />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                        {s.stages.map((x) => <li key={x.stage}><Link className="link" to={`/leads?stage=${x.stage}`}>{words(x.stage)}<span className="sr-only">: {x.count} leads</span></Link></li>)}
                      </ul>
                    </>
                  ) : <Empty title="No leads yet" text="Leads appear here after your first search." />}
                </Panel>
              )}
            </div>
          </div>
        )}
      </Load>
    </>
  )
}
