import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Trash2 } from 'lucide-react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { PageHead } from '@/components/shared/page'
import { Empty, Load } from '@/components/shared/states'
import { Button } from '@/components/ui/button'
import { Card, Panel } from '@/components/ui/card'
import { Field, Input, Textarea } from '@/components/ui/input'
import { useCustomer } from '@/features/customers/api'
import { useRecord } from '@/features/leads/api'
import { api } from '@/lib/apiClient'
import { useProducts } from '@/lib/connections'
import { useAction } from '@/lib/hooks'
import type { Quote } from '@/types/domain'
import { Totals } from './PriceTable'

const today = () => new Date().toISOString().slice(0, 10)
const number = (min: number, max: number, text: string) => z.number(text).min(min, text).max(max, text)
const schema = z.object({
  customerName: z.string().trim().min(1, 'Type the customer name'), email: z.email('Type a full email'),
  items: z.array(z.object({ product: z.string().trim().min(1, 'Name the product'), quantity: z.number('Type a number').int('Use a whole number').min(1, 'At least 1'), unitPrice: number(1, 1e9, 'Type a price') })).min(1),
  discountPct: number(0, 100, 'From 0 to 100'), taxPct: number(0, 100, 'From 0 to 100'), delivery: number(0, 1e8, 'Type 0 or more'),
  validUntil: z.string().refine((v) => v >= today(), 'Choose a future date'), notes: z.string(),
})
type Form = z.infer<typeof schema>

function QuoteForm({ name, email, recordId, customerId }: { name: string; email: string; recordId: string | null; customerId: string | null }) {
  const go = useNavigate()
  const create = useAction((v: Form) => api.post<Quote>('/quotes', { ...v, recordId, customerId }), (q) => `Quote ${q.number} created`)
  const products = useProducts()
  const { register, control, handleSubmit, setValue, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { customerName: name, email, items: [{ product: '', quantity: 1, unitPrice: 0 }], discountPct: 0, taxPct: 0, delivery: 0, validUntil: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), notes: '' },
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })
  const v = useWatch({ control }) as Form
  const num = { valueAsNumber: true }
  return (
    <form noValidate className="space-y-5" onSubmit={handleSubmit((x) => create.mutate(x, { onSuccess: (q) => void go(`/quotes/${q.id}`) }))}>
      <Panel title="Customer"><div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer" error={errors.customerName?.message}>{(a) => <Input {...a} {...register('customerName')} />}</Field>
        <Field label="Email" error={errors.email?.message}>{(a) => <Input {...a} type="email" {...register('email')} />}</Field>
      </div></Panel>
      <Panel title="Products" action={<Button size="sm" onClick={() => append({ product: '', quantity: 1, unitPrice: 0 })}><Plus aria-hidden /> Add product</Button>}>
        <datalist id="products">{products.map((p) => <option key={p.name} value={p.name} />)}</datalist>
        <ul className="space-y-4">
          {fields.map((f, i) => (
            <li key={f.id} className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[1fr_110px_150px_auto]">
              <Field label="Product" className="col-span-2 sm:col-span-1" error={errors.items?.[i]?.product?.message}>{(a) => <Input {...a} list="products" placeholder="Round fire pit, 90 cm" {...register(`items.${i}.product`, { onChange: (e) => { const p = products.find((x) => x.name === e.target.value); if (p) setValue(`items.${i}.unitPrice`, p.price, { shouldValidate: true }) } })} />}</Field>
              <Field label="Quantity" error={errors.items?.[i]?.quantity?.message}>{(a) => <Input {...a} type="number" min={1} {...register(`items.${i}.quantity`, num)} />}</Field>
              <Field label="Unit price (₹)" error={errors.items?.[i]?.unitPrice?.message}>{(a) => <Input {...a} type="number" min={0} step="0.01" {...register(`items.${i}.unitPrice`, num)} />}</Field>
              <Button size="icon" variant="ghost" className="sm:mt-6.5" aria-label={`Remove product ${i + 1}`} disabled={fields.length === 1} onClick={() => remove(i)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Terms"><div className="grid gap-4 sm:grid-cols-2">
          <Field label="Discount (%)" error={errors.discountPct?.message}>{(a) => <Input {...a} type="number" min={0} max={100} step="0.01" {...register('discountPct', num)} />}</Field>
          <Field label="Tax (%)" hint="Ask your accountant for the correct rate" error={errors.taxPct?.message}>{(a) => <Input {...a} type="number" min={0} max={100} step="0.01" {...register('taxPct', num)} />}</Field>
          <Field label="Delivery charge (₹)" error={errors.delivery?.message}>{(a) => <Input {...a} type="number" min={0} step="0.01" {...register('delivery', num)} />}</Field>
          <Field label="Valid until" error={errors.validUntil?.message}>{(a) => <Input {...a} type="date" min={today()} {...register('validUntil')} />}</Field>
          <Field label="Notes" className="sm:col-span-2">{(a) => <Textarea {...a} {...register('notes')} />}</Field>
        </div></Panel>
        <Panel title="Total"><Totals value={v} /></Panel>
      </div>
      <Button type="submit" variant="primary" disabled={create.isPending}>Create quote</Button>
    </form>
  )
}
function ForRecord({ id }: { id: string }) {
  return <Load query={useRecord(id)}>{(r) => <QuoteForm name={r.name} email={(r.contacts.find((c) => c.status === 'verified' && c.email) ?? r.contacts.find((c) => c.email))?.email ?? ''} recordId={r.id} customerId={null} />}</Load>
}
function ForCustomer({ id }: { id: string }) {
  return <Load query={useCustomer(id)}>{({ customer: c }) => <QuoteForm name={c.name} email={c.email} recordId={c.recordId} customerId={c.id} />}</Load>
}
export default function NewQuotePage() {
  const [p] = useSearchParams()
  const record = p.get('record'), customer = p.get('customer')
  return (
    <>
      <PageHead title="New quote" simulated />
      {record ? <ForRecord id={record} /> : customer ? <ForCustomer id={customer} /> : <Card><Empty title="Choose who the quote is for" text="Open a lead or a customer, then choose Create quote." action={<Button asChild><Link to="/customers">Open customers</Link></Button>} /></Card>}
    </>
  )
}
