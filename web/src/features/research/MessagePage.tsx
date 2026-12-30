import { Link, useParams } from 'react-router'
import { factOf } from '@/components/record/parts'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Write } from '@/features/messages/WritePage'
import { useResults } from './api'
import { needsCheck, toPeople } from './logic'
import { FindContacts } from './FindContacts'

/** An email to a hotel that is only in Research. Nothing about it can be saved in the backend yet. */
export default function MessagePage() {
  const { id = '', recordId } = useParams()
  return (
    <Load query={useResults(id, true)}>
      {(rows) => {
        const r = rows.find((x) => x.id === recordId)
        if (!r) return <Card><Empty title="This result was not found" action={<Button asChild><Link to={`/research/${id}`}>Back to results</Link></Button>} /></Card>
        const people = toPeople(r)
        const f = factOf(r, 'outdoor_space')
        return (
          <>
            <PageHead title={`Message to ${r.name}`} text={[r.city, r.state].filter(Boolean).join(', ')} actions={<Button asChild><Link to={`/research/${id}/${r.id}`}>Back to result</Link></Button>}><Status value={r.outcome} /></PageHead>
            {needsCheck(r) ? <FindContacts id={r.id} />
              : !people.some((p) => p.email) ? <Card><Empty title="No email found" text={people.some((p) => p.phone) ? 'The website shows only a phone number. Call the hotel and ask who buys outdoor furniture.' : 'The website shows no email or phone number.'} /></Card>
              : <Write key={r.checkedAt} status="NEW" property={{ name: r.name, city: r.city, hasOutdoorSpace: f?.status === 'confirmed' && f.value === true ? true : null }} contacts={people} asked="first" />}
          </>
        )
      }}
    </Load>
  )
}
