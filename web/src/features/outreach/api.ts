import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/apiClient'
import { useAction } from '@/lib/hooks'
import type { Call, CallOutcome, Draft, Sequence } from '@/types/domain'

const often = { refetchInterval: 5000 }
export const useDrafts = () => useQuery({ queryKey: ['drafts'], queryFn: () => api.get<Draft[]>('/drafts'), ...often })
export const useDraft = (recordId: string) => useQuery({ queryKey: ['draft', recordId], queryFn: () => api.get<Draft>(`/records/${recordId}/draft`), ...often })
export const useSequences = () => useQuery({ queryKey: ['sequences'], queryFn: () => api.get<Sequence[]>('/sequences'), ...often })
export const useCalls = () => useQuery({ queryKey: ['calls'], queryFn: () => api.get<Call[]>('/calls'), ...often })

export type Edit = Pick<Draft, 'contactId' | 'subject' | 'body' | 'followUps'>
export const saveDraft = (recordId: string, v: Edit) => api.put<Draft>(`/records/${recordId}/draft`, v)
export const useSaveDraft = (recordId: string) => useAction((v: Edit) => saveDraft(recordId, v), 'Draft saved')
/** The text on the screen is saved first, so what is sent is always what the user sees. */
export const useSend = (recordId: string) =>
  useAction(async ({ edit, sendAt }: { edit: Edit | null; sendAt: string | null }) => {
    if (edit) await saveDraft(recordId, edit)
    await api.post(`/records/${recordId}/draft/send`, { sendAt })
  }, 'Email scheduled')
export const useSubmit = (recordId: string) =>
  useAction(async (edit: Edit | null) => {
    if (edit) await saveDraft(recordId, edit)
    await api.post(`/records/${recordId}/draft/submit`)
  }, 'Sent for approval')
export const useSequenceStatus = () =>
  useAction(({ id, status }: { id: string; status: 'active' | 'paused' }) => api.patch(`/sequences/${id}`, { status }), 'Follow-ups updated')
export const useStartCall = () => useAction((id: string) => api.post(`/calls/${id}/start`), 'Your phone is ringing. Pick it up.')
export const useOutcome = () =>
  useAction(({ id, ...v }: { id: string; outcome: CallOutcome; note: string; nextCallAt: string | null }) => api.post(`/calls/${id}/outcome`, v), 'Call saved')
