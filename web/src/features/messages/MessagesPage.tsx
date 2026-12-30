import { DataTable } from '@/components/shared/data-table'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Panel } from '@/components/ui/card'
import { useProperties } from '@/features/backend/api'
import { columns, LoadMore, nameOf } from '@/features/backend/list'
import { movesToContacted, senderSchema } from './logic'
import { SenderForm, useSender } from './sender'

export default function MessagesPage() {
  const [sender, save] = useSender()
  const query = useProperties()
  const ready = senderSchema.safeParse(sender).success
  return (
    <>
      <PageHead title="Messages" text="Write to properties that nobody has contacted yet. Nothing is sent by itself." />
      <Panel title="Sender details" className="mb-6" action={<Badge tone={ready ? 'success' : 'warning'}>{ready ? 'Ready' : 'Fill in first'}</Badge>}>
        <SenderForm sender={sender} onSave={save} />
      </Panel>
      <h2 className="mb-3">Not contacted yet</h2>
      <Load query={query}>
        {({ rows, bad }) => (
          <>
            {query.hasNextPage && <p className="mb-3 text-[13px] text-muted-foreground">This list covers only the {rows.length} loaded properties. Load more to include the rest.</p>}
            {bad > 0 && <p role="status" className="mb-3 text-warning">{bad === 1 ? '1 lead' : `${bad} leads`} could not be shown</p>}
            <DataTable
              label="Properties to write to" name={nameOf} rows={rows.filter((r) => movesToContacted(r.status))} columns={columns} sort={[{ id: 'score', desc: true }]}
              empty={<Empty title="No property is waiting for a first message" />}
            />
            <LoadMore query={query} />
          </>
        )}
      </Load>
    </>
  )
}
