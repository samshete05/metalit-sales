import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Field, Textarea } from '@/components/ui/input'

/** Asks before a change that matters. With `reason`, the user must also write why. */
export function Ask({ trigger, title, text, confirm, danger, reason, onConfirm }: {
  trigger: ReactNode
  title: string
  text: string
  confirm: string
  danger?: boolean
  reason?: string
  onConfirm: (reason: string) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (reason && !value.trim()) return setError('Write a short reason')
    setBusy(true)
    try {
      await onConfirm(value.trim())
      setOpen(false)
      setValue('')
    } catch {
      // The error message is already on the screen. Keep the dialog open to try again.
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setError('') }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} text={text}>
        {reason && (
          <Field label={reason} error={error}>
            {(a) => <Textarea {...a} value={value} onChange={(e) => { setValue(e.target.value); setError('') }} />}
          </Field>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button>Cancel</Button></DialogClose>
          <Button variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={() => void go()}>{busy ? 'Please wait' : confirm}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
