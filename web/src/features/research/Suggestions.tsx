import { SourceLink } from '@/components/record/parts'
import { Badge } from '@/components/ui/badge'
import { Panel } from '@/components/ui/card'
import type { ResearchRecord } from '@/types/domain'
import { needsCheck } from './logic'
import { suggest } from './suggest'

/** Which kind of fire pit to suggest to this hotel, and why. */
export function Suggestions({ record: r }: { record: ResearchRecord }) {
  const { items, tips } = suggest(r)
  return (
    <Panel title="What to suggest to this hotel">
      {needsCheck(r) ? <p className="text-muted-foreground">This result is from an older search. Press Find the right contacts first, so the suggestions use checked proof.</p>
        : !items.length ? <p className="text-muted-foreground">No outdoor space was found on the hotel's website. Call and ask if it has a garden, terrace or courtyard before you suggest a product.</p>
          : (
            <>
              <ol className="divide-y">
                {items.map((x, i) => (
                  <li key={x.id} className="py-3 first:pt-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">{i + 1}. {x.title}</h3>
                      {i === 0 && <Badge tone="success">Suggest first</Badge>}
                    </div>
                    <p className="mt-1">{x.why}</p>
                    {x.proof && <blockquote className="mt-1.5 border-l-2 pl-3 break-words text-muted-foreground">{x.proof.text} <SourceLink url={x.proof.url} label="Page" /></blockquote>}
                    <p className="mt-1.5 text-[13px] text-muted-foreground">{x.check}</p>
                  </li>
                ))}
              </ol>
              {tips.length > 0 && (
                <div className="border-t pt-3">
                  <h3 className="font-medium">How to talk about it</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5">{tips.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
              )}
              <p className="mt-3 text-[13px] text-muted-foreground">These are kinds of fire pit, not models.</p>
            </>
          )}
    </Panel>
  )
}
