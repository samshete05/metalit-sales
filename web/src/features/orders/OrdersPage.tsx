import { Link } from 'react-router'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterBar, FilterSelect, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { TabPanel, Tabs } from '@/components/ui/tabs'
import { QuoteList } from '@/features/quotes/QuoteList'
import { isSimulated } from '@/lib/config'
import { useFilter } from '@/lib/hooks'
import { date, money, totals } from '@/lib/utils'
import type { Order } from '@/types/domain'
import { orderStatuses, paymentStatuses, useOrders } from './api'

const columns: Column<Order>[] = [
  { accessorKey: 'number', header: 'Order', cell: ({ row }) => <Link className="whitespace-nowrap font-medium hover:text-primary" to={`/orders/${row.original.id}`}>{row.original.number}</Link> },
  { accessorKey: 'customerName', header: 'Customer' },
  { id: 'total', header: 'Total', accessorFn: (o) => totals(o).total, cell: ({ row }) => <span className="tabular-nums">{money(totals(row.original).total)}</span> },
  { accessorKey: 'payment', header: 'Payment', cell: ({ row }) => <Status value={row.original.payment} /> },
  { id: 'invoice', header: 'Invoice', accessorFn: (o) => o.invoice?.number ?? '', cell: ({ row }) => row.original.invoice?.number ?? 'Not created' },
  { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
  { accessorKey: 'createdAt', header: 'Created', cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.createdAt)}</span> },
]
function Orders() {
  const [q] = useFilter('q')
  const [status] = useFilter('status')
  const [payment] = useFilter('payment')
  return (
    <>
      <FilterBar>
        <FilterText name="q" label="Find an order or customer" />
        <FilterSelect name="status" label="Status" options={orderStatuses.map((s) => [s, words(s)])} /><FilterSelect name="payment" label="Payment" options={paymentStatuses.map((s) => [s, words(s)])} />
      </FilterBar>
      <Load query={useOrders()}>
        {(all) => <DataTable label="Orders" name={(o) => o.number} columns={columns} sort={[{ id: 'createdAt', desc: true }]}
          rows={all.filter((o) => `${o.number} ${o.customerName} ${o.tracking}`.toLowerCase().includes(q.toLowerCase()) && (!status || o.status === status) && (!payment || o.payment === payment))}
          empty={<Empty title={all.length ? 'No order matches these filters' : 'No orders yet'} text={all.length ? 'Remove a filter to see more.' : 'An accepted quote can be turned into an order.'} />} />}
      </Load>
    </>
  )
}
export default function OrdersPage() {
  const [tab, setTab] = useFilter('tab', 'orders')
  return (
    <>
      <PageHead title="Orders" text={isSimulated ? 'Payment, invoice and delivery of every order.' : 'Quotes, and the payment, invoice and delivery of every order.'} simulated />
      {isSimulated ? <Orders /> : (
        <Tabs value={tab} onChange={setTab} items={[{ value: 'orders', label: 'Orders' }, { value: 'quotes', label: 'Quotes' }]}>
          <TabPanel value="orders" tabIndex={-1}><Orders /></TabPanel>
          <TabPanel value="quotes" tabIndex={-1}><QuoteList /></TabPanel>
        </Tabs>
      )}
    </>
  )
}
