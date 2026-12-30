import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterBar, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Button } from '@/components/ui/button'
import { isSimulated } from '@/lib/config'
import { useFilter } from '@/lib/hooks'
import { date } from '@/lib/utils'
import type { Customer } from '@/types/domain'
import { useCustomers } from './api'
import { CustomerForm } from './CustomerForm'

const columns: Column<Customer>[] = [
  { accessorKey: 'name', header: 'Customer', cell: ({ row }) => <Link className="font-medium hover:text-primary" to={`/customers/${row.original.id}`}>{row.original.name}</Link> },
  { accessorKey: 'city', header: 'City' }, { accessorKey: 'contactName', header: 'Contact' }, { accessorKey: 'email', header: 'Email' },
  { accessorKey: 'phone', header: 'Phone', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.phone || 'Not found'}</span> },
  { accessorKey: 'createdAt', header: 'Customer since', cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.createdAt)}</span> },
]
export default function CustomersPage() {
  const [q] = useFilter('q')
  const go = useNavigate()
  return (
    <>
      <PageHead title="Customers" text="Everyone who has ordered, and everyone you add yourself." simulated
        actions={!isSimulated && <CustomerForm trigger={<Button variant="primary"><Plus aria-hidden /> New customer</Button>} onSaved={(c) => void go(`/customers/${c.id}`)} />} />
      <FilterBar><FilterText name="q" label="Find a customer" /></FilterBar>
      <Load query={useCustomers()}>
        {(all) => <DataTable label="Customers" name={(c) => c.name} columns={columns} rows={all.filter((c) => `${c.name} ${c.city} ${c.contactName} ${c.email}`.toLowerCase().includes(q.toLowerCase()))}
          empty={<Empty title={all.length ? 'No customer matches' : 'No customers yet'} text={all.length ? 'Try another name.' : 'A customer is added when a quote becomes an order.'} />} />}
      </Load>
    </>
  )
}
