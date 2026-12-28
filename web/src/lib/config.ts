const env = import.meta.env

/** "live" sends Research to the Python engine. Anything else is demo. */
export const isLive = env.VITE_DATA_MODE === 'live'
export const engineUrl = isLive ? env.VITE_ENGINE_URL || 'http://localhost:8000' : '/engine'

/** Shreyash's real backend. Login, Home and Leads use it. See lib/backend.ts. */
export const realBackend = {
  url: (env.VITE_API_URL || '').replace(/\/+$/, ''),
  supabaseUrl: env.VITE_SUPABASE_URL || '',
  supabaseKey: env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
}
export const isConnected = !!(realBackend.url && realBackend.supabaseUrl && realBackend.supabaseKey)

/** The fake API in the browser. It still answers for the pages that are not connected yet. */
export const backendUrl = '/api'
export const isSimulated = true

/** Demo and engine records have ids such as "hotel-7". Every other id belongs to the backend. */
export const isRealId = (id: string) => !/^(hotel|event|magazine)-/.test(id)

/** Where the data on a page comes from, for the label in the top bar. */
export function sourceOf(path: string): 'backend' | 'engine' | 'demo' {
  const lead = /^\/leads\/([^/]+)/.exec(path)?.[1]
  if (isConnected && (path === '/' || path === '/leads' || (lead && isRealId(lead)))) return 'backend'
  if (isLive && path.startsWith('/research')) return 'engine'
  return 'demo'
}
