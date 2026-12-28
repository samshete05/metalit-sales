import { Link } from 'react-router'
import { DataTable, type Column } from '@/components/shared/data-table'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { useFilter } from '@/lib/hooks'
import { date } from '@/lib/utils'
import { PAGE, useLeadList, type BackendLead } from './api'

const nameOf = (r: BackendLead) => r.organization?.name ?? 'Name not found'
const all: Column<BackendLead>[] = [
  { id: 'name', header: 'Name', cell: ({ row }) => <Link className="font-medium hover:text-primary" to={`/leads/${row.original.id}`}>{nameOf(row.original)}</Link> },
  { id: 'type', header: 'Type', cell: ({ row }) => (row.original.organization?.type ? words(row.original.organization.type) : 'Not found') },
  { id: 'city', header: 'City', cell: ({ row }) => row.original.organization?.city ?? 'Not found' },
  { id: 'score', header: 'Score', cell: ({ row }) => (row.original.score != null ? <Score value={row.original.score} /> : <Status value="unscored" />) },
  { id: 'priority', header: 'Priority', cell: ({ row }) => (row.original.priority ? <Status value={row.original.priority} /> : 'Not set') },
  { id: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
  { id: 'scored', header: 'Last scored', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.lastScoredAt ? date(row.original.lastScoredAt) : 'Never'}</span> },
]
// The list comes in pages, so sorting one page would look like sorting everything.
const columns = all.map((c) => ({ ...c, enableSorting: false }))

export default function BackendLeadsPage() {
  const [p, setP] = useFilter('page', '1')
  const page = Math.max(1, Math.floor(Number(p)) || 1)
  const query = useLeadList(page - 1)
  return (
    <>
      <PageHead title="Leads" text="Leads saved in the Metalit backend. You can read them here. Changes come in the next step." />
      <Load query={query}>
        {(rows) => (
          <>
            <DataTable label="Leads" name={nameOf} rows={rows} columns={columns} pageSize={PAGE}
              empty={page > 1 ? <Empty title="No more leads" action={<Button onClick={() => setP('1')}>First page</Button>} /> : <Empty title="No leads yet" text="The backend has no leads. They appear here after the first import." />} />
            {(page > 1 || rows.length === PAGE) && (
              <div className="mt-3 flex items-center justify-end gap-3">
                <Button disabled={page === 1 || query.isFetching} onClick={() => setP(String(page - 1))}>Previous</Button>
                <span className="text-muted-foreground">Page {page}</span>
                {/* The backend sends no total. A short page is the last one. */}
                <Button disabled={rows.length < PAGE || query.isFetching} onClick={() => setP(String(page + 1))}>Next</Button>
              </div>
            )}
          </>
        )}
      </Load>
    </>
  )
}
