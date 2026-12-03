export function readSupabaseConfig(env: Record<string, string | undefined>, allowLoopback: boolean) {
  const origin = URL.parse(env.VITE_SUPABASE_URL?.trim() ?? '')
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  if (
    !origin ||
    origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/' ||
    !/^sb_publishable_[a-z\d_-]+$/i.test(publishableKey)
  ) {
    return null
  }

  const hosted = origin.protocol === 'https:' && !origin.port &&
    /^[a-z\d]+\.supabase\.co$/.test(origin.hostname)
  const local = allowLoopback && origin.protocol === 'http:' && origin.hostname === '127.0.0.1'
  return hosted || local ? { url: origin.origin, publishableKey } : null
}
