import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { SourceLink } from '@/components/record/parts'
import { FilterBar, FilterSelect } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field, Input, Select } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { useAction, useFilter } from '@/lib/hooks'
import { cn, date } from '@/lib/utils'
import type { Review } from '@/types/domain'

const useReviews = () => useQuery({ queryKey: ['reviews'], queryFn: () => api.get<Review[]>('/reviews') })
type Decision = { id: string; action: 'accept' | 'correct' | 'reject'; value?: string; reason?: string }
const done = { accept: 'Accepted', correct: 'Corrected', reject: 'Rejected' }

function Item({ item: v }: { item: Review }) {
  const [mode, setMode] = useState<'correct' | 'reject' | null>(null)
  const [text, setText] = useState('')
  const decide = useAction(async ({ id, ...d }: Decision) => { await api.post(`/reviews/${id}/decision`, d); return d.action }, (a) => done[a])
  const yesNo = v.value === 'Yes' || v.value === 'No'
  const open = (m: 'correct' | 'reject') => { setMode(m); setText(m === 'correct' ? v.value : '') }
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to={`/${v.kind === 'hotel' ? 'leads' : 'events'}/${v.recordId}`} className="text-base font-semibold hover:text-primary">{v.recordName}</Link>
          {v.city && <p className="text-muted-foreground">{v.city}</p>}
        </div>
        <Badge>{v.kind === 'hotel' ? 'Hotel' : v.kind === 'event' ? 'Event' : 'Magazine'}</Badge>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-md bg-background p-4">
          <p className="text-[13px] text-muted-foreground">Found: {v.label}</p>
          <p className="mt-1 break-words text-lg font-semibold">{v.value || 'Empty'}</p>
          <p className="mt-3 text-warning">{v.problem}</p>
        </div>
        <div className="rounded-md bg-background p-4">
          <p className="text-[13px] text-muted-foreground">What the source says</p>
          {v.sentence ? <blockquote className="mt-1 border-l-2 border-primary pl-3">{v.sentence}</blockquote> : <p className="mt-1">No sentence was saved. Open the source to check.</p>}
          <p className="mt-3 flex flex-wrap gap-x-3 text-[13px] text-muted-foreground"><SourceLink url={v.sourceUrl} /> Checked {date(v.checkedAt)}</p>
        </div>
      </div>
      {mode ? (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); decide.mutate(mode === 'correct' ? { id: v.id, action: mode, value: text } : { id: v.id, action: mode, reason: text }) }}>
          <Field label={mode === 'correct' ? `Correct ${v.label.toLowerCase()}` : 'Why is it wrong?'} hint={mode === 'correct' && /date|deadline/i.test(v.label) ? 'Use the form 2027-03-12' : undefined}>
            {(a) => mode === 'correct' && yesNo
              ? <Select {...a} value={text} onChange={(e) => setText(e.target.value)}><option>Yes</option><option>No</option></Select>
              : <Input {...a} autoFocus value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant={mode === 'correct' ? 'primary' : 'danger'} disabled={!text.trim() || decide.isPending}>{mode === 'correct' ? 'Save correction' : 'Reject this fact'}</Button>
            <Button onClick={() => setMode(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: v.id, action: 'accept' })}>Accept</Button>
          <Button disabled={decide.isPending} onClick={() => open('correct')}>Correct</Button>
          <Button variant="danger" disabled={decide.isPending} onClick={() => open('reject')}>Reject</Button>
        </div>
      )}
    </Card>
  )
}

export default function ReviewPage() {
  const [kind] = useFilter('kind')
  const [picked, setPicked] = useState<string | null>(null)
  return (
    <>
      <PageHead title="Review" text="The engine was not sure about these facts. Compare each one with its source, then decide." simulated />
      <Load query={useReviews()}>
        {(all) => {
          const rows = all.filter((r) => !kind || r.kind === kind)
          const now = rows.find((r) => r.id === picked) ?? rows[0]
          return (
            <>
              <FilterBar><FilterSelect name="kind" label="Type" options={[['hotel', 'Hotels'], ['event', 'Events'], ['magazine', 'Magazines']]} /><span className="text-muted-foreground" aria-live="polite">{rows.length} to check</span></FilterBar>
              {now ? (
                <div className="grid items-start gap-4 lg:grid-cols-[1fr_280px]">
                  <Item key={now.id} item={now} />
                  <Card>
                    <h2 className="border-b px-4 py-3">Waiting</h2>
                    <ul className="max-h-[28rem] overflow-y-auto p-1">
                      {rows.map((r) => (
                        <li key={r.id}>
                          <button type="button" aria-current={r.id === now.id} onClick={() => setPicked(r.id)} className={cn('w-full rounded px-3 py-2 text-left', r.id === now.id ? 'bg-primary-soft' : 'hover:bg-background')}>
                            <span className="block font-medium">{r.recordName}</span><span className="text-[13px] text-muted-foreground">{r.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Card>
                </div>
              ) : <Card><Empty title="Nothing to review" text={kind ? 'No doubtful facts of this type.' : 'New doubtful facts appear here after a search.'} /></Card>}
            </>
          )
        }}
      </Load>
    </>
  )
}
