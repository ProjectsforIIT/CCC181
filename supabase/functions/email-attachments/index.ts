import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { AttachmentError, attachmentHandler } from './handler.ts'
import type { AttachmentServices } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

function setting(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error('Missing attachment service configuration')
  return value
}

const endpoint = new URL(setting('SUPABASE_URL'))
const app = new URL(setting('ATTACHMENTS_APP_ORIGIN'))
if (!['https:', 'http:'].includes(app.protocol) || app.href !== app.origin + '/' ||
    (app.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(app.hostname))) {
  throw new Error('Invalid attachment app origin')
}
if (endpoint.href !== endpoint.origin + '/' || (endpoint.protocol !== 'https:' &&
    !['http://kong:8000', 'http://127.0.0.1:54321', 'http://localhost:54321'].includes(endpoint.origin))) {
  throw new Error('Invalid attachment service endpoint')
}
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(30_000), redirect: 'error' }) },
}
const server = createClient(endpoint.href, setting('SUPABASE_SERVICE_ROLE_KEY'), options)
const auth = createClient(endpoint.href, setting('SUPABASE_ANON_KEY'), options)
const bucket = server.storage.from('jh-email-attachments')
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

async function rpc<T>(name: string, args: Record<string, string | number> = {}) {
  const { data, error } = await server.rpc(name, args)
  if (error) throw new AttachmentError(error.code === '42501' ? 403 : 503)
  return data as T
}

const services: AttachmentServices = {
  async authenticate(token) {
    const user = await auth.auth.getUser(token)
    if (user.error || !user.data.user) return null
    const claims = await auth.auth.getClaims(token)
    const session = claims.data?.claims.session_id
    if (claims.error || claims.data?.claims.sub !== user.data.user.id || typeof session !== 'string' ||
      !uuid.test(session)) return null
    return { p_actor: user.data.user.id, p_session: session }
  },
  reserve: (actor, email, name, type, size) => rpc<string>('attachment_reserve', {
    ...actor, p_email: email, p_name: name, p_type: type, p_size: size,
  }),
  async upload(id, body, type) {
    const { error } = await bucket.upload(id, body, { contentType: type, upsert: false })
    if (error) throw new AttachmentError(503)
  },
  finalize: (actor, id) => rpc<void>('attachment_finalize', { ...actor, p_id: id }),
  async download(actor, id) {
    const [item] = await rpc<Array<{ media_type: string; byte_size: number }>>('attachment_download', { ...actor, p_id: id })
    if (!item) return null
    const { data, error } = await bucket.download(id)
    if (error || !data || data.size !== item.byte_size) throw new AttachmentError(503)
    return { body: data, size: item.byte_size }
  },
  async cleanup() {
    const ids = await rpc<string[]>('attachment_cleanup_batch')
    if (!ids.length) return 0
    const { data, error } = await bucket.remove(ids)
    if (error) throw new AttachmentError(503)
    return data.length
  },
}

Deno.serve(attachmentHandler(services, app.origin, Deno.env.get('ATTACHMENTS_CLEANUP_KEY')))
