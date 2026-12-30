const env = import.meta.env

/** The demo: every page with invented data, for training only. Off (normal): real data only. */
export const isSimulated = env.VITE_SHOW_ALL_PAGES === 'true'

/** True when Research uses the real Python engine. The normal website never shows invented results. */
export const isLive = !isSimulated || env.VITE_DATA_MODE === 'live'
/** Empty when a published website has no engine address. The pages then say so. */
export const engineUrl: string = isLive ? env.VITE_ENGINE_URL || (env.DEV ? 'http://localhost:8000' : '') : '/engine'
/** Leads, emails, calls, inbox, customers and orders. The engine keeps them. The demo has its own fake API in the browser. */
export const backendUrl = isSimulated ? '/api' : engineUrl && `${engineUrl}/office`

/** Shreyash's real backend. Login and Properties use it. See lib/backend.ts. */
export const realBackend = {
  url: (env.VITE_API_URL || '').replace(/\/+$/, ''),
  supabaseUrl: env.VITE_SUPABASE_URL || '',
  supabaseKey: env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
}
export const isConnected = !!(realBackend.url && realBackend.supabaseUrl && realBackend.supabaseKey)

/** The one setting for saving in Shreyash's backend. Off: the website only reads there. See write() in lib/backend.ts. */
export const canWrite = env.VITE_ALLOW_WRITES === 'true'

/** Demo and engine records have ids such as "hotel-7". Every other id belongs to Shreyash's backend. */
export const isRealId = (id: string) => !/^(hotel|event|magazine)-/.test(id)

/** Where the data on a page comes from, for the label in the top bar. */
export function sourceOf(path: string): 'real' | 'research' | 'demo' {
  if (path.startsWith('/research')) return isLive ? 'research' : 'demo'
  return /^\/(properties|messages|replies)(\/|$)/.test(path) || !isSimulated ? 'real' : 'demo'
}
