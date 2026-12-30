import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Check, Minus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { PageHead } from '@/components/shared/page'
import { Load } from '@/components/shared/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { TabPanel, Tabs } from '@/components/ui/tabs'
import { useUser } from '@/features/auth/auth'
import { useHealth } from '@/features/research/api'
import { kindName } from '@/features/research/parts'
import { api } from '@/lib/apiClient'
import { isLive, isSimulated } from '@/lib/config'
import { useAction, useFilter } from '@/lib/hooks'
import type { Kind, Role, Settings, Template, User, Weights } from '@/types/domain'
import { AutomationTab, BusinessTab, ProductsTab, Webhooks } from './LiveTabs'

const roles: [Role, string][] = [['admin', 'Admin'], ['sales', 'Sales'], ['support', 'Support']]
const schema = z.object({ name: z.string().trim().min(1, 'Type a name'), email: z.email('Type a full email'), role: z.enum(['admin', 'sales', 'support']) })

function Users({ users }: { users: User[] }) {
  const me = useUser()
  const { register, handleSubmit, reset, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', role: 'sales' as const } })
  const add = useAction((v: z.infer<typeof schema>) => api.post('/users', v), 'User added')
  const change = useAction(({ id, ...v }: { id: string; role?: Role; active?: boolean }) => api.patch(`/users/${id}`, v), 'User updated')
  return (
    <div className="space-y-5">
      <Card className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="border-b bg-background text-[13px] text-muted-foreground"><tr>{['Name', 'Email', 'Role', 'Status', ''].map((h, i) => <th key={i} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id} className="border-b last:border-0">
              <td className="whitespace-nowrap px-4 py-2.5 font-medium">{u.name}{u.id === me.id && ' (you)'}</td><td className="px-4">{u.email}</td>
              <td className="px-4"><Select aria-label={`Role of ${u.name}`} className="w-auto" value={u.role} disabled={u.id === me.id || change.isPending} onChange={(e) => change.mutate({ id: u.id, role: e.target.value as Role })}>{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></td>
              <td className="px-4"><Badge tone={u.active ? 'success' : 'neutral'}>{u.active ? 'Active' : 'Switched off'}</Badge></td>
              <td className="px-4 text-right">{u.id !== me.id && <Button size="sm" disabled={change.isPending} aria-label={`${u.active ? 'Switch off' : 'Switch on'} ${u.name}`} onClick={() => change.mutate({ id: u.id, active: !u.active })}>{u.active ? 'Switch off' : 'Switch on'}</Button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <Panel title="Add a user">
        <form noValidate className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_140px_auto]" onSubmit={handleSubmit((v) => add.mutate(v, { onSuccess: () => reset() }))}>
          <Field label="Name" error={errors.name?.message}>{(a) => <Input {...a} {...register('name')} />}</Field><Field label="Email" error={errors.email?.message}>{(a) => <Input {...a} type="email" {...register('email')} />}</Field>
          <Field label="Role">{(a) => <Select {...a} {...register('role')}>{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field><Button type="submit" variant="primary" className="sm:mt-6.5" disabled={add.isPending}>Add user</Button>
        </form>
      </Panel>
    </div>
  )
}
/** Real people sign in through Shreyash's backend, so they are added and removed there. */
const People = ({ users }: { users: User[] }) => (
  <div className="space-y-3">
    <Card className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="border-b bg-background text-[13px] text-muted-foreground"><tr>{['Name', 'Role'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>{users.map((u) => <tr key={u.id} className="border-b last:border-0"><td className="px-4 py-2.5 font-medium">{u.name}</td><td className="px-4">{roles.find(([v]) => v === u.role)?.[1]}</td></tr>)}</tbody>
      </table>
    </Card>
    <p className="text-muted-foreground">A person appears here after the first sign in. To add or remove somebody, ask Shreyash, because the logins are kept in the shared backend.</p>
  </div>
)
const access: [string, boolean, boolean, boolean][] = [
  ['Research, Review, Leads, Events', true, true, false], ['Write emails', true, true, false], ['Approve and send first emails', true, false, false],
  ['Inbox, Customers, Orders, Support', true, true, true], ['Quotes', true, true, false], ['Settings', true, false, false],
]
/** The real backend has admins and members only. */
const shownRoles = isSimulated ? roles : roles.slice(0, 2)
const Roles = () => (
  <Card className="overflow-x-auto"><table className="w-full text-left">
    <thead className="border-b bg-background text-[13px] text-muted-foreground"><tr><th scope="col" className="px-4 py-2.5 font-medium">What they can use</th>{shownRoles.map(([v, l]) => <th key={v} scope="col" className="px-4 font-medium">{l}</th>)}</tr></thead>
    <tbody>{access.map(([name, ...can]) => <tr key={name} className="border-b last:border-0"><th scope="row" className="px-4 py-3 font-normal">{name}</th>{can.slice(0, shownRoles.length).map((ok, i) => <td key={i} className="px-4">{ok ? <Check className="size-4 text-success" aria-label="Yes" /> : <Minus className="size-4 text-muted-foreground" aria-label="No" />}</td>)}</tr>)}</tbody>
  </table></Card>
)
function TemplateForm({ template }: { template: Template }) {
  const [t, setT] = useState(template)
  const save = useAction((v: Template) => api.put(`/settings/templates/${v.kind}`, v), 'Template saved')
  return (
    <Panel title={kindName[t.kind]}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(t) }}>
        <Field label="Subject">{(a) => <Input {...a} value={t.subject} onChange={(e) => setT({ ...t, subject: e.target.value })} />}</Field>
        <Field label="Message">{(a) => <Textarea {...a} rows={9} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} />}</Field>
        <Field label="Follow-up">{(a) => <Textarea {...a} rows={5} value={t.followUp} onChange={(e) => setT({ ...t, followUp: e.target.value })} />}</Field>
        <Button type="submit" variant="primary" disabled={save.isPending || !t.subject.trim() || !t.body.trim() || !t.followUp.trim() || JSON.stringify(t) === JSON.stringify(template)}>Save template</Button>
      </form>
    </Panel>
  )
}
function Scoring({ weights }: { weights: Weights }) {
  const [w, setW] = useState(weights)
  const save = useAction((v: Weights) => api.put('/settings/weights', v), 'Scoring saved. All scores were updated.')
  const sum = (k: Kind) => Object.values(w[k]).reduce((a, b) => a + b, 0)
  const ok = (Object.keys(w) as Kind[]).every((k) => sum(k) === 100)
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(w) }}>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        {(Object.keys(w) as Kind[]).map((k) => (
          <Panel key={k} title={kindName[k]} action={<Badge tone={sum(k) === 100 ? 'success' : 'danger'}>Total {sum(k)} of 100</Badge>}>
            <div className="space-y-3">{Object.entries(w[k]).map(([label, v]) => <Field key={label} label={label}>{(a) => <Input {...a} type="number" min={0} max={100} step={1} value={v} onChange={(e) => setW({ ...w, [k]: { ...w[k], [label]: Math.max(0, Math.round(Number(e.target.value) || 0)) } })} />}</Field>)}</div>
          </Panel>
        ))}
      </div>
      {!ok && <p role="alert" className="text-danger">The points of each group must add up to 100.</p>}
      <Button type="submit" variant="primary" disabled={!ok || save.isPending}>Save scoring</Button>
    </form>
  )
}
function Connections({ list, hooks }: { list: Settings['integrations']; hooks: Settings['hooks'] }) {
  const h = useHealth()
  const engine: Record<string, boolean | undefined> = { 'Google Places': h.data?.google, 'Brave Search': h.data?.brave }
  return (
    <div className="space-y-3">
      {isLive && (
        <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
          <div><p className="font-medium">Research engine</p><p className="text-muted-foreground">{h.isError ? h.error.message : h.data ? `Reading websites with ${h.data.llm === 'rules' ? 'built-in rules' : h.data.llm}.` : 'Checking'}</p>
            {h.data?.usage && <p className="text-[13px] text-muted-foreground">Used today: {Object.entries(h.data.usage).map(([k, u]) => `${k} ${u.used} of ${u.limit}`).join(', ')}</p>}</div>
          <Badge tone={h.data ? 'success' : 'danger'}>{h.data ? 'Connected' : 'Not connected'}</Badge>
        </Card>
      )}
      {list.map((i) => { const on = engine[i.name] ?? i.connected; return <Card key={i.name} className="flex flex-wrap items-center justify-between gap-2 p-4"><div><p className="font-medium">{i.name}</p><p className="text-muted-foreground">{i.note}</p></div><Badge tone={on ? 'success' : 'neutral'}>{on ? 'Connected' : 'Not connected'}</Badge></Card> })}
      {hooks !== undefined && <Webhooks hooks={hooks} />}
      <p className="text-muted-foreground">Keys are never shown or typed here. They stay on the server.</p>
    </div>
  )
}
export default function SettingsPage() {
  const [tab, setTab] = useFilter('tab', isSimulated ? 'users' : 'automation')
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings') })
  return (
    <>
      <PageHead title="Settings" text="Only admins can change these." simulated />
      <Load query={q}>
        {(s) => (
          <Tabs value={tab} onChange={setTab} items={[...(s.automation ? [['automation', 'Automation'], ['business', 'Business'], ['products', 'Products']] : []), ['users', 'Users'], ['roles', 'Roles'], ['templates', 'Templates'], ['scoring', 'Scoring'], ['connections', 'Connections']].map(([value, label]) => ({ value, label }))}>
            {s.automation && <TabPanel value="automation" tabIndex={-1}><AutomationTab automation={s.automation} cities={s.cities ?? []} /></TabPanel>}
            {s.company && <TabPanel value="business" tabIndex={-1}><BusinessTab company={s.company} /></TabPanel>}
            {s.products && <TabPanel value="products" tabIndex={-1}><ProductsTab products={s.products} /></TabPanel>}
            <TabPanel value="users" tabIndex={-1}>{isSimulated ? <Users users={s.users} /> : <People users={s.users} />}</TabPanel><TabPanel value="roles" tabIndex={-1}><Roles /></TabPanel>
            <TabPanel value="templates" tabIndex={-1}><p className="mb-3 text-muted-foreground">These words are filled in for you: {'{{name}}, {{city}}, {{sender}}, {{fact}}'}. {'{{fact}}'} is a confirmed sentence from the hotel's website.</p><div className="grid items-start gap-5 lg:grid-cols-2">{s.templates.map((t) => <TemplateForm key={t.kind} template={t} />)}</div></TabPanel>
            <TabPanel value="scoring" tabIndex={-1}><Scoring weights={s.weights} /></TabPanel><TabPanel value="connections" tabIndex={-1}><Connections list={s.integrations} hooks={s.hooks} /></TabPanel>
          </Tabs>
        )}
      </Load>
    </>
  )
}
