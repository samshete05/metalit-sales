import { X } from 'lucide-react'
import { Dialog as D } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export const Dialog = D.Root
export const DialogTrigger = D.Trigger
export const DialogClose = D.Close

export function DialogContent({ title, text, side, children }: { title: string; text?: string; side?: boolean; children: ReactNode }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <D.Content
        {...(text ? {} : { 'aria-describedby': undefined })}
        className={cn(
          'fixed z-50 overflow-y-auto bg-card',
          side ? 'inset-y-0 left-0 w-64 bg-sidebar' : 'left-1/2 top-1/2 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-md border p-5',
        )}
      >
        <D.Title className={cn('text-base font-semibold', side ? 'sr-only' : 'pr-8')}>{title}</D.Title>
        {text && <D.Description className="mt-1 text-muted-foreground">{text}</D.Description>}
        <div className={side ? '' : 'mt-4'}>{children}</div>
        {!side && (
          <D.Close asChild>
            <Button variant="ghost" size="icon" className="absolute right-2 top-2" aria-label="Close"><X /></Button>
          </D.Close>
        )}
      </D.Content>
    </D.Portal>
  )
}
