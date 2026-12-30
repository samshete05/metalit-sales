import { Link } from 'react-router'
import { DataTable } from '@/components/shared/data-table'
import { FilterBar, FilterSelect, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { useFilter } from '@/lib/hooks'
import { useProperties } from './api'
import { columns, LoadMore, nameOf, PRIORITY, STATUS } from './list'
import { citiesOf, filterRows, NOT_SET } from './logic'

const named = (v: string): [string, string] => [v, words(v)]

export default function PropertiesPage() {
  const query = useProperties()
  const [text] = useFilter('q')
  const [city] = useFilter('city')
  const [priority] = useFilter('priority')
  const [status] = useFilter('status')
  const more = query.hasNextPage
  return (
    <>
      <PageHead title="Properties" text="Hotels, resorts and other possible buyers saved in the Metalit backend. The best score comes first." />
      <Load query={query}>
        {({ rows, bad }) => {
          const shown = filterRows(rows, { text, city, priority, status })
          return (
            <>
              <FilterBar>
                <FilterText name="q" label="Search name, city or type" />
                <FilterSelect name="city" label="City" options={citiesOf(rows)} />
                <FilterSelect name="priority" label="Priority" options={[...PRIORITY.map(named), [NOT_SET, 'Not set']]} />
                <FilterSelect name="status" label="Status" options={STATUS.map(named)} />
              </FilterBar>
              {more && <p className="mb-3 text-[13px] text-muted-foreground">Search, filters and sorting cover only the {rows.length} loaded properties. Load more to include the rest.</p>}
              {bad > 0 && <p role="status" className="mb-3 text-warning">{bad === 1 ? '1 lead' : `${bad} leads`} could not be shown</p>}
              <DataTable
                label="Properties" name={nameOf} rows={shown} columns={columns} pageSize={25} sort={[{ id: 'score', desc: true }]}
                empty={rows.length
                  ? <Empty title="No property matches" text={more ? 'There may be one among the properties that are not loaded yet.' : undefined} action={<Button asChild><Link to="/properties">Clear filters</Link></Button>} />
                  : <Empty title="No properties to show" text={bad ? undefined : 'The backend has no leads yet.'} />}
              />
              <LoadMore query={query} />
            </>
          )
        }}
      </Load>
    </>
  )
}
