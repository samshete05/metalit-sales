import { Check, LoaderCircle, RotateCcw, Square } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { contactFound, contactOwner, factOf, showValue } from '@/components/record/parts'
import { DataTable, type Column } from '@/components/shared/data-table'
import { PageHead } from '@/components/shared/page'
import { Empty, Load, Problem } from '@/components/shared/states'
import { Score, Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { isSimulated } from '@/lib/config'
import { cn, dateTime } from '@/lib/utils'
import type { ResearchRecord, Search } from '@/types/domain'
import { useResults, useSearch, useStart, useStop } from './api'
import { needsCheck } from './logic'
import { isOpen, kindName, ProgressBar, stepText } from './parts'

const steps = ['finding', 'reading', 'checking', 'ranking'] as const
const label = { finding: 'Finding', reading: 'Reading', checking: 'Checking', ranking: 'Ranking' }

function Steps({ search: s }: { search: Search }) {
  const at = s.step === 'finished' ? steps.length : s.status === 'queued' ? -1 : steps.indexOf(s.step)
  return (
    <ol className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {steps.map((x, i) => {
        const state = i < at ? 'done' : i === at ? 'now' : 'next'
        return (
          <li key={x} aria-current={state === 'now' ? 'step' : undefined} className={cn('flex items-center gap-2 rounded-md border px-3 py-2', state === 'now' && 'border-primary bg-primary-soft font-medium', state === 'next' && 'text-muted-foreground')}>
            {state === 'done' ? <Check className="size-4 text-success" aria-label="Done" /> : state === 'now' ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <span className="size-4 text-center text-xs" aria-hidden>{i + 1}</span>}
            {label[x]}
          </li>
        )
      })}
    </ol>
  )
}

/** A result that is not suitable is never saved, so it opens in Research. */
const link = (r: ResearchRecord, search: string) => (isSimulated || r.outcome !== 'rejected' ? `/${r.kind === 'hotel' ? 'leads' : 'events'}/${r.id}` : `/research/${search}/${r.id}`)
function Name({ record: r }: { record: ResearchRecord }) {
  const { id = '' } = useParams()
  return <Link className="font-medium hover:text-primary" to={link(r, id)}>{r.name}</Link>
}
const common: Column<ResearchRecord>[] = [
  { id: 'rank', header: 'Rank', enableSorting: false, cell: ({ row }) => row.index + 1 },
  { accessorKey: 'name', header: 'Name', cell: ({ row }) => <Name record={row.original} /> },
]
const fact = (key: string, header: string): Column<ResearchRecord> => ({
  id: key, header, accessorFn: (r) => String(factOf(r, key)?.value ?? ''), cell: ({ row }) => { const f = factOf(row.original, key); return f ? showValue(f) : 'Not found' },
})
/** The best contact itself, so nobody has to open every hotel to find it. */
function BestContact({ record: r }: { record: ResearchRecord }) {
  const c = r.contacts[0]
  if (!c || r.kind !== 'hotel') return <Status value={contactFound(c)} />
  return (
    <div className="space-y-0.5">
      {c.name && <p>{c.name}, {c.role}</p>}
      <p className="break-all">{c.email ?? c.phone}</p>
      <Status value={contactOwner(c)} />
    </div>
  )
}
const last: Column<ResearchRecord>[] = [
  { id: 'contact', header: 'Contact', enableSorting: false, cell: ({ row }) => <BestContact record={row.original} /> },
  { accessorKey: 'score', header: 'Score', cell: ({ row }) => <Score value={row.original.score} /> },
  { accessorKey: 'outcome', header: 'Result', cell: ({ row }) => <div><Status value={row.original.outcome} />{row.original.outcomeReason && <p className="mt-1 text-[13px] text-muted-foreground">{row.original.outcomeReason}</p>}</div> },
]
const city: Column<ResearchRecord> = { accessorKey: 'city', header: 'City' }
const columns = {
  hotel: [...common, city, fact('outdoor_space', 'Outdoor space'), ...last],
  event: [...common, city, fact('start_date', 'Starts'), fact('cost', 'Stall cost'), ...last],
  magazine: [...common, fact('issue_date', 'Issue'), fact('cost', 'Cost'), ...last],
}

function Results({ search: s }: { search: Search }) {
  return (
    <Load query={useResults(s.id, !isOpen(s))}>
      {(rows) => (
        <>
          <h2 className="mb-1">Ranked results</h2>
          {rows.length > 0 && <p className="mb-3 text-muted-foreground">Saved to {s.kind === 'hotel' ? 'Leads' : 'Events and magazines'}. Open one to see its proof and contacts.</p>}
          {rows.some(needsCheck) && <p role="status" className="mb-3 rounded-md bg-warning-soft px-3 py-2 text-warning">This is an older search. Some contacts may belong to another hotel of the same group. Press Run again to get the right ones.</p>}
          <DataTable label="Results" name={(r) => r.name} rows={rows} columns={columns[s.kind]} empty={<Empty title="Nothing suitable was found" text="Try another city, or remove a filter." action={<Button asChild><Link to="/research">Change the search</Link></Button>} />} />
        </>
      )}
    </Load>
  )
}

export default function SearchPage() {
  const { id = '' } = useParams()
  const go = useNavigate()
  const start = useStart()
  const stop = useStop()
  return (
    <Load query={useSearch(id)}>
      {(s) => {
        const again = () => start.mutate(s, { onSuccess: (r) => void go(`/research/${r.id}`) })
        return (
          <>
            <PageHead
              title={s.query} text={`${kindName[s.kind]}${s.cities.length ? ` in ${s.cities.join(', ')}` : ''}. Started ${dateTime(s.createdAt)}.`}
              actions={isOpen(s)
                ? <Button variant="danger" disabled={stop.isPending} onClick={() => stop.mutate(s.id)}><Square aria-hidden /> Stop</Button>
                : <Button disabled={start.isPending} onClick={again}><RotateCcw aria-hidden /> {s.status === 'failed' ? 'Retry' : 'Run again'}</Button>}
            >
              <Status value={s.status} />
            </PageHead>
            {s.status === 'failed' ? <Card><Problem text={s.error ?? 'The search failed.'} retry={again} /></Card> : (
              <>
                <Card className="mb-6 p-4">
                  <Steps search={s} />
                  <p className="mb-2 font-medium" aria-live="polite">{stepText(s)}</p>
                  <ProgressBar search={s} />
                  {s.notes.length > 0 && <ul className="mt-3 list-disc space-y-0.5 pl-5 text-[13px] text-muted-foreground">{s.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                </Card>
                {!isOpen(s) && <Results search={s} />}
              </>
            )}
          </>
        )
      }}
    </Load>
  )
}
