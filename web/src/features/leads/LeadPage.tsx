import { FileText, Mail, Phone, RefreshCw } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Contacts, factOf, Flags, Proof, ScoreCard, showValue, SourceLink, Timeline } from '@/components/record/parts'
import { Ask } from '@/components/shared/ask'
import { Assign } from '@/components/shared/assign'
import { Details, PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Score, Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { SimulateReply } from '@/features/inbox/SimulateReply'
import { DraftEditor } from '@/features/outreach/DraftEditor'
import { useCheckAgain } from '@/features/research/api'
import { FindContacts } from '@/features/research/FindContacts'
import { needsCheck } from '@/features/research/logic'
import { Suggestions } from '@/features/research/Suggestions'
import { isSimulated } from '@/lib/config'
import { useFilter } from '@/lib/hooks'
import { date, safeUrl } from '@/lib/utils'
import type { Saved } from '@/types/domain'
import { useAddCall, useApprove, useAssign, useRecord, useReject } from './api'

function Lead({ lead: r }: { lead: Saved }) {
  const approve = useApprove()
  const reject = useReject()
  const assign = useAssign()
  const call = useAddCall()
  const check = useCheckAgain()
  const [email, setEmail] = useFilter('email')
  const open = email === '1' && r.stage !== 'new' && r.stage !== 'lost'
  const f = (key: string) => { const x = factOf(r, key); return x ? showValue(x) : 'Not found' }
  const place = [r.city, r.state].filter(Boolean).join(', ')
  return (
    <>
      <PageHead
        title={r.name} text={place}
        actions={
          <>
            <Button disabled={check.isPending} onClick={() => check.mutate(r.id)}><RefreshCw className={check.isPending ? 'animate-spin' : ''} aria-hidden /> {check.isPending ? 'Checking' : 'Check again'}</Button>
            {r.stage !== 'lost' && r.stage !== 'won' && (
              <Ask trigger={<Button variant="danger">Reject</Button>} title={`Reject ${r.name}?`} text="It moves to Lost. Waiting emails and follow-ups are cancelled." reason="Reason" confirm="Reject lead" danger
                onConfirm={(reason) => reject.mutateAsync({ id: r.id, reason })} />
            )}
            {(r.stage === 'new' || r.stage === 'lost') && <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate(r.id, { onSuccess: () => setEmail('1') })}>Approve</Button>}
            {r.stage !== 'new' && r.stage !== 'lost' && !open && <Button variant={r.stage === 'approved' ? 'primary' : 'outline'} onClick={() => setEmail('1')}><Mail aria-hidden /> {r.stage === 'approved' ? 'Write email' : 'See email'}</Button>}
            {(r.stage === 'contacted' || r.stage === 'interested') && <Button asChild><Link to={`/quotes/new?record=${r.id}`}><FileText aria-hidden /> Create quote</Link></Button>}
            {r.contacts.some((c) => c.phone) && !r.doNotContact && r.stage !== 'new' && r.stage !== 'lost' && <Button disabled={call.isPending} onClick={() => call.mutate(r.id)}><Phone aria-hidden /> Add to call list</Button>}
            <SimulateReply recordId={r.id} />
          </>
        }
      >
        <Score value={r.score} /><Status value={r.stage} /><Flags doNotContact={r.doNotContact} reason={r.stage === 'lost' ? r.rejectedReason : null} />
      </PageHead>
      {!isSimulated && needsCheck(r) && <FindContacts id={r.id} />}
      {open && <div className="mb-5"><DraftEditor recordId={r.id} onClose={() => setEmail('')} /></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
        <Panel title="Property">
          <Details rows={[
            ['Website', safeUrl(r.website) && <SourceLink url={r.website} label="Open website" />], ['Outdoor area', f('outdoor_space')], ['Luxury level', f('luxury') === 'Yes' ? 'Luxury property' : f('luxury')],
            ['Location', place], ['Cold evenings', f('cold_location')], ['Last checked', date(r.checkedAt)],
            ['Owner', <Assign key="o" value={r.ownerId} disabled={assign.isPending} onChange={(ownerId) => assign.mutate({ ids: [r.id], ownerId })} />],
          ]} />
        </Panel>
        <div className="space-y-5"><ScoreCard record={r} /><Proof facts={r.facts} />{!isSimulated && <Suggestions record={r} />}</div>
        <Contacts contacts={r.contacts} showOwner={!isSimulated} />
      </div>
      <div className="mt-5"><Timeline recordId={r.id} items={r.timeline} /></div>
    </>
  )
}
export default function LeadPage() {
  const { id = '' } = useParams()
  return <Load query={useRecord(id)}>{(r) => <Lead key={r.id} lead={r} />}</Load>
}
