import { describe, expect, it } from 'vitest'
import { readSupabaseConfig } from './supabase-config'

const config = {
  VITE_SUPABASE_URL: 'https://synthetic.supabase.co/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic-test-only',
}

describe('Supabase browser configuration', () => {
  it('uses a hosted Supabase origin and explicit browser-safe key', () => {
    expect(readSupabaseConfig(config, false)).toEqual({
      url: 'https://synthetic.supabase.co',
      publishableKey: config.VITE_SUPABASE_PUBLISHABLE_KEY,
    })
  })

  it.each([
    {},
    { ...config, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' },
    { ...config, VITE_SUPABASE_PUBLISHABLE_KEY: 'legacy-jwt' },
    { ...config, VITE_SUPABASE_URL: 'https://synthetic.supabase.co.example.org' },
    { ...config, VITE_SUPABASE_URL: 'https://synthetic.supabase.co/auth/v1' },
    { ...config, VITE_SUPABASE_URL: 'https://user@synthetic.supabase.co' },
  ])('rejects invalid, unsafe, or missing configuration', (value) => {
    expect(readSupabaseConfig(value, false)).toBeNull()
  })

  it('accepts a loopback service in development only', () => {
    const local = { ...config, VITE_SUPABASE_URL: 'http://127.0.0.1:54321' }
    expect(readSupabaseConfig(local, false)).toBeNull()
    expect(readSupabaseConfig(local, true)?.url).toBe(local.VITE_SUPABASE_URL)
  })
})
