import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import type { Customer } from '@/types/domain'

const schema = z.object({
  name: z.string().trim().min(1, 'Type a name'), contactName: z.string(), email: z.email('Type a full email'), phone: z.string(), city: z.string(), address: z.string(),
  gstin: z.string().trim().refine((v) => !v || /^[a-z0-9]{15}$/i.test(v), 'A GST number has 15 letters and numbers'),
})
type Form = z.infer<typeof schema>
const labels = { name: 'Name', contactName: 'Contact person', email: 'Email', phone: 'Phone', city: 'City', address: 'Address', gstin: 'GST number' }
const blank: Form = { name: '', contactName: '', email: '', phone: '', city: '', address: '', gstin: '' }

/** Adds a customer, or changes one. */
export function CustomerForm({ customer, trigger, onSaved }: { customer?: Customer; trigger: ReactNode; onSaved?: (c: Customer) => void }) {
  const [open, setOpen] = useState(false)
  const save = useAction((v: Form) => (customer ? api.patch<Customer>(`/customers/${customer.id}`, v) : api.post<Customer>('/customers', v)), 'Customer saved')
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: blank })
  const change = (o: boolean) => { if (o) reset({ ...blank, ...customer }); setOpen(o) }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={customer ? `Edit ${customer.name}` : 'New customer'}>
        <form noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit((v) => save.mutate(v, { onSuccess: (c) => { setOpen(false); onSaved?.(c) } }))}>
          {(Object.keys(labels) as (keyof Form)[]).map((k) => <Field key={k} label={labels[k]} error={errors[k]?.message}>{(a) => <Input {...a} {...register(k)} />}</Field>)}
          <Button type="submit" variant="primary" disabled={save.isPending} className="sm:col-span-2">Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
