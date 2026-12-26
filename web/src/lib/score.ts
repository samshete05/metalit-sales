import type { ResearchRecord, Weights } from '@/types/domain'

/** The same rules as engine/app/score.py. Shreyash's backend will own the final scoring. */
export const defaultWeights: Weights = {
  hotel: { 'Outdoor space': 30, 'Cold location': 20, 'Luxury property': 20, 'Verified contact': 20, 'Buying signal': 10 },
  event: { 'Audience fit': 35, 'Buyers expected': 25, 'Cost within budget': 20, 'Target city': 10, 'Date, venue and contact confirmed': 10 },
  magazine: { 'Reader fit': 50, 'Verified contact': 30, 'Issue date or cost confirmed': 20 },
}
const EVENT_BUDGET = 200_000

export function rupees(text: unknown): number | null {
  const m = /([\d,]+(?:\.\d+)?)\s?(lakhs?|crores?)?/i.exec(String(text ?? ''))
  if (!m || !m[1].replaceAll(',', '')) return null
  const unit = (m[2] ?? '').toLowerCase()
  return Number(m[1].replaceAll(',', '')) * (unit.startsWith('lakh') ? 1e5 : unit.startsWith('crore') ? 1e7 : 1)
}

export function score<T extends ResearchRecord>(r: T, weights: Weights = defaultWeights): T {
  const ok = (key: string) => {
    const f = r.facts.find((x) => x.key === key)
    return f?.status === 'confirmed' ? f.value : null
  }
  const contact = r.contacts.some((c) => c.status === 'verified' && c.email)
  const cost = rupees(ok('cost'))
  const whole = !/\bsq|per|\/\s?s/i.test(String(ok('cost') ?? ''))
  const passed: Record<string, boolean> = {
    'Outdoor space': ok('outdoor_space') === true,
    'Cold location': ok('cold_location') === true,
    'Luxury property': ok('luxury') === true,
    'Verified contact': contact,
    'Buying signal': ok('buying_signal') === true,
    'Audience fit': ok('audience_fit') === true,
    'Buyers expected': ok('buyers') === true,
    'Cost within budget': cost !== null && whole && cost <= EVENT_BUDGET,
    'Target city': ok('target_city') === true,
    'Date, venue and contact confirmed': !!(ok('start_date') && ok('venue') && contact),
    'Reader fit': ok('reader_fit') === true,
    'Issue date or cost confirmed': !!(ok('issue_date') || ok('cost')),
  }
  const scoreReasons = Object.entries(weights[r.kind]).map(([label, max]) => ({ label, max, points: passed[label] ? max : 0 }))
  return { ...r, scoreReasons, score: scoreReasons.reduce((s, x) => s + x.points, 0) }
}
