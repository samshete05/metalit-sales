import { Mail, RefreshCw } from 'lucide-react'
import { useParams } from 'react-router'
import { Contacts, factOf, Flags, Proof, ScoreCard, showValue, SourceLink, Timeline } from '@/components/record/parts'
import { Details, PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Score, Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { SimulateReply } from '@/features/inbox/SimulateReply'
import { useRecord } from '@/features/leads/api'
import { DraftEditor } from '@/features/outreach/DraftEditor'
import { useCheckAgain } from '@/features/research/api'
import { useFilter } from '@/lib/hooks'
import { date } from '@/lib/utils'
import type { Saved } from '@/types/domain'
import { ListingActions } from './ListingActions'

function Item({ record: r }: { record: Saved }) {
  const check = useCheckAgain()
  const [email, setEmail] = useFilter('email')
  const f = (key: string) => { const x = factOf(r, key); return x ? showValue(x) : 'Not found' }
  const event = r.kind === 'event'
  return (
    <>
      <PageHead title={r.name} text={event ? `Event in ${r.city ?? 'India'}` : 'Magazine'}
        actions={
          <>
            <Button disabled={check.isPending} onClick={() => check.mutate(r.id)}><RefreshCw className={check.isPending ? 'animate-spin' : ''} aria-hidden /> {check.isPending ? 'Checking' : 'Check again'}</Button>
            {r.listing !== 'rejected' && !email && <Button onClick={() => setEmail('1')}><Mail aria-hidden /> {event ? 'Ask about a stall' : 'Ask about advertising'}</Button>}
            <ListingActions record={r} /><SimulateReply recordId={r.id} />
          </>
        }
      ><Score value={r.score} /><Status value={r.listing} /><Flags doNotContact={r.doNotContact} reason={r.listing === 'rejected' ? r.rejectedReason : null} /></PageHead>
      {email && <div className="mb-5"><DraftEditor recordId={r.id} onClose={() => setEmail('')} /></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
        <Panel title={event ? 'Event' : 'Magazine'}>
          <Details rows={[
            ...(event ? [['Starts', f('start_date')], ['Ends', f('end_date')], ['Venue', f('venue')], ['Stall cost', f('cost')], ['Booking deadline', f('deadline')]] as [string, string][]
              : [['Issue', f('issue_date')], ['Advertising cost', f('cost')]] as [string, string][]),
            ['Website', <SourceLink key="w" url={r.website} label="Open website" />], ['Last checked', date(r.checkedAt)],
          ]} />
        </Panel>
        <div className="space-y-5"><ScoreCard record={r} /><Proof facts={r.facts} /></div>
        <Contacts contacts={r.contacts} />
      </div>
      <div className="mt-5"><Timeline recordId={r.id} items={r.timeline} /></div>
    </>
  )
}
export default function EventPage() {
  const { id = '' } = useParams()
  return <Load query={useRecord(id)}>{(r) => <Item key={r.id} record={r} />}</Load>
}
