type Actor = { userId: string; sessionId: string }
type Session = { access_token: string; refresh_token: string }
type Invitation = { id: string; generation: string; email: string; userId: string | null }
type InvitationStatus = { userId: string; accepted: boolean }

export interface IdentityServices {
  verifyAdminToken(token: string): Promise<Actor>
  rpc<T>(name: string, args: Record<string, string | null>): Promise<T>
  createIdentity(email: string, invitationId: string): Promise<string>
  generateProof(email: string): Promise<{ userId: string; token: string }>
  verifyProof(token: string): Promise<{ userId: string; session: Session } | null>
  deliverInvitation(email: string, link: string): Promise<void>
}

export class IdentityError extends Error {
  readonly status: 400 | 401 | 403 | 409 | 503
  readonly code: string
  constructor(status: IdentityError['status'], code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const opaque = /^[A-Za-z0-9_-]{32,256}$/
const accountActions = ['deactivate', 'reactivate', 'grant_strategist', 'revoke_strategist']

function member(body: Record<string, unknown>, name: string, pattern: RegExp) {
  const value = body[name]
  if (typeof value !== 'string' || !pattern.test(value)) throw new IdentityError(400, 'invalid_request')
  return value
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
}

function digest(value: string) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
    .then(result => hex(new Uint8Array(result)))
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json') || !request.body) {
    throw new IdentityError(400, 'invalid_request')
  }
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4096) {
        await reader.cancel()
        throw new IdentityError(400, 'invalid_request')
      }
      text += decoder.decode(value, { stream: true })
    }
    const body: unknown = JSON.parse(text + decoder.decode())
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new IdentityError(400, 'invalid_request')
    return body as Record<string, unknown>
  } catch {
    throw new IdentityError(400, 'invalid_request')
  } finally {
    reader.releaseLock()
  }
}

async function issue(
  services: IdentityServices, body: Record<string, unknown>, actor: Actor, redirect: URL, resend: boolean,
) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const reserved = await services.rpc<Invitation>('identity_reserve_invitation', {
    p_actor: actor.userId,
    p_session: actor.sessionId,
    p_email: resend ? null : member(body, 'email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/),
    p_display_name: resend ? null : member(body, 'displayName', /^[^\r\n]{1,120}$/),
    p_digest: await digest(token),
    p_resend: resend ? member(body, 'invitationId', uuid) : null,
  })
  try {
    const userId = reserved.userId ?? await services.createIdentity(reserved.email, reserved.id)
    const proof = await services.generateProof(reserved.email)
    if (proof.userId !== userId || !opaque.test(proof.token)) throw new IdentityError(409, 'invite_conflict')
    await services.rpc('identity_finish_invitation', {
      p_actor: actor.userId, p_session: actor.sessionId, p_id: reserved.id,
      p_generation: reserved.generation, p_user: userId, p_provider_digest: await digest(proof.token),
    })
    const link = new URL(redirect)
    link.hash = new URLSearchParams({ invite: token, proof: proof.token }).toString()
    await services.deliverInvitation(reserved.email, link.href)
    return { invitationId: reserved.id }
  } catch (error) {
    try {
      await services.rpc('identity_fail_invitation', { p_id: reserved.id, p_generation: reserved.generation })
    } catch {
      // The exact generation remains bounded by the database lease and expiry.
    }
    throw error
  }
}

async function accept(services: IdentityServices, body: Record<string, unknown>) {
  const proof = member(body, 'proof', opaque)
  const hashes = {
    p_digest: await digest(member(body, 'invite', /^[0-9a-f]{64}$/)),
    p_provider_digest: await digest(proof),
  }
  const matched = await services.rpc<InvitationStatus | null>('identity_invitation_status', hashes)
  if (!matched) throw new IdentityError(403, 'invite_unavailable')
  if (matched.accepted) return { alreadyAccepted: true }
  const verified = await services.verifyProof(proof)
  if (!verified || verified.userId !== matched.userId) {
    const current = await services.rpc<InvitationStatus | null>('identity_invitation_status', hashes)
    if (current?.accepted) return { alreadyAccepted: true }
    throw new IdentityError(403, 'invite_unavailable')
  }
  const activated = await services.rpc<boolean>('identity_accept_invitation', {
    ...hashes, p_verified_user: verified.userId,
  })
  if (!activated) return { alreadyAccepted: true }
  return { alreadyAccepted: false, session: verified.session }
}

export function identityHandler(services: IdentityServices, redirect: URL) {
  return async (request: Request) => {
    const headers = new Headers({
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Content-Type': 'application/json', 'Access-Control-Allow-Origin': redirect.origin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin',
    })
    const response = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers })
    const origin = request.headers.get('origin')
    if (origin && origin !== redirect.origin) return response(403, { error: 'origin_denied' })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return response(405, { error: 'method_not_allowed' })
    try {
      const body = await readBody(request)
      const action = body.action
      if (action === 'accept') return response(200, await accept(services, body))

      const authorization = request.headers.get('authorization')
      const bearer = authorization?.match(/^Bearer ([A-Za-z0-9._-]+)$/i)?.[1]
      if (!bearer) throw new IdentityError(401, 'authentication_required')
      const actor = await services.verifyAdminToken(bearer)
      if (action === 'invite' || action === 'resend') {
        return response(200, await issue(services, body, actor, redirect, action === 'resend'))
      }
      const identity = { p_actor: actor.userId, p_session: actor.sessionId }
      if (action === 'cancel') {
        await services.rpc('identity_cancel_invitation', { ...identity, p_id: member(body, 'invitationId', uuid) })
        return response(200, { changed: true })
      }
      if (action === 'remove_invitation') {
        const changed = await services.rpc<boolean>('identity_remove_invitation', {
          ...identity, p_id: member(body, 'invitationId', uuid),
        })
        return response(200, { changed })
      }
      if (action === 'list_invitations') {
        const invitations = await services.rpc<object[]>('identity_list_invitations', identity)
        return response(200, { invitations })
      }
      if (action === 'list_accounts') {
        const accounts = await services.rpc<object[]>('identity_list_accounts', {
          ...identity, p_after: body.after == null ? null : member(body, 'after', uuid),
        })
        return response(200, { accounts })
      }
      if (typeof action === 'string' && accountActions.includes(action)) {
        const changed = await services.rpc<boolean>('identity_change_account', {
          ...identity, p_target: member(body, 'userId', uuid), p_action: action,
        })
        return response(200, { changed })
      }
      return response(400, { error: 'invalid_request' })
    } catch (error) {
      if (error instanceof IdentityError) return response(error.status, { error: error.code })
      return response(503, { error: 'identity_service_unavailable' })
    }
  }
}
