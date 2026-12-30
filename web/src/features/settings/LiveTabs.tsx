import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Notice } from '@/components/shared/notice'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { useConnections } from '@/lib/connections'
import { useAction } from '@/lib/hooks'
import type { Automation, Company, LiveSettings, Product } from '@/types/domain'

/** These tabs need the real engine, so the demo does not have them. */

type Switch = 'leads' | 'events' | 'followUps' | 'autoReply' | 'orderUpdates'
const switches: { key: Switch; title: string; text: string; needs: ('google' | 'brave' | 'email' | 'whatsapp' | 'instagram')[]; missing: string }[] = [
  { key: 'leads', title: 'Find hotels every day', text: 'The engine searches a few cities each day and puts suitable hotels into Leads. It uses your Google limit.', needs: ['google'], missing: 'Waiting for the Google key.' },
  { key: 'events', title: 'Find events every day', text: 'The engine looks for expos, pop-ups and other events each day, and for magazines each Monday. Home shows the best 5 events.', needs: ['brave'], missing: 'Waiting for the Brave key.' },
  { key: 'followUps', title: 'Send follow-up emails', text: 'After an admin approves the first email, its follow-ups leave by themselves, Monday to Saturday, 9:00 to 18:00. They stop when the hotel replies.', needs: ['email'], missing: 'Waiting for the mailbox.' },
  { key: 'autoReply', title: 'Answer simple questions', text: 'On WhatsApp and Instagram, the website answers questions about an order and opens an issue for a problem. A person answers everything else.', needs: ['whatsapp', 'instagram'], missing: 'Waiting for WhatsApp or Instagram.' },
  { key: 'orderUpdates', title: 'Email order news', text: 'The customer gets an email when an order is confirmed, dispatched, delivered or cancelled.', needs: ['email'], missing: 'Waiting for the mailbox.' },
]

function Cities({ label, none, all, value, onChange }: { label: string; none: string; all: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="space-y-2">
      <Field label={label} hint={value.length ? undefined : none}>
        {(a) => <Select {...a} value="" onChange={(e) => onChange([...value, e.target.value])}><option value="">Add a city</option>{all.filter((c) => !value.includes(c)).map((c) => <option key={c}>{c}</option>)}</Select>}
      </Field>
      {value.length > 0 && <div className="flex flex-wrap gap-2">{value.map((c) => <Button key={c} size="sm" aria-label={`Remove ${c}`} onClick={() => onChange(value.filter((x) => x !== c))}>{c} <Trash2 aria-hidden /></Button>)}</div>}
    </div>
  )
}

export function AutomationTab({ automation, cities }: { automation: Automation; cities: string[] }) {
  const [a, setA] = useState(automation)
  const on = useConnections()
  const save = useAction((v: Automation) => api.put('/settings/automation', v), 'Automation saved')
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(a) }}>
      {switches.map((s) => (
        <Card key={s.key} className="space-y-3 p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <Checkbox className="mt-1 shrink-0" checked={a[s.key]} onChange={(e) => setA({ ...a, [s.key]: e.target.checked })} />
            <span><span className="block font-medium">{s.title}</span><span className="block max-w-3xl text-muted-foreground">{s.text}</span></span>
          </label>
          {a[s.key] && on && !s.needs.some((n) => on[n]) && <Notice>{s.missing} It starts by itself after that.</Notice>}
          {s.key === 'leads' && a.leads && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Cities label="Cities" none="No city chosen: it uses every city with cold evenings." all={cities} value={a.leadCities} onChange={(leadCities) => setA({ ...a, leadCities })} />
              <Field label="Cities a day">{(p) => <Select {...p} value={a.citiesPerDay} onChange={(e) => setA({ ...a, citiesPerDay: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</Select>}</Field>
            </div>
          )}
          {s.key === 'events' && a.events && <div className="grid gap-4 sm:grid-cols-2"><Cities label="Cities" none="No city chosen: it uses the big cities." all={cities} value={a.eventCities} onChange={(eventCities) => setA({ ...a, eventCities })} /></div>}
        </Card>
      ))}
      <Button type="submit" variant="primary" disabled={save.isPending || JSON.stringify(a) === JSON.stringify(automation)}>Save automation</Button>
    </form>
  )
}

const fields: [keyof Company, string, string?][] = [['name', 'Business name'], ['gstin', 'GST number', '15 letters and numbers'], ['phone', 'Phone'], ['email', 'Email']]
export function BusinessTab({ company }: { company: Company }) {
  const [c, setC] = useState(company)
  const save = useAction((v: Company) => api.put('/settings/company', v), 'Business details saved')
  return (
    <Panel title="Business details" className="max-w-3xl">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(c) }}>
        <p className="text-muted-foreground sm:col-span-2">These are printed on every new invoice. An invoice needs the address and the GST number. Old invoices do not change.</p>
        {fields.map(([k, label, hint]) => <Field key={k} label={label} hint={hint}>{(a) => <Input {...a} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} />}</Field>)}
        <Field label="Registered address">{(a) => <Textarea {...a} rows={4} value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} />}</Field>
        <Field label="How to pay" hint="For example the bank account. It is printed on invoices.">{(a) => <Textarea {...a} rows={4} value={c.bank} onChange={(e) => setC({ ...c, bank: e.target.value })} />}</Field>
        <Button type="submit" variant="primary" className="justify-self-start" disabled={save.isPending || !c.name.trim() || JSON.stringify(c) === JSON.stringify(company)}>Save details</Button>
      </form>
    </Panel>
  )
}

export function ProductsTab({ products }: { products: Product[] }) {
  const [rows, setRows] = useState(products)
  const save = useAction((v: Product[]) => api.put('/settings/products', { products: v }), 'Products saved')
  const change = (i: number, v: Partial<Product>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...v } : r)))
  return (
    <Panel title="Products and prices" className="max-w-3xl" action={<Button size="sm" onClick={() => setRows([...rows, { name: '', price: 0 }])}><Plus aria-hidden /> Add product</Button>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(rows) }}>
        <p className="text-muted-foreground">You can pick these when you write a quote.</p>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-3 sm:grid-cols-[1fr_150px_auto]">
            <Field label="Product" className="col-span-2 sm:col-span-1">{(a) => <Input {...a} value={r.name} onChange={(e) => change(i, { name: e.target.value })} />}</Field>
            <Field label="Price (₹)">{(a) => <Input {...a} type="number" min={0} step="0.01" value={r.price || ''} onChange={(e) => change(i, { price: Number(e.target.value) || 0 })} />}</Field>
            <Button size="icon" variant="ghost" aria-label={`Remove ${r.name || `product ${i + 1}`}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 /></Button>
          </div>
        ))}
        {!rows.length && <p>No products yet.</p>}
        <Button type="submit" variant="primary" disabled={save.isPending || rows.some((r) => !r.name.trim() || !(r.price > 0)) || JSON.stringify(rows) === JSON.stringify(products)}>Save products</Button>
      </form>
    </Panel>
  )
}

export function Webhooks({ hooks }: { hooks: LiveSettings['hooks'] }) {
  return (
    <Panel title="Addresses for WhatsApp, Instagram and Plivo">
      {hooks ? (
        <dl className="space-y-3">
          <div><dt className="text-[13px] text-muted-foreground">Meta webhook (WhatsApp and Instagram)</dt><dd className="break-all">{hooks.meta}</dd></div>
          <div><dt className="text-[13px] text-muted-foreground">Plivo answer address, for calls to the Metalit number</dt><dd className="break-all">{hooks.plivo}</dd></div>
        </dl>
      ) : <p className="text-muted-foreground">They appear here after the engine is online and PUBLIC_URL is added to its settings.</p>}
    </Panel>
  )
}
