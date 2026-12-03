import { createClient } from '@supabase/supabase-js'
import { readSupabaseConfig } from './supabase-config'

const config = readSupabaseConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
}, import.meta.env.DEV)

export const supabase = config
  ? createClient(config.url, config.publishableKey, { auth: { detectSessionInUrl: false } })
  : null
