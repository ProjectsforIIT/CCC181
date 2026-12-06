import { boundedBody, maxBytes, validatedType } from './validation.ts'

export type Actor = { p_actor: string; p_session: string }
export type AttachmentServices = {
  authenticate(token: string): Promise<Actor | null>
  reserve(actor: Actor, email: string, name: string, type: string, size: number): Promise<string>
  upload(id: string, body: Uint8Array, type: string): Promise<void>
  finalize(actor: Actor, id: string): Promise<void>
  download(actor: Actor, id: string): Promise<{ body: Blob; size: number } | null>
  cleanup(): Promise<number>
}
export class AttachmentError extends Error {
  status: number
  constructor(status: number) {
    super('Attachment request failed')
    this.status = status
  }
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const encoder = new TextEncoder()

async function validCleanupKey(token: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  const challenge = encoder.encode('jh-attachment-cleanup')
  const candidate = await crypto.subtle.importKey('raw', encoder.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.verify('HMAC', key, await crypto.subtle.sign('HMAC', candidate, challenge), challenge)
}

export function attachmentHandler(services: AttachmentServices, allowedOrigin: string, cleanupKey?: string) {
  return async (request: Request) => {
    const origin = request.headers.get('origin')
    const headers = {
      'Cache-Control': 'no-store',
      Vary: 'Origin',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-file-name',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    }
    const json = (status: number, body: unknown) => Response.json(body, { status, headers })
    if (origin && origin !== allowedOrigin) return json(403, { error: 'origin_denied' })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const query = new URL(request.url).searchParams
    const auth = request.headers.get('authorization')
    const token = auth?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token) return json(401, { error: 'authentication_required' })
    try {
      if (query.get('action') === 'cleanup') {
        if (request.method !== 'POST' || origin || !cleanupKey || !await validCleanupKey(token, cleanupKey)) {
          return json(403, { error: 'cleanup_denied' })
        }
        return json(200, { removed: await services.cleanup() })
      }

      const actor = await services.authenticate(token)
      if (!actor) return json(401, { error: 'authentication_required' })
      if (request.method === 'GET') {
        const id = query.get('id') ?? ''
        if (!uuid.test(id)) return json(400, { error: 'invalid_attachment_id' })
        const item = await services.download(actor, id)
        if (!item) return json(404, { error: 'attachment_unavailable' })
        return new Response(item.body.stream(), { headers: {
          ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(item.size),
          'Content-Disposition': 'attachment',
        } })
      }
      if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' })
      const email = query.get('email_id') ?? ''
      if (!uuid.test(email)) return json(400, { error: 'invalid_email_id' })
      const type = request.headers.get('content-type') ?? ''
      let name: string
      try {
        name = decodeURIComponent(request.headers.get('x-file-name') ?? '').trim()
      } catch {
        return json(400, { error: 'invalid_file_name' })
      }
      if (Number(request.headers.get('content-length')) > maxBytes) return json(413, { error: 'file_too_large' })
      const bytes = await boundedBody(request.body, maxBytes)
      if (!await validatedType(bytes, type, name)) return json(415, { error: 'invalid_file_type' })
      const id = await services.reserve(actor, email, name, type, bytes.byteLength)
      await services.upload(id, bytes, type)
      await services.finalize(actor, id)
      return json(201, { id })
    } catch (error) {
      const status = error instanceof RangeError ? 413 : error instanceof AttachmentError ? error.status : 503
      return json(status, { error: 'attachment_request_failed' })
    }
  }
}
