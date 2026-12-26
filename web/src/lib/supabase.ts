import { createClient } from '@supabase/supabase-js'
import { isConnected, realBackend } from './config'

/** Read before the client starts, because it cleans the address. Set when an email link is old or already used. */
export const linkError = new URLSearchParams(window.location.hash.slice(1)).get('error_description')

/** One client for the whole website. It keeps the session and refreshes it. */
export const supabase = isConnected ? createClient(realBackend.supabaseUrl, realBackend.supabaseKey) : null

export function auth() {
  if (!supabase) throw new Error('Supabase is not set up in web/.env')
  return supabase.auth
}
