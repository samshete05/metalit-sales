import { Link, useParams } from 'react-router'
import { SourceLink } from '@/components/record/parts'
import { Details, PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { date, dateTime, safeUrl } from '@/lib/utils'
import { useContacts, useLead, useScores } from './api'
import { fitReasons } from './logic'

const yesNo = (v: boolean | null | undefined) => (v == null ? 'Not found' : v ? 'Yes' : 'No')

export default function PropertyPage() {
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
            <PageHead title={o?.name ?? 'Name not found'} text={place} actions={<><Button asChild><Link to="/properties">Back to Properties</Link></Button>{l.status.toUpperCase() !== 'LOST' && <Button variant="primary" asChild><Link to={`/properties/${l.id}/message`}>Write message</Link></Button>}</>}>
              {l.score != null && <Score value={l.score} />}<Status value={l.status} />
            </PageHead>
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <Panel title="Why it fits" className="lg:col-span-3">
                {fitReasons(o).length
                  ? <ul className="list-disc space-y-1 pl-5">{fitReasons(o).map((x) => <li key={x}>{x}</li>)}</ul>
                  : <p>Not found. The backend has no details that show a fit yet.</p>}
                <p className="mt-3 text-[13px] text-muted-foreground">These points come from the saved property details. The backend does not send the reasons behind the score yet.</p>
              </Panel>
              <Panel title="Contacts" className="lg:col-span-3">
                {o ? (
                  <Load query={contacts}>
                    {({ found, bad, all }) => (
                      <>
                        {found.length ? (
                          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {found.map((c) => (
                              <li key={c.id} className="space-y-1 rounded-md border p-3">
                                <div className="flex items-start justify-between gap-2"><p className="font-medium">{c.name || 'Name not found'}</p><Status value={c.verificationStatus || 'not checked'} /></div>
                                <p className="text-[13px] text-muted-foreground">{c.designation || 'Role not found'}</p>
                                <p className="break-all">{c.email || 'Email not found'}</p>
                                <p>{c.phone ? <a className="link" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> : 'Phone not found'}</p>
                                <p className="break-words text-[13px] text-muted-foreground">Source: {safeUrl(c.sourceUrl ?? null) ? <SourceLink url={c.sourceUrl!} /> : c.source || 'Not found'}</p>
                              </li>
                            ))}
                          </ul>
                        ) : <Empty title="No contacts found" />}
                        {bad > 0 && <p className="mt-3 text-[13px] text-warning">{bad === 1 ? '1 contact' : `${bad} contacts`} could not be shown</p>}
                        {!all && <p className="mt-3 text-[13px] text-muted-foreground">Only the first 2,000 contacts were searched, so some may be missing.</p>}
                      </>
                    )}
                  </Load>
                ) : <Empty title="No organisation is linked" />}
              </Panel>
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
            </div>
          </>
        )
      }}
    </Load>
  )
}
