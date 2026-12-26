import type { UseQueryResult } from '@tanstack/react-query'
import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
    <LoaderCircle className="size-5 animate-spin" aria-hidden /> {label}
  </div>
)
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
export function Load<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isError) return <Problem text={query.error.message} retry={() => void query.refetch()} />
  return <Loading />
}
