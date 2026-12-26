import { zodResolver } from '@hookform/resolvers/zod'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { z } from 'zod'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterBar, FilterSelect, FilterText } from '@/components/shared/filters'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Status, words } from '@/components/shared/status'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { useCustomers } from '@/features/customers/api'
import { useOrders } from '@/features/orders/api'
import { api } from '@/lib/apiClient'
import { useAction, useFilter } from '@/lib/hooks'
import { useTeam } from '@/lib/team'
import { daysSince } from '@/lib/utils'
import type { Ticket } from '@/types/domain'
import { priorities, useTickets } from './api'

const schema = z.object({ customerId: z.string().min(1, 'Choose a customer'), orderId: z.string(), subject: z.string().trim().min(1, 'Type a subject'), priority: z.enum(priorities), text: z.string().trim().min(1, 'Describe the problem') })
function NewIssue() {
  const [open, setOpen] = useState(false)
  const go = useNavigate()
  const customers = useCustomers().data ?? []
  const orders = useOrders().data ?? []
  const create = useAction((v: z.infer<typeof schema>) => api.post<Ticket>('/tickets', v), (t) => `Issue ${t.number} created`)
  const { register, handleSubmit, control, setValue, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { customerId: '', orderId: '', subject: '', priority: 'normal' as const, text: '' } })
  const customerId = useWatch({ control, name: 'customerId' })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="primary"><Plus aria-hidden /> New issue</Button></DialogTrigger>
      <DialogContent title="New issue">
        <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => create.mutate(v, { onSuccess: (t) => void go(`/support/${t.id}`) }))}>
          <Field label="Customer" error={errors.customerId?.message}>{(a) => <Select {...a} {...register('customerId', { onChange: () => setValue('orderId', '') })}><option value="">Choose</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Order">{(a) => <Select {...a} {...register('orderId')}><option value="">None</option>{orders.filter((o) => o.customerId === customerId).map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}</Select>}</Field>
            <Field label="Priority">{(a) => <Select {...a} {...register('priority')}>{priorities.map((p) => <option key={p} value={p}>{words(p)}</option>)}</Select>}</Field>
          </div>
          <Field label="Subject" error={errors.subject?.message}>{(a) => <Input {...a} {...register('subject')} />}</Field>
          <Field label="Problem" error={errors.text?.message}>{(a) => <Textarea {...a} {...register('text')} />}</Field>
          <Button type="submit" variant="primary" disabled={create.isPending}>Create issue</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
const rank = { high: 0, normal: 1, low: 2 }
export default function SupportPage() {
  const [q] = useFilter('q')
  const [status] = useFilter('status')
  const [priority] = useFilter('priority')
  const { nameOf } = useTeam()
  const columns = useMemo<Column<Ticket>[]>(() => [
    { accessorKey: 'subject', header: 'Issue', cell: ({ row }) => <Link className="font-medium hover:text-primary" to={`/support/${row.original.id}`}>{row.original.subject}</Link> },
    { accessorKey: 'customerName', header: 'Customer' },
    { accessorKey: 'orderNumber', header: 'Order', cell: ({ row: { original: t } }) => t.orderId ? <Link className="link whitespace-nowrap" to={`/orders/${t.orderId}`}>{t.orderNumber}</Link> : 'None' },
    { id: 'priority', header: 'Priority', accessorFn: (t) => rank[t.priority], cell: ({ row }) => <Status value={row.original.priority} /> },
    { id: 'owner', header: 'Assigned to', accessorFn: (t) => nameOf(t.assigneeId), cell: ({ row }) => <span className="whitespace-nowrap">{nameOf(row.original.assigneeId)}</span> },
    { id: 'age', header: 'Age', accessorFn: (t) => daysSince(t.createdAt), cell: ({ getValue }) => { const d = getValue<number>(); return <span className="whitespace-nowrap">{d === 0 ? 'Today' : d === 1 ? '1 day' : `${d} days`}</span> } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Status value={row.original.status} /> },
  ], [nameOf])
  return (
    <>
      <PageHead title="Support" text="Problems reported by customers." simulated actions={<NewIssue />} />
      <FilterBar><FilterText name="q" label="Find an issue or customer" /><FilterSelect name="status" label="Status" options={[['open', 'Open'], ['closed', 'Closed']]} /><FilterSelect name="priority" label="Priority" options={priorities.map((p) => [p, words(p)])} /></FilterBar>
      <Load query={useTickets()}>
        {(all) => <DataTable label="Issues" name={(t) => t.subject} columns={columns} sort={[{ id: 'priority', desc: false }]} rows={all.filter((t) => `${t.subject} ${t.customerName} ${t.number}`.toLowerCase().includes(q.toLowerCase()) && (!status || t.status === status) && (!priority || t.priority === priority))}
          empty={<Empty title={all.length ? 'No issue matches these filters' : 'No issues'} text={all.length ? 'Remove a filter to see more.' : 'Create one when a customer reports a problem.'} />} />}
      </Load>
    </>
  )
}
