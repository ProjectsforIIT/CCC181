import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'
import type { AppSupabaseClient } from '../../lib/supabase'

export type Identity = {
  displayName: string
  roles: string[]
  aal2: boolean
}

type Result = { status: 'loading' | 'denied' | 'unavailable' } | { status: 'active'; identity: Identity }

export function useLiveIdentity(client: AppSupabaseClient, session: Session, pathname: string) {
  const { access_token: token, user: { id } } = session
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const [snapshot, setSnapshot] = useState<{ token: string; pathname: string; revision: number; result: Result }>()

  useEffect(() => {
    let controller: AbortController | undefined

    async function check() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      function publish(result: Result) {
        if (!signal.aborted) setSnapshot({ token, pathname, revision, result })
      }
      try {
        const profile = await client.from('profiles').select('id, display_name, active')
          .eq('id', id).abortSignal(signal).maybeSingle()
        if (signal.aborted) return
        if (profile.error) throw profile.error
        if (profile.data?.id !== id || profile.data.active !== true) {
          publish({ status: 'denied' })
          return
        }
        const roles = await client.rpc('identity_self_roles').abortSignal(signal)
        if (signal.aborted) return
        if (roles.error || !Array.isArray(roles.data)) throw new Error('Roles unavailable')
        let aal2 = false
        if (roles.data.includes('admin')) {
          const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel(token)
          if (assurance.error) throw assurance.error
          aal2 = assurance.data.currentLevel === 'aal2'
        }
        publish({ status: 'active', identity: { displayName: profile.data.display_name, roles: roles.data, aal2 } })
      } catch {
        publish({ status: 'unavailable' })
      }
    }

    void check()
    // Background checks keep an open page current without discarding forms on every tick.
    const timer = window.setInterval(() => void check(), 30_000)
    function onFocus() { if (document.visibilityState === 'visible') void check() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [client, id, pathname, revision, token])

  const result: Result = snapshot?.token === token && snapshot.pathname === pathname && snapshot.revision === revision
    ? snapshot.result : { status: 'loading' }
  return { result, refresh }
}
