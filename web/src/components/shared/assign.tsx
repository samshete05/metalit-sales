import { Select } from '@/components/ui/input'
import { useTeam } from '@/lib/team'

export function Assign({ value, onChange, label = 'Owner', disabled }: { value: string | null; onChange: (id: string | null) => void; label?: string; disabled?: boolean }) {
  const { team } = useTeam()
  return (
    <Select aria-label={label} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} className="w-auto">
      <option value="">{label}: nobody</option>
      {team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </Select>
  )
}
