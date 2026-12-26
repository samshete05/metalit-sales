import { CalendarPlus } from 'lucide-react'
import { Ask } from '@/components/shared/ask'
import { Button } from '@/components/ui/button'
import type { Saved } from '@/types/domain'
import { saveCalendar, startOf, useListing } from './api'

export function ListingActions({ record: r, small }: { record: Saved; small?: boolean }) {
  const set = useListing()
  const size = small ? 'sm' : 'default'
  const to = (listing: Saved['listing'], reason?: string) => set.mutateAsync({ id: r.id, listing, reason })
  return (
    <>
      {!small && r.kind === 'event' && startOf(r) && <Button onClick={() => saveCalendar(r)}><CalendarPlus aria-hidden /> Calendar file</Button>}
      {r.listing === 'rejected' && <Button size={size} aria-label={`Restore ${r.name}`} disabled={set.isPending} onClick={() => void to('new').catch(() => {})}>Restore</Button>}
      {(r.listing === 'new' || r.listing === 'shortlisted') && (
        <Ask trigger={<Button size={size} variant="danger" aria-label={`Reject ${r.name}`}>Reject</Button>} title={`Reject ${r.name}?`} text="You can restore it later." reason="Reason" confirm="Reject" danger onConfirm={(reason) => to('rejected', reason)} />
      )}
      {r.listing === 'new' && <Button size={size} aria-label={`Shortlist ${r.name}`} variant={small ? 'outline' : 'primary'} disabled={set.isPending} onClick={() => void to('shortlisted').catch(() => {})}>Shortlist</Button>}
      {r.listing === 'shortlisted' && (
        <Ask trigger={<Button size={size} aria-label={`Mark ${r.name} as booked`} variant={small ? 'outline' : 'primary'}>Mark as booked</Button>} title="Mark as booked?" text="Do this after the organiser has confirmed. The website does not make the booking or pay." confirm="Mark as booked" onConfirm={() => to('booked')} />
      )}
    </>
  )
}
