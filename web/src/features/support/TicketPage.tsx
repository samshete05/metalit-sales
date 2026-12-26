import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Assign } from '@/components/shared/assign'
import { Details, PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Select, Textarea } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import { cn, dateTime } from '@/lib/utils'
import type { Priority, Ticket } from '@/types/domain'
import { priorities, useTicket } from './api'

function View({ ticket: t }: { ticket: Ticket }) {
  const [text, setText] = useState('')
  const change = useAction((v: Partial<Ticket>) => api.patch(`/tickets/${t.id}`, v), 'Issue updated')
  const reply = useAction((v: string) => api.post(`/tickets/${t.id}/replies`, { text: v }), 'Reply sent')
  return (
    <>
      <PageHead title={t.subject} text={`${t.number}, ${t.customerName}`} simulated actions={<Button variant={t.status === 'open' ? 'primary' : 'outline'} disabled={change.isPending} onClick={() => change.mutate({ status: t.status === 'open' ? 'closed' : 'open' })}>{t.status === 'open' ? 'Close issue' : 'Reopen issue'}</Button>}><Status value={t.status} /><Status value={t.priority} /></PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_280px]">
        <Panel title="Conversation">
          <ol className="space-y-3">{t.messages.map((m) => <li key={m.id} className={cn('rounded-md border p-3', m.from === 'team' ? 'ml-6 border-primary/30 bg-primary-soft' : 'mr-6 bg-background')}><p className="mb-1 text-[13px] text-muted-foreground">{m.author}, {dateTime(m.at)}</p><p className="whitespace-pre-wrap break-words">{m.text}</p></li>)}</ol>
          {t.status === 'open' ? (
            <form className="mt-4 space-y-2 border-t pt-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) reply.mutate(text, { onSuccess: () => setText('') }) }}>
              <Textarea aria-label="Your reply" placeholder="Reply to the customer" value={text} onChange={(e) => setText(e.target.value)} /><Button type="submit" variant="primary" disabled={!text.trim() || reply.isPending}>Send reply</Button>
            </form>
          ) : <p className="mt-4 border-t pt-4 text-muted-foreground">This issue is closed. Reopen it to reply.</p>}
        </Panel>
        <Panel title="Details"><Details rows={[
          ['Customer', <Link key="c" className="link" to={`/customers/${t.customerId}`}>{t.customerName}</Link>], ['Order', t.orderId ? <Link key="o" className="link" to={`/orders/${t.orderId}`}>{t.orderNumber}</Link> : 'None'],
          ['Assigned to', <Assign key="a" label="Assigned to" value={t.assigneeId} disabled={change.isPending} onChange={(assigneeId) => change.mutate({ assigneeId })} />],
          ['Priority', <Select key="p" aria-label="Priority" className="w-auto" value={t.priority} disabled={change.isPending} onChange={(e) => change.mutate({ priority: e.target.value as Priority })}>{priorities.map((p) => <option key={p} value={p}>{words(p)}</option>)}</Select>],
          ['Created', dateTime(t.createdAt)],
        ]} /></Panel>
      </div>
    </>
  )
}
export default function TicketPage() {
  const { id = '' } = useParams()
  return <Load query={useTicket(id)}>{(t) => <View key={t.id} ticket={t} />}</Load>
}
