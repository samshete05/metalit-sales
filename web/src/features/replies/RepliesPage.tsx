import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status } from '@/components/shared/status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { useContacts, useProperties, useSaveResult, type BackendLead } from '@/features/backend/api'
import { LoadMore, nameOf } from '@/features/backend/list'
import { bestToCall } from '@/features/messages/logic'
import { ApiError } from '@/lib/apiClient'
import { canWrite } from '@/lib/config'
import { cn, date } from '@/lib/utils'
import { followUp, PLAN, RESULTS, sections, type FollowUp, type Result } from './logic'

function WhatHappened({ lead }: { lead: BackendLead }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const save = useSaveResult(lead.id)
  const go = useNavigate()
  const show = (o: boolean) => { if (save.isPending) return; setOpen(o); setResult(null); save.reset() }
  const saveIt = () => result?.change && save.mutate(result.change, {
    onSuccess: () => { toast.success(`Saved for ${nameOf(lead)}: ${result.label}`); setOpen(false); setResult(null) },
    // The property is about to leave this page, and this window with it, so the reason must stay on the screen.
    onError: (e) => { if (e instanceof ApiError && e.status === 409) toast.error(`${nameOf(lead)}: ${e.message}`) },
  })
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild><Button size="sm" aria-label={`What happened with ${nameOf(lead)}?`}>What happened?</Button></DialogTrigger>
      <DialogContent title={`What happened with ${nameOf(lead)}?`} text="Choose one. Nothing is saved until you press Save.">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Result">
          {RESULTS.map((r) => (
            <Button key={r.id} aria-pressed={result?.id === r.id} disabled={save.isPending} className={cn('h-auto min-h-9 whitespace-normal py-2', result?.id === r.id && 'border-primary bg-primary-soft')} onClick={() => { setResult(r); save.reset() }}>{r.label}</Button>
          ))}
        </div>
        <div className="mt-4 space-y-2" role="status">
          {result && <p>{result.effect}</p>}
          {result?.change && !canWrite && <p className="text-warning">Saving is switched off on this website, so this cannot be saved yet.</p>}
          {save.isError && <p className="text-danger">It was not saved. {save.error.message}</p>}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <DialogClose asChild><Button disabled={save.isPending}>{result && !result.change ? 'Close' : 'Cancel'}</Button></DialogClose>
          {result?.id === 'bounced' && <Button variant="primary" onClick={() => void go(`/properties/${lead.id}/message`)}>Write to another contact</Button>}
          {result?.change && <Button variant={result.id === 'refused' ? 'danger' : 'primary'} disabled={!canWrite || save.isPending} onClick={saveIt}>{save.isPending ? 'Saving' : 'Save'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The number to call. Only for properties that need a call, because the whole contact list must be read. */
function Phone({ lead }: { lead: BackendLead }) {
  const contacts = useContacts(lead.organizationId ?? lead.organization?.id)
  if (contacts.isError) return <p className="text-danger">The phone number could not be loaded</p>
  if (contacts.isLoading) return <p className="text-muted-foreground">Looking for a phone number</p>
  const c = bestToCall(contacts.data?.found ?? [])
  if (!c) return <p>Phone not found</p>
  return <p>{[c.name, c.designation].filter(Boolean).join(', ') || 'Name not found'}: <a className="link" href={`tel:${c.phone!.replace(/[^\d+]/g, '')}`}>{c.phone}</a></p>
}

const planText = (p: FollowUp) => {
  if (p.state === 'due' || p.state === 'later') return `${p.step.label} (day ${p.step.day}), ${p.state === 'due' ? 'due since' : 'on'} ${date(p.date.toISOString())}`
  return { unknown: 'Follow-up date not found', finished: 'The follow-up plan is finished. Do not write again.', stopped: '' }[p.state]
}

function Item({ lead, call }: { lead: BackendLead; call?: boolean }) {
  const plan = followUp(lead, new Date())
  const step = plan.state === 'due' ? plan.step.kind : null
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link className="font-medium hover:text-primary" to={`/properties/${lead.id}`}>{nameOf(lead)}</Link>
          {call && <Badge tone="danger">Call today</Badge>}
          {lead.score != null && <Score value={lead.score} />}
          {!call && lead.priority && <Status value={lead.priority} />}
        </div>
        <p className="text-[13px] text-muted-foreground">{lead.organization?.city || 'City not found'}</p>
        {plan.state !== 'stopped' && <p className={plan.state === 'due' ? 'text-warning' : 'text-[13px] text-muted-foreground'}>{planText(plan)}</p>}
        {(call || step === 'call') && <Phone lead={lead} />}
      </div>
      <div className="flex flex-wrap gap-2">
        {(step === 'email' || step === 'last') && <Button size="sm" variant="primary" asChild><Link to={`/properties/${lead.id}/message?kind=${step}`}>Write {step === 'last' ? 'last email' : 'follow-up'}</Link></Button>}
        {plan.state === 'unknown' && <Button size="sm" asChild><Link to={`/properties/${lead.id}/message?kind=email`}>Write follow-up</Link></Button>}
        <WhatHappened lead={lead} />
      </div>
    </li>
  )
}

function Section({ title, rows, empty, text, call }: { title: string; rows: BackendLead[]; empty: string; text?: string; call?: boolean }) {
  return (
    <Panel title={`${title} (${rows.length})`} className="mb-5">
      {text && <p className="mb-3 text-[13px] text-muted-foreground">{text}</p>}
      {rows.length ? <ul className="-mx-4 -mb-4 divide-y border-t">{rows.map((r) => <Item key={r.id} lead={r} call={call} />)}</ul> : <p className="text-muted-foreground">{empty}</p>}
    </Panel>
  )
}

/** Enough for 2,000 leads. After that the user loads more by hand. */
const MOST = 20
export default function RepliesPage() {
  const query = useProperties()
  const { hasNextPage, isFetching, isError, fetchNextPage } = query
  const pages = query.data?.pages ?? 0
  // An urgent property may be on any page of the list, so all of them are loaded.
  const loading = hasNextPage && !isError && pages < MOST
  useEffect(() => { if (loading && !isFetching) void fetchNextPage() }, [loading, isFetching, fetchNextPage])
  return (
    <>
      <PageHead title="Replies" text="Properties that answered, and properties that need a follow-up." />
      {!canWrite && <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-warning">Saving is switched off on this website. You can look, but you cannot save a result yet.</p>}
      <Load query={query}>
        {({ rows, bad }) => {
          const s = sections(rows, new Date())
          const unknown = s.waiting.some((r) => followUp(r, new Date()).state === 'unknown')
          return (
            <>
              {hasNextPage && <p role="status" className="mb-3 text-[13px] text-muted-foreground">{loading ? 'Loading the rest of the properties' : `This page covers only the ${rows.length} loaded properties, so some may be missing.`}</p>}
              {bad > 0 && <p role="status" className="mb-3 text-warning">{bad === 1 ? '1 lead' : `${bad} leads`} could not be shown</p>}
              {!loading && !s.callToday.length && !s.due.length && !s.talking.length && !s.waiting.length ? <Panel title="Nothing here yet"><Empty title="No property was contacted yet" text="After you send a first message, the property appears here." /></Panel> : (
                <>
                  <Section title="Call today" rows={s.callToday} call empty="Nobody is waiting for a call." text="Hot properties that are in discussion, such as those that asked for a price." />
                  <Section
                    title="Follow-ups due" rows={s.due} empty={unknown ? 'No follow-up with a known date is due.' : 'No follow-up is due.'}
                    text={`The plan: ${PLAN.map((p) => `${p.label.toLowerCase()} on day ${p.day}`).join(', ')}, then stop. It also stops when they reply or refuse.${unknown ? ' The backend does not save when some first emails were sent, so those properties are under "Waiting for a reply" without a date.' : ''}`}
                  />
                  <Section title="In discussion" rows={s.talking} empty="No other property is in discussion." />
                  <Section title="Waiting for a reply" rows={s.waiting} empty="No property is waiting for its next step." />
                </>
              )}
              {!loading && <LoadMore query={query} />}
            </>
          )
        }}
      </Load>
    </>
  )
}
