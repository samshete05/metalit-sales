import { Send } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Ask } from '@/components/shared/ask'
import { Notice } from '@/components/shared/notice'
import { Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { useUser } from '@/features/auth/auth'
import { useRecord } from '@/features/leads/api'
import { useConnections } from '@/lib/connections'
import { dateTime } from '@/lib/utils'
import type { Draft, Saved } from '@/types/domain'
import { useDraft, useSaveDraft, useSend, useSubmit, type Edit } from './api'

function Editor({ draft: d, record, onClose }: { draft: Draft; record: Saved; onClose: () => void }) {
  const { role } = useUser()
  const on = useConnections()
  const off = on?.email === false
  const [edit, setEdit] = useState<Edit>({ contactId: d.contactId, subject: d.subject, body: d.body, followUps: d.followUps })
  const [later, setLater] = useState('')
  const save = useSaveDraft(d.recordId)
  const send = useSend(d.recordId)
  const submit = useSubmit(d.recordId)
  const changed = JSON.stringify(edit) !== JSON.stringify({ contactId: d.contactId, subject: d.subject, body: d.body, followUps: d.followUps })
  const locked = d.status === 'scheduled' || d.status === 'sent'
  const contact = record.contacts.find((c) => c.id === edit.contactId)
  const blocked = d.blocked && !(changed && edit.contactId !== d.contactId) ? d.blocked : contact && contact.status !== 'verified' ? 'This contact is not verified. Check it in Review first.' : null
  const busy = save.isPending || send.isPending || submit.isPending
  const complete = edit.subject.trim() && edit.body.trim()
  const sendAt = later ? new Date(later) : null
  const badTime = sendAt !== null && !(sendAt.getTime() > Date.now())

  if (locked)
    return (
      <div className="space-y-3">
        <p>{d.status === 'scheduled' ? `This email leaves on ${dateTime(d.sendAt!)}.` : 'This email was sent.'} <Link className="link" to="/outreach?tab=sequences">See follow-ups</Link></p>
        <div className="rounded-md bg-background p-4"><p className="font-medium">{d.subject}</p><p className="mt-2 whitespace-pre-wrap break-words">{d.body}</p></div>
        <Button onClick={onClose}>Close</Button>
      </div>
    )
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(edit) }}>
      {off && <Notice>Email is not connected yet. You can write and save this email. It can be sent after the mailbox is added to the engine.</Notice>}
      {blocked && <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-warning">This email cannot be sent yet. {blocked}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="To">
          {(a) => (
            <Select {...a} value={edit.contactId ?? ''} onChange={(e) => setEdit({ ...edit, contactId: e.target.value || null })}>
              <option value="">Choose a contact</option>
              {record.contacts.filter((c) => c.email).map((c) => <option key={c.id} value={c.id} disabled={c.status !== 'verified'}>{c.name ?? c.role}, {c.email} ({words(c.status).toLowerCase()})</option>)}
            </Select>
          )}
        </Field>
        <Field label="Subject" error={edit.subject.trim() ? undefined : 'Write a subject'}>{(a) => <Input {...a} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />}</Field>
      </div>
      <Field label="Message" error={edit.body.trim() ? undefined : 'Write a message'}>{(a) => <Textarea {...a} rows={11} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />}</Field>
      <details className="rounded-md border px-4 py-3">
        <summary className="font-medium">Follow-ups if nobody replies ({edit.followUps.length})</summary>
        <div className="mt-3 space-y-4">
          {edit.followUps.map((f, i) => {
            const change = (v: Partial<typeof f>) => setEdit({ ...edit, followUps: edit.followUps.map((x) => (x.id === f.id ? { ...x, ...v } : x)) })
            return (
              <div key={f.id} className="grid gap-3 sm:grid-cols-[110px_1fr_auto] sm:items-end">
                <Field label="Day">{(a) => <Input {...a} type="number" min={1} max={60} value={f.day} onChange={(e) => change({ day: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} />}</Field>
                <Field label={`Follow-up ${i + 1}`}>{(a) => <Textarea {...a} rows={3} value={f.body} onChange={(e) => change({ body: e.target.value })} />}</Field>
                <Button size="sm" onClick={() => setEdit({ ...edit, followUps: edit.followUps.filter((x) => x.id !== f.id) })}>Remove</Button>
              </div>
            )
          })}
          {!edit.followUps.length && <p className="text-muted-foreground">No follow-up will be sent.</p>}
        </div>
      </details>
      {role === 'admin' && <Field label="Send later (optional)" error={badTime ? 'Choose a time in the future' : undefined} className="max-w-xs">{(a) => <Input {...a} type="datetime-local" value={later} onChange={(e) => setLater(e.target.value)} />}</Field>}
      <div className="flex flex-wrap gap-2">
        {role === 'admin' ? (
          <Ask
            trigger={<Button variant="primary" disabled={off || !!blocked || !complete || !contact || badTime || busy}><Send aria-hidden /> Approve and send</Button>}
            title="Send this email?" text={`It goes to ${contact?.email ?? ''}${sendAt ? ` on ${dateTime(sendAt.toISOString())}` : ' in about a minute'}. It cannot be taken back.${edit.followUps.length ? ' Its follow-ups leave by themselves until they reply.' : ''}`}
            confirm="Approve and send" onConfirm={() => send.mutateAsync({ edit: changed ? edit : null, sendAt: sendAt?.toISOString() ?? null })}
          />
        ) : (
          <Button variant="primary" disabled={!!blocked || !complete || !contact || busy || (d.status === 'waiting' && !changed)} onClick={() => submit.mutate(changed ? edit : null)}><Send aria-hidden /> {d.status === 'waiting' && !changed ? 'Waiting for approval' : 'Send for approval'}</Button>
        )}
        <Button type="submit" disabled={!changed || !complete || busy}>Save draft</Button>
        <Dialog>
          <DialogTrigger asChild><Button>Preview</Button></DialogTrigger>
          <DialogContent title={edit.subject || 'No subject'} text={`To ${contact?.email ?? 'nobody yet'}`}><p className="whitespace-pre-wrap break-words">{edit.body}</p></DialogContent>
        </Dialog>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
    </form>
  )
}

export function DraftEditor({ recordId, onClose }: { recordId: string; onClose: () => void }) {
  const draft = useDraft(recordId)
  const record = useRecord(recordId)
  return (
    <Panel title={`Email to ${record.data?.name ?? ''}`} action={draft.data && <Status value={draft.data.status} />}>
      <Load query={record}>{(r) => <Load query={draft}>{(d) => <Editor key={d.id} draft={d} record={r} onClose={onClose} />}</Load>}</Load>
    </Panel>
  )
}
