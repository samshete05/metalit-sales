import { useMemo } from 'react'
import { Link } from 'react-router'
import { factOf, showValue, SourceLink } from '@/components/record/parts'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterBar, FilterSelect, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { TabPanel, Tabs } from '@/components/ui/tabs'
import { useConnections } from '@/lib/connections'
import { useFilter } from '@/lib/hooks'
import type { Saved } from '@/types/domain'
import { ListingActions } from './ListingActions'
import { useEvents } from './api'

const fact = (key: string, header: string): Column<Saved> => ({
  id: key, header, accessorFn: (r) => String(factOf(r, key)?.value ?? ''),
  cell: ({ row }) => { const f = factOf(row.original, key); return <span className="whitespace-nowrap">{f ? showValue(f) : 'Not found'}</span> },
})
const nameOf = (r: Saved) => r.name

export default function EventsPage() {
  const [tab, setTab] = useFilter('tab', 'event')
  const [q] = useFilter('q')
  const [status] = useFilter('status')
  const [city] = useFilter('city')
  const waiting = useConnections()?.brave === false
  const columns = useMemo<Column<Saved>[]>(() => {
    const event = tab === 'event'
    return [
      { accessorKey: 'name', header: event ? 'Event' : 'Magazine', cell: ({ row }) => <Link className="font-medium hover:text-primary" to={`/events/${row.original.id}`}>{row.original.name}</Link> },
      ...(event ? [fact('start_date', 'Date'), { accessorKey: 'city', header: 'Place' } as Column<Saved>] : [fact('issue_date', 'Issue')]),
      fact('cost', event ? 'Stall cost' : 'Advertising cost'),
      { id: 'contact', header: 'Contact', accessorFn: (r) => r.contacts[0]?.status ?? '', cell: ({ row }) => <Status value={row.original.contacts[0]?.status ?? 'not_found'} /> },
      { accessorKey: 'score', header: 'Score', cell: ({ row }) => <Score value={row.original.score} /> },
      ...(event ? [fact('deadline', 'Deadline')] : []),
      { id: 'source', header: 'Source', enableSorting: false, cell: ({ row }) => <SourceLink url={row.original.website} label="Website" /> },
      { accessorKey: 'listing', header: 'Status', cell: ({ row }) => <Status value={row.original.listing} /> },
      { id: 'actions', header: '', enableSorting: false, cell: ({ row }) => <div className="flex justify-end gap-2"><ListingActions record={row.original} small /></div> },
    ]
  }, [tab])
  return (
    <>
      <PageHead title="Events and magazines" text="Places where Metalit can show or advertise its products." simulated
        actions={!waiting && <Button variant="primary" asChild><Link to={`/research?kind=${tab}`}>Find {tab === 'event' ? 'events' : 'magazines'}</Link></Button>} />
      <Load query={useEvents()}>
        {(all) => {
          const mine = all.filter((r) => r.kind === tab)
          const rows = mine.filter((r) => (!q || `${r.name} ${r.city ?? ''}`.toLowerCase().includes(q.toLowerCase())) && (!status || r.listing === status) && (tab !== 'event' || !city || r.city === city))
          return (
            <Tabs value={tab} onChange={setTab} items={[{ value: 'event', label: 'Events' }, { value: 'magazine', label: 'Magazines' }]}>
              <TabPanel value={tab} tabIndex={-1}>
                <FilterBar>
                  <FilterText name="q" label={tab === 'event' ? 'Find an event or city' : 'Find a magazine'} />
                  <FilterSelect name="status" label="Status" options={(['new', 'shortlisted', 'booked', 'rejected'] as const).map((s) => [s, words(s)])} />
                  {tab === 'event' && <FilterSelect name="city" label="City" options={[...new Set(mine.map((r) => r.city).filter((c) => c !== null))].sort()} />}
                </FilterBar>
                <DataTable key={tab} label={tab === 'event' ? 'Events' : 'Magazines'} name={nameOf} rows={rows} columns={columns} sort={[{ id: 'score', desc: true }]}
                  empty={<Empty title={mine.length ? 'Nothing matches these filters' : waiting ? 'Waiting for the Brave key' : 'Nothing here yet'} text={mine.length ? 'Remove a filter to see more.' : waiting ? 'The search for events and magazines starts after the key is added to the engine.' : 'Start a search to fill this list.'} />} />
              </TabPanel>
            </Tabs>
          )
        }}
      </Load>
    </>
  )
}
