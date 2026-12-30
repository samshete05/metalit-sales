import { Ban, Check, ExternalLink, FileSearch, Mail, MessageSquare, Phone, StickyNote, TrendingUp, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Status } from '@/components/shared/status'
import { Empty } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Textarea } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import { date, dateTime, safeUrl } from '@/lib/utils'
import type { Contact, Fact, ResearchRecord, TimelineItem } from '@/types/domain'

export const showValue = (f: Pick<Fact, 'value' | 'key'>) => {
  if (f.value === true) return 'Yes'
  if (f.value === false) return 'No'
  if (f.value && /date|deadline/.test(f.key) && /^\d{4}-\d{2}-\d{2}/.test(f.value)) return date(f.value)
  return f.value || 'Not found'
}
export const factOf = (r: ResearchRecord, key: string) => r.facts.find((f) => f.key === key)

export function SourceLink({ url, label = 'Open source' }: { url: string | null; label?: string }) {
  const href = safeUrl(url)
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="link inline-flex items-center gap-1">
      {label} <ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(new tab)</span>
    </a>
  )
}

/** How far the engine's code could check a contact. It never means that a person confirmed it. */
export const contactFound = (c?: Contact) => (!c ? 'not_found' : { verified: 'on_website', likely: 'email_not_checked', unverified: 'needs_check' }[c.status])
/** Whose contact it is. Hotel groups show many hotels on one page. */
export const contactOwner = (c: Contact) => ({ hotel: 'of_hotel', group: 'of_group' }[c.belongsTo as string] ?? 'hotel_not_checked')
const factFound = (f: Fact) => (f.status !== 'confirmed' ? f.status : f.sourceUrl ? 'on_website' : 'metalit_list')

export const Proof = ({ facts }: { facts: Fact[] }) => (
  <Panel title="Proof">
    <ul className="divide-y">
      {facts.map((f) => (
        <li key={f.key} className="py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p><span className="text-muted-foreground">{f.label}:</span> <span className="font-medium">{showValue(f)}</span></p>
            <Status value={factFound(f)} />
          </div>
          {f.sourceSentence && <blockquote className="mt-1.5 border-l-2 pl-3">{f.sourceSentence}</blockquote>}
          {f.problem && <p className="mt-1.5 text-warning">{f.problem}</p>}
          <p className="mt-1.5 flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
            <SourceLink url={f.sourceUrl} /> Checked {date(f.checkedAt)}
          </p>
        </li>
      ))}
    </ul>
  </Panel>
)

export const ScoreCard = ({ record }: { record: ResearchRecord }) => (
  <Panel title="Why this score" action={<span className="text-lg font-semibold tabular-nums">{record.score} / 100</span>}>
    <ul className="space-y-2">
      {record.scoreReasons.map((s) => (
        <li key={s.label}>
          <div className="flex items-center justify-between gap-3">
            <span className={s.points ? '' : 'text-muted-foreground'}>{s.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground"><b className={s.points ? 'text-foreground' : 'font-normal'}>{s.points}</b> of {s.max}</span>
          </div>
          {s.why && <p className="text-[13px] break-words text-muted-foreground">{s.why} <SourceLink url={s.sourceUrl ?? null} label="Page" /></p>}
        </li>
      ))}
    </ul>
  </Panel>
)

export const Contacts = ({ contacts, showOwner = false }: { contacts: Contact[]; showOwner?: boolean }) => (
  <Panel title="Contacts">
    {contacts.length ? (
      <ul className="divide-y">
        {contacts.map((c) => (
          <li key={c.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
            <p className="font-medium">{c.name ?? c.role}</p>
            <p className="text-[13px] text-muted-foreground">{c.name ? c.role : 'Name not found'}</p>
            <p className="flex flex-wrap gap-1.5 py-0.5">{showOwner && <Status value={contactOwner(c)} />}<Status value={contactFound(c)} /><Status value={c.confirmedByPerson ? 'by_person' : 'not_by_person'} /></p>
            <p className="break-all">{c.email ?? 'Email not found'}</p>
            <p>{c.phone ? <a className="link" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> : 'Phone not found'}</p>
            {c.sourceSentences?.map((s) => <blockquote key={s} className="border-l-2 pl-3 break-words">{s}</blockquote>)}
            <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground"><SourceLink url={c.sourceUrl} /> Checked {date(c.checkedAt)}</p>
          </li>
        ))}
      </ul>
    ) : <Empty title="No contact found" text="The website shows no email or phone number." />}
  </Panel>
)

const icons: Record<TimelineItem['type'], LucideIcon> = { stage: TrendingUp, email: Mail, call: Phone, reply: MessageSquare, note: StickyNote, check: FileSearch }
export function Timeline({ recordId, items }: { recordId: string; items: TimelineItem[] }) {
  const [text, setText] = useState('')
  const add = useAction((t: string) => api.post(`/records/${recordId}/notes`, { text: t }), 'Note added')
  return (
    <Panel title="Timeline">
      <form
        className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(text, { onSuccess: () => setText('') }) }}
      >
        <Textarea aria-label="New note" placeholder="Write a note for the team" value={text} onChange={(e) => setText(e.target.value)} className="min-h-10" rows={1} />
        <Button type="submit" disabled={!text.trim() || add.isPending}>Add note</Button>
      </form>
      <ol className="space-y-3">
        {items.map((t) => {
          const Icon = icons[t.type]
          return (
            <li key={t.id} className="flex gap-3">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border bg-background"><Icon className="size-3.5" aria-hidden /></span>
              <div className="min-w-0">
                <p className="break-words">{t.text}</p>
                <p className="text-[13px] text-muted-foreground">{t.by}, {dateTime(t.at)}</p>
              </div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

export const Flags = ({ doNotContact, reason }: { doNotContact: boolean; reason: string | null }) => (
  <>
    {doNotContact && <Badge tone="danger"><Ban className="mr-1 size-3" aria-hidden /> Do not contact</Badge>}
    {reason && <span className="text-[13px] text-muted-foreground">Reason: {reason}</span>}
  </>
)
export const Tick = () => <Check className="size-4 text-success" aria-hidden />
