import { Tabs as T } from 'radix-ui'
import type { ReactNode } from 'react'

/** Tabs whose choice is kept by the page (usually in its address). */
export function Tabs({ value, onChange, items, children }: {
  value: string
  onChange: (v: string) => void
  items: { value: string; label: string }[]
  children: ReactNode
}) {
  return (
    <T.Root value={value} onValueChange={onChange}>
      <T.List className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b">
        {items.map((i) => (
          <T.Trigger
            key={i.value} value={i.value}
            className="-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground -outline-offset-2 hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground"
          >
            {i.label}
          </T.Trigger>
        ))}
      </T.List>
      {children}
    </T.Root>
  )
}
export const TabPanel = T.Content
