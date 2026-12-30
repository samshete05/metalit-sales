import type { ZodType } from 'zod'

/** Checks each row by itself, so one bad row never hides the good ones. */
export function goodRows<T>(rows: unknown[], schema: ZodType<T>): { good: T[]; bad: number } {
  const good = rows.map((r) => schema.safeParse(r)).flatMap((r) => (r.success ? [r.data] : []))
  return { good, bad: rows.length - good.length }
}

export type Row = { status: string; priority?: string | null; organization?: { name?: string | null; city?: string | null; type?: string | null } | null }
export type RowFilter = { text: string; city: string; priority: string; status: string }

const plain = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
export const NOT_SET = 'none'

export function filterRows<T extends Row>(rows: T[], f: RowFilter): T[] {
  const words = plain(f.text).split(/\s+/).filter(Boolean)
  return rows.filter((r) => {
    const o = r.organization
    const all = [o?.name, o?.city, o?.type?.replaceAll('_', ' ')].map(plain).join(' ')
    return words.every((w) => all.includes(w))
      && (!f.city || plain(o?.city) === plain(f.city))
      && (!f.priority || (f.priority === NOT_SET ? !r.priority : plain(r.priority) === plain(f.priority)))
      && (!f.status || plain(r.status) === plain(f.status))
  })
}

/** Every city once, also when the backend writes it in two ways, such as "Manali" and "manali ". */
export function citiesOf(rows: Row[]): string[] {
  const seen = new Map<string, string>()
  for (const r of rows) if (plain(r.organization?.city) && !seen.has(plain(r.organization?.city))) seen.set(plain(r.organization?.city), r.organization!.city!.trim())
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

type Fit = { type?: string | null; isLuxury?: boolean | null; hasOutdoorSpace?: boolean | null; starCategory?: number | null; roomCount?: number | null; propertyCount?: number | null }
/** Only what the backend really says about the property. Nothing is guessed. */
export function fitReasons(o: Fit | null | undefined): string[] {
  if (!o) return []
  return [
    o.hasOutdoorSpace === true && 'It has outdoor space, where a fire pit can stand.',
    o.isLuxury === true && 'It is a luxury property.',
    o.starCategory != null && o.starCategory >= 4 && `It has ${o.starCategory} stars.`,
    ['hotel', 'resort', 'villa'].includes(plain(o.type)) && `It is a ${plain(o.type)}, the kind of buyer Metalit looks for.`,
    o.propertyCount != null && o.propertyCount > 1 && `The group has ${o.propertyCount} properties.`,
  ].filter((x) => x !== false)
}
