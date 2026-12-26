import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

const box =
  'w-full rounded-md border bg-card px-3 text-sm placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger'

export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(box, 'h-9', className)} {...p} />
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => <textarea className={cn(box, 'min-h-20 py-2', className)} {...p} />
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select className={cn(box, 'h-9 pr-8', className)} {...p} />
export const Checkbox = ({ className, ...p }: ComponentProps<'input'>) => (
  <input type="checkbox" className={cn('size-4 cursor-pointer accent-primary', className)} {...p} />
)

/** A label, a control and an error message that belong together. */
export function Field({ label, error, hint, className, children }: {
  label: string
  error?: string
  hint?: string
  className?: string
  children: (a11y: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode
}) {
  const id = useId()
  const note = error || hint
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && <p id={`${id}-note`} className={cn('text-[13px]', error ? 'text-danger' : 'text-muted-foreground')}>{note}</p>}
    </div>
  )
}
