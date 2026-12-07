import { FunctionsHttpError } from '@supabase/supabase-js'
import type { AppSupabaseClient } from '../../lib/supabase'

export type Invitation = { id: string; email: string; state: string; expiresAt: string | null }
type AccountAction = 'deactivate' | 'reactivate' | 'grant_strategist' | 'revoke_strategist'
export type AdminAction =
  | { action: AccountAction; userId: string }
  | { action: 'resend' | 'cancel' | 'remove_invitation'; invitationId: string }
  | { action: 'invite'; displayName: string; email: string }

type InvitationResult =
  | { alreadyAccepted: true }
  | { alreadyAccepted: false; session: { access_token: string; refresh_token: string } }

export class LifecycleAccessDenied extends Error {}

export async function lifecycle<T>(
  client: AppSupabaseClient,
  body: AdminAction | { action: 'list_accounts'; after?: string } | { action: 'list_invitations' }
    | { action: 'accept'; invite: string; proof: string },
  accessToken?: string,
) {
  const { data, error } = await client.functions.invoke<T>('identity-lifecycle', {
    body,
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  })
  if (error instanceof FunctionsHttpError && [401, 403].includes(error.context.status)) {
    throw new LifecycleAccessDenied()
  }
  if (error || !data) throw new Error('Identity request failed')
  return data
}

export async function acceptInvitation(client: AppSupabaseClient, invite: string, proof: string) {
  const result = await lifecycle<InvitationResult>(client, { action: 'accept', invite, proof })
  if (result.alreadyAccepted === true) return null
  if (result.alreadyAccepted !== false || typeof result.session?.access_token !== 'string' ||
      typeof result.session.refresh_token !== 'string') throw new Error('Invalid invitation result')
  const { data, error } = await client.auth.setSession(result.session)
  if (error || !data.user || !data.session) throw new Error('Invitation session unavailable')
  return data.session
}
