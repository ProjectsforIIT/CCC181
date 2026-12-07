import assert from 'node:assert/strict'
import test from 'node:test'
import { identityHandler, IdentityError } from './handler.ts'
import type { IdentityServices } from './handler.ts'
import { deliverGmailInvitation } from './gmail-delivery.ts'

const actor = '11111111-1111-4111-8111-111111111111'
const sessionId = '22222222-2222-4222-8222-222222222222'
const inviteId = '33333333-3333-4333-8333-333333333333'
const generation = '44444444-4444-4444-8444-444444444444'
const staffId = '55555555-5555-4555-8555-555555555555'
const invite = 'a'.repeat(64)
const proof = 'b'.repeat(64)
const redirect = new URL('https://example.test/invitation')

function fixture(overrides: Partial<IdentityServices> = {}) {
  const calls: Array<[string, Record<string, string | null>]> = []
  const deliveries: URL[] = []
  const services: IdentityServices = {
    async verifyAdminToken() { return { userId: actor, sessionId } },
    async rpc<T>(name: string, args: Record<string, string | null>) {
      calls.push([name, args])
      const data: Record<string, unknown> = {
        identity_reserve_invitation: { id: inviteId, generation, email: 'staff@example.test', userId: null },
        identity_invitation_status: { userId: staffId, accepted: false },
        identity_accept_invitation: true,
        identity_change_account: true,
        identity_remove_invitation: true,
        identity_list_accounts: [],
      }
      return data[name] as T
    },
    async createIdentity() { return staffId },
    async generateProof() { return { userId: staffId, token: proof } },
    async verifyProof() { return { userId: staffId, session: { access_token: 'synthetic', refresh_token: 'synthetic' } } },
    async deliverInvitation(_email, link) { deliveries.push(new URL(link)) },
    ...overrides,
  }
  const handle = identityHandler(services, redirect)
  const request = (body: object, bearer?: string, origin = redirect.origin) => handle(new Request('https://api.example.test/', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(bearer && { Authorization: `Bearer ${bearer}` }) },
    body: JSON.stringify(body),
  }))
  return { services, calls, deliveries, request }
}

test('requires an authenticated and MFA-verified session for account operations', async () => {
  const { calls, request } = fixture({
    async verifyAdminToken() { throw new IdentityError(403, 'admin_aal2_required') },
  })
  const body = { action: 'deactivate', userId: staffId }
  assert.equal((await request(body)).status, 401)
  assert.equal((await request(body, 'aal1')).status, 403)
  assert.deepEqual(calls, [])
})

test('uses the server-verified actor and exposes no Admin appointment operation', async () => {
  const { calls, request } = fixture()
  assert.equal((await request({ action: 'grant_strategist', userId: staffId, actor: staffId }, 'verified')).status, 200)
  assert.deepEqual(calls, [['identity_change_account', {
    p_actor: actor, p_session: sessionId, p_target: staffId, p_action: 'grant_strategist',
  }]])
  assert.equal((await request({ action: 'appoint_admin', userId: staffId }, 'verified')).status, 400)
  assert.equal(calls.length, 1)
})

test('reactivation requires Admin verification and delegates only the validated target', async () => {
  const { calls, request } = fixture()
  const body = { action: 'reactivate', userId: staffId, actor: staffId }
  assert.equal((await request(body)).status, 401)
  assert.equal((await request({ ...body, userId: 'bad-id' }, 'verified')).status, 400)
  assert.deepEqual(await (await request(body, 'verified')).json(), { changed: true })
  assert.deepEqual(calls, [['identity_change_account', {
    p_actor: actor, p_session: sessionId, p_target: staffId, p_action: 'reactivate',
  }]])
  const denied = fixture({
    async verifyAdminToken() { throw new IdentityError(403, 'admin_aal2_required') },
  })
  assert.equal((await denied.request(body, 'aal1')).status, 403)
  assert.deepEqual(denied.calls, [])
})

test('cancelled invitation removal delegates only the verified Admin and invitation UUID', async () => {
  const { calls, request } = fixture()
  const body = { action: 'remove_invitation', invitationId: inviteId, actor: staffId }
  assert.equal((await request(body)).status, 401)
  assert.equal((await request({ ...body, invitationId: 'invalid' }, 'verified')).status, 400)
  assert.deepEqual(await (await request(body, 'verified')).json(), { changed: true })
  assert.deepEqual(calls, [['identity_remove_invitation', {
    p_actor: actor, p_session: sessionId, p_id: inviteId,
  }]])
  const denied = fixture({ async verifyAdminToken() { throw new IdentityError(403, 'admin_aal2_required') } })
  assert.equal((await denied.request(body, 'aal1')).status, 403)
  assert.deepEqual(denied.calls, [])
  const unchanged = fixture({ async rpc<T>() { return false as T } })
  assert.deepEqual(await (await unchanged.request(body, 'verified')).json(), { changed: false })
})

test('account directory pagination uses the verified actor and an optional UUID cursor', async () => {
  const { calls, request } = fixture()
  assert.equal((await request({ action: 'list_accounts' })).status, 401)
  assert.equal((await request({ action: 'list_accounts', after: 'invalid' }, 'verified')).status, 400)
  assert.deepEqual(await (await request({ action: 'list_accounts', after: staffId }, 'verified')).json(), { accounts: [] })
  assert.deepEqual(calls, [['identity_list_accounts', { p_actor: actor, p_session: sessionId, p_after: staffId }]])
})

test('binds an invitation to the Auth UUID before delivering and omits both proofs from the Admin response', async () => {
  const { request, calls, deliveries } = fixture()
  const response = await request({ action: 'invite', email: 'staff@example.test', displayName: 'Staff' }, 'verified')
  assert.deepEqual(await response.json(), { invitationId: inviteId })
  const [[reserve, args], [finish, bound]] = calls
  assert.equal(reserve, 'identity_reserve_invitation')
  assert.equal(finish, 'identity_finish_invitation')
  assert.equal(bound.p_user, staffId)
  assert.equal(bound.p_generation, generation)
  assert.match(args.p_digest ?? '', /^[0-9a-f]{64}$/)
  const [link] = deliveries
  assert.equal(link.origin + link.pathname, redirect.href)
  assert.equal(link.search, '')
  const secrets = new URLSearchParams(link.hash.slice(1))
  assert.notEqual(secrets.get('invite'), args.p_digest)
  assert.equal(secrets.get('proof'), proof)
})

test('fails a delivery by its exact generation and withholds vendor diagnostics', async () => {
  const { request, calls } = fixture({
    async deliverInvitation() { throw new Error('vendor secret should be withheld') },
  })
  const response = await request({ action: 'resend', invitationId: inviteId }, 'verified')
  assert.equal(response.status, 503)
  assert.deepEqual(await response.json(), { error: 'identity_service_unavailable' })
  assert.deepEqual(calls.at(-1), ['identity_fail_invitation', { p_id: inviteId, p_generation: generation }])
})

test('denies a different Supabase UUID even when an invitation proof was submitted', async () => {
  const { request, calls } = fixture({
    async verifyProof() { return { userId: actor, session: { access_token: 'synthetic', refresh_token: 'synthetic' } } },
  })
  assert.equal((await request({ action: 'accept', invite, proof })).status, 403)
  assert.equal(calls.filter(([name]) => name === 'identity_accept_invitation').length, 0)
})

test('returns a session only for the first activation and keeps repeat acceptance idempotent', async () => {
  const { request, calls, services } = fixture()
  const initial = await request({ action: 'accept', invite, proof })
  assert.deepEqual(await initial.json(), {
    alreadyAccepted: false, session: { access_token: 'synthetic', refresh_token: 'synthetic' },
  })
  services.rpc = async <T>() => ({ accepted: true, userId: staffId }) as T
  services.verifyProof = async () => { assert.fail('the one-time provider proof must not be verified again') }
  const repeated = await request({ action: 'accept', invite, proof })
  assert.deepEqual(await repeated.json(), { alreadyAccepted: true })
  assert.equal(calls.filter(([name]) => name === 'identity_accept_invitation').length, 1)
})

test('rejects origins other than the configured app and oversized request bodies', async () => {
  const { request, calls } = fixture()
  assert.equal((await request({ action: 'accept', invite, proof }, undefined, 'https://other.example.test')).status, 403)
  assert.equal((await request({ action: 'accept', invite, proof, padding: 'x'.repeat(5000) })).status, 400)
  assert.deepEqual(calls, [])
})

test('Gmail invitation delivery uses verified implicit TLS and preserves the proof fragment', async () => {
  const link = `${redirect.href}#invite=${invite}&proof=${proof}`
  await deliverGmailInvitation(options => {
    assert.equal(options.host, 'smtp.gmail.com')
    assert.equal(options.port, 465)
    assert.equal(options.secure, true)
    assert.deepEqual(options.tls, { servername: 'smtp.gmail.com', rejectUnauthorized: true, minVersion: 'TLSv1.2' })
    assert.equal(options.logger, false)
    assert.equal(options.debug, false)
    assert.deepEqual(options.auth, { user: 'sender@example.test', pass: 'synthetic-app-password' })
    return {
      async sendMail(message) {
        assert.deepEqual(message.to, { address: 'staff@example.test', name: '' })
        assert.deepEqual(message.from, { address: 'sender@example.test', name: '' })
        assert.ok(message.text.includes(link))
        return { accepted: ['staff@example.test'], rejected: [] }
      },
    }
  }, 'sender@example.test', 'synthetic-app-password', 'staff@example.test', link)
})

test('Gmail invitation delivery rejects multiple recipients and withholds transport errors', async () => {
  let created = 0
  const link = `${redirect.href}#invite=${invite}&proof=${proof}`
  const transport = () => {
    created += 1
    return { async sendMail() { throw new Error(`synthetic-app-password ${link}`) } }
  }
  const failure = { status: 503, code: 'invite_delivery_unavailable', message: 'invite_delivery_unavailable' }
  await assert.rejects(
    deliverGmailInvitation(transport, 'sender@example.test', 'synthetic-app-password', 'first@example.test,second@example.test', link),
    failure,
  )
  assert.equal(created, 0)
  await assert.rejects(
    deliverGmailInvitation(transport, 'sender@example.test', 'synthetic-app-password', 'staff@example.test', link),
    failure,
  )
  assert.equal(created, 1)
})
