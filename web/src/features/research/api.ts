import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { z } from 'zod'
import { api, engine } from '@/lib/apiClient'
import { isSimulated } from '@/lib/config'
import { useAction } from '@/lib/hooks'
import { isOpen } from './parts'
import { previewSchema, recordSchema, searchSchema, type Filters, type Kind, type ResearchRecord, type SearchInput } from '@/types/domain'

export type Health = { ok: boolean; google: boolean; brave: boolean; llm: string; searches?: { used: number; limit: number }; usage?: Record<string, { used: number; limit: number }> }

export const useSearches = () =>
  useQuery({
    queryKey: ['searches'], queryFn: async () => z.array(searchSchema).parse(await engine.get('/searches')),
    refetchInterval: (q) => (q.state.data?.some((s) => isOpen(s)) ? 2000 : false),
  })
export const useSearch = (id: string) =>
  useQuery({
    queryKey: ['search', id], queryFn: async () => searchSchema.parse(await engine.get(`/searches/${id}`)),
    refetchInterval: (q) => (q.state.data && isOpen(q.state.data) ? 2000 : false),
  })
export const usePreview = () =>
  useAction(async (v: { query: string; kind: Kind; filters: Filters }) => previewSchema.parse(await engine.post('/searches/preview', v)))
export const useStart = () => useAction(async (v: SearchInput) => searchSchema.parse(await engine.post('/searches', v)), (s) => (s.status === 'queued' ? 'Added to the queue' : 'Search started'))
export const useStop = () => useAction((id: string) => engine.post(`/searches/${id}/stop`), 'Stopping the search')
export const useHealth = () => useQuery({ queryKey: ['engine-health'], queryFn: () => engine.get<Health>('/status'), retry: false })

/** The real engine puts its results into Leads by itself. Only the demo must copy them to its fake API. */
const save = async (records: ResearchRecord[]) => { if (isSimulated) await api.post('/records/import', { records }) }

/** The results of a finished search. */
export function useResults(id: string, finished: boolean) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['results', id], enabled: finished, staleTime: Infinity,
    queryFn: async () => {
      const records = z.array(recordSchema).parse(await engine.get(`/searches/${id}/results`))
      if (records.length) await save(records)
      return records
    },
  })
  const ready = q.isSuccess
  useEffect(() => {
    if (ready) for (const key of ['summary', 'leads', 'events', 'reviews']) void qc.invalidateQueries({ queryKey: [key] })
  }, [ready, qc])
  return q
}

export const useCheckAgain = () =>
  useAction(async (id: string) => {
    const record = recordSchema.parse(await engine.post(`/records/${id}/check-again`))
    await save([record])
    return record
  }, (r) => `Checked again. Score ${r.score}.`)
