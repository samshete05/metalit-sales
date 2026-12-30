import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { DataTable, type Column } from '@/components/shared/data-table'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { api } from '@/lib/apiClient'
import { date, money, totals } from '@/lib/utils'
import type { Quote } from '@/types/domain'

const columns: Column<Quote>[] = [
  { accessorKey: 'number', header: 'Quote', cell: ({ row }) => <Link className="whitespace-nowrap font-medium hover:text-primary" to={`/quotes/${row.original.id}`}>{row.original.number}</Link> },
  { accessorKey: 'customerName', header: 'Customer' },
  { id: 'total', header: 'Total', accessorFn: (q) => totals(q).total, cell: ({ row }) => <span className="tabular-nums">{money(totals(row.original).total)}</span> },
  { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
  { accessorKey: 'validUntil', header: 'Valid until', cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.validUntil)}</span> },
  { accessorKey: 'createdAt', header: 'Created', cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.createdAt)}</span> },
]

const useQuotes = () => useQuery({ queryKey: ['quotes'], queryFn: () => api.get<Quote[]>('/quotes') })

/** Every quote, newest first. The demo does not have this list. */
export function QuoteList() {
  return (
    <Load query={useQuotes()}>
      {(all) => <DataTable label="Quotes" name={(q) => q.number} columns={columns} sort={[{ id: 'createdAt', desc: true }]} rows={all} empty={<Empty title="No quotes yet" text="Create one from a customer, or from a hotel that you have contacted." />} />}
    </Load>
  )
}
