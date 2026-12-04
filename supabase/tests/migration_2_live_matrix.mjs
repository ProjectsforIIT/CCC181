import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { requestRecovery } from './recovery_request.mjs'

const settings = JSON.parse(readFileSync(0, 'utf8'))
const { pg, publishable, service, pgModule, deliveryKey, ca, resultsPath, invitationCooldownMs } = settings
const { Client } = createRequire(import.meta.url)(pgModule)
const api = 'http://127.0.0.1:54321'
const app = 'http://127.0.0.1:4173'
const mail = 'http://127.0.0.1:54324'
const fixture = randomUUID().slice(0, 8)
const results = []
let browser
let frontend
let db
let phase = 'prepare local services'

function requireCheck(condition, label) {
  results.push({ assertion: label, passed: Boolean(condition) })
  if (!condition) throw new Error('Live assertion failed')
}

async function request(origin, path, method = 'GET', body, token, key = publishable, originHeader) {
  const endpoint = new URL(path, origin)
  if (![api, app, mail].includes(origin) || endpoint.origin !== origin) throw new Error('Unexpected local target')
  const headers = origin === api ? {
    apikey: key,
    ...(endpoint.pathname.startsWith('/auth/v1/') ? { 'X-Supabase-Api-Version': '2024-01-01' } : {}),
    ...(originHeader ? { Origin: originHeader } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  } : {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual', signal: AbortSignal.timeout(18_000),
  })
  return {
    status: response.status,
    body: response.headers.get('content-type')?.includes('application/json') ? await response.json() : null,
  }
}
const auth = (suffix, method, body, token, key) => request(api, '/auth/v1/' + suffix, method, body, token, key)
const edge = (body, token) => request(api, '/functions/v1/identity-lifecycle', 'POST', body, token)
const rest = (suffix, token, method, body) => request(api, '/rest/v1/' + suffix, method, body, token)
const email = label => label + '-' + fixture + '@example.test'
const password = () => 'Synthetic!9' + randomBytes(12).toString('hex')
const claims = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
const sql = (query, values) => db.query(query, values)
const operator = (action, id, factor, connection = db) => connection.query(
  'select identity_private.operator_admin($1,$2,$3,$4,$5,$6,$7)',
  [action, id, 'Runner identity', factor, 'fixture.operator', 'fixture.approver', 'runner-' + fixture],
)
const readProfile = token => rest('profiles?select=id,active', token)
const roles = token => rest('rpc/identity_self_roles', token, 'POST', {})
const accountList = token => edge({ action: 'list_accounts' }, token)
const denied = response => [401, 403].includes(response.status)

async function waitUntil(read, label, attempts = 20) {
  for (let index = 0; index < attempts; index++) {
    const value = await read()
    if (value) return value
    if (index + 1 < attempts) await sleep(1000)
  }
  requireCheck(false, label)
}

function capture(path, authenticated = true) {
  return new Promise((resolve, reject) => {
    const req = https.get(new URL(path, 'https://127.0.0.1:54443'), {
      ca, timeout: 5000, headers: authenticated ? { Authorization: `Bearer ${deliveryKey}` } : {},
    }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('end', () => {
        try { resolve({ status: response.statusCode, body: body ? JSON.parse(body) : null }) }
        catch { reject(new Error('Invalid local delivery response')) }
      })
      response.on('error', reject)
    })
    req.on('timeout', () => req.destroy())
    req.on('error', reject)
  })
}

async function issue(label, admin, invitationId) {
  const address = email(label)
  const result = await edge(invitationId ? { action: 'resend', invitationId }
    : { action: 'invite', email: address, displayName: 'Runner employee' }, admin)
  requireCheck(result.status === 200 && Object.keys(result.body ?? {}).join() === 'invitationId',
    label + ': AAL2 invitation response omits proofs')
  const delivery = await waitUntil(async () => {
    const response = await capture('/capture?email=' + encodeURIComponent(address))
    return response.status === 200 && response.body
  }, label + ': invitation HTTPS delivery')
  const url = new URL(delivery.url)
  const proof = Object.fromEntries(new URLSearchParams(url.hash.slice(1)))
  requireCheck(url.origin === app && url.pathname === '/auth/invite' && Boolean(proof.invite && proof.proof),
    label + ': validated invitation callback')
  return { id: result.body.invitationId, address, url: url.href, proof }
}

async function login(address, secret, label, success = true) {
  const result = await auth('token?grant_type=password', 'POST', { email: address, password: secret })
  requireCheck(success ? result.status === 200 && Boolean(result.body?.access_token)
    : result.status === 400 && result.body?.code === 'invalid_credentials', label)
  return result.body
}

async function createIdentity(label) {
  const address = email(label)
  const secret = password()
  const result = await auth('admin/users', 'POST', { email: address, password: secret, email_confirm: true }, undefined, service)
  requireCheck(result.status === 200 && Boolean(result.body?.id), label + ': confirmed synthetic identity')
  return { id: result.body.id, address, secret }
}

function totp(secret, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.replace(/=+$/, '').toUpperCase()].map(c => {
    const value = alphabet.indexOf(c)
    if (value < 0) throw new Error('Invalid fixture TOTP material')
    return value.toString(2).padStart(5, '0')
  }).join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset))
  const hash = createHmac('sha1', key).update(counter).digest()
  return String((hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

async function enroll(session, label) {
  const result = await auth('factors', 'POST', { factor_type: 'totp', friendly_name: 'fixture-' + randomUUID() }, session.access_token)
  requireCheck(result.status === 200 && Boolean(result.body?.totp?.secret), label)
  return { id: result.body.id, secret: result.body.totp.secret }
}

async function verifyFactor(session, factor, label, validAfter = 0) {
  // Avoid reusing a TOTP time step on an already verified factor.
  if (Date.now() < validAfter) await sleep(validAfter - Date.now())
  const challenged = await auth('factors/' + factor.id + '/challenge', 'POST', {}, session.access_token)
  requireCheck(challenged.status === 200 && Boolean(challenged.body?.id), label + ': challenge issued')
  const response = await auth('factors/' + factor.id + '/verify', 'POST',
    { challenge_id: challenged.body.id, code: totp(factor.secret) }, session.access_token)
  requireCheck(response.status === 200 && claims(response.body.access_token).aal === 'aal2', label + ': AAL2 issued')
  return response.body
}

function newConnection() {
  if (pg.PGHOST !== '127.0.0.1' || pg.PGPORT !== '54322' || pg.PGUSER !== 'postgres' ||
      pg.PGDATABASE !== 'postgres' || pg.PGSSLMODE !== 'disable') throw new Error('Unexpected PostgreSQL binding')
  return new Client({ host: pg.PGHOST, port: Number(pg.PGPORT), user: pg.PGUSER, database: pg.PGDATABASE,
    password: pg.PGPASSWORD, ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000 })
}

async function verifyCatalog() {
  const { rows } = await sql(`
    select
      (select count(*) = 5 from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='identity_private' and c.relrowsecurity
         and c.relname in ('system_roles','invitations','identity_audit','admin_floor','approved_admin_factors')) as private_rls,
      (select count(*) = 2 from pg_policies where schemaname='public' and tablename='profiles') as profile_policies,
      not has_table_privilege('authenticated', 'identity_private.approved_admin_factors', 'SELECT')
        and not has_table_privilege('service_role', 'identity_private.approved_admin_factors', 'SELECT') as protected_binding,
      not has_function_privilege('authenticated', 'public.identity_list_accounts(uuid,uuid,uuid)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.identity_list_accounts(uuid,uuid,uuid)', 'EXECUTE') as service_only,
      not has_function_privilege('service_role',
        'identity_private.operator_admin(text,uuid,text,uuid,text,text,text)', 'EXECUTE') as operator_only,
      not has_column_privilege('anon','public.profiles','active','SELECT')
        and has_column_privilege('authenticated','public.profiles','active','SELECT')
        and not has_column_privilege('authenticated','public.profiles','active','UPDATE')
        and not has_table_privilege('authenticated','public.profiles','INSERT,DELETE') as profile_grants,
      (select count(*)=2 from pg_constraint
       where conrelid='identity_private.approved_admin_factors'::regclass and contype='f' and confdeltype='c'
         and confrelid in ('auth.mfa_factors'::regclass, 'identity_private.system_roles'::regclass)) as factor_cascades,
      (select exists(select from pg_constraint
       where conrelid='identity_private.identity_audit'::regclass and conname='identity_audit_operator_factor'))
        as audit_factor_constraint
  `)
  for (const [label, passed] of Object.entries(rows[0])) requireCheck(passed, 'catalog: ' + label)
}

async function signupDenial() {
  const signup = await auth('signup', 'POST', { email: email('public'), password: password() })
  requireCheck(signup.status === 422 && signup.body?.code === 'signup_disabled', 'public signup denied')
  requireCheck(denied(await accountList()), 'anonymous privileged request denied')
  requireCheck(denied(await readProfile()), 'anonymous profile read denied')
}

async function provisionAdmin(label, action, activeProfile = false) {
  const user = await createIdentity(label)
  const session = await login(user.address, user.secret, label + ': Auth login')
  const factor = await enroll(session, label + ': initial factor provisioned')
  const aal2 = await verifyFactor(session, factor, label)
  if (activeProfile) {
    await sql('insert into public.profiles(id,display_name,active) values ($1,$2,true)', [user.id, 'Runner profile'])
  }
  await operator(action, user.id, factor.id)
  requireCheck((await accountList(aal2.access_token)).status === 200, label + ': operator-authorized factor accepted')
  return { ...user, aal2, factor }
}

async function assertUaFactor(admin) {
  phase = 'Admin factor replacement and recovery'
  const low = await login(admin.address, admin.secret, 'Admin fresh password login')
  requireCheck(denied(await accountList(low.access_token)), 'AAL1 Admin privileged request denied')
  const addWhileEnrolled = await auth('factors', 'POST', { factor_type: 'totp', friendly_name: 'unapproved-while-enrolled' }, low.access_token)
  requireCheck(addWhileEnrolled.status === 403 && addWhileEnrolled.body?.code === 'insufficient_aal', 'direct AAL1 enrolment denied while a verified factor exists')

  // Simulate factor loss on this disposable Auth catalog. Keep the existing Admin role in place.
  await sql('delete from auth.sessions where user_id = $1', [admin.id])
  await sql('delete from auth.mfa_factors where id = $1 and user_id = $2', [admin.factor.id, admin.id])
  const passwordOnly = await login(admin.address, admin.secret, 'Admin signs in after factor loss')
  const replacement = await enroll(passwordOnly, 'provider permits enrollment at AAL1 with no remaining factor')
  const unapproved = await verifyFactor(passwordOnly, replacement, 'unapproved factor')
  requireCheck(denied(await accountList(unapproved.access_token)), 'unapproved AAL2 factor denied at the Edge Function')
  const direct = await rest('rpc/identity_list_accounts', unapproved.access_token, 'POST',
    { p_actor: admin.id, p_session: claims(unapproved.access_token).session_id, p_after: null })
  requireCheck([401, 403, 404].includes(direct.status), 'direct privileged RPC denied for unapproved AAL2')
  requireCheck(denied(await accountList(admin.aal2.access_token)), 'old approved token denied after factor loss')

  const beforeRecovery = claims(unapproved.access_token).session_id
  requireCheck((await sql('select factor_id from auth.sessions where id=$1 and user_id=$2', [beforeRecovery, admin.id]))
    .rows[0]?.factor_id === replacement.id, 'provider session records the exact unapproved factor')
  await operator('recover', admin.id, replacement.id)
  requireCheck((await sql('select id from auth.sessions where user_id=$1', [admin.id])).rowCount === 0,
    'recovery removed every previous Admin session')
  requireCheck(denied(await accountList(unapproved.access_token)) && (await readProfile(unapproved.access_token)).body?.length === 0,
    'pre-recovery replacement token loses Admin and profile access')
  const after = await login(admin.address, admin.secret, 'recovery requires a fresh Auth session')
  requireCheck(denied(await accountList(after.access_token)), 'recovered Admin must still step up from AAL1')
  const verified = await verifyFactor(after, replacement, 'operator-approved replacement',
    (Math.floor(Date.now() / 30_000) + 1) * 30_000 + 250)
  requireCheck((await sql('select factor_id from auth.sessions where id=$1 and user_id=$2',
    [claims(verified.access_token).session_id, admin.id])).rows[0]?.factor_id === replacement.id &&
    (await accountList(verified.access_token)).status === 200, 'new AAL2 session with approved factor is accepted')
  return verified.access_token
}

async function invitationStates(admin) {
  phase = 'invitation transitions'
  const original = await issue('rotate', admin)
  requireCheck((await sql(`
    select i.state='ready' and not p.active as pending
    from identity_private.invitations i join public.profiles p on p.id=i.user_id where i.id=$1
  `, [original.id])).rows[0]?.pending, 'delivered invitation keeps profile inactive until proof acceptance')
  const wrongOrigin = await request(api, '/functions/v1/identity-lifecycle', 'POST',
    { action: 'accept', ...original.proof }, undefined, publishable, 'http://127.0.0.1:4174')
  requireCheck(wrongOrigin.status === 403 && wrongOrigin.body?.error === 'origin_denied',
    'mismatched browser origin denied')
  const cancel = await edge({ action: 'cancel', invitationId: original.id }, admin)
  requireCheck(cancel.status === 200, 'invitation cancellation accepted')
  const tryAccept = proof => edge({ action: 'accept', ...proof })
  requireCheck(denied(await tryAccept(original.proof)), 'cancelled invitation cannot be accepted')
  const updated = await issue('rotate', admin, original.id)
  requireCheck(updated.proof.invite !== original.proof.invite && updated.proof.proof !== original.proof.proof,
    'resend replaces both proofs')
  requireCheck(denied(await tryAccept({ ...updated.proof, proof: original.proof.proof })), 'mixed proofs denied')
  requireCheck(denied(await tryAccept(original.proof)), 'previous generation denied after resend')
  const pair = await Promise.all([tryAccept(updated.proof), tryAccept(updated.proof)])
  const sessions = pair.filter(response => response.status === 200 && response.body?.session)
  requireCheck(sessions.length === 1 && pair.every(response => response.status === 200 || denied(response)),
    'concurrent accepts issue one session')
  const token = sessions[0].body.session.access_token
  requireCheck(denied(await accountList(token)), 'ordinary authenticated employee cannot use privileged Edge actions')
  requireCheck((await sql("select count(*)::int as n from identity_private.identity_audit where action='invite_accepted' and invitation_id=$1",
    [original.id])).rows[0].n === 1, 'concurrent acceptance records exactly one audit event')
  const row = await sql('select user_id from identity_private.invitations where id=$1', [original.id])
  requireCheck(row.rows[0]?.user_id === claims(token).sub, 'resend and acceptance preserve the reserved UUID')
  const replay = await tryAccept(updated.proof)
  requireCheck(replay.status === 200 && replay.body?.alreadyAccepted === true && !replay.body.session,
    'post-commit replay is idempotent and issues no session')
  const grant = await edge({ action: 'grant_strategist', userId: claims(token).sub }, admin)
  requireCheck(grant.body?.changed === true && (await roles(token)).body?.includes('strategist'), 'live Strategist grant is visible')
  const revoke = await edge({ action: 'revoke_strategist', userId: claims(token).sub }, admin)
  requireCheck(revoke.body?.changed === true && (await roles(token)).body?.length === 0, 'existing token loses revoked role')
  const deactivate = await edge({ action: 'deactivate', userId: claims(token).sub }, admin)
  requireCheck(deactivate.body?.changed === true && (await readProfile(token)).body?.length === 0, 'existing token loses profile access')
  requireCheck((await tryAccept(updated.proof)).body?.alreadyAccepted === true && (await readProfile(token)).body?.length === 0,
    'idempotent replay cannot reactivate an employee')
  const expired = await issue('app-expiry', admin)
  const duration = await sql("select expires_at > clock_timestamp() + interval '23 hours' as valid from identity_private.invitations where id=$1", [expired.id])
  requireCheck(duration.rows[0]?.valid, 'invitation has the approved application deadline')
  await sql("update identity_private.invitations set expires_at = clock_timestamp() - interval '1 second' where id=$1", [expired.id])
  requireCheck(denied(await tryAccept(expired.proof)), 'application-expired invitation denied')
  const failedAddress = email('delivery-failure')
  const failure = await edge({ action: 'invite', email: failedAddress, displayName: 'Runner employee' }, admin)
  requireCheck(failure.status === 503, 'controlled HTTPS adapter failure reported')
  const failed = (await sql(`
    select i.id,i.user_id,i.state, p.active from identity_private.invitations i
    join public.profiles p on p.id=i.user_id where i.email=$1
  `, [failedAddress])).rows[0]
  requireCheck(failed?.state === 'failed' && !failed.active, 'delivery failure leaves the synthetic account inactive')
  const retried = await issue('delivery-failure', admin, failed.id)
  const retriedSession = await tryAccept(retried.proof)
  requireCheck(retriedSession.status === 200 && claims(retriedSession.body.session.access_token).sub === failed.user_id,
    'resending after delivery failure activates the same reserved UUID')

  const expectedIdentity = await issue('verified-uuid', admin)
  const otherIdentity = await issue('different-uuid', admin)
  const unrelatedProofDigest = createHash('sha256').update(otherIdentity.proof.proof).digest('hex')
  // Arrange a provider proof for the wrong synthetic UUID after the application digest lookup.
  await sql('update identity_private.invitations set provider_digest=$1 where id=$2',
    [unrelatedProofDigest, expectedIdentity.id])
  requireCheck(denied(await tryAccept({ ...expectedIdentity.proof, proof: otherIdentity.proof.proof })),
    'provider proof for another Auth UUID cannot activate the invitation')
  return issue('provider-expiry', admin)
}

async function openBrowser() {
  frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
    stdio: 'ignore',
    env: { ...process.env, VITE_SUPABASE_URL: api, VITE_SUPABASE_PUBLISHABLE_KEY: publishable },
  })
  await waitUntil(async () => {
    try { return (await request(app, '/')).status === 200 } catch { return false }
  }, 'loopback frontend readiness')
  browser = await chromium.launch()
}

async function replaceBrowserSession(page, replacement) {
  await page.evaluate(session => {
    const key = Object.keys(localStorage).find(name => /^sb-.+-auth-token$/.test(name))
    if (!key) throw new Error('No browser session established')
    const read = Storage.prototype.getItem
    const send = window.fetch
    let armed = false
    function switchSession() {
      if (!armed) return
      armed = false
      localStorage.setItem(key, JSON.stringify(session))
      document.documentElement.dataset.runnerSessionSwitched = 'yes'
    }
    document.addEventListener('submit', () => { armed = true }, { capture: true, once: true })
    Storage.prototype.getItem = function (name) {
      const value = read.call(this, name)
      if (this === localStorage && name === key) switchSession()
      return value
    }
    window.fetch = (input, options) => {
      if (options?.method === 'PUT' && new URL(String(input)).pathname === '/auth/v1/user') switchSession()
      return send(input, options)
    }
  }, replacement)
}

async function saveBrowserPassword(page, replacement, next, label) {
  await page.getByLabel('New password').fill(next)
  await page.getByLabel('Confirm password').fill(next)
  await replaceBrowserSession(page, replacement)
  await page.getByRole('button', { name: 'Save password' }).click()
  await page.waitForURL(app + '/dashboard')
  requireCheck(await page.locator('html').getAttribute('data-runner-session-switched') === 'yes',
    label + ': shared browser session actually switched')
}

async function recoveryLink(address, label) {
  return waitUntil(async () => {
    const messages = await request(mail, '/api/v1/messages')
    const entry = messages.body?.messages?.find(message => message.To?.some(to => to.Address === address))
    if (!entry) return null
    const detail = await request(mail, '/api/v1/message/' + encodeURIComponent(entry.ID))
    const content = (detail.body?.HTML || detail.body?.Text || '').replaceAll('&amp;', '&')
    for (const match of content.matchAll(/https?:\/\/[^\s<>"']+/g)) {
      const url = new URL(match[0])
      if (url.origin === api && url.pathname === '/auth/v1/verify' && url.searchParams.get('type') === 'recovery') {
        const redirect = new URL(url.searchParams.get('redirect_to'))
        if (redirect.origin === app && redirect.pathname === '/auth/recovery') return url.href
      }
    }
    return null
  }, label + ': local SMTP catcher delivered the exact PKCE redirect')
}

async function submitRecovery(page, address, label, cooldownMs = 0) {
  await page.goto(app + '/auth/forgot-password')
  await page.getByLabel('Work email').fill(address)
  const sendButton = page.getByRole('button', { name: 'Send recovery link' })
  const recovery = await requestRecovery(async () => {
    const [response] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.origin === api && url.pathname === '/auth/v1/recover' && response.request().method() === 'POST'
      }, { timeout: 18_000 }),
      sendButton.click(),
    ])
    const body = response.status() === 429 ? await response.json().catch(() => null) : null
    return { status: response.status(), code: body?.code }
  }, { invitationCooldownMs: cooldownMs })
  requireCheck(recovery.status === 200, label + ': Auth accepted the recovery request (HTTP ' + recovery.status + ')')
  await page.getByRole('status').waitFor()
  return recoveryLink(address, label)
}

async function browserCallbacks(admin) {
  phase = 'browser callback isolation and Auth mail'
  const original = await issue('browser', admin)
  const other = await createIdentity('account-switch')
  const otherSession = await login(other.address, other.secret, 'replacement signed session')
  otherSession.expires_at = claims(otherSession.access_token).exp
  await openBrowser()
  const page = await browser.newPage()
  await page.route('**/*', route => [app, api].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
  await page.goto(original.url)
  await page.waitForURL(app + '/auth/invite')
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  const firstPassword = password()
  await saveBrowserPassword(page, otherSession, firstPassword, 'invite password setup')
  await login(original.address, firstPassword, 'callback identity receives invitation password')
  await login(other.address, other.secret, 'replacement still has its original password after invitation')
  await login(other.address, firstPassword, 'invitation password cannot sign in as replacement', false)

  const recovery = await submitRecovery(page, original.address, 'active employee recovery')
  await page.goto(recovery)
  await page.waitForURL(app + '/auth/recovery')
  await page.getByRole('button', { name: 'Verify recovery link' }).click()
  const newPassword = password()
  await saveBrowserPassword(page, otherSession, newPassword, 'PKCE recovery')
  await login(original.address, newPassword, 'callback identity receives recovery password')
  await login(original.address, firstPassword, 'old password rejected after native recovery', false)
  await login(other.address, other.secret, 'replacement still has its original password after recovery')
  await login(other.address, newPassword, 'recovered password cannot sign in as replacement', false)
  await page.goto(recovery)
  await page.waitForURL(url => url.origin === app)
  requireCheck(await page.getByLabel('New password').count() === 0, 'native recovery link cannot be replayed')

  const pending = await issue('pending-recovery', admin)
  const newPage = await browser.newPage()
  await newPage.route('**/*', route => [app, api].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
  await newPage.goto(await submitRecovery(newPage, pending.address, 'pending invitation recovery', invitationCooldownMs))
  await newPage.waitForURL(app + '/auth/recovery')
  await newPage.getByRole('button', { name: 'Verify recovery link' }).click()
  const pendingPassword = password()
  await newPage.getByLabel('New password').fill(pendingPassword)
  await newPage.getByLabel('Confirm password').fill(pendingPassword)
  await newPage.getByRole('button', { name: 'Save password' }).click()
  await newPage.getByRole('heading', { name: 'Account access unavailable' }).waitFor()
  const pendingSession = await login(pending.address, pendingPassword, 'pending identity can recover its native Auth password')
  requireCheck((await readProfile(pendingSession.access_token)).body?.length === 0,
    'native password recovery never activates the pending profile')
  const oldInvite = await edge({ action: 'accept', ...pending.proof })
  if (denied(oldInvite)) {
    const renewed = await issue('pending-recovery', admin, pending.id)
    const invited = await edge({ action: 'accept', ...renewed.proof })
    requireCheck(invited.status === 200 && claims(invited.body.session.access_token).sub === claims(pendingSession.access_token).sub,
      'resend restores the pending invitation after recovery supersedes proof')
  } else {
    requireCheck(oldInvite.status === 200 && claims(oldInvite.body.session.access_token).sub === claims(pendingSession.access_token).sub,
      'the still-valid invitation activates only the intended pending identity')
  }
}

async function raceAdminFloor(primary, backup, token) {
  phase = 'last Admin concurrency and audit'
  for (const [isolation, expected] of [['read committed', '23514'], ['repeatable read', '40001']]) {
    const first = newConnection()
    const second = newConnection()
    try {
      await Promise.all([first.connect(), second.connect()])
      await first.query('begin')
      await second.query('begin isolation level ' + isolation)
      const { rows } = await second.query('select pg_backend_pid() as pid, count(*) from identity_private.system_roles')
      await operator('remove', backup.id, null, first)
      const pending = operator('remove', primary.id, null, second).then(() => 'unexpected_success', error => error.code)
      await waitUntil(async () => (await sql(
        "select exists(select from pg_locks where pid=$1 and locktype='advisory' and not granted) as waiting", [rows[0].pid]
      )).rows[0].waiting, isolation + ': competing removal waits for the common lock', 5)
      await first.query('commit')
      requireCheck(await pending === expected, isolation + ': last active Admin protected')
    } finally {
      await Promise.allSettled([first.end(), second.end()])
    }
    requireCheck((await sql("select count(*)::int as n from identity_private.system_roles r join public.profiles p on p.id=r.user_id where r.role='admin' and p.active")).rows[0].n === 1,
      isolation + ': one active Admin remains')
    if (isolation === 'read committed') await operator('appoint', backup.id, backup.factor.id)
  }
  const deactivation = await edge({ action: 'deactivate', userId: primary.id }, token)
  requireCheck(deactivation.status === 409 && deactivation.body?.error === 'identity_conflict',
    'Edge deactivation cannot remove the last active Admin')
  const cause = await sql("select action,operator_ref,approver_ref,approval_ref from identity_private.identity_audit where action in ('admin_recovered','admin_removed') order by event_id")
  requireCheck(cause.rows.map(row => row.action).join() === 'admin_recovered,admin_removed,admin_removed' &&
    cause.rows.every(row => row.operator_ref === 'fixture.operator' && row.approver_ref === 'fixture.approver' && row.approval_ref === 'runner-' + fixture),
  'only committed operator events exist with independent attribution')
  for (const statement of ['update identity_private.identity_audit set action=action',
    'delete from identity_private.identity_audit', 'truncate identity_private.identity_audit']) {
    const result = await sql(statement).then(() => 'unexpected_success', error => error.code)
    requireCheck(result === '23514', 'audit rejects ' + statement.split(' ')[0])
  }
}

try {
  db = newConnection()
  await db.connect()
  await waitUntil(async () => {
    try { return (await capture('/health')).status === 200 } catch { return false }
  }, 'delivery adapter is ready through verified TLS')
  requireCheck((await capture('/health', false)).status === 401, 'capture rejects absent credentials')
  await verifyCatalog()
  await signupDenial()
  const primary = await provisionAdmin('primary', 'bootstrap')
  const backup = await provisionAdmin('backup', 'appoint', true)
  const admin = await assertUaFactor(primary)
  const expiry = await invitationStates(admin)
  const created = Date.now()
  await browserCallbacks(admin)
  phase = 'provider proof expiry'
  await sleep(Math.max(0, created + 93_000 - Date.now()))
  requireCheck(denied(await edge({ action: 'accept', ...expiry.proof })), 'shorter Auth provider expiry is enforced')
  requireCheck((await sql("select state='ready' and expires_at>clock_timestamp() as pending from identity_private.invitations where id=$1", [expiry.id])).rows[0]?.pending,
    'provider expiry did not activate or age the application invitation')
  await raceAdminFloor(primary, backup, admin)
  phase = 'complete'
} catch {
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => { process.exitCode = 1 })
  frontend?.kill()
  await db?.end().catch(() => { process.exitCode = 1 })
  writeFileSync(resultsPath, JSON.stringify({ phase, passed: phase === 'complete' && !process.exitCode, results }, null, 2) + '\n')
}
