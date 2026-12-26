import type { ReactNode } from 'react'
import { Input, Select } from '@/components/ui/input'
import { useFilter } from '@/lib/hooks'

export const FilterBar = ({ children }: { children: ReactNode }) => <div className="mb-3 flex flex-wrap items-center gap-2">{children}</div>
export function FilterText({ name, label }: { name: string; label: string }) {
  const [v, set] = useFilter(name)
  return <Input type="search" aria-label={label} placeholder={label} value={v} onChange={(e) => set(e.target.value)} className="w-full sm:w-60" />
}
export function FilterSelect({ name, label, options }: { name: string; label: string; options: (string | [string, string])[] }) {
  const [v, set] = useFilter(name)
  return (
    <Select aria-label={label} value={v} onChange={(e) => set(e.target.value)} className="w-auto">
      <option value="">{label}: all</option>
      {options.map((o) => {
        const [value, text] = typeof o === 'string' ? [o, o] : o
        return <option key={value} value={value}>{text}</option>
      })}
    </Select>
  )
}
