import { FileText } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Ask } from '@/components/shared/ask'
import { Details, PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Field, Input, Select } from '@/components/ui/input'
import { useUser } from '@/features/auth/auth'
import { PriceTable } from '@/features/quotes/PriceTable'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import { date, dateTime } from '@/lib/utils'
import type { Customer, Order, PaymentStatus } from '@/types/domain'
import { orderStatuses, paymentStatuses, useOrder } from './api'

function View({ order: o, customer: c }: { order: Order; customer: Customer }) {
  const { role } = useUser()
  const [courier, setCourier] = useState(o.courier)
  const [tracking, setTracking] = useState(o.tracking)
  const update = useAction((v: Partial<Order>) => api.patch(`/orders/${o.id}`, v), 'Order updated')
  const invoice = useAction(() => api.post(`/orders/${o.id}/invoice`), 'Invoice created')
  const next = orderStatuses[orderStatuses.indexOf(o.status) + 1]
  const ended = o.status === 'delivered' || o.status === 'cancelled'
  return (
    <>
      <PageHead title={`Order ${o.number}`} text={c.name} simulated actions={
        <>
          {!ended && <Ask trigger={<Button variant="danger">Cancel order</Button>} title="Cancel this order?" text="A cancelled order cannot be opened again." confirm="Cancel order" danger onConfirm={() => update.mutateAsync({ status: 'cancelled' })} />}
          {o.invoice ? <Button asChild><Link to={`/orders/${o.id}/invoice`}><FileText aria-hidden /> Open invoice</Link></Button> : o.status !== 'cancelled' && <Button disabled={invoice.isPending} onClick={() => invoice.mutate(undefined)}><FileText aria-hidden /> Create invoice</Button>}
          {!ended && <Ask trigger={<Button variant="primary">Mark as {words(next).toLowerCase()}</Button>} title={`Mark as ${words(next).toLowerCase()}?`} text="An order cannot move back to an earlier step." confirm="Yes, update" onConfirm={() => update.mutateAsync({ status: next })} />}
        </>
      }><Status value={o.status} /><Status value={o.payment} /></PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_300px]">
        <div className="space-y-5">
          <Panel title="Products and price"><PriceTable value={o} /></Panel>
          <Panel title="History"><ol className="space-y-3">{o.history.map((h, i) => <li key={i}><p>{h.text}</p><p className="text-[13px] text-muted-foreground">{h.by}, {dateTime(h.at)}</p></li>)}</ol></Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Payment"><Field label="Payment status">{(a) => <Select {...a} value={o.payment} disabled={update.isPending} onChange={(e) => update.mutate({ payment: e.target.value as PaymentStatus })}>{paymentStatuses.map((p) => <option key={p} value={p}>{words(p)}</option>)}</Select>}</Field></Panel>
          <Panel title="Delivery">
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); update.mutate({ courier: courier.trim(), tracking: tracking.trim() }) }}>
              <Field label="Courier">{(a) => <Input {...a} value={courier} onChange={(e) => setCourier(e.target.value)} />}</Field>
              <Field label="Tracking number">{(a) => <Input {...a} value={tracking} onChange={(e) => setTracking(e.target.value)} />}</Field>
              <Button type="submit" disabled={update.isPending || !courier.trim() || (courier === o.courier && tracking === o.tracking)}>Save tracking</Button>
            </form>
          </Panel>
          <Panel title="Details"><Details rows={[['Customer', <Link key="c" className="link" to={`/customers/${c.id}`}>{c.name}</Link>], ['Delivery address', c.address], ['Quote', role === 'support' ? o.quoteNumber : <Link key="q" className="link" to={`/quotes/${o.quoteId}`}>{o.quoteNumber}</Link>], ['Invoice', o.invoice?.number ?? 'Not created'], ['Created', date(o.createdAt)]]} /></Panel>
        </div>
      </div>
    </>
  )
}
export default function OrderPage() {
  const { id = '' } = useParams()
  return <Load query={useOrder(id)}>{(d) => <View key={d.order.id} {...d} />}</Load>
}
