import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/database.lifecycle'
import { readSupabaseConfig } from './supabase-config'

const config = readSupabaseConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
}, import.meta.env.DEV)

export function createAppSupabase() {
  return config
    ? createClient<Database>(config.url, config.publishableKey, { auth: { detectSessionInUrl: false, flowType: 'pkce' } })
    : null
}

export type AppSupabaseClient = NonNullable<ReturnType<typeof createAppSupabase>>
