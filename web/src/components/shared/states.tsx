import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export const SLOW = 'The server is starting. This can take a minute.'
/** True when something has been busy for more than 5 seconds. */
export function useSlow(busy: boolean) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => setSlow(true), 5000)
    return () => { clearTimeout(t); setSlow(false) }
  }, [busy])
  return slow
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  const slow = useSlow(true)
  return (
    <div role="status" className="flex items-center justify-center gap-2 px-4 py-16 text-muted-foreground">
      <LoaderCircle className="size-5 shrink-0 animate-spin" aria-hidden /> {slow ? SLOW : label}
    </div>
  )
}
export const Empty = ({ title, text, action }: { title: string; text?: string; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
    <Inbox className="size-7 text-muted-foreground" aria-hidden />
    <p className="font-medium">{title}</p>
    {text && <p className="max-w-sm text-muted-foreground">{text}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
)
export const Problem = ({ text, retry }: { text: string; retry?: () => void }) => (
  <div role="alert" className="flex flex-col items-center gap-2 px-4 py-12 text-center">
    <AlertCircle className="size-7 text-danger" aria-hidden />
    <p className="font-medium">{text}</p>
    {retry && <Button onClick={retry}>Try again</Button>}
  </div>
)

/** Shows loading, the error with a retry button, or the data. */
export function Load<T>({ query, children }: {
  query: { data: T | undefined; isError: boolean; error: Error | null; refetch: () => unknown }
  children: (data: T) => ReactNode
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isError) return <Problem text={query.error?.message ?? 'Something went wrong.'} retry={() => void query.refetch()} />
  return <Loading />
}
