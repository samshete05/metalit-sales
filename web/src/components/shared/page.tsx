import { useEffect, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { isLive, isSimulated } from '@/lib/config'

export function PageHead({ title, text, simulated, actions, children }: {
  title: string
  text?: string
  /** True for features that wait for Shreyash's backend. */
  simulated?: boolean
  actions?: ReactNode
  children?: ReactNode
}) {
  useEffect(() => {
    document.title = `${title} | Metalit Sales`
  }, [title])
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="break-words">{title}</h1>
          {children}
          {simulated && isLive && isSimulated && <Badge tone="info">Simulated</Badge>}
        </div>
        {text && <p className="mt-1 max-w-2xl text-muted-foreground">{text}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export const Details = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="space-y-3">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt className="text-[13px] text-muted-foreground">{k}</dt>
        <dd className="break-words">{v || 'Not found'}</dd>
      </div>
    ))}
  </dl>
)
