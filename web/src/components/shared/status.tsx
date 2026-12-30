import { Badge, type Tone } from '@/components/ui/badge'

/** Every status in the website, with its words and colour in one place. */
const map: Record<string, [string, Tone]> = {
  verified: ['Verified', 'success'], likely: ['Likely', 'warning'], unverified: ['Unverified', 'neutral'],
  // What the engine's code could check. A person confirming it is something else.
  on_website: ['Found on official website', 'info'], email_not_checked: ['On website, email not tested', 'warning'], needs_check: ['Needs a check', 'warning'],
  by_person: ['Confirmed by a person', 'success'], not_by_person: ['Not confirmed by a person', 'neutral'], metalit_list: ["From Metalit's list", 'info'],
  of_hotel: ["This hotel's contact", 'success'], of_group: ['Group or sister hotel', 'warning'], hotel_not_checked: ['May belong to another hotel', 'warning'],
  confirmed: ['Confirmed', 'success'], doubtful: ['Needs a check', 'warning'], not_found: ['Not found', 'neutral'],
  new: ['New', 'info'], approved: ['Approved', 'info'], contacted: ['Contacted', 'warning'], interested: ['Interested', 'success'],
  won: ['Won', 'success'], lost: ['Lost', 'danger'], shortlisted: ['Shortlisted', 'warning'], booked: ['Booked', 'success'],
  rejected: ['Rejected', 'danger'], suitable: ['Suitable', 'success'], review: ['Check first', 'warning'],
  queued: ['Waiting', 'warning'], running: ['Running', 'info'], done: ['Finished', 'success'], stopped: ['Stopped', 'neutral'], failed: ['Failed', 'danger'],
  draft: ['Draft', 'neutral'], waiting: ['Waiting for approval', 'warning'], scheduled: ['Scheduled', 'info'], sent: ['Sent', 'success'],
  active: ['Active', 'success'], paused: ['Paused', 'warning'], finished: ['Finished', 'neutral'], cancelled: ['Cancelled', 'danger'],
  accepted: ['Accepted', 'success'], declined: ['Declined', 'danger'], expired: ['Expired', 'neutral'],
  in_production: ['In production', 'warning'], dispatched: ['Dispatched', 'info'], delivered: ['Delivered', 'success'],
  unpaid: ['Unpaid', 'danger'], partly_paid: ['Partly paid', 'warning'], paid: ['Paid', 'success'],
  low: ['Low', 'neutral'], normal: ['Normal', 'info'], high: ['High', 'danger'], open: ['Open', 'warning'], closed: ['Closed', 'neutral'],
  not_interested: ['Not interested', 'danger'],
  // Calls and messages
  sending: ['Sending', 'info'], ringing: ['Ringing your phone', 'info'], connecting: ['Ringing the hotel', 'info'], talked: ['Talked', 'success'],
  no_answer: ['No answer', 'warning'], team_no_answer: ['You did not pick up', 'warning'],
  // Names that the real backend uses
  invalid: ['Not valid', 'danger'],   qualified: ['Qualified', 'info'], in_discussion: ['In discussion', 'warning'], medium: ['Medium', 'info'], hot: ['Hot', 'danger'],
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
