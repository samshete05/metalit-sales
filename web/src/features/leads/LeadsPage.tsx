import { Download } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { factOf, showValue } from '@/components/record/parts'
import { Ask } from '@/components/shared/ask'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterBar, FilterSelect, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Score, Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/input'
import { useFilter } from '@/lib/hooks'
import { useTeam } from '@/lib/team'
import { date, download, toCsv } from '@/lib/utils'
import type { Saved } from '@/types/domain'
import { useApprove, useAssign, useLeads, useReject } from './api'

const contactOf = (r: Saved) => r.contacts.find((c) => c.status === 'verified') ?? r.contacts[0]
const nameOfRow = (r: Saved) => r.name

export default function LeadsPage() {
  const query = useLeads()
  const { team, nameOf } = useTeam()
  const [picked, setPicked] = useState<string[]>([])
  const [owner, setOwner] = useState('')
  const [q] = useFilter('q')
  const [city] = useFilter('city')
  const [stage] = useFilter('stage')
  const [contact] = useFilter('contact')
  const [who] = useFilter('owner')
  const approve = useApprove()
  const reject = useReject()
  const assign = useAssign()
  const pick = useCallback((ids: string[]) => setPicked(ids), [])

  const columns = useMemo<Column<Saved>[]>(() => [
    { accessorKey: 'name', header: 'Hotel', cell: ({ row }) => <Link className="font-medium hover:text-primary" to={`/leads/${row.original.id}`}>{row.original.name}</Link> },
    { accessorKey: 'city', header: 'City' },
    { accessorKey: 'score', header: 'Score', cell: ({ row }) => <Score value={row.original.score} /> },
    { id: 'outdoor', header: 'Outdoor space', accessorFn: (r) => String(factOf(r, 'outdoor_space')?.value ?? ''), cell: ({ row }) => { const f = factOf(row.original, 'outdoor_space'); return f?.status === 'doubtful' ? <Status value="doubtful" /> : f ? showValue(f) : 'Not found' } },
    { id: 'contact', header: 'Contact', accessorFn: (r) => contactOf(r)?.status ?? '', cell: ({ row }) => <Status value={contactOf(row.original)?.status ?? 'not_found'} /> },
    { accessorKey: 'stage', header: 'Stage', cell: ({ row }) => <Status value={row.original.stage} /> },
    { id: 'owner', header: 'Owner', accessorFn: (r) => nameOf(r.ownerId), cell: ({ row }) => <span className="whitespace-nowrap">{nameOf(row.original.ownerId)}</span> },
    { accessorKey: 'checkedAt', header: 'Last checked', cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.checkedAt)}</span> },
    {
      id: 'actions', header: '', enableSorting: false,
      cell: ({ row: { original: r } }) => r.stage === 'new' && (
        <div className="flex justify-end gap-2">
          <Button size="sm" aria-label={`Approve ${r.name}`} disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>Approve</Button>
          <Ask
            trigger={<Button size="sm" variant="danger" aria-label={`Reject ${r.name}`}>Reject</Button>} title={`Reject ${r.name}?`} text="It moves to Lost and nobody will be contacted."
            reason="Reason" confirm="Reject lead" danger onConfirm={(reason) => reject.mutateAsync({ id: r.id, reason })}
          />
        </div>
      ),
    },
  ], [nameOf, approve, reject])

  return (
    <Load query={query}>
      {(all) => {
        const rows = all.filter((r) =>
          (!q || `${r.name} ${r.city}`.toLowerCase().includes(q.toLowerCase())) && (!city || r.city === city) && (!stage || r.stage === stage) &&
          (!contact || (contactOf(r)?.status ?? 'unverified') === contact) && (!who || (who === 'none' ? !r.ownerId : r.ownerId === who)))
        // Only rows on the screen can be changed, so a hidden lead is never assigned by mistake.
        const chosen = picked.filter((id) => rows.some((r) => r.id === id))
        const exportCsv = () => {
          const out = chosen.length ? rows.filter((r) => chosen.includes(r.id)) : rows
          download('metalit-leads.csv', 'text/csv;charset=utf-8', toCsv([
            ['Hotel', 'City', 'Score', 'Outdoor space', 'Contact', 'Email', 'Phone', 'Contact status', 'Stage', 'Owner', 'Website', 'Last checked'],
            ...out.map((r) => {
              const c = contactOf(r), f = factOf(r, 'outdoor_space')
              return [r.name, r.city, r.score, f ? showValue(f) : 'Not found', c?.name ?? c?.role ?? '', c?.email ?? '', c?.phone ?? '', c ? words(c.status) : '', words(r.stage), nameOf(r.ownerId), r.website, date(r.checkedAt)]
            }),
          ]))
        }
        return (
          <>
            <PageHead title="Leads" text="Hotels and resorts that may need Metalit's products. Approve the good ones." simulated
              actions={<Button onClick={exportCsv} disabled={!rows.length}><Download aria-hidden /> Export {chosen.length ? `${chosen.length} selected` : 'CSV'}</Button>} />
            <FilterBar>
              <FilterText name="q" label="Find a hotel or city" />
              <FilterSelect name="city" label="City" options={[...new Set(all.map((r) => r.city).filter((c) => c !== null))].sort()} />
              <FilterSelect name="stage" label="Stage" options={(['new', 'approved', 'contacted', 'interested', 'won', 'lost'] as const).map((s) => [s, words(s)])} />
              <FilterSelect name="contact" label="Contact" options={(['verified', 'likely', 'unverified'] as const).map((s) => [s, words(s)])} />
              <FilterSelect name="owner" label="Owner" options={[['none', 'Nobody'], ...team.map((u): [string, string] => [u.id, u.name])]} />
            </FilterBar>
            {chosen.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-primary bg-primary-soft px-3 py-2">
                <span className="font-medium">{chosen.length} selected</span>
                <Select aria-label="New owner" value={owner} onChange={(e) => setOwner(e.target.value)} className="w-auto"><option value="">Nobody</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                <Ask trigger={<Button size="sm">Assign</Button>} title="Change the owner?" text={`${chosen.length} leads will be assigned to ${nameOf(owner || null)}.`} confirm="Assign"
                  onConfirm={() => assign.mutateAsync({ ids: chosen, ownerId: owner || null }).then(() => setPicked([]))} />
                <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button>
              </div>
            )}
            <DataTable
              label="Leads" name={nameOfRow} rows={rows} columns={columns} sort={[{ id: 'score', desc: true }]} selected={chosen} onSelect={pick}
              empty={all.length ? <Empty title="No lead matches these filters" text="Remove a filter to see more." /> : <Empty title="No leads yet" text="Start a search to find hotels." action={<Button variant="primary" asChild><Link to="/research">Start a search</Link></Button>} />}
            />
          </>
        )
      }}
    </Load>
  )
}
