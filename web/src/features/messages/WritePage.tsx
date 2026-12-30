import { Copy, Mail, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { SourceLink } from '@/components/record/parts'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/input'
import { useContacts, useLead, useMarkContacted, type BackendLead } from '@/features/backend/api'
import { canWrite } from '@/lib/config'
import { safeUrl } from '@/lib/utils'
import { blockedReason, copyText, fillSender, kindOf, mailLink, makeDraft, problemsOf, rankContacts, roleOf, tooLong, type Draft, type Kind, type Person } from './logic'
import { SenderForm, useSender } from './sender'

/** Opening an email app does not mean that the email was sent, so the user must say it. */
function DidYouSend({ lead, kind }: { lead: BackendLead; kind: Kind }) {
  const mark = useMarkContacted(lead.id)
  const [answer, setAnswer] = useState<'ask' | 'no' | 'yes'>('ask')
  const yes = () => { setAnswer('yes'); if (canWrite && kind === 'first') mark.mutate() }
  return (
    <div className="rounded-md border border-primary p-3" role="status">
      {answer === 'ask' && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="font-medium">Did you send it?</p>
          <Button variant="primary" onClick={yes}>Yes, I sent it</Button><Button onClick={() => setAnswer('no')}>No, not yet</Button>
        </div>
      )}
      {answer === 'no' && <div className="flex flex-wrap items-center gap-3"><p>The status was not changed.</p><Button onClick={yes}>I sent it now</Button></div>}
      {answer === 'yes' && (kind !== 'first'
        ? <p>The website cannot save follow-ups yet. Please note the date somewhere else for now.</p>
        : !canWrite
        ? <p>Saving is switched off, so the status is still "{words(lead.status)}". Please note this message somewhere else for now.</p>
        : mark.isPending ? <p>Saving the status</p>
        : mark.isError ? <div className="flex flex-wrap items-center gap-3"><p className="text-danger">The status was not saved. {mark.error.message}</p><Button onClick={() => mark.mutate()}>Try again</Button></div>
        : mark.data && <p>{mark.data === 'CONTACTED' ? 'The status is "Contacted".' : `The status stays "${words(mark.data)}".`}</p>)}
    </div>
  )
}

type Contact = Person & { sourceUrl?: string | null; source?: string | null }
/** The draft, the contact and the button that opens the user's own email app. `after` is shown when the app was opened. */
export function Write({ status: saved, property, contacts, asked, after }: {
  status: string; property: Parameters<typeof makeDraft>[0]; contacts: Contact[]; asked: Kind; after?: (kind: Kind) => ReactNode
}) {
  // Decided once, when the page opens, so the text does not change under the user after the status is saved.
  const [status] = useState(saved.toUpperCase())
  const kind = status === 'CONTACTED' ? asked : 'first'
  const again = kind === 'first' && ['CONTACTED', 'IN_DISCUSSION', 'WON'].includes(status)
  const ranked = rankContacts(contacts)
  const [contactId, setContactId] = useState(ranked[0].id)
  // One draft for each contact, so a greeting never goes to the wrong person.
  const [edits, setEdits] = useState<Record<string, Draft>>({})
  const [checked, setChecked] = useState('')
  const [opened, setOpened] = useState('')
  const [settings, setSettings] = useState(false)
  const [sender, saveSender] = useSender()

  const contact = ranked.find((c) => c.id === contactId) ?? ranked[0]
  const draft = fillSender(edits[contact.id] ?? makeDraft(property, contact, sender, kind), sender)
  const edit = (v: Partial<Draft>) => { setEdits({ ...edits, [contact.id]: { ...draft, ...v } }); setChecked('') }
  const problems = problemsOf({ contact, draft, sender, status: saved })
  const to = contact.email ?? ''
  // The tick belongs to exactly this contact and text. Any change takes it away.
  const now = JSON.stringify([contact.id, to, draft])
  const ticked = checked === now && !problems.length
  const long = tooLong(to, draft)
  const unverified = !blockedReason(contact) && !['verified', 'on_website'].includes(contact.verificationStatus?.toLowerCase() ?? '')
  const copy = () => navigator.clipboard.writeText(copyText(to, draft)).then(
    () => { toast.success('Copied. Paste it into your email.'); setOpened(contact.id) },
    () => toast.error('The browser did not allow copying. Select the text and copy it yourself.'),
  )

  return (
    <div className="grid items-start gap-5 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2">
        <Panel title={{ first: 'Email', email: 'Follow-up email', last: 'Last email' }[kind]}>
          <div className="space-y-4">
            {again && <p className="rounded-md bg-warning-soft px-3 py-2 text-warning">Somebody already contacted this property, and this draft is written as a first email. {status === 'CONTACTED' ? <Link className="link" to="?kind=email">Use the follow-up email</Link> : 'Change the text before you use it.'}</p>}
            <Field label="To" hint="Best contact first: General Manager, owner, purchase, sales, general.">
              {(a) => (
                <Select {...a} value={contact.id} onChange={(e) => { setContactId(e.target.value); setChecked('') }}>
                  {ranked.map((c) => <option key={c.id} value={c.id} disabled={!!blockedReason(c)}>{[c.name, c.designation || (roleOf(c) === 'Other' ? 'Role not found' : roleOf(c)), c.email || 'Email not found', c.ofGroup && 'group or sister hotel'].filter(Boolean).join(', ')}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Subject">{(a) => <Input {...a} maxLength={250} value={draft.subject} onChange={(e) => edit({ subject: e.target.value })} />}</Field>
            <Field label="Message" hint="You can change every word. This draft is not saved, so finish it before you leave the page.">{(a) => <Textarea {...a} rows={18} value={draft.body} onChange={(e) => edit({ body: e.target.value })} />}</Field>
            {edits[contact.id] && <Button size="sm" onClick={() => setEdits(Object.fromEntries(Object.entries(edits).filter(([k]) => k !== contact.id)))}>Start again from the first draft</Button>}
          </div>
        </Panel>
      </div>
      <div className="min-w-0 space-y-5">
        <Panel title="Contact">
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-2"><p className="font-medium">{contact.name || 'Name not found'}</p><Status value={contact.verificationStatus || 'not checked'} /></div>
            <p className="text-[13px] text-muted-foreground">{contact.designation || 'Role not found'}</p>
            <p className="break-all">{to || 'Email not found'}</p>
            <p>{contact.phone || 'Phone not found'}</p>
            <p className="break-words text-[13px] text-muted-foreground">Source: {safeUrl(contact.sourceUrl ?? null) ? <SourceLink url={contact.sourceUrl!} /> : contact.source || 'Not found'}</p>
            {contact.ofGroup && <p className="pt-2 text-warning">This contact is of the hotel group or a sister hotel, not of this hotel. The draft asks who the right person is.</p>}
            {unverified && <p className="pt-2 text-warning">Nobody has verified this email yet. Check it on the property's own website first.</p>}
          </div>
        </Panel>
        <Panel title="Check and open">
          <div className="space-y-4">
            {problems.length > 0 && <ul role="status" className="list-disc space-y-1 pl-5 text-warning">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <Dialog open={settings} onOpenChange={setSettings}>
              <DialogTrigger asChild><Button size="sm">Sender details</Button></DialogTrigger>
              <DialogContent title="Sender details"><SenderForm sender={sender} onSave={(s) => { saveSender(s); setSettings(false) }} /></DialogContent>
            </Dialog>
            <label className="flex items-start gap-2"><Checkbox className="mt-0.5 shrink-0" checked={ticked} disabled={problems.length > 0} onChange={(e) => setChecked(e.target.checked ? now : '')} /> I checked the contact and the message</label>
            <div className="flex flex-wrap gap-2">
              {ticked && !long
                ? <Button variant="primary" asChild><a href={mailLink(to, draft)} onClick={() => setOpened(contact.id)}><Mail aria-hidden /> Open in email</a></Button>
                : <Button variant="primary" disabled><Mail aria-hidden /> Open in email</Button>}
              <Button disabled={!ticked} onClick={() => void copy()}><Copy aria-hidden /> Copy</Button>
            </div>
            {opened && (after
              ? <div key={opened}>{after(kind)}</div>
              : <p role="status" className="rounded-md border border-primary p-3">After you send it, please note it somewhere else for now. Research results cannot save this yet.</p>)}
            {long && <p className="text-[13px] text-warning">This message is too long to open in an email app. Make it shorter, or use Copy.</p>}
            <p className="text-[13px] text-muted-foreground">Your own email app opens. Nothing is sent until you press Send there.</p>
            <div className="space-y-2 border-t pt-4">
              <Button disabled aria-describedby="whatsapp-note"><MessageCircle aria-hidden /> Open in WhatsApp</Button>
              <p id="whatsapp-note" className="text-[13px] text-muted-foreground">WhatsApp needs a record that this contact agreed, with the date and how they agreed. The backend cannot save that yet, so this stays off.</p>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  )
}

export default function WritePage() {
  const { id = '' } = useParams()
  const kind = kindOf(useSearchParams()[0].get('kind'))
  const lead = useLead(id)
  const contacts = useContacts(lead.data?.organization?.id)
  const back = <Button asChild><Link to={`/properties/${id}`}>Back to property</Link></Button>
  return (
    <Load query={lead}>
      {({ lead: l, organization: o }) => (
        <>
          <PageHead title={`Message to ${o?.name ?? 'a property without a name'}`} text={[o?.city, o?.state].filter(Boolean).join(', ')} actions={back}><Status value={l.status} /></PageHead>
          {!o ? <Card><Empty title="No organisation is linked" text="Without it, no contact can be found." /></Card> : (
            <Load query={contacts}>
              {({ found, bad, all }) => (
                <>
                  {bad > 0 && <p role="status" className="mb-3 text-warning">{bad === 1 ? '1 contact' : `${bad} contacts`} could not be shown</p>}
                  {!all && <p className="mb-3 text-[13px] text-muted-foreground">Only the first 2,000 contacts were searched, so a better one may be missing.</p>}
                  {found.length ? <Write key={l.id + kind} asked={kind} status={l.status} property={o} contacts={found} after={(k) => <DidYouSend lead={l} kind={k} />} /> : <Card><Empty title="No contacts found" text="A message needs a contact. The backend has none for this property." /></Card>}
                </>
              )}
            </Load>
          )}
        </>
      )}
    </Load>
  )
}
