import { Phone } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Ask } from '@/components/shared/ask'
import { DataTable, type Column } from '@/components/shared/data-table'
import { Notice } from '@/components/shared/notice'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { TabPanel, Tabs } from '@/components/ui/tabs'
import { useConnections } from '@/lib/connections'
import { useFilter } from '@/lib/hooks'
import { date, dateTime } from '@/lib/utils'
import type { Call, CallOutcome, Draft } from '@/types/domain'
import { useCalls, useDrafts, useOutcome, useSequences, useSequenceStatus, useStartCall } from './api'
import { DraftEditor } from './DraftEditor'

const kinds = { hotel: 'Hotel, sell products', event: 'Event, ask for a stall', magazine: 'Magazine, ask to advertise' }

function Drafts() {
  const [open, setOpen] = useFilter('draft')
  const columns: Column<Draft>[] = [
    { accessorKey: 'recordName', header: 'To', cell: ({ row }) => <span className="font-medium">{row.original.recordName}</span> },
    { accessorKey: 'kind', header: 'Purpose', cell: ({ row }) => <span className="whitespace-nowrap">{kinds[row.original.kind]}</span> },
    { accessorKey: 'subject', header: 'Subject', cell: ({ row }) => <span className="line-clamp-1 min-w-48">{row.original.subject}</span> },
    { accessorKey: 'author', header: 'Written by' },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
    { accessorKey: 'updatedAt', header: 'Changed', cell: ({ row }) => <span className="whitespace-nowrap">{dateTime(row.original.updatedAt)}</span> },
    { id: 'open', header: '', enableSorting: false, cell: ({ row: { original: d } }) => <Button size="sm" aria-label={`Open email to ${d.recordName}`} onClick={() => { setOpen(d.recordId); window.scrollTo(0, 0) }}>{d.status === 'waiting' ? 'Check' : 'Open'}</Button> },
  ]
  return (
    <Load query={useDrafts()}>
      {(rows) => (
        <div className="space-y-5">
          {open && <DraftEditor key={open} recordId={open} onClose={() => setOpen('')} />}
          <DataTable label="Email drafts" name={(d) => d.recordName} rows={rows} columns={columns} sort={[{ id: 'updatedAt', desc: true }]}
            empty={<Empty title="No emails yet" text="Approve a lead, then write its email. It appears here." action={<Button asChild><Link to="/leads?stage=approved">Open approved leads</Link></Button>} />} />
        </div>
      )}
    </Load>
  )
}

function Sequences() {
  const set = useSequenceStatus()
  const on = useConnections()
  return (
    <>
    {on && !on.automation.followUps && <div className="mb-3"><Notice>Follow-up emails are switched off in Settings, Automation.</Notice></div>}
    {on && !on.email && <div className="mb-3"><Notice>Email is not connected yet, so no follow-up can leave.</Notice></div>}
    <Load query={useSequences()}>
      {(rows) => rows.length ? (
        <ul className="space-y-3">
          {rows.map((s) => (
            <li key={s.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="font-medium hover:text-primary" to={`/inbox?id=${s.conversationId}`}>{s.recordName}</Link><Status value={s.status} />
                    {s.reason && <span className="text-[13px] text-muted-foreground">{s.reason}</span>}
                  </div>
                  {(s.status === 'active' || s.status === 'paused') && (
                    <Button size="sm" disabled={set.isPending} aria-label={`${s.status === 'active' ? 'Pause' : 'Resume'} follow-ups to ${s.recordName}`} onClick={() => set.mutate({ id: s.id, status: s.status === 'active' ? 'paused' : 'active' })}>{s.status === 'active' ? 'Pause' : 'Resume'}</Button>
                  )}
                </div>
                <ol className="mt-3 space-y-2">
                  {s.steps.map((x, i) => (
                    <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                      <span className="text-muted-foreground">Follow-up {i + 1}, {date(x.dueAt)}</span><Status value={x.status === 'waiting' ? 'scheduled' : x.status} /><span className="min-w-0 flex-1 basis-52 truncate">{x.body.replaceAll('\n', ' ')}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            </li>
          ))}
        </ul>
      ) : <Card><Empty title="No follow-ups" text="They are planned when an email is sent." /></Card>}
    </Load>
    </>
  )
}

const outcomes: [CallOutcome, string][] = [['no_answer', 'No answer'], ['call_back', 'Call back later'], ['interested', 'Interested'], ['not_interested', 'Not interested'], ['wrong_number', 'Wrong number']]
function Outcome({ call }: { call: Call }) {
  const [open, setOpen] = useState(false)
  const [outcome, setOutcome] = useState<CallOutcome>('no_answer')
  const [note, setNote] = useState('')
  const [next, setNext] = useState('')
  const save = useOutcome()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" aria-label={`Save outcome for ${call.recordName}`}>Save outcome</Button></DialogTrigger>
      <DialogContent title={`Call to ${call.recordName}`} text="Write what happened, so the team can see it.">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ id: call.id, outcome, note, nextCallAt: next ? new Date(next).toISOString() : null }, { onSuccess: () => setOpen(false) }) }}>
          <Field label="What happened?">{(a) => <Select {...a} value={outcome} onChange={(e) => setOutcome(e.target.value as CallOutcome)}>{outcomes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
          <Field label="Note">{(a) => <Textarea {...a} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <Field label="Next call" hint="Leave empty if no more calls are needed">{(a) => <Input {...a} type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
          <Button type="submit" variant="primary" disabled={save.isPending}>Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
/** Through Plivo: the team's phone rings first, then the hotel's. */
function CallNow({ call }: { call: Call }) {
  const start = useStartCall()
  return (
    <Ask trigger={<Button size="sm" variant="primary" aria-label={`Call ${call.recordName}`}><Phone aria-hidden /> Call</Button>} title={`Call ${call.recordName}?`}
      text={`The team's phone rings first. Pick it up, and the website rings ${call.phone} for you.`} confirm="Call now" onConfirm={() => start.mutateAsync(call.id)} />
  )
}
function Calls() {
  const on = useConnections()
  const columns: Column<Call>[] = [
    { accessorKey: 'recordName', header: 'Hotel', cell: ({ row: { original: c } }) => <div>{c.recordId ? <Link className="font-medium hover:text-primary" to={`/${c.recordId.startsWith('hotel') ? 'leads' : 'events'}/${c.recordId}`}>{c.recordName}</Link> : <span className="font-medium">{c.recordName}</span>}{c.reason && <p className="text-[13px] text-muted-foreground">{c.reason}</p>}</div> },
    { accessorKey: 'contactName', header: 'Contact' },
    { id: 'next', header: 'Next call', accessorFn: (c) => c.nextCallAt ?? '9', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.nextCallAt ? dateTime(row.original.nextCallAt) : 'None planned'}</span> },
    { id: 'last', header: 'Last call', enableSorting: false, cell: ({ row }) => { const l = row.original.log[0], c = row.original.last; return c && (!l || c.at > l.at) ? <Status value={c.status} /> : l ? <span>{outcomes.find(([v]) => v === l.outcome)?.[1]}{l.note && `. ${l.note}`}</span> : 'Not called yet' } },
    { id: 'phone', header: 'Phone', enableSorting: false, cell: ({ row }) => <a className="link inline-flex items-center gap-1.5 whitespace-nowrap" href={`tel:${row.original.phone.replace(/[^\d+]/g, '')}`}><Phone className="size-3.5" aria-hidden />{row.original.phone}</a> },
    { id: 'save', header: '', enableSorting: false, cell: ({ row }) => <div className="flex justify-end gap-2">{on?.plivo && <CallNow call={row.original} />}<Outcome call={row.original} /></div> },
  ]
  return (
    <>
      <p className="mb-3 text-muted-foreground">{on?.plivo ? 'Call rings the team\'s phone first, then the hotel. The phone link opens your own phone app.' : 'The phone link opens your own phone app. Calls through Plivo are not connected yet.'}</p>
      <Load query={useCalls()}>{(rows) => <DataTable label="Call list" name={(c) => c.recordName} rows={rows} columns={columns} sort={[{ id: 'next', desc: false }]} empty={<Empty title="No calls planned" text='Open a lead and choose "Add to call list".' />} />}</Load>
    </>
  )
}

export default function OutreachPage() {
  const [tab, setTab] = useFilter('tab', 'drafts')
  return (
    <>
      <PageHead title="Outreach" text="Emails, follow-ups and calls. An admin approves every first email." simulated />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'drafts', label: 'Email drafts' }, { value: 'sequences', label: 'Sequences' }, { value: 'calls', label: 'Call list' }]}>
        <TabPanel value="drafts" tabIndex={-1}><Drafts /></TabPanel><TabPanel value="sequences" tabIndex={-1}><Sequences /></TabPanel><TabPanel value="calls" tabIndex={-1}><Calls /></TabPanel>
      </Tabs>
    </>
  )
}
