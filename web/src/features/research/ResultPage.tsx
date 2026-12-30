import { Mail } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Contacts, Proof, ScoreCard, SourceLink } from '@/components/record/parts'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { useResults } from './api'
import { needsCheck } from './logic'
import { FindContacts } from './FindContacts'
import { Suggestions } from './Suggestions'

/** One result, exactly as the research engine found it. Nothing can be changed here. */
export default function ResultPage() {
  const { id = '', recordId } = useParams()
  const back = <Button asChild><Link to={`/research/${id}`}>Back to results</Link></Button>
  return (
    <Load query={useResults(id, true)}>
      {(rows) => {
        const r = rows.find((x) => x.id === recordId)
        if (!r) return <Card><Empty title="This result was not found" action={back} /></Card>
        return (
          <>
            <PageHead title={r.name} text={[r.city, r.state].filter(Boolean).join(', ')} actions={<>{back}{r.kind === 'hotel' && !needsCheck(r) && r.contacts.some((c) => c.email) && <Button asChild><Link to={`/research/${id}/${r.id}/message`}><Mail aria-hidden /> Write email</Link></Button>}{r.outcome !== 'rejected' && <Button variant="primary" asChild><Link to={`/${r.kind === 'hotel' ? 'leads' : 'events'}/${r.id}`}>Open in {r.kind === 'hotel' ? 'Leads' : 'Events'}</Link></Button>}</>}><Status value={r.outcome} /></PageHead>
            <p className="mb-5 text-muted-foreground">{r.outcome === 'rejected' ? 'This result is not suitable, so it is not in the team\'s lists.' : 'This is what the search found. The team works on it in ' + (r.kind === 'hotel' ? 'Leads.' : 'Events and magazines.')}{r.outcomeReason ? ` ${r.outcomeReason}` : ''}</p>
            {needsCheck(r) && <FindContacts id={r.id} />}
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <div className="min-w-0 space-y-5 lg:col-span-2"><Proof facts={r.facts} />{r.kind === 'hotel' && <Suggestions record={r} />}</div>
              <div className="min-w-0 space-y-5">
                <ScoreCard record={r} /><Contacts contacts={r.contacts} showOwner={r.kind === 'hotel'} />
                <Panel title="Website">{r.website ? <SourceLink url={r.website} label="Open website" /> : 'Not found'}</Panel>
              </div>
            </div>
          </>
        )
      }}
    </Load>
  )
}
