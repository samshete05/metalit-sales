import { Play, Search as SearchIcon, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { DataTable, type Column } from '@/components/shared/data-table'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Checkbox, Field, Input, Select } from '@/components/ui/input'
import { engineUrl, isLive } from '@/lib/config'
import { dateTime } from '@/lib/utils'
import { kindSchema, type Filters, type Kind, type Preview, type Search } from '@/types/domain'
import { useHealth, usePreview, useSearches, useStart } from './api'
import { isOpen, kindName, stepText } from './parts'

const examples: Record<Kind, string[]> = {
  hotel: ['Manali, luxury hotels', 'Mountain hotels', 'Snow', 'Hot desert areas'],
  event: ['Hospitality exhibitions in Delhi', 'Home decor expo in Mumbai'],
  magazine: ['Luxury hospitality magazines'],
}
const blank: Filters = { region: null, terrain: null, climate: null, propertyType: null, outdoorOnly: false }
const options: { key: 'region' | 'terrain' | 'climate' | 'propertyType'; label: string; values: string[]; hotels?: boolean }[] = [
  { key: 'region', label: 'Region', values: ['North', 'South', 'East', 'West'] },
  { key: 'terrain', label: 'Terrain', values: ['mountain', 'hill', 'snow', 'beach', 'desert', 'lake', 'forest', 'river', 'city'] },
  { key: 'climate', label: 'Climate', values: ['cold', 'mild', 'hot'] },
  { key: 'propertyType', label: 'Property type', values: ['luxury', 'resort', 'boutique', 'heritage', 'villa'], hotels: true },
]
const title = (s: string) => s[0].toUpperCase() + s.slice(1)

export default function ResearchPage() {
  if (!engineUrl) return <><PageHead title="Research" /><Card><Empty title="The research engine is not online yet" text="Research works only on the computer that runs the engine." /></Card></>
  return <Research />
}

function Research() {
  const [params] = useSearchParams()
  const go = useNavigate()
  // Events and magazines need Brave Search. Without its key they stay hidden, and come back when the key is added.
  const health = useHealth()
  const kinds: Kind[] = !isLive || health.data?.brave ? [...kindSchema.options] : ['hotel']
  const [picked, setKind] = useState<Kind>(kindSchema.catch('hotel').parse(params.get('kind')))
  const kind = kinds.includes(picked) ? picked : 'hotel'
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [filters, setFilters] = useState<Filters>(blank)
  const [limit, setLimit] = useState(7)
  const [seen, setSeen] = useState<Preview | null>(null)
  const [cities, setCities] = useState<string[]>([])
  const [error, setError] = useState('')
  const preview = usePreview()
  const start = useStart()
  const searches = useSearches()

  const look = (text = query, k = kind) => {
    if (text.trim().length < 2) return setError('Type a hotel name, a city or a word such as "mountain"')
    setError('')
    setQuery(text)
    preview.mutate({ query: text.trim(), kind: k, filters }, { onSuccess: (p) => { setSeen(p); setCities(p.cities.map((c) => c.city)) } })
  }
  // The preview must always describe the search that will run.
  const edit = (change: () => void) => { change(); setSeen(null) }
  const run = (s: { query: string; kind: Kind; cities: string[]; filters: Filters; limit: number }) =>
    start.mutate(s, { onSuccess: (r) => void go(`/research/${r.id}`) })
  const day = health.data?.searches
  const left = day && Math.max(0, day.limit - day.used)
  const canStart = seen && seen.interpretation !== 'unclear' && (cities.length > 0 || seen.interpretation === 'name' || seen.kind === 'magazine')

  const columns: Column<Search>[] = [
    { accessorKey: 'query', header: 'Search', cell: ({ row: { original: s } }) => <Link className="font-medium hover:text-primary" to={`/research/${s.id}`}>{s.query}</Link> },
    { accessorKey: 'kind', header: 'Looking for', cell: ({ row }) => kindName[row.original.kind] },
    { id: 'cities', header: 'Cities', accessorFn: (s) => s.cities.join(', '), cell: ({ row }) => <span className="line-clamp-2 min-w-32">{row.original.cities.join(', ') || 'Any'}</span> },
    { id: 'result', header: 'Result', enableSorting: false, cell: ({ row }) => <span className="whitespace-nowrap">{stepText(row.original)}</span> },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
    { accessorKey: 'createdAt', header: 'Started', cell: ({ row }) => <span className="whitespace-nowrap">{dateTime(row.original.createdAt)}</span> },
    {
      id: 'again', header: '', enableSorting: false,
      cell: ({ row: { original: s } }) => !isOpen(s) && (
        <Button size="sm" disabled={start.isPending} onClick={() => run(s)} aria-label={`${s.status === 'failed' ? 'Retry' : 'Run again'}: ${s.query}`}>{s.status === 'failed' ? 'Retry' : 'Run again'}</Button>
      ),
    },
  ]

  return (
    <>
      <PageHead title="Research" text={`Find ${kinds.length > 1 ? 'hotels, events and magazines' : 'hotels'} on the web, with proof for every fact.`} />
      <Card className="mb-6 p-4 sm:p-5">
        <form onSubmit={(e) => { e.preventDefault(); look() }} className="space-y-4">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1.5 font-medium">What are you looking for?</legend>
            {kinds.map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 has-checked:border-primary has-checked:bg-primary-soft">
                <input type="radio" name="kind" className="accent-primary" checked={kind === k} onChange={() => edit(() => setKind(k))} /> {kindName[k]}
              </label>
            ))}
          </fieldset>
          <Field label="Search" error={error}>
            {(a) => (
              <div className="flex gap-2">
                <Input {...a} type="search" maxLength={200} value={query} placeholder={kind === 'hotel' ? 'Hotel name, city, or a word such as mountain' : 'City or topic'} onChange={(e) => edit(() => setQuery(e.target.value))} />
                <Button type="submit" variant={seen ? 'outline' : 'primary'} disabled={preview.isPending}><SearchIcon aria-hidden /> {preview.isPending ? 'Checking' : 'Check'}</Button>
              </div>
            )}
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted-foreground">Try:</span>
            {examples[kind].map((x) => <Button key={x} size="sm" onClick={() => look(x)}>{x}</Button>)}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {options.filter((o) => !o.hotels || kind === 'hotel').map((o) => (
              <Field key={o.key} label={o.label}>
                {(a) => (
                  <Select {...a} value={filters[o.key] ?? ''} onChange={(e) => edit(() => setFilters({ ...filters, [o.key]: e.target.value || null }))}>
                    <option value="">Any</option>
                    {o.values.map((v) => <option key={v} value={v}>{title(v)}</option>)}
                  </Select>
                )}
              </Field>
            ))}
            <Field label="Results per city">
              {(a) => <Select {...a} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{[5, 6, 7, 8, 10].map((n) => <option key={n}>{n}</option>)}</Select>}
            </Field>
          </div>
          {kind === 'hotel' && (
            <label className="flex w-fit items-center gap-2"><Checkbox checked={filters.outdoorOnly} onChange={(e) => edit(() => setFilters({ ...filters, outdoorOnly: e.target.checked }))} /> Only places with proof of outdoor space</label>
          )}
        </form>
        {seen && (
          <div className="mt-5 border-t pt-4" aria-live="polite">
            <p className="font-medium">{seen.message}</p>
            {seen.choices.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{seen.choices.map((c) => <Button key={c.query} onClick={() => look(c.query)}>{c.label}</Button>)}</div>}
            {cities.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2" aria-label="Cities to search">
                {cities.map((c) => (
                  <li key={c} className="flex items-center gap-1 rounded-md border bg-background py-1 pl-3 pr-1">
                    {c}<button type="button" className="rounded p-1 hover:bg-primary-soft" aria-label={`Remove ${c}`} onClick={() => setCities(cities.filter((x) => x !== c))}><X className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            {canStart && (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button variant="primary" disabled={start.isPending || left === 0} onClick={() => run({ query: seen.query, kind: seen.kind, cities, filters: seen.filters, limit })}>
                  <Play aria-hidden /> Start search
                </Button>
                {day && <p className="text-[13px] text-muted-foreground">{left ? `You can start ${left} more today.` : `You used your ${day.limit} searches for today. Try again tomorrow.`}</p>}
              </div>
            )}
          </div>
        )}
      </Card>
      <h2 className="mb-3">Past and running searches</h2>
      <Load query={searches}>
        {(rows) => <DataTable label="Searches" name={(s) => s.query} rows={rows} columns={columns} empty={<Empty title="No searches yet" text="Type a city or a word above to start your first search." />} />}
      </Load>
      <Panel title="How it works" className="mt-6"><p className="max-w-3xl text-muted-foreground">The engine finds possible matches, reads their official websites, checks each fact against the page, then scores and ranks them. Doubtful facts are marked "Check first". A person approves every lead before anyone is contacted.</p></Panel>
    </>
  )
}
