import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Ban, Camera, FileText, Mail, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Assign } from '@/components/shared/assign'
import { Notice } from '@/components/shared/notice'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status } from '@/components/shared/status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Input, Select, Textarea } from '@/components/ui/input'
import { useUser } from '@/features/auth/auth'
import { useLeads, useRecord } from '@/features/leads/api'
import { api } from '@/lib/apiClient'
import { useConnections } from '@/lib/connections'
import { useAction, useFilter } from '@/lib/hooks'
import { cn, dateTime } from '@/lib/utils'
import type { Conversation } from '@/types/domain'
import { SimulateReply } from './SimulateReply'
import { channelName, stopped } from './rules'

export const useConversations = () => useQuery({ queryKey: ['conversations'], queryFn: () => api.get<Conversation[]>('/conversations'), refetchInterval: 15_000 })
const usePatch = (message?: string) => useAction(({ id, ...v }: { id: string } & Record<string, unknown>) => api.patch(`/conversations/${id}`, v), message)
const channels = { email: { label: 'Email', icon: Mail }, whatsapp: { label: 'WhatsApp', icon: MessageCircle }, instagram: { label: 'Instagram', icon: Camera } }
const replyKind = { human: null, auto_reply: 'Automatic reply', delivery_failed: 'Not delivered', opt_out: 'Do not contact' }
const filters = [['all', 'All'], ['unread', 'Unread'], ['needs_reply', 'Needs reply'], ['interested', 'Interested'], ['unmatched', 'Unmatched']] as const
const passes: Record<string, (c: Conversation) => boolean> = {
  all: () => true, unread: (c) => c.unread, needs_reply: (c) => c.needsReply, interested: (c) => c.interest === 'interested', unmatched: (c) => !c.recordId && !c.customerId,
}

function LinkLead({ conversation }: { conversation: Conversation }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const leads = useLeads()
  const link = usePatch('Linked to the lead')
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Link to lead</Button></DialogTrigger>
      <DialogContent title="Link this conversation to a lead" text="Its messages will then appear on the lead.">
        <Input type="search" aria-label="Find a lead" placeholder="Find a lead" value={q} onChange={(e) => setQ(e.target.value)} />
        <Load query={leads}>
          {(rows) => (
            <ul className="mt-3 max-h-64 overflow-y-auto">
              {rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).map((r) => (
                <li key={r.id}><button type="button" className="flex w-full justify-between rounded px-3 py-2 text-left hover:bg-primary-soft" onClick={() => link.mutate({ id: conversation.id, recordId: r.id }, { onSuccess: () => setOpen(false) })}><span>{r.name}</span><span className="text-muted-foreground">{r.city}</span></button></li>
              ))}
            </ul>
          )}
        </Load>
      </DialogContent>
    </Dialog>
  )
}

function LeadSummary({ id }: { id: string }) {
  return (
    <Load query={useRecord(id)}>
      {(r) => (
        <div className="space-y-2">
          <p className="font-medium">{r.name}</p><p className="text-muted-foreground">{r.city ?? 'India'}</p>
          <p className="flex gap-2"><Score value={r.score} /><Status value={r.kind === 'hotel' ? r.stage : r.listing} /></p>
          <Link className="link" to={`/${r.kind === 'hotel' ? 'leads' : 'events'}/${r.id}`}>Open {r.kind === 'hotel' ? 'lead' : r.kind}</Link>
        </div>
      )}
    </Load>
  )
}

function Thread({ c, back }: { c: Conversation; back: () => void }) {
  const { role } = useUser()
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const on = useConnections()
  const patch = usePatch()
  const read = usePatch()
  const reply = useAction((t: string) => api.post(`/conversations/${c.id}/replies`, { text: t }), on && c.channel === 'email' ? 'Your reply leaves in about a minute' : 'Reply sent')
  const why = stopped(c, on)
  const addNote = useAction((t: string) => api.post(`/conversations/${c.id}/notes`, { text: t }), 'Note added')
  const end = useRef<HTMLLIElement>(null)
  const { mutate } = read
  useEffect(() => { if (c.unread) mutate({ id: c.id, unread: false }) }, [c.id, c.unread, mutate])
  useEffect(() => { end.current?.parentElement?.scrollTo(0, 1e6) }, [c.messages.length])
  const last = c.messages.at(-1)
  return (
    <>
      <Card className="flex min-w-0 flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b p-3">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Back to conversations" onClick={back}><ArrowLeft /></Button>
          <div className="min-w-0 flex-1"><h2 className="truncate">{c.subject}</h2><p className="truncate text-[13px] text-muted-foreground">{c.contactName}, {c.address}</p></div>
          <Badge>{channels[c.channel].label}</Badge>
        </header>
        <ol className="max-h-[50vh] min-h-52 flex-1 space-y-3 overflow-y-auto p-4" tabIndex={0} aria-label="Messages">
          {c.messages.map((m) => (
            <li key={m.id} ref={m === last ? end : undefined} className={cn('flex', m.direction === 'sent' && 'justify-end')}>
              <div className={cn('max-w-[85%] rounded-md border px-3.5 py-2.5', m.direction === 'sent' ? 'border-primary/30 bg-primary-soft' : 'bg-background')}>
                <p className="mb-1 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  {m.direction === 'sent' ? 'Metalit' : c.contactName}, {dateTime(m.sentAt)}{['scheduled', 'sending', 'failed', 'cancelled'].includes(m.status) && <Status value={m.status} />}{m.auto && <Badge tone="info">Written by the website</Badge>}{replyKind[m.kind] && <Badge tone={m.kind === 'auto_reply' ? 'warning' : 'danger'}>{replyKind[m.kind]}</Badge>}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.bodyText}</p>
                {m.problem && <p className="mt-1.5 text-danger">{m.problem}</p>}
              </div>
            </li>
          ))}
        </ol>
        {c.optedOut ? <p className="flex items-center gap-2 border-t bg-danger-soft p-4 text-danger"><Ban className="size-4" aria-hidden /> They asked not to be contacted. Replies are blocked.</p> : why ? <div className="border-t p-3"><Notice>{why}</Notice></div> : (
          <form className="space-y-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) reply.mutate(text, { onSuccess: () => setText('') }) }}>
            <Textarea aria-label="Your reply" placeholder={`Reply by ${channels[c.channel].label}`} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" variant="primary" disabled={!text.trim() || reply.isPending}>{reply.isPending ? 'Sending' : 'Send reply'}</Button>
          </form>
        )}
      </Card>
      <div className="space-y-4">
        <Panel title="Lead">
          {!c.recordId && !c.customerId && <div className="space-y-2"><p className="text-muted-foreground">This message matches no lead.</p>{role !== 'support' && <LinkLead conversation={c} />}</div>}
          {c.recordId && (role !== 'support' ? <LeadSummary id={c.recordId} /> : <p className="font-medium">{c.recordName}</p>)}
          {c.customerId && <Link className="link mt-2 block" to={`/customers/${c.customerId}`}>Open customer</Link>}
        </Panel>
        <Panel title="Actions">
          <div className="flex flex-wrap gap-2">
            <Assign value={c.assigneeId} label="Assigned to" disabled={patch.isPending} onChange={(assigneeId) => patch.mutate({ id: c.id, assigneeId })} />
            {role !== 'support' && <Button size="sm" aria-pressed={c.interest === 'interested'} className={c.interest === 'interested' ? 'border-success text-success' : ''} disabled={patch.isPending} onClick={() => patch.mutate({ id: c.id, interest: 'interested' })}>Mark as interested</Button>}
            {role !== 'support' && <Button size="sm" aria-pressed={c.interest === 'not_interested'} className={c.interest === 'not_interested' ? 'border-danger text-danger' : ''} disabled={patch.isPending} onClick={() => patch.mutate({ id: c.id, interest: 'not_interested' })}>Not interested</Button>}
            {role !== 'support' && (c.recordId || c.customerId) && <Button size="sm" variant="primary" asChild><Link to={`/quotes/new?${c.recordId ? `record=${c.recordId}` : `customer=${c.customerId}`}`}><FileText aria-hidden /> Create quote</Link></Button>}
          </div>
        </Panel>
        <Panel title="Team notes">
          <ul className="mb-3 space-y-2">{c.notes.map((n) => <li key={n.id}><p>{n.text}</p><p className="text-[13px] text-muted-foreground">{n.by}, {dateTime(n.at)}</p></li>)}</ul>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(note, { onSuccess: () => setNote('') }) }}>
            <Input aria-label="New team note" placeholder="Only the team sees this" value={note} onChange={(e) => setNote(e.target.value)} /><Button type="submit" disabled={!note.trim() || addNote.isPending}>Add</Button>
          </form>
        </Panel>
      </div>
    </>
  )
}

export default function InboxPage() {
  const [id, setId] = useFilter('id')
  const [filter, setFilter] = useFilter('filter', 'all')
  const [channel, setChannel] = useFilter('channel')
  const on = useConnections()
  const missing = on ? (['email', 'whatsapp', 'instagram'] as const).filter((x) => !on[x]).map((x) => channelName[x]) : []
  return (
    <>
      <PageHead title="Inbox" text="Replies from email, WhatsApp and social media in one place. New messages appear by themselves." simulated actions={<SimulateReply conversationId={id || undefined} unmatched />} />
      {missing.length > 0 && <div className="mb-4"><Notice>Not connected yet: {missing.join(', ')}. Messages from there do not arrive here.</Notice></div>}
      {on?.mailProblem && <div className="mb-4"><Notice>{on.mailProblem}</Notice></div>}
      <Load query={useConversations()}>
        {(all) => {
          const rows = all.filter((c) => (passes[filter] ?? passes.all)(c) && (!channel || c.channel === channel))
          const now = all.find((c) => c.id === id)
          return (
            <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_280px]">
              <Card className={cn('min-w-0', now && 'hidden lg:block')}>
                <div className="space-y-2 border-b p-3">
                  <Select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>{filters.map(([v, l]) => <option key={v} value={v}>{l} ({all.filter(passes[v]).length})</option>)}</Select>
                  <Select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">All channels</option>{Object.entries(channels).map(([v, c]) => <option key={v} value={v}>{c.label}</option>)}</Select>
                </div>
                {rows.length ? (
                  <ul className="max-h-[70vh] overflow-y-auto">
                    {rows.map((c) => {
                      const Icon = channels[c.channel].icon
                      return (
                        <li key={c.id} className="border-b last:border-0">
                          <button type="button" aria-current={c.id === id} onClick={() => setId(c.id)} className={cn('flex w-full gap-3 px-3 py-3 text-left -outline-offset-2', c.id === id ? 'bg-primary-soft' : 'hover:bg-background')}>
                            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={channels[c.channel].label} />
                            <span className="min-w-0 flex-1">
                              <span className={cn('flex items-center gap-2', c.unread && 'font-semibold')}><span className="truncate">{c.recordName ?? c.contactName}</span>{c.unread && <span className="size-2 shrink-0 rounded-full bg-primary" role="img" aria-label="Unread" />}</span>
                              <span className="block truncate text-[13px] text-muted-foreground">{c.messages.at(-1)?.bodyText}</span><span className="text-[13px] text-muted-foreground">{dateTime(c.updatedAt)}</span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : <Empty title={all.length ? 'Nothing here' : 'No messages yet'} text={all.length ? 'Choose another filter.' : 'Replies to your emails appear here.'} />}
              </Card>
              {now ? <div className="contents max-xl:block max-xl:min-w-0 max-xl:space-y-4"><Thread key={now.id} c={now} back={() => setId('')} /></div> : <Card className="hidden lg:block xl:col-span-2"><Empty title="Choose a conversation" text="Its messages open here." /></Card>}
            </div>
          )
        }}
      </Load>
    </>
  )
}
