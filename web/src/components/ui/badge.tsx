import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const tones = {
  success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', info: 'bg-info-soft text-info',
  danger: 'bg-danger-soft text-danger', neutral: 'bg-background text-muted-foreground border',
}
export type Tone = keyof typeof tones
export const Badge = ({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) => (
  <span className={cn('inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium', tones[tone], className)}>{children}</span>
)
