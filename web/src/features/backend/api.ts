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
const contact = z.object({ id: z.string(), organizationId: text, name: text, designation: text, email: text, phone: text, verificationStatus: text, consentStatus: text })
const pastScore = z.object({ id: text, score: number, scoreBand: text, createdAt: text, scoredAt: text })
const pending = z.object({ id: z.string(), leadId: text, contactId: text, subject: text, revision: number, submittedAt: text })

const summary = z.object({
  data: z.object({
    organizations: z.number(), contacts: z.number(), leads: z.number(), pendingApprovals: z.number(), leadsByStatus: counts, leadsByBand: counts, organizationsByType: counts,
  }),
  meta: z.object({ sendingEnabled: z.boolean().nullish() }).nullish(),
})
const one = <T extends z.ZodType>(s: T) => z.object({ data: s })
const many = <T extends z.ZodType>(s: T) => z.object({ data: z.array(s) })

export type Organization = z.infer<typeof organization>
export type BackendLead = z.infer<typeof lead>
export type BackendContact = z.infer<typeof contact>
export const PAGE = 25

export const useSummary = () => useQuery({ queryKey: ['backend', 'summary'], queryFn: () => read('/dashboard/summary', summary) })
export const useRanked = () => useQuery({ queryKey: ['backend', 'ranked'], queryFn: async () => (await read('/dashboard/ranked-leads?limit=10&offset=0', many(lead))).data })
/** Only an admin may ask for this list, so a member's browser never sends the request. */
export const usePending = (isAdmin: boolean) =>
  useQuery({ queryKey: ['backend', 'pending'], enabled: isAdmin, queryFn: async () => (await read('/dashboard/pending-approvals?limit=10&offset=0', many(pending))).data })

const getOrganization = async (id: string) => (await read(`/organizations/${encodeURIComponent(id)}`, one(organization))).data

/** One page of leads. If the backend sends only the organization's id, its name is looked up. */
export const useLeadList = (page: number) =>
  useQuery({
    queryKey: ['backend', 'leads', page], placeholderData: (old) => old,
    queryFn: async () => {
      const { data: rows } = await read(`/leads?limit=${PAGE}&offset=${page * PAGE}`, many(lead))
      const missing = [...new Set(rows.filter((r) => !r.organization?.name && r.organizationId).map((r) => r.organizationId!))]
      const known = new Map<string, Organization>()
      if (missing.length) {
        for (const o of (await read('/organizations?limit=100&offset=0', many(organization))).data) known.set(o.id, o)
        const rest = await Promise.allSettled(missing.filter((id) => !known.has(id)).map(getOrganization))
        for (const r of rest) if (r.status === 'fulfilled') known.set(r.value.id, r.value)
      }
      return rows.map((r) => ({ ...r, organization: r.organization?.name ? r.organization : (known.get(r.organizationId ?? '') ?? null) }))
    },
  })

export const useLead = (id: string) =>
  useQuery({
    queryKey: ['backend', 'lead', id],
    queryFn: async () => {
      const l = (await read(`/leads/${encodeURIComponent(id)}`, one(lead))).data
      const orgId = l.organizationId ?? l.organization?.id
      return { lead: l, organization: orgId ? await getOrganization(orgId) : null }
    },
  })
export const useScores = (id: string) =>
  useQuery({ queryKey: ['backend', 'scores', id], queryFn: async () => (await read(`/leads/${encodeURIComponent(id)}/scores`, many(pastScore))).data })

const MAX_PAGES = 5
/** The guide has no filter for contacts, so this looks through the list. Ask Shreyash for `?organizationId=`. */
export const useContacts = (organizationId: string | undefined) =>
  useQuery({
    queryKey: ['backend', 'contacts', organizationId], enabled: !!organizationId,
    queryFn: async () => {
      const found: BackendContact[] = []
      for (let i = 0; i < MAX_PAGES; i++) {
        const { data } = await read(`/contacts?limit=100&offset=${i * 100}`, many(contact))
        found.push(...data.filter((c) => c.organizationId === organizationId))
        if (data.length < 100) return { found, all: true }
      }
      return { found, all: false }
    },
  })
