import { Link } from 'react-router'
import type { Column } from '@/components/shared/data-table'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import type { BackendLead, useProperties } from './api'

export const nameOf = (r: BackendLead) => r.organization?.name ?? 'Name not found'
export const PRIORITY = ['LOW', 'MEDIUM', 'HIGH', 'HOT']
export const STATUS = ['NEW', 'QUALIFIED', 'CONTACTED', 'IN_DISCUSSION', 'WON', 'LOST']
/** Sorts in the order of the list, not by letters. An unknown value comes last. */
const place = (list: string[], v: string | null | undefined) => (v && list.includes(v) ? list.indexOf(v) : undefined)

export const columns: Column<BackendLead>[] = [
  { id: 'name', header: 'Name', accessorFn: nameOf, cell: ({ row }) => <Link className="block min-w-36 font-medium hover:text-primary" to={`/properties/${row.original.id}`}>{nameOf(row.original)}</Link> },
  { id: 'city', header: 'City', accessorFn: (r) => r.organization?.city ?? undefined, sortUndefined: 'last', cell: ({ row }) => row.original.organization?.city || 'Not found' },
  { id: 'type', header: 'Type', accessorFn: (r) => r.organization?.type ?? undefined, sortUndefined: 'last', cell: ({ row }) => (row.original.organization?.type ? words(row.original.organization.type) : 'Not found') },
  { id: 'score', header: 'Score', accessorFn: (r) => r.score ?? undefined, sortUndefined: 'last', cell: ({ row }) => (row.original.score != null ? <Score value={row.original.score} /> : <Status value="unscored" />) },
  { id: 'priority', header: 'Priority', accessorFn: (r) => place(PRIORITY, r.priority), sortUndefined: 'last', cell: ({ row }) => (row.original.priority ? <Status value={row.original.priority} /> : 'Not set') },
  { id: 'status', header: 'Status', accessorFn: (r) => place(STATUS, r.status), sortUndefined: 'last', cell: ({ row }) => <Status value={row.original.status} /> },
  {
    id: 'write', header: '', enableSorting: false,
    cell: ({ row: { original: r } }) => r.status.toUpperCase() !== 'LOST' && <Button size="sm" asChild><Link to={`/properties/${r.id}/message`} aria-label={`Write message to ${nameOf(r)}`}>Write message</Link></Button>,
  },
]

export function LoadMore({ query }: { query: ReturnType<typeof useProperties> }) {
  if (!query.hasNextPage) return null
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
      {query.isFetchNextPageError && <p role="alert" className="text-danger">{query.error?.message}</p>}
      <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? 'Loading' : 'Load more'}</Button>
    </div>
  )
}
