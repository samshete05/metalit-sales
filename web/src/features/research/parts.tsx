import type { Search } from '@/types/domain'

/** Waiting in the queue or running, so it can still change and still be stopped. */
export const isOpen = (s: Search) => s.status === 'queued' || s.status === 'running'
export const waitText = (s: Search) => (s.ahead ? `Waiting. ${s.ahead === 1 ? '1 search' : `${s.ahead} searches`} before this one.` : 'Starting soon.')
export const stepText = (s: Search) => s.status === 'queued' ? waitText(s) :
  `${s.counts.found} found, ${s.counts.checked} checked, ${s.counts.suitable} suitable${s.counts.review ? `, ${s.counts.review} to review` : ''}`
export function ProgressBar({ search: s }: { search: Search }) {
  const part = s.step === 'finished' || s.step === 'ranking' ? 100 : s.counts.found ? Math.round(((s.counts.checked + s.counts.skipped) / s.counts.found) * 100) : 3
  return (
    <div role="progressbar" aria-label={`Progress of ${s.query}`} aria-valuenow={part} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-border">
      <div className="h-full bg-primary transition-[width]" style={{ width: `${part}%` }} />
    </div>
  )
}
export const kindName = { hotel: 'Hotels and resorts', event: 'Events and exhibitions', magazine: 'Magazines' }
