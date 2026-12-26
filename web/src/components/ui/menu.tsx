import { DropdownMenu as M } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Menu = M.Root
export const MenuTrigger = M.Trigger
export const MenuContent = ({ className, ...p }: ComponentProps<typeof M.Content>) => (
  <M.Portal>
    <M.Content align="end" sideOffset={6} className={cn('z-50 max-h-[70dvh] min-w-52 overflow-y-auto rounded-md border bg-card p-1', className)} {...p} />
  </M.Portal>
)
export const MenuItem = ({ className, ...p }: ComponentProps<typeof M.Item>) => (
  <M.Item className={cn('flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 outline-none data-[highlighted]:bg-primary-soft [&_svg]:size-4', className)} {...p} />
)
export const MenuLabel = (p: ComponentProps<typeof M.Label>) => <M.Label className="px-2.5 py-1.5 text-xs text-muted-foreground" {...p} />
export const MenuLine = () => <M.Separator className="my-1 border-t" />
