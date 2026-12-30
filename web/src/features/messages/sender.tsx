import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { useUser } from '@/features/auth/auth'
import { noSender, senderSchema, type Sender } from './logic'

/** The backend has no place for these details yet, so they stay on this computer, apart for each user. */
export function useSender() {
  const key = `metalit-sales:sender:${useUser().id}`
  const [sender, setSender] = useState<Sender>(() => {
    try {
      return senderSchema.catch(noSender).parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    } catch {
      return noSender
    }
  })
  const save = (s: Sender) => { localStorage.setItem(key, JSON.stringify(s)); setSender(s) }
  return [sender, save] as const
}

const fields: { name: keyof Sender; label: string; type: string; complete: string }[] = [
  { name: 'brand', label: 'Brand name', type: 'text', complete: 'organization' }, { name: 'name', label: 'Your name', type: 'text', complete: 'name' },
  { name: 'phone', label: 'Phone', type: 'tel', complete: 'tel' }, { name: 'email', label: 'Reply email', type: 'email', complete: 'email' },
  { name: 'website', label: 'Website', type: 'url', complete: 'url' },
]
export function SenderForm({ sender, onSave }: { sender: Sender; onSave: (s: Sender) => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(senderSchema), defaultValues: sender })
  return (
    <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => { onSave(v); toast.success('Sender details saved') })}>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => <Field key={f.name} label={f.label} error={errors[f.name]?.message}>{(a) => <Input {...a} type={f.type} autoComplete={f.complete} {...register(f.name)} />}</Field>)}
      </div>
      <p className="text-[13px] text-muted-foreground">These details go at the end of every message. They are saved only on this computer.</p>
      <Button type="submit" variant="primary">Save details</Button>
    </form>
  )
}
