import { useQuery } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { Ask } from '@/components/shared/ask'
import { Notice } from '@/components/shared/notice'
import { Details, PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { api } from '@/lib/apiClient'
import { isSimulated } from '@/lib/config'
import { useConnections } from '@/lib/connections'
import { useAction } from '@/lib/hooks'
import { date } from '@/lib/utils'
import type { Order, Quote, QuoteStatus } from '@/types/domain'
import { PriceTable } from './PriceTable'

export default function QuotePage() {
  const { id = '' } = useParams()
  const go = useNavigate()
  const quote = useQuery({ queryKey: ['quote', id], queryFn: () => api.get<Quote>(`/quotes/${id}`) })
  const set = useAction((status: QuoteStatus) => api.patch(`/quotes/${id}`, { status }), 'Quote updated')
  const order = useAction(() => api.post<Order>(`/quotes/${id}/order`), (o) => `Order ${o.number} created`)
  const on = useConnections()
  const email = useAction(() => api.post(`/quotes/${id}/email`), 'The quote leaves in about a minute')
  const mark = (status: QuoteStatus, label: string, text: string, main = false) => (
    <Ask trigger={<Button variant={main ? 'primary' : 'outline'}>{label}</Button>} title={`${label}?`} text={text} confirm={label} onConfirm={() => set.mutateAsync(status)} />
  )
  return (
    <Load query={quote}>
      {(q) => (
        <>
          <PageHead title={`Quote ${q.number}`} text={q.customerName} simulated actions={
            <>
              {q.status === 'draft' && mark('sent', 'Mark as sent', `Use this if you sent it to ${q.email} yourself. It only changes the status.`, isSimulated)}
              {!isSimulated && (q.status === 'draft' || q.status === 'sent') && <Ask trigger={<Button variant={q.status === 'draft' ? 'primary' : 'outline'} disabled={!on?.email}><Mail aria-hidden /> {q.status === 'draft' ? 'Email this quote' : 'Email it again'}</Button>} title="Email this quote?" text={`It goes to ${q.email}. It cannot be taken back.`} confirm="Send" onConfirm={() => email.mutateAsync(undefined)} />}
              {q.status === 'sent' && <>{mark('declined', 'Mark as declined', 'A declined quote cannot be opened again.')}{mark('expired', 'Mark as expired', 'An expired quote cannot be opened again.')}{mark('accepted', 'Mark as accepted', 'Do this after the customer has agreed.', true)}</>}
              {q.status === 'accepted' && !q.orderId && <Ask trigger={<Button variant="primary">Turn into order</Button>} title="Create the order?" text="A quote can become an order only once." confirm="Create order" onConfirm={() => order.mutateAsync(undefined).then((o) => go(`/orders/${o.id}`))} />}
              {q.orderId && <Button asChild><Link to={`/orders/${q.orderId}`}>Open order</Link></Button>}
            </>
          }><Status value={q.status} /></PageHead>
          {on && !on.email && <div className="mb-5"><Notice>Email is not connected yet, so the website cannot send this quote.</Notice></div>}
          <div className="grid items-start gap-5 lg:grid-cols-[1fr_280px]">
            <Panel title="Products and price"><PriceTable value={q} />{q.notes && <p className="mt-4 whitespace-pre-wrap border-t pt-4">{q.notes}</p>}</Panel>
            <Panel title="Details"><Details rows={[['Customer', q.customerId ? <Link className="link" to={`/customers/${q.customerId}`}>{q.customerName}</Link> : q.customerName], ['Email', q.email], ['Created', date(q.createdAt)], ['Valid until', date(q.validUntil)], ...(q.recordId ? [['Lead', <Link key="l" className="link" to={`/leads/${q.recordId}`}>Open lead</Link>] as [string, React.ReactNode]] : [])]} /></Panel>
          </div>
        </>
      )}
    </Load>
  )
}
