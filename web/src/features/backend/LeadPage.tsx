import { Link, useParams } from 'react-router'
import { SourceLink } from '@/components/record/parts'
import { Details, PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { date, dateTime, safeUrl } from '@/lib/utils'
import { useContacts, useLead, useScores } from './api'

const yesNo = (v: boolean | null | undefined) => (v == null ? 'Not found' : v ? 'Yes' : 'No')

export default function BackendLeadPage() {
  const { id = '' } = useParams()
  const lead = useLead(id)
  const scores = useScores(id)
  const contacts = useContacts(lead.data?.organization?.id)
  return (
    <Load query={lead}>
      {({ lead: l, organization: o }) => {
        const place = [o?.city, o?.state].filter(Boolean).join(', ')
        return (
          <>
            <PageHead title={o?.name ?? 'Name not found'} text={place} actions={<Button asChild><Link to="/leads">Back to leads</Link></Button>}>
              {l.score != null && <Score value={l.score} />}<Status value={l.status} />
            </PageHead>
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <Panel title="Property">
                <Details rows={[
                  ['Type', o?.type && words(o.type)], ['Location', place], ['Website', safeUrl(o?.website ?? null) && <SourceLink url={o!.website!} label="Open website" />],
                  ['Outdoor space', yesNo(o?.hasOutdoorSpace)], ['Luxury', yesNo(o?.isLuxury)], ['Star category', o?.starCategory != null && String(o.starCategory)], ['Rooms', o?.roomCount != null && String(o.roomCount)],
                ]} />
              </Panel>
              <Panel title="Lead">
                <Details rows={[
                  ['Status', <Status key="s" value={l.status} />], ['Priority', l.priority ? <Status key="p" value={l.priority} /> : 'Not set'], ['Score band', l.scoreBand ? words(l.scoreBand) : 'Not scored'],
                  ['Last scored', l.lastScoredAt ? dateTime(l.lastScoredAt) : 'Never'], ['Created', l.createdAt && date(l.createdAt)],
                ]} />
              </Panel>
              <Panel title="Score history">
                <Load query={scores}>
                  {(rows) => rows.length ? (
                    <ol className="space-y-2.5">
                      {rows.slice(0, 10).map((r, i) => <li key={r.id ?? i} className="flex items-center justify-between gap-3"><span className="text-muted-foreground">{r.createdAt || r.scoredAt ? dateTime((r.createdAt ?? r.scoredAt)!) : 'Date not found'}</span>{r.score != null ? <Score value={r.score} /> : 'Not found'}</li>)}
                    </ol>
                  ) : <Empty title="Not scored yet" />}
                </Load>
              </Panel>
              <Panel title="Contacts" className="lg:col-span-3">
                {o ? (
                  <Load query={contacts}>
                    {({ found, all }) => (
                      <>
                        {found.length ? (
                          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {found.map((c) => (
                              <li key={c.id} className="space-y-1 rounded-md border p-3">
                                <div className="flex items-start justify-between gap-2"><p className="font-medium">{c.name || c.designation || 'Name not found'}</p>{c.verificationStatus && <Status value={c.verificationStatus} />}</div>
                                {c.name && c.designation && <p className="text-[13px] text-muted-foreground">{c.designation}</p>}
                                <p className="break-all">{c.email || 'Email not found'}</p>
                                <p>{c.phone ? <a className="link" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> : 'Phone not found'}</p>
                              </li>
                            ))}
                          </ul>
                        ) : <Empty title="No contacts found" />}
                        {!all && <p className="mt-3 text-[13px] text-muted-foreground">Only the first 500 contacts were searched, so some may be missing.</p>}
                      </>
                    )}
                  </Load>
                ) : <Empty title="No organisation is linked" />}
              </Panel>
            </div>
          </>
        )
      }}
    </Load>
  )
}
