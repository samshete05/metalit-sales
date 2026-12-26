import { Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { PriceTable } from '@/features/quotes/PriceTable'
import { date } from '@/lib/utils'
import { useOrder } from './api'

export default function InvoicePage() {
  const { id = '' } = useParams()
  return (
    <Load query={useOrder(id)}>
      {({ order: o, customer: c }) => o.invoice ? (
        <>
          <div className="no-print"><PageHead title={`Invoice ${o.invoice.number}`} actions={<><Button asChild><Link to={`/orders/${o.id}`}>Back to order</Link></Button><Button variant="primary" onClick={() => window.print()}><Printer aria-hidden /> Print</Button></>} /></div>
          <Card className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10 print:border-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><p className="text-xl font-semibold">Metalit</p><p className="text-muted-foreground">Fire pits and outdoor products</p></div>
              <div className="text-right"><Badge tone="danger">Sample, not a tax invoice</Badge><p className="mt-2 font-semibold">{o.invoice.number}</p><p className="text-muted-foreground">{date(o.invoice.date)}</p></div>
            </div>
            <div className="grid gap-4 border-y py-4 sm:grid-cols-2">
              <div><p className="text-[13px] text-muted-foreground">Bill to</p><p className="font-medium">{c.name}</p><p>{c.contactName}</p><p>{c.address}</p><p>{c.email}</p></div>
              <div><p className="text-[13px] text-muted-foreground">Order</p><p>{o.number}</p><p className="mt-2 text-[13px] text-muted-foreground">Quote</p><p>{o.quoteNumber}</p></div>
            </div>
            <PriceTable value={o} />
            <p className="text-[13px] text-muted-foreground">Sample only. A real invoice needs Metalit's registered address, GST number and correct tax details.</p>
          </Card>
        </>
      ) : <Card><Empty title="No invoice yet" text="Create it on the order page." action={<Button asChild><Link to={`/orders/${o.id}`}>Open order</Link></Button>} /></Card>}
    </Load>
  )
}
