import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { movesToContacted } from '@/features/messages/logic'
import { isClosed, type Change } from '@/features/replies/logic'
import { ApiError } from '@/lib/apiClient'
import { read, write } from '@/lib/backend'
import { goodRows } from './logic'

/*
 * The real backend's data, as FRONTEND.md describes it. Fields that the guide does not promise
 * are optional here, so a missing one shows "Not found" and does not break the page.
 */
const text = z.string().nullish()
const number = z.number().nullish()

const organization = z.object({
  id: z.string(), name: z.string(), type: text, city: text, state: text, website: text, starCategory: number, isLuxury: z.boolean().nullish(),
  roomCount: number, propertyCount: number, hasOutdoorSpace: z.boolean().nullish(),
})
const lead = z.object({
  id: z.string(), organizationId: text, organization: organization.partial().nullish(), status: z.string(), priority: text, score: number,
  scoreBand: text, completeness: number, lastScoredAt: text, createdAt: text, updatedAt: text,
  // Not in the backend yet. See the list for Shreyash in FRONTEND.md.
  firstEmailAt: text, followUpsDone: z.number().int().min(0).nullish().catch(null),
})
const contact = z.object({ id: z.string(), organizationId: text, name: text, designation: text, email: text, phone: text, verificationStatus: text, consentStatus: text, source: text, sourceUrl: text })
const pastScore = z.object({ id: text, score: number, scoreBand: text, createdAt: text, scoredAt: text })
const one = <T extends z.ZodType>(s: T) => z.object({ data: s })
const many = <T extends z.ZodType>(s: T) => z.object({ data: z.array(s) })

export type Organization = z.infer<typeof organization>
export type BackendLead = z.infer<typeof lead>
export type BackendContact = z.infer<typeof contact>
export const PAGE = 100
/** A list whose rows are checked one by one. */
const rough = z.object({ data: z.array(z.unknown()) })

const getOrganization = async (id: string) => (await read(`/organizations/${encodeURIComponent(id)}`, one(organization))).data

const MINUTE = 60_000
/** One page of a list. Kept for a minute, because several pages of the website read the same list. */
const listPage = (qc: QueryClient, path: '/organizations' | '/contacts', page: number) =>
  qc.fetchQuery({ queryKey: ['backend', 'list', path, page], staleTime: MINUTE, queryFn: async () => (await read(`${path}?limit=${PAGE}&offset=${page * PAGE}`, rough)).data })

const MAX_PAGES = 20
async function findOrganizations(qc: QueryClient, ids: string[]) {
  const known = new Map<string, Organization>()
  const missing = () => ids.filter((id) => !known.has(id))
  for (let i = 0; i < MAX_PAGES && missing().length; i++) {
    const rows = await listPage(qc, '/organizations', i)
    for (const o of goodRows(rows, organization).good) known.set(o.id, o)
    if (rows.length < PAGE) break
  }
  // Perhaps archived or added a moment ago. Ask for a few of them one by one.
  const rest = await Promise.allSettled(missing().slice(0, 20).map(getOrganization))
  for (const r of rest) if (r.status === 'fulfilled') known.set(r.value.id, r.value)
  return known
}

/** The leads, 100 at a time. If the backend sends only the organization's id, its name is looked up. */
export const useProperties = () =>
  useInfiniteQuery({
    queryKey: ['backend', 'leads'], staleTime: MINUTE, initialPageParam: 0,
    queryFn: async ({ pageParam, client }) => {
      const { data } = await read(`/leads?limit=${PAGE}&offset=${pageParam * PAGE}`, rough)
      const { good, bad } = goodRows(data, lead)
      const missing = [...new Set(good.filter((r) => !r.organization?.name && r.organizationId).map((r) => r.organizationId!))]
      const known = missing.length ? await findOrganizations(client, missing) : new Map<string, Organization>()
      return { rows: good.map((r) => ({ ...r, organization: r.organization?.name ? r.organization : (known.get(r.organizationId ?? '') ?? null) })), bad, full: data.length === PAGE }
    },
    // The backend sends no total. A short page is the last one.
    getNextPageParam: (last, pages) => (last.full ? pages.length : undefined),
    select: ({ pages }) => ({
      // A lead that moved between two pages must not appear twice.
      rows: [...new Map(pages.flatMap((p) => p.rows).map((r) => [r.id, r])).values()], bad: pages.reduce((n, p) => n + p.bad, 0), pages: pages.length,
    }),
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
/** After the user said "I sent it". Reads the status again first, so a newer status is never overwritten. */
export function useMarkContacted(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const path = `/leads/${encodeURIComponent(id)}`
      const { status } = (await read(path, one(lead))).data
      if (!movesToContacted(status)) return status
      await write(path, { status: 'CONTACTED' })
      return 'CONTACTED'
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['backend', 'lead', id] })
      void qc.invalidateQueries({ queryKey: ['backend', 'leads'] })
    },
  })
}
/** Saves what the property answered. Reads the status first, so a won or lost property is never opened again by an old page. */
export function useSaveResult(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (change: Change) => {
      const path = `/leads/${encodeURIComponent(id)}`
      const { status } = (await read(path, one(lead))).data
      if (isClosed(status)) throw new ApiError(`Somebody already marked this property as ${status.toLowerCase()}. Nothing was changed.`, 409)
      await write(path, change)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['backend', 'lead', id] })
      void qc.invalidateQueries({ queryKey: ['backend', 'leads'] })
    },
  })
}
export const useScores = (id: string) =>
  useQuery({ queryKey: ['backend', 'scores', id], queryFn: async () => (await read(`/leads/${encodeURIComponent(id)}/scores`, many(pastScore))).data })

/** The guide has no filter for contacts, so this looks through the list. Ask Shreyash for `?organizationId=`. */
export const useContacts = (organizationId: string | undefined) =>
  useQuery({
    queryKey: ['backend', 'contacts', organizationId], enabled: !!organizationId,
    queryFn: async ({ client }) => {
      const found: BackendContact[] = []
      let bad = 0
      for (let i = 0; i < MAX_PAGES; i++) {
        const rows = await listPage(client, '/contacts', i)
        // Only this property's rows count, so a bad contact of another hotel shows no warning here.
        const mine = goodRows(rows.filter((r) => (r as { organizationId?: unknown } | null)?.organizationId === organizationId), contact)
        found.push(...mine.good)
        bad += mine.bad
        if (rows.length < PAGE) return { found, bad, all: true }
      }
      return { found, bad, all: false }
    },
  })
