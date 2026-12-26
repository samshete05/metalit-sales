import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Card = ({ className, ...p }: ComponentProps<'section'>) => <section className={cn('min-w-0 rounded-md border bg-card', className)} {...p} />

export function Panel({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <h2>{title}</h2>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </Card>
  )
}
