const KEY = 'metalit-sales:reloaded-at'
const MINUTE = 60_000

/** True when the page may reload by itself: not again within a minute, so it can never loop. */
export function mayReload(store: Pick<Storage, 'getItem' | 'setItem'>, now = Date.now()) {
  if (now - Number(store.getItem(KEY) ?? 0) < MINUTE) return false
  store.setItem(KEY, String(now))
  return true
}

/** After a new deployment the old page files are gone. Reload once to get the new ones. */
export const loadPage = <T,>(load: () => Promise<T>) => () =>
  load().catch((e: unknown) => {
    if (!mayReload(sessionStorage)) throw e
    window.location.reload()
    // Keep showing "Loading" until the browser has reloaded.
    return new Promise<T>(() => {})
  })
