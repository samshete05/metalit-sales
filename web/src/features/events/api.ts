import { useQuery } from '@tanstack/react-query'
import { factOf } from '@/components/record/parts'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import { download, toIcs } from '@/lib/utils'
import type { ListingStatus, Saved } from '@/types/domain'

export const useEvents = () => useQuery({ queryKey: ['events'], queryFn: () => api.get<Saved[]>('/events') })
const said: Record<ListingStatus, string> = { new: 'Moved back to new', shortlisted: 'Shortlisted', booked: 'Marked as booked', rejected: 'Rejected' }
export const useListing = () =>
  useAction(async ({ id, ...v }: { id: string; listing: ListingStatus; reason?: string }) => { await api.patch(`/events/${id}`, v); return v.listing }, (l) => said[l])

export const startOf = (r: Saved) => { const f = factOf(r, 'start_date'); return typeof f?.value === 'string' ? f.value : null }
export function saveCalendar(r: Saved) {
  const start = startOf(r)
  if (!start) return
  const end = factOf(r, 'end_date')?.value
  const place = [factOf(r, 'venue')?.value, r.city].filter((x) => typeof x === 'string').join(', ')
  download(`${r.name.replace(/[^\w -]/g, '')}.ics`, 'text/calendar', toIcs({ id: r.id, name: r.name, start, end: typeof end === 'string' ? end : start, place, url: r.website }))
}
