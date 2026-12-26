import { money, totals } from '@/lib/utils'
import type { Priced } from '@/types/domain'

export function Totals({ value }: { value: Priced }) {
  const t = totals(value)
  const rows: [string, string][] = [
    ['Subtotal', money(t.subtotal)], ...(value.discountPct ? [[`Discount ${value.discountPct}%`, `- ${money(t.discount)}`] as [string, string]] : []),
    ['Delivery', money(value.delivery || 0)], [`Tax ${value.taxPct || 0}%`, money(t.tax)],
  ]
  return (
    <dl className="ml-auto max-w-xs space-y-1.5 tabular-nums" aria-live="polite">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
      <div className="flex justify-between gap-6 border-t pt-2 text-base font-semibold"><dt>Total</dt><dd>{money(t.total)}</dd></div>
    </dl>
  )
}
export const PriceTable = ({ value }: { value: Priced }) => (
  <div className="space-y-4">
    <div className="overflow-x-auto">
      <table className="w-full text-left tabular-nums">
        <thead className="border-b text-[13px] text-muted-foreground"><tr><th scope="col" className="py-2 pr-3 font-medium">Product</th><th scope="col" className="px-3 text-right font-medium">Quantity</th><th scope="col" className="px-3 text-right font-medium">Unit price</th><th scope="col" className="pl-3 text-right font-medium">Amount</th></tr></thead>
        <tbody>{value.items.map((i, n) => <tr key={n} className="border-b"><td className="py-2.5 pr-3">{i.product}</td><td className="px-3 text-right">{i.quantity}</td><td className="px-3 text-right">{money(i.unitPrice)}</td><td className="pl-3 text-right">{money(i.quantity * i.unitPrice)}</td></tr>)}</tbody>
      </table>
    </div>
    <Totals value={value} />
  </div>
)
