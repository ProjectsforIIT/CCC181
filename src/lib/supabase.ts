import { createClient, type Session } from '@supabase/supabase-js'
import type { Database } from '../types/database.lifecycle'
import type { Database as WorkDatabase } from '../types/database.sprint4'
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

// Bind scoped requests to the session that rendered the workspace.
export function createWorkSupabase(token: string) {
  if (!config) throw new Error('Supabase is unavailable')
  return createClient<WorkDatabase>(config.url, config.publishableKey, { accessToken: async () => token })
}

export type WorkSupabaseClient = ReturnType<typeof createWorkSupabase>

// Use the callback's bearer directly. The shared Auth client can switch accounts or refresh between SDK calls.
export async function updateCallbackPassword(
  session: Pick<Session, 'access_token' | 'expires_at'>,
  password: string,
) {
  if (!config) throw new Error('Supabase is unavailable')
  if (session.expires_at !== undefined && session.expires_at <= Date.now() / 1000) return false
  const response = await fetch(new URL('/auth/v1/user', config.url), {
    method: 'PUT',
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'X-Supabase-Api-Version': '2024-01-01',
    },
    body: JSON.stringify({ password }),
    credentials: 'omit',
    redirect: 'error',
  })
  if (response.status === 401 || response.status === 403) return false
  if (!response.ok) throw new Error('Password update failed')
  return true
}

// Only the attachment gateway receives bytes. It verifies the session and object scope.
export function attachmentRequest(token: string, parameter: 'email_id' | 'id', id: string) {
  if (!config) throw new Error('Supabase is unavailable')
  const url = new URL('/functions/v1/email-attachments', config.url)
  url.searchParams.set(parameter, id)
  return { url, headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}` } }
}
