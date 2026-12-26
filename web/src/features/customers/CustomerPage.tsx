import { zodResolver } from '@hookform/resolvers/zod'
import { FileText, Pencil } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import { Details, PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/input'
import { useUser } from '@/features/auth/auth'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import { date, money, totals } from '@/lib/utils'
import type { Customer } from '@/types/domain'
import { useCustomer } from './api'

const schema = z.object({ name: z.string().trim().min(1, 'Type a name'), contactName: z.string(), email: z.email('Type a full email'), phone: z.string(), city: z.string(), address: z.string() })
const labels = { name: 'Name', contactName: 'Contact person', email: 'Email', phone: 'Phone', city: 'City', address: 'Address' }
function Edit({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState(false)
  const save = useAction((v: z.infer<typeof schema>) => api.patch(`/customers/${customer.id}`, v), 'Customer saved')
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), values: customer })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Pencil aria-hidden /> Edit</Button></DialogTrigger>
      <DialogContent title={`Edit ${customer.name}`}>
        <form noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit((v) => save.mutate(v, { onSuccess: () => setOpen(false) }))}>
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => <Field key={k} label={labels[k]} error={errors[k]?.message}>{(a) => <Input {...a} {...register(k)} />}</Field>)}
          <Button type="submit" variant="primary" disabled={save.isPending} className="sm:col-span-2">Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
const List = ({ title, none, children, count }: { title: string; none: string; count: number; children: ReactNode }) => (
  <Panel title={title}>{count ? <ul className="divide-y">{children}</ul> : <Empty title={none} />}</Panel>
)
const Row = ({ to, main, sub, status }: { to: string; main: string; sub: string; status?: string }) => (
  <li className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"><div className="min-w-0"><Link className="font-medium hover:text-primary" to={to}>{main}</Link><p className="truncate text-[13px] text-muted-foreground">{sub}</p></div>{status && <Status value={status} />}</li>
)
export default function CustomerPage() {
  const { id = '' } = useParams()
  const { role } = useUser()
  const sell = role !== 'support'
  return (
    <Load query={useCustomer(id)}>
      {({ customer: c, orders, quotes, tickets, conversations }) => (
        <>
          <PageHead title={c.name} text={c.city} simulated actions={<><Edit customer={c} />{sell && <Button variant="primary" asChild><Link to={`/quotes/new?customer=${c.id}`}><FileText aria-hidden /> Create quote</Link></Button>}</>} />
          <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            <Panel title="Details"><Details rows={[['Contact', c.contactName], ['Email', c.email], ['Phone', c.phone], ['Address', c.address], ['Customer since', date(c.createdAt)], ...(c.recordId && sell ? [['Lead', <Link key="l" className="link" to={`/leads/${c.recordId}`}>Open lead</Link>] as [string, ReactNode]] : [])]} /></Panel>
            <div className="grid gap-5 xl:grid-cols-2">
              <List title="Orders" none="No orders" count={orders.length}>{orders.map((o) => <Row key={o.id} to={`/orders/${o.id}`} main={o.number} sub={`${money(totals(o).total)}, ${date(o.createdAt)}`} status={o.status} />)}</List>
              {sell && <List title="Quotes" none="No quotes" count={quotes.length}>{quotes.map((q) => <Row key={q.id} to={`/quotes/${q.id}`} main={q.number} sub={`${money(totals(q).total)}, valid until ${date(q.validUntil)}`} status={q.status} />)}</List>}
              <List title="Conversations" none="No conversations" count={conversations.length}>{conversations.map((v) => <Row key={v.id} to={`/inbox?id=${v.id}`} main={v.subject} sub={v.messages.at(-1)?.bodyText ?? ''} />)}</List>
              <List title="Issues" none="No issues" count={tickets.length}>{tickets.map((t) => <Row key={t.id} to={`/support/${t.id}`} main={t.subject} sub={t.number} status={t.status} />)}</List>
            </div>
          </div>
        </>
      )}
    </Load>
  )
}
