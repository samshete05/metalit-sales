import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { read } from '@/lib/backend'

/*
 * The real backend's data, as FRONTEND.md describes it. Fields that the guide does not promise
 * are optional here, so a missing one shows "Not found" and does not break the page.
 */
const text = z.string().nullish()
const number = z.number().nullish()
const counts = z.record(z.string(), z.number())

const organization = z.object({
  id: z.string(), name: z.string(), type: text, city: text, state: text, website: text, starCategory: number, isLuxury: z.boolean().nullish(),
  roomCount: number, propertyCount: number, hasOutdoorSpace: z.boolean().nullish(),
})
const lead = z.object({
  id: z.string(), organizationId: text, organization: organization.partial().nullish(), status: z.string(), priority: text, score: number,
  scoreBand: text, completeness: number, lastScoredAt: text, createdAt: text, updatedAt: text,
})
const pending = z.object({ id: z.string(), leadId: text, contactId: text, subject: text, revision: number, submittedAt: text })

const summary = z.object({
  data: z.object({
    organizations: z.number(), contacts: z.number(), leads: z.number(), pendingApprovals: z.number(), leadsByStatus: counts, leadsByBand: counts, organizationsByType: counts,
  }),
  meta: z.object({ sendingEnabled: z.boolean().nullish() }).nullish(),
})
const many = <T extends z.ZodType>(s: T) => z.object({ data: z.array(s) })


export const useSummary = () => useQuery({ queryKey: ['backend', 'summary'], queryFn: () => read('/dashboard/summary', summary) })
export const useRanked = () => useQuery({ queryKey: ['backend', 'ranked'], queryFn: async () => (await read('/dashboard/ranked-leads?limit=10&offset=0', many(lead))).data })
/** Only an admin may ask for this list, so a member's browser never sends the request. */
export const usePending = (isAdmin: boolean) =>
  useQuery({ queryKey: ['backend', 'pending'], enabled: isAdmin, queryFn: async () => (await read('/dashboard/pending-approvals?limit=10&offset=0', many(pending))).data })
