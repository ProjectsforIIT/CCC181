import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { identityHandler, IdentityError } from './handler.ts'
import type { IdentityServices } from './handler.ts'
import { deliverGmailInvitation } from './gmail-delivery.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

function setting(name: string) {
  const result = Deno.env.get(name)
  if (!result) throw new Error('Missing identity service configuration')
  return result
}

function endpoint(name: string, local = false) {
  const url = new URL(setting(name))
  const loopback = local && ['127.0.0.1', 'localhost'].includes(url.hostname)
  const localGateway = name === 'SUPABASE_URL' && url.origin === 'http://kong:8000'
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && (loopback || localGateway))) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid identity service configuration')
  }
  return url
}

const project = endpoint('SUPABASE_URL', true)
const redirect = endpoint('IDENTITY_INVITE_REDIRECT_URL', true)
const serviceKey = setting('SUPABASE_SERVICE_ROLE_KEY')
const publicKey = setting('SUPABASE_ANON_KEY')
const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(15_000), redirect: 'error' }),
  },
}
const server = createClient(project.href, serviceKey, clientOptions)
const publicClient = () => createClient(project.href, publicKey, clientOptions)
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

function rpcError(code: string) {
  if (code === '42501') return new IdentityError(403, 'operation_denied')
  if (['23505', '23514'].includes(code)) return new IdentityError(409, 'identity_conflict')
  if (['22023', '23502'].includes(code)) return new IdentityError(400, 'invalid_request')
  return new IdentityError(503, 'identity_service_unavailable')
}

const services: IdentityServices = {
  async verifyAdminToken(token) {
    const client = publicClient()
    const { data, error } = await client.auth.getUser(token)
    if (error || !data.user) throw new IdentityError(401, 'authentication_required')
    const claims = await client.auth.getClaims(token)
    const value = claims.data?.claims
    if (claims.error || !value || value.sub !== data.user.id || value.aal !== 'aal2' ||
        typeof value.session_id !== 'string' || !uuid.test(value.session_id)) {
      throw new IdentityError(403, 'admin_aal2_required')
    }
    return { userId: data.user.id, sessionId: value.session_id }
  },
  async rpc<T>(name: string, args: Record<string, string | null>) {
    const { data, error } = await server.rpc(name, args)
    if (error) throw rpcError(error.code)
    return data as T
  },
  async createIdentity(email, invitationId) {
    const { data, error } = await server.auth.admin.createUser({
      email, email_confirm: false, app_metadata: { jh_employee_invite: invitationId },
    })
    if (error || !data.user) throw new IdentityError(409, 'invite_provisioning_failed')
    return data.user.id
  },
  async generateProof(email) {
    const { data, error } = await server.auth.admin.generateLink({ type: 'magiclink', email })
    if (error || !data.user || !data.properties?.hashed_token ||
        data.properties.verification_type !== 'magiclink') {
      throw new IdentityError(503, 'invite_proof_unavailable')
    }
    return { userId: data.user.id, token: data.properties.hashed_token }
  },
  async verifyProof(token) {
    const { data, error } = await publicClient().auth.verifyOtp({ type: 'magiclink', token_hash: token })
    if (error || !data.user || !data.session) return null
    return {
      userId: data.user.id,
      session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
    }
  },
  async deliverInvitation(email, link) {
    const mode = Deno.env.get('IDENTITY_INVITE_DELIVERY_MODE') ?? 'https_adapter'
    if (mode === 'gmail_smtp') {
      const { default: nodemailer } = await import('npm:nodemailer@10.6.4')
      return deliverGmailInvitation(
        nodemailer.createTransport,
        Deno.env.get('IDENTITY_GMAIL_SMTP_USER') ?? '',
        Deno.env.get('IDENTITY_GMAIL_SMTP_APP_PASSWORD') ?? '',
        email,
        link,
      )
    }
    if (mode !== 'https_adapter') throw new IdentityError(503, 'invite_delivery_unavailable')
    // The operator supplies an approved server-to-server delivery adapter and sender.
    const delivery = endpoint('IDENTITY_INVITE_DELIVERY_URL')
    const result = await fetch(delivery, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${setting('IDENTITY_INVITE_DELIVERY_KEY')}` },
      body: JSON.stringify({ template: 'employee-invite', email, url: link }),
    })
    if (!result.ok) throw new IdentityError(503, 'invite_delivery_unavailable')
  },
}

Deno.serve(identityHandler(services, redirect))
