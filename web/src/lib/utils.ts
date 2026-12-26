import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { Priced } from '@/types/domain'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

const rupee = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })
export const money = (n: number) => rupee.format(n)
export const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not found'
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5))

const paise = (n: number) => Math.round(n * 100) / 100
export function totals({ items, discountPct, taxPct, delivery }: Priced) {
  const subtotal = paise(items.reduce((s, i) => s + (i.quantity || 0) * (i.unitPrice || 0), 0))
  const discount = paise((subtotal * (discountPct || 0)) / 100)
  const taxable = paise(subtotal - discount + (delivery || 0))
  const tax = paise((taxable * (taxPct || 0)) / 100)
  return { subtotal, discount, taxable, tax, total: paise(taxable + tax) }
}

/** Only web links may be opened. This stops "javascript:" links that came from a website. */
export const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null)

export function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function toCsv(rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    let s = String(v ?? '')
    // Excel would run a cell that starts with one of these as a formula. A plain phone number is safe.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^\+[\d ]+$/.test(s)) s = `'${s}`
    return `"${s.replaceAll('"', '""')}"`
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
}

export function toIcs(o: { id: string; name: string; start: string; end: string; place: string; url: string | null }) {
  const day = (iso: string, plus = 0) => {
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + plus)
    return d.toISOString().slice(0, 10).replaceAll('-', '')
  }
  const text = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, ' ')
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Metalit Sales//EN', 'BEGIN:VEVENT',
    `UID:${o.id}@metalit-sales`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    `DTSTART;VALUE=DATE:${day(o.start)}`, `DTEND;VALUE=DATE:${day(o.end, 1)}`,
    `SUMMARY:${text(o.name)}`, `LOCATION:${text(o.place)}`, ...(o.url ? [`URL:${o.url}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
}
