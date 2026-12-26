import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'

/** Run a change, show the result, and refresh every page that may show the changed data. */
export function useAction<V, R>(fn: (v: V) => Promise<R>, message?: string | ((r: R) => string)) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r) => {
      if (message) toast.success(typeof message === 'function' ? message(r) : message)
      await qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
  })
}

/** A filter that lives in the page address, so a filtered list can be shared. */
export function useFilter(key: string, fallback = '') {
  const [params, setParams] = useSearchParams()
  const set = (v: string) =>
    setParams(
      (p) => {
        if (v && v !== fallback) p.set(key, v)
        else p.delete(key)
        return p
      },
      { replace: true },
    )
  return [params.get(key) ?? fallback, set] as const
}
