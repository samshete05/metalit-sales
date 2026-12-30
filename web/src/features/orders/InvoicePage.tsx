import { Mail, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Ask } from '@/components/shared/ask'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { PriceTable } from '@/features/quotes/PriceTable'
import { api } from '@/lib/apiClient'
import { useConnections } from '@/lib/connections'
import { useAction } from '@/lib/hooks'
import { date } from '@/lib/utils'
import { useOrder } from './api'

export default function InvoicePage() {
  const { id = '' } = useParams()
  const on = useConnections()
  const email = useAction(() => api.post(`/orders/${id}/invoice/email`), 'The invoice leaves in about a minute')
  return (
    <Load query={useOrder(id)}>
      {({ order: o, customer: c }) => { const seller = o.invoice?.seller, buyer = o.invoice?.buyer ?? c; return o.invoice ? (
        <>
          <div className="no-print"><PageHead title={`Invoice ${o.invoice.number}`} actions={<><Button asChild><Link to={`/orders/${o.id}`}>Back to order</Link></Button>{on && <Ask trigger={<Button disabled={!on.email}><Mail aria-hidden /> {on.email ? 'Email invoice' : 'Email is not connected'}</Button>} title="Email this invoice?" text={`It goes to ${c.email}. It cannot be taken back.`} confirm="Send" onConfirm={() => email.mutateAsync(undefined)} />}<Button variant="primary" onClick={() => window.print()}><Printer aria-hidden /> Print</Button></>} /></div>
          <Card className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10 print:border-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              {seller
                ? <div className="min-w-0 max-w-sm"><p className="text-xl font-semibold">{seller.name}</p><p className="whitespace-pre-line">{seller.address}</p><p>GST number: {seller.gstin}</p><p className="text-muted-foreground">{[seller.phone, seller.email].filter(Boolean).join(', ')}</p></div>
                : <div><p className="text-xl font-semibold">Metalit</p><p className="text-muted-foreground">Fire pits and outdoor products</p></div>}
              <div className="text-right">{seller ? <p className="text-lg font-semibold">Invoice</p> : <Badge tone="danger">Sample, not a tax invoice</Badge>}<p className="mt-2 font-semibold">{o.invoice.number}</p><p className="text-muted-foreground">{date(o.invoice.date)}</p></div>
            </div>
            <div className="grid gap-4 border-y py-4 sm:grid-cols-2">
              <div><p className="text-[13px] text-muted-foreground">Bill to</p><p className="font-medium">{buyer.name}</p><p>{buyer.contactName}</p><p className="whitespace-pre-line">{buyer.address}</p><p>{buyer.email}</p>{buyer.gstin && <p>GST number: {buyer.gstin}</p>}</div>
              <div><p className="text-[13px] text-muted-foreground">Order</p><p>{o.number}</p><p className="mt-2 text-[13px] text-muted-foreground">Quote</p><p>{o.quoteNumber}</p></div>
            </div>
            <PriceTable value={o} />
            {seller ? seller.bank && <div><p className="text-[13px] text-muted-foreground">How to pay</p><p className="whitespace-pre-line">{seller.bank}</p></div>
              : <p className="text-[13px] text-muted-foreground">Sample only. A real invoice needs Metalit's registered address, GST number and correct tax details.</p>}
          </Card>
        </>
      ) : <Card><Empty title="No invoice yet" text="Create it on the order page." action={<Button asChild><Link to={`/orders/${o.id}`}>Open order</Link></Button>} /></Card> }}
    </Load>
  )
}
