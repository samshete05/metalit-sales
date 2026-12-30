import { SearchCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCheckAgain } from './api'

/** For results of an older search. The engine reads the hotel's website again and sorts its contacts. */
export function FindContacts({ id }: { id: string }) {
  const check = useCheckAgain()
  return (
    <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-md bg-warning-soft px-3 py-2 text-warning">
      <p className="min-w-0 flex-1 basis-64">This is from an older search. Some contacts may belong to another hotel of the same group.</p>
      <Button variant="primary" disabled={check.isPending} onClick={() => check.mutate(id)}><SearchCheck aria-hidden /> {check.isPending ? 'Reading the website' : 'Find the right contacts'}</Button>
    </div>
  )
}
