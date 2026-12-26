import { Badge, type Tone } from '@/components/ui/badge'

/** Every status in the website, with its words and colour in one place. */
const map: Record<string, [string, Tone]> = {
  verified: ['Verified', 'success'], likely: ['Likely', 'warning'], unverified: ['Unverified', 'neutral'],
  confirmed: ['Confirmed', 'success'], doubtful: ['Needs a check', 'warning'], not_found: ['Not found', 'neutral'],
  new: ['New', 'info'], approved: ['Approved', 'info'], contacted: ['Contacted', 'warning'], interested: ['Interested', 'success'],
  won: ['Won', 'success'], lost: ['Lost', 'danger'], shortlisted: ['Shortlisted', 'warning'], booked: ['Booked', 'success'],
  rejected: ['Rejected', 'danger'], suitable: ['Suitable', 'success'], review: ['Check first', 'warning'],
  running: ['Running', 'info'], done: ['Finished', 'success'], stopped: ['Stopped', 'neutral'], failed: ['Failed', 'danger'],
  draft: ['Draft', 'neutral'], waiting: ['Waiting for approval', 'warning'], scheduled: ['Scheduled', 'info'], sent: ['Sent', 'success'],
  active: ['Active', 'success'], paused: ['Paused', 'warning'], finished: ['Finished', 'neutral'], cancelled: ['Cancelled', 'danger'],
  accepted: ['Accepted', 'success'], declined: ['Declined', 'danger'], expired: ['Expired', 'neutral'],
  in_production: ['In production', 'warning'], dispatched: ['Dispatched', 'info'], delivered: ['Delivered', 'success'],
  unpaid: ['Unpaid', 'danger'], partly_paid: ['Partly paid', 'warning'], paid: ['Paid', 'success'],
  low: ['Low', 'neutral'], normal: ['Normal', 'info'], high: ['High', 'danger'], open: ['Open', 'warning'], closed: ['Closed', 'neutral'],
  not_interested: ['Not interested', 'danger'],
  // Names that the real backend uses
  qualified: ['Qualified', 'info'], in_discussion: ['In discussion', 'warning'], medium: ['Medium', 'info'], hot: ['Hot', 'danger'],
  warm: ['Warm', 'warning'], cold: ['Cold', 'neutral'], unscored: ['Not scored', 'neutral'], pending_approval: ['Waiting for approval', 'warning'],
}
const find = (value: string) => map[value] ?? map[value.toLowerCase()]
/** Turns "IN_DISCUSSION" into "In discussion", also for a value that is not in the list. */
export const words = (value: string) => {
  const text = value.toLowerCase().replaceAll('_', ' ')
  return find(value)?.[0] ?? text.charAt(0).toUpperCase() + text.slice(1)
}
export function Status({ value }: { value: string }) {
  return <Badge tone={find(value)?.[1] ?? 'neutral'}>{words(value)}</Badge>
}
export const Score = ({ value }: { value: number }) => (
  <Badge tone={value >= 70 ? 'success' : value >= 50 ? 'warning' : 'neutral'} className="min-w-9 justify-center tabular-nums">{value}</Badge>
)
