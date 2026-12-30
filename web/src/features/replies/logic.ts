const plain = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

/* ---------- What happened ---------- */

export type Change = { status?: string; priority?: string }
export type Result = {
  id: string; label: string
  /** What the website saves. Null means the backend has nothing to save it in, so nothing changes. */
  change: Change | null
  /** Tells the user, before they save, what will happen and what will not. */
  effect: string
}
const NO_NOTE = 'The website cannot save notes yet, so write the details down somewhere else.'
export const RESULTS: Result[] = [
  { id: 'price', label: 'Asked for price', change: { status: 'IN_DISCUSSION', priority: 'HOT' }, effect: 'The property becomes Hot and moves to the top, under "Call today". Follow-ups stop.' },
  { id: 'question', label: 'Asked a question', change: { status: 'IN_DISCUSSION' }, effect: `The property moves to "In discussion". Follow-ups stop. ${NO_NOTE}` },
  { id: 'contact', label: 'Gave another contact', change: { status: 'IN_DISCUSSION' }, effect: 'The property moves to "In discussion". Follow-ups stop. The new contact is not saved here, so write it down.' },
  { id: 'later', label: 'Not now', change: { status: 'IN_DISCUSSION', priority: 'LOW' }, effect: 'The property stays in "In discussion" with a low priority. Follow-ups stop. The website cannot remind you later yet, so put a date in your own calendar.' },
  { id: 'silence', label: 'No reply', change: null, effect: 'Nothing is saved. The property stays where it is, and the follow-up plan goes on.' },
  { id: 'refused', label: 'Not interested', change: { status: 'LOST' }, effect: 'The property is marked as lost and leaves this page. All follow-ups stop, and the website will not write to it again.' },
  { id: 'bounced', label: 'Email bounced', change: null, effect: 'Nothing is saved, because only an admin can mark an email as not valid. Do not use this address again. Ask an admin to mark it, then write to another contact.' },
  { id: 'order', label: 'Placed an order', change: { status: 'WON' }, effect: 'The property is marked as won and leaves this page. Follow-ups stop.' },
]
/** A property that somebody already won or lost must not be opened again by an old page. */
export const isClosed = (status: string) => ['WON', 'LOST'].includes(plain(status))

/* ---------- The follow-up plan ---------- */

export const PLAN = [
  { day: 7, kind: 'email', label: 'Follow-up email' }, { day: 10, kind: 'call', label: 'Call' }, { day: 14, kind: 'last', label: 'Last email' },
] as const
export type Step = (typeof PLAN)[number]
/** `firstEmailAt` and `followUpsDone` are on the list for Shreyash. The backend does not send them yet. */
export type Followed = { status: string; priority?: string | null; score?: number | null; firstEmailAt?: string | null; followUpsDone?: number | null }
export type FollowUp = { state: 'stopped' | 'unknown' | 'finished' } | { state: 'due' | 'later'; step: Step; date: Date }

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export function followUp(l: Followed, now: Date): FollowUp {
  // Any reply, refusal or order moves the lead away from "Contacted", and that ends the plan.
  if (plain(l.status) !== 'CONTACTED') return { state: 'stopped' }
  const first = l.firstEmailAt ? new Date(l.firstEmailAt) : null
  // Without both facts a date would be a guess, and a step could be repeated.
  if (!first || Number.isNaN(first.getTime()) || l.followUpsDone == null) return { state: 'unknown' }
  const step = PLAN[l.followUpsDone]
  if (!step) return { state: 'finished' }
  const date = startOfDay(first)
  date.setDate(date.getDate() + step.day)
  return { state: date <= startOfDay(now) ? 'due' : 'later', step, date }
}

/* ---------- The page ---------- */

export function sections<T extends Followed>(rows: T[], now: Date) {
  const best = (list: T[]) => list.toSorted((a, b) => (b.score ?? -1) - (a.score ?? -1))
  const talking = rows.filter((r) => plain(r.status) === 'IN_DISCUSSION')
  const isHot = (r: T) => plain(r.priority) === 'HOT'
  const isLow = (r: T) => plain(r.priority) === 'LOW'
  const waiting = rows.map((row) => ({ row, plan: followUp(row, now) })).filter((x) => x.plan.state !== 'stopped')
  const time = (p: FollowUp) => ('date' in p ? p.date.getTime() : Infinity)
  return {
    callToday: best(talking.filter(isHot)),
    // The one that waits longest comes first.
    due: waiting.filter((x) => x.plan.state === 'due').sort((a, b) => time(a.plan) - time(b.plan)).map((x) => x.row),
    talking: [...best(talking.filter((r) => !isHot(r) && !isLow(r))), ...best(talking.filter(isLow))],
    waiting: best(waiting.filter((x) => x.plan.state !== 'due').map((x) => x.row)),
  }
}
