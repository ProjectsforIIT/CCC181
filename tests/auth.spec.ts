import { expect, test, type Page } from '@playwright/test'
import { ids, mockWork, staff } from './fixtures/work'

const authOrigin = 'http://127.0.0.1:54321'
const email = 'member@example.test'
const password = 'synthetic-example-only'
const user = {
  id: 'b47fefb4-dd04-4432-8967-c248b83ad1fb',
  email,
  aud: 'authenticated',
  app_metadata: { role: 'admin' },
  user_metadata: { role: 'admin' },
  created_at: '2026-01-01T00:00:00Z',
}
const coworkerId = 'f6c98144-0b4c-4097-a4bf-7cbeaa8df9c1'
const replacement = { ...user, id: coworkerId, email: 'replacement@example.test' }
const invitationId = '77fc286e-1f53-40dd-ba6e-40ad78c3f6ce'
const inviteProof = { invite: 'a'.repeat(64), proof: 'b'.repeat(64) }
const inviteLink = `/auth/invite#${new URLSearchParams(inviteProof)}`

async function mockSupabase(page: Page, options: {
  admin?: boolean
  verified?: boolean
  factors?: { id: string; friendly_name?: string; status: 'verified' | 'unverified' }[]
  approvedFactorId?: string
} = {}) {
  const state = {
    profile: true,
    active: true,
    roles: options.admin ? ['admin'] : [] as string[],
    calls: [] as string[],
    invitation: '',
    inviteState: 'ready',
    allowInvitationRemoval: true,
    coworker: { userId: coworkerId, displayName: 'Synthetic coworker', active: true, roles: [] as string[] },
    verified: options.verified ?? false,
    accepted: false,
    rejectInvitation: false,
    invitationGate: undefined as Promise<void> | undefined,
    redirect: '',
    challenge: '',
    passwordSaved: '',
    replacementPassword: 'replacement-unchanged',
    passwordTargets: [] as string[],
    rejectCallbackPassword: false,
    mfaRequests: [] as string[],
    challengedFactors: [] as string[],
    verifiedFactors: [] as string[],
    denyAdmin: false,
    allowReactivation: true,
    paginate: false,
    accountCursors: [] as (string | undefined)[],
  }
  function authUser() {
    return {
      ...user,
      factors: options.factors?.map(factor => ({ ...factor, factor_type: 'totp' })) ??
        (state.verified ? [{ id: 'factor-id', factor_type: 'totp', status: 'verified' }] : []),
    }
  }
  function session(aal: 'aal1' | 'aal2' = 'aal1', factorId?: string) {
    const exp = Math.floor(Date.now() / 1000) + 3600
    const payload = Buffer.from(JSON.stringify({ sub: user.id, exp, aal, factorId })).toString('base64url')
    return {
      access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.c3ludGhldGlj`,
      expires_in: 3600,
      token_type: 'bearer',
      refresh_token: 'synthetic-refresh-token',
      user: authUser(),
    }
  }
  await page.route(`${authOrigin}/**`, async route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const method = request.method()
    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, HEAD, POST, PUT, OPTIONS',
          'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
        },
      })
    }
    const body = request.postDataJSON() ?? {}
    if (pathname === '/auth/v1/token') {
      if (searchParams.get('grant_type') === 'password') {
        if (body.email !== email || body.password !== password) {
          return route.fulfill({ status: 400, json: { error_code: 'invalid_credentials', msg: 'Invalid credentials' } })
        }
        return route.fulfill({ json: session() })
      }
      if (searchParams.get('grant_type') === 'pkce') {
        const actualChallenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.code_verifier))
        if (body.auth_code !== 'synthetic-recovery-code' || state.challenge !== Buffer.from(actualChallenge).toString('base64url')) {
          return route.fulfill({ status: 400, json: { error_code: 'bad_code_verifier', msg: 'Invalid verifier' } })
        }
        return route.fulfill({ json: session() })
      }
    }
    if (pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
    if (pathname === '/auth/v1/user' && method === 'GET') return route.fulfill({ json: authUser() })
    if (pathname === '/auth/v1/user' && method === 'PUT') {
      const payload = request.headers().authorization?.split('.')[1]
      const id = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString()).sub : null
      state.passwordTargets.push(id)
      if (id === replacement.id) {
        state.replacementPassword = body.password
        return route.fulfill({ json: replacement })
      }
      if (id !== user.id || state.rejectCallbackPassword) {
        return route.fulfill({ status: 403, json: { code: 'session_not_found' } })
      }
      state.passwordSaved = body.password
      return route.fulfill({ json: authUser() })
    }
    if (pathname === '/auth/v1/recover') {
      state.redirect = searchParams.get('redirect_to') ?? ''
      state.challenge = body.code_challenge
      return route.fulfill({ json: {} })
    }
    if (pathname === '/auth/v1/factors' && method === 'POST') {
      state.mfaRequests.push('enroll')
      return route.fulfill({ status: 403, json: { error_code: 'insufficient_aal' } })
    }
    const factorRequest = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(pathname)
    if (factorRequest?.[2] === 'challenge') {
      state.mfaRequests.push('challenge')
      state.challengedFactors.push(factorRequest[1])
      return route.fulfill({ json: { id: 'challenge-id', type: 'totp' } })
    }
    if (factorRequest?.[2] === 'verify') {
      state.mfaRequests.push('verify')
      state.verifiedFactors.push(factorRequest[1])
      if (body.challenge_id !== 'challenge-id' || body.code !== '123456') {
        return route.fulfill({ status: 400, json: { error_code: 'mfa_verification_failed', msg: 'Invalid code' } })
      }
      state.verified = true
      return route.fulfill({ json: session('aal2', factorRequest[1]) })
    }
    if (pathname === '/rest/v1/profiles' && method === 'GET') {
      expect(searchParams.get('id')).toBe(`eq.${user.id}`)
      return route.fulfill({ json: state.profile && state.active
        ? [{ id: user.id, display_name: 'Synthetic member', active: true }] : [] })
    }
    if (pathname === '/rest/v1/rpc/identity_self_roles') return route.fulfill({ json: state.roles })
    if (method === 'GET' && ['/rest/v1/brands', '/rest/v1/emails'].includes(pathname)) return route.fulfill({ json: [] })
    if (method === 'HEAD' && pathname === '/rest/v1/emails') return route.fulfill({
      headers: { 'content-range': '*/0', 'access-control-expose-headers': 'content-range' },
    })
    if (pathname === '/functions/v1/identity-lifecycle') {
      state.calls.push(body.action)
      if (body.action === 'accept') {
        expect(body).toEqual({ action: 'accept', ...inviteProof })
        await state.invitationGate
        if (state.rejectInvitation) return route.fulfill({ status: 403, json: { error: 'invite_unavailable' } })
        if (state.accepted) return route.fulfill({ json: { alreadyAccepted: true } })
        state.accepted = true
        return route.fulfill({ json: { alreadyAccepted: false, session: session() } })
      }
      const payload = request.headers().authorization?.split('.')[1]
      const claims = payload && JSON.parse(Buffer.from(payload, 'base64url').toString())
      if (state.denyAdmin || !state.active || !state.roles.includes('admin') || claims?.aal !== 'aal2') {
        return route.fulfill({ status: 403, json: { error: 'admin_aal2_required' } })
      }
      if (options.approvedFactorId && claims.factorId !== options.approvedFactorId) {
        return route.fulfill({ status: 403, json: { error: 'operation_denied' } })
      }
      switch (body.action) {
        case 'list_accounts': {
          state.accountCursors.push(body.after)
          const accounts = state.paginate && !body.after
            ? Array.from({ length: 100 }, (_, index) => ({
              userId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
              displayName: `Employee ${index}`, active: true, roles: [],
            }))
            : [state.coworker]
          return route.fulfill({ json: { accounts } })
        }
        case 'list_invitations':
          return route.fulfill({ json: { invitations: state.invitation ? [{
            id: invitationId, email: state.invitation, state: state.inviteState,
            expiresAt: new Date(Date.now() + 36e5).toISOString(),
          }] : [] } })
        case 'invite':
          expect(body.displayName).toBe('New employee')
          state.invitation = body.email
          return route.fulfill({ json: { invitationId } })
        case 'resend':
        case 'cancel':
          expect(body.invitationId).toBe(invitationId)
          state.inviteState = body.action === 'resend' ? 'ready' : 'cancelled'
          return route.fulfill({ json: body.action === 'resend' ? { invitationId } : { changed: true } })
        case 'reactivate':
          expect(body.userId).toBe(coworkerId)
          if (state.allowReactivation) state.coworker.active = true
          return route.fulfill({ json: { changed: state.allowReactivation } })
        case 'remove_invitation':
          expect(body.invitationId).toBe(invitationId)
          if (state.allowInvitationRemoval) state.invitation = ''
          return route.fulfill({ json: { changed: state.allowInvitationRemoval } })
        case 'grant_strategist':
        case 'revoke_strategist':
        case 'deactivate':
          expect(body.userId).toBe(coworkerId)
          if (body.action === 'deactivate') state.coworker.active = false
          else state.coworker.roles = body.action === 'grant_strategist' ? ['strategist'] : []
          return route.fulfill({ json: { changed: true } })
      }
    }
    throw new Error(`Unexpected mocked request: ${method} ${pathname}`)
  })
  return state
}

async function login(page: Page, suppliedPassword = password) {
  await page.goto('/login')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(suppliedPassword)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

async function setPassword(page: Page) {
  await page.getByLabel('New password').fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('button', { name: 'Save password' }).click()
}

test('anonymous visitors to deep links are sent to sign-in', async ({ page }) => {
  const mock = await mockSupabase(page)
  await page.goto('/admin/users')
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible()
  expect(mock.calls).toEqual([])
})

test('invalid sign-in stays on the form', async ({ page }) => {
  await mockSupabase(page)
  await login(page, 'incorrect')
  await expect(page.getByRole('alert')).toHaveText('Sign-in failed. Check your credentials and try again.')
  await expect(page).toHaveURL('/login')
})

test('active employee access survives refresh and never trusts role metadata', async ({ page }) => {
  const mock = await mockSupabase(page)
  await login(page)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await expect(page.getByText('Synthetic member')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Accounts' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.goto('/emails/synthetic')
  await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
  await page.goto('/admin/users')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  expect(mock.calls).toEqual([])
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/dashboard')
  await expect(page).toHaveURL('/login')
})

test('keyboard users can skip the workspace navigation and continue in the main content', async ({ page }) => {
  await mockSupabase(page)
  await login(page)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Search by')).toBeFocused()
})

test('missing profile and later deactivation block protected screens on the existing session', async ({ page }) => {
  const mock = await mockSupabase(page)
  mock.profile = false
  await login(page)
  await expect(page.getByRole('heading', { name: 'Account access unavailable' })).toBeVisible()
  mock.profile = true
  await page.getByRole('button', { name: 'Check access again' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  mock.active = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('heading', { name: 'Account access unavailable' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(0)
})

test('Strategist access disappears when a live check observes revocation', async ({ page }) => {
  const mock = await mockSupabase(page)
  mock.roles = ['strategist']
  await login(page)
  await page.getByRole('link', { name: 'Brands', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Brands', exact: true })).toBeVisible()
  mock.roles = []
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
})

test('an Admin without a verified authenticator must contact the authorized operator', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(page).toHaveURL('/admin/mfa')
  await expect(page.getByRole('alert')).toContainText('Contact your authorized operator for MFA recovery.')
  await expect(page.getByRole('button', { name: /set up|verify code/i })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Employee accounts' })).toHaveCount(0)
  expect(mock.mfaRequests).toEqual([])
  expect(mock.calls).toEqual([])
})

test('an Admin verifies an existing factor to reach AAL2', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(page).toHaveURL('/admin/mfa')
  expect(mock.calls).toEqual([])
  await page.getByLabel('Authenticator code').fill('000000')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toContainText('Verification failed')
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Employee accounts' })).toBeVisible()
  await expect(page.getByText('Synthetic coworker')).toBeVisible()
  await expect(page.getByRole('button', { name: /appoint|bootstrap/i })).toHaveCount(0)
  expect(mock.mfaRequests).toEqual(['challenge', 'verify', 'challenge', 'verify'])
})

test('an Admin can choose a verified authenticator other than the first', async ({ page }) => {
  const mock = await mockSupabase(page, {
    admin: true,
    factors: [
      { id: 'first-factor', friendly_name: 'Work authenticator', status: 'verified' },
      { id: 'unfinished-factor', friendly_name: 'Unfinished authenticator', status: 'unverified' },
      { id: 'second-factor', status: 'verified' },
    ],
    approvedFactorId: 'second-factor',
  })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  const authenticator = page.getByRole('combobox', { name: 'Authenticator', exact: true })
  const verify = page.getByRole('button', { name: 'Verify code' })
  await expect(verify).toBeDisabled()
  await expect(authenticator.getByRole('option')).toHaveText([
    'Choose an authenticator', 'Work authenticator', 'Authenticator 2',
  ])
  await authenticator.selectOption({ label: 'Authenticator 2' })
  await page.getByLabel('Authenticator code').fill('123456')
  await verify.click()
  await expect(page.getByText('Synthetic coworker')).toBeVisible()
  expect(mock.mfaRequests).toEqual(['challenge', 'verify'])
  expect(mock.challengedFactors).toEqual(['second-factor'])
  expect(mock.verifiedFactors).toEqual(['second-factor'])
})

test('AAL2 Admin can invite, resend, cancel, change Strategist roles and deactivate', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Verify administrator access' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Set up authenticator' })).toHaveCount(0)
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await page.getByLabel('Display name').fill('New employee')
  await page.getByLabel('Work email').fill('new@example.test')
  await page.getByRole('button', { name: 'Send invitation' }).click()
  page.on('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: 'Resend invitation to new@example.test' }).click()
  await page.getByRole('button', { name: 'Cancel invitation to new@example.test' }).click()
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Grant Strategist for Synthetic coworker' }).click()
  await page.getByRole('button', { name: 'Revoke Strategist for Synthetic coworker' }).click()
  await page.getByRole('button', { name: 'Deactivate Synthetic coworker' }).click()
  await expect(page.getByText('Inactive · Employee')).toBeVisible()
  expect(mock.calls.filter(call => !call.startsWith('list_'))).toEqual([
    'invite', 'resend', 'cancel', 'grant_strategist', 'revoke_strategist', 'deactivate',
  ])

  mock.denyAdmin = true
  await page.getByRole('button', { name: 'Resend invitation to new@example.test' }).click()
  await expect(page.getByText('The server denied account management access.')).toBeVisible()
  await expect(page.getByText('Synthetic coworker')).toHaveCount(0)
})

test('Reactivate Account requires confirmation and refreshes after success', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  mock.coworker.active = false
  const button = page.getByRole('button', { name: 'Reactivate account for Synthetic coworker' })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Verify administrator access' })).toBeVisible()
  await expect(button).toHaveCount(0)
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()

  await expect(button).toBeVisible()
  page.once('dialog', dialog => void dialog.dismiss())
  await button.click()
  expect(mock.calls).not.toContain('reactivate')
  const readsBefore = mock.accountCursors.length
  page.once('dialog', dialog => void dialog.accept())
  await button.click()
  await expect(page.getByText('Account reactivated. The employee must sign in again.')).toBeVisible()
  await expect(page.getByText('Active · Employee', { exact: true })).toBeVisible()
  await expect(button).toHaveCount(0)
  expect(mock.accountCursors.length).toBeGreaterThan(readsBefore)
})

test('Reactivate Account reports an ineligible response without activating the row', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  mock.coworker.active = false
  mock.allowReactivation = false
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  const button = page.getByRole('button', { name: 'Reactivate account for Synthetic coworker' })
  await expect(button).toBeVisible()
  const readsBefore = mock.accountCursors.length
  page.once('dialog', dialog => void dialog.accept())
  await button.click()
  await expect(page.getByText('The account could not be reactivated.')).toBeVisible()
  await expect(page.getByText('Inactive · Employee', { exact: true })).toBeVisible()
  await expect(page.getByText('Account reactivated. The employee must sign in again.')).toHaveCount(0)
  await expect(button).toBeVisible()
  expect(mock.accountCursors.length).toBeGreaterThan(readsBefore)
})

test('only a cancelled invitation can be removed after Admin MFA and confirmation', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  mock.invitation = 'new@example.test'
  const remove = page.getByRole('button', { name: 'Remove invitation to new@example.test' })
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Verify administrator access' })).toBeVisible()
  await expect(remove).toHaveCount(0)
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByText(/^Ready · Expires by/)).toBeVisible()
  await expect(remove).toHaveCount(0)
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: 'Cancel invitation to new@example.test' }).click()
  await expect(remove).toBeVisible()

  page.once('dialog', dialog => void dialog.dismiss())
  await remove.click()
  expect(mock.calls).not.toContain('remove_invitation')

  mock.allowInvitationRemoval = false
  const readsBefore = mock.calls.filter(call => call === 'list_invitations').length
  page.once('dialog', dialog => void dialog.accept())
  await remove.click()
  await expect(page.getByText('The invitation was not removed.')).toBeVisible()
  await expect(remove).toBeVisible()
  expect(mock.calls.filter(call => call === 'list_invitations').length).toBeGreaterThan(readsBefore)

  mock.allowInvitationRemoval = true
  page.once('dialog', dialog => void dialog.accept())
  await remove.click()
  await expect(page.getByText('Invitation removed.')).toBeVisible()
  await expect(page.getByText('No invitations yet.')).toBeVisible()
  await expect(remove).toHaveCount(0)
})

test('account pagination passes the last UUID and stops on a short page', async ({ page }) => {
  const mock = await mockSupabase(page, { admin: true, verified: true })
  mock.paginate = true
  await login(page)
  await page.getByRole('link', { name: 'Accounts', exact: true }).click()
  await page.getByLabel('Authenticator code').fill('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await page.getByRole('button', { name: 'Next accounts' }).click()
  await expect(page.getByText('Synthetic coworker')).toBeVisible()
  expect(mock.accountCursors).toContain('00000000-0000-4000-8000-000000000099')
  await expect(page.getByRole('button', { name: 'Next accounts' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Previous accounts' }).click()
  await expect(page.getByText('Employee 99', { exact: true })).toBeVisible()
})

test('invitation secrets are scrubbed and one explicit acceptance permits password setup', async ({ page }) => {
  const mock = await mockSupabase(page)
  await page.goto(inviteLink)
  await expect(page).toHaveURL('/auth/invite')
  expect(mock.calls).toEqual([])
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await setPassword(page)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  expect(mock.passwordSaved).toBe(password)
  expect(mock.calls).toEqual(['accept'])

  await page.goto(inviteLink)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(page.getByText('This invitation was already accepted. Sign in or reset your password.')).toBeVisible()
  await expect(page.getByLabel('New password')).toHaveCount(0)
})

test('invitation onboarding is centered and branded on desktop and mobile', async ({ page }) => {
  const mock = await mockSupabase(page)
  await page.goto(inviteLink)

  const card = page.getByRole('region', { name: 'Welcome to your workspace' })
  const accept = card.getByRole('button', { name: 'Accept Invitation', exact: true })
  const signIn = card.getByRole('link', { name: 'Back to sign in' })
  await expect(card.getByText('JH Studios', { exact: true })).toBeVisible()
  await expect(card.getByText('Accept your invitation, then set a password to access your JH Studios workspace.')).toBeVisible()
  await expect(signIn).toHaveAttribute('href', '/login')
  await expect(accept).toHaveCSS('background-color', 'rgb(23, 97, 63)')
  await expect(accept).toHaveCSS('justify-content', 'center')
  await expect(accept.locator('svg')).toHaveCount(0)

  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 700 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const cardBox = (await card.boundingBox())!
    const buttonBox = (await accept.boundingBox())!
    const linkBox = (await signIn.boundingBox())!
    expect(cardBox.x + cardBox.width / 2).toBeCloseTo(width / 2)
    expect(linkBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height)
    expect(buttonBox.width).toBe(await accept.evaluate(element => element.parentElement?.clientWidth))
  }

  let release!: () => void
  mock.invitationGate = new Promise<void>(resolve => { release = resolve })
  try {
    await accept.click()
    await expect(page.getByRole('status')).toHaveText('Verifying your invitation…')
    await expect(page.getByLabel('New password')).toHaveCount(0)
  } finally {
    release()
  }

  const setup = page.getByRole('region', { name: 'Set up your password' })
  await expect(setup.getByRole('status')).toHaveText('Invitation verified.')
  await expect(setup.getByLabel('New password')).toHaveAttribute('autocomplete', 'new-password')
  const save = setup.getByRole('button', { name: 'Save password' })
  await expect(save).toBeVisible()
  expect((await save.boundingBox())?.width).toBe((await setup.getByLabel('New password').boundingBox())?.width)
  await setup.getByLabel('New password').fill(password)
  await setup.getByLabel('Confirm password').fill('different-password')
  await save.click()
  await expect(setup.getByRole('alert')).toHaveText('The passwords do not match.')
  expect(mock.passwordTargets).toEqual([])
})

test('an unavailable invitation offers sign-in without exposing password setup', async ({ page }) => {
  const mock = await mockSupabase(page)
  mock.rejectInvitation = true
  await page.goto(inviteLink)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(page.getByRole('alert')).toHaveText(
    'This invitation is unavailable. It may have expired or been cancelled. Ask an administrator for a new link.',
  )
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible()
  expect(mock.passwordTargets).toEqual([])
})

async function openRecoveryCallback(page: Page, mock: Awaited<ReturnType<typeof mockSupabase>>) {
  await page.goto('/login')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await page.getByLabel('Work email').fill(email)
  await page.getByRole('button', { name: 'Send recovery link' }).click()
  await expect(page.getByRole('status')).toContainText('If the account is eligible')
  const redirect = new URL(mock.redirect)
  expect(redirect.origin).toBe(new URL(page.url()).origin)
  expect(redirect.pathname).toBe('/auth/recovery')
  expect(mock.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)

  redirect.searchParams.set('code', 'synthetic-recovery-code')
  await page.goto(redirect.href)
  await expect(page).toHaveURL('/auth/recovery')
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await page.getByRole('button', { name: 'Verify recovery link' }).click()
}

test('password recovery scrubs the PKCE callback and cannot activate an employee', async ({ page }) => {
  const mock = await mockSupabase(page)
  mock.active = false
  await openRecoveryCallback(page, mock)
  await setPassword(page)
  await expect(page.getByRole('heading', { name: 'Account access unavailable' })).toBeVisible()
  expect(mock.passwordSaved).toBe(password)
})

async function switchSharedSessionDuringPasswordSave(page: Page) {
  await page.evaluate(nextUser => {
    const key = Object.keys(localStorage).find(name => /^sb-.+-auth-token$/.test(name))
    if (!key) throw new Error('Expected a shared Auth session')
    const sessionKey = key
    const read = Storage.prototype.getItem
    const send = window.fetch
    const previous = JSON.parse(localStorage.getItem(key) ?? '{}')
    const payload = btoa(JSON.stringify({ sub: nextUser.id, exp: previous.expires_at, aal: 'aal1' }))
      .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const next = {
      ...previous, user: nextUser, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.c3ludGhldGlj`,
      refresh_token: 'synthetic-replacement-refresh-token',
    }
    let armed = false
    function replaceSession() {
      if (!armed) return
      armed = false
      localStorage.setItem(sessionKey, JSON.stringify(next))
    }

    document.addEventListener('submit', () => { armed = true }, { capture: true, once: true })
    // The old implementation reads the callback session, then reads storage again during updateUser.
    Storage.prototype.getItem = function (name) {
      const value = read.call(this, name)
      if (this === localStorage && name === key) replaceSession()
      return value
    }
    // A direct password PUT has no storage read. Switch at the transport boundary in that case.
    window.fetch = (input, init) => {
      if (init?.method === 'PUT' && new URL(String(input)).pathname === '/auth/v1/user') replaceSession()
      return send(input, init)
    }
  }, replacement)

  await setPassword(page)
  await expect(page).toHaveURL('/dashboard')
  expect(await page.evaluate(() => {
    const key = Object.keys(localStorage).find(name => /^sb-.+-auth-token$/.test(name))
    return key && JSON.parse(localStorage.getItem(key) ?? '{}').user?.id
  })).toBe(replacement.id)
}

test('invitation password setup uses the verified bearer when the shared session switches', async ({ page }) => {
  const mock = await mockSupabase(page)
  await page.goto(inviteLink)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(page.getByLabel('New password')).toBeVisible()
  await switchSharedSessionDuringPasswordSave(page)
  expect(mock.passwordTargets).toEqual([user.id])
  expect(mock.passwordSaved).toBe(password)
  expect(mock.replacementPassword).toBe('replacement-unchanged')
})

test('PKCE recovery uses the verified bearer when the shared session switches', async ({ page }) => {
  const mock = await mockSupabase(page)
  await openRecoveryCallback(page, mock)
  await expect(page.getByLabel('New password')).toBeVisible()
  await switchSharedSessionDuringPasswordSave(page)
  expect(mock.passwordTargets).toEqual([user.id])
  expect(mock.passwordSaved).toBe(password)
  expect(mock.replacementPassword).toBe('replacement-unchanged')
})

test('a rejected callback session cannot be used for password setup', async ({ page }) => {
  const mock = await mockSupabase(page)
  mock.rejectCallbackPassword = true
  await page.goto(inviteLink)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await setPassword(page)
  await expect(page.getByRole('alert')).toHaveText('Your verification session ended. Request a new link.')
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Request password recovery' })).toBeVisible()
  expect(mock.passwordTargets).toEqual([user.id])
  expect(mock.passwordSaved).toBe('')
  expect(mock.replacementPassword).toBe('replacement-unchanged')
})

test('an invalid callback cannot change the password of a signed-in employee', async ({ page }) => {
  const mock = await mockSupabase(page)
  await login(page)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.goto('/auth/recovery?code=synthetic-recovery-code&code=extra')
  await expect(page).toHaveURL('/auth/recovery')
  await expect(page.getByRole('alert')).toHaveText('This link is missing or invalid.')
  await expect(page.getByLabel('New password')).toHaveCount(0)
  expect(mock.passwordSaved).toBe('')
})

test.describe('Sprint 2 workspaces', () => {
  test.use({ timezoneId: 'Asia/Manila' })

  test('managing Strategist creates and edits a brand, flow, and flexible draft', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    await login(page)
    await expect(page.getByRole('link', { name: 'Harbor Studio' })).toBeVisible()
    await expect(page.getByText('Mountain Studio')).toHaveCount(0)
    await page.getByRole('link', { name: 'Brands', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill('  ')
    await page.getByRole('button', { name: 'Create brand' }).click()
    await expect(page.getByRole('alert')).toContainText('at least one non-whitespace character')
    expect(work.calls).toHaveLength(0)
    await page.getByLabel('Name', { exact: true }).fill(' Island Studio ')
    await page.getByRole('button', { name: 'Create brand' }).click()
    await expect(page.getByRole('heading', { name: 'Island Studio', exact: true })).toBeVisible()
    const editBrand = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Edit brand' }) })
    await editBrand.getByLabel('Name', { exact: true }).fill('Island Creative')
    await editBrand.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('heading', { name: 'Island Creative' })).toBeVisible()
    const createFlow = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Create flow' }) })
    await createFlow.getByLabel('Name', { exact: true }).fill('Launch series')
    await createFlow.getByRole('button', { name: 'Create flow' }).click()
    await expect(page.getByRole('heading', { name: 'Launch series' })).toBeVisible()
    const editFlow = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Edit flow' }) })
    await editFlow.getByLabel('Name', { exact: true }).fill('Launch sequence')
    await editFlow.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('heading', { name: 'Launch sequence' })).toBeVisible()
    await page.getByRole('button', { name: 'Create draft' }).click()
    await expect(page.getByRole('heading', { name: 'Untitled email' })).toBeVisible()
    await page.getByLabel('Title (optional)').fill('Launch announcement')
    await page.getByLabel('Brief (optional)').fill('  ')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('alert')).toContainText('or leave the field empty')
    expect(work.calls.some(call => call.name === 'update_email_draft')).toBe(false)
    await page.getByLabel('Brief (optional)').fill('Introduce the new collection.')
    await page.getByLabel('Deadline (optional, local time)').fill('2026-01-03T10:00')
    const expectedDeadline = await page.evaluate(() => new Date('2026-01-03T10:00').toISOString())
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('heading', { name: 'Launch announcement' })).toBeVisible()
    expect(work.emails.at(-1)?.deadline_at).toBe(expectedDeadline)
    await page.getByLabel('Title (optional)').clear()
    await page.getByLabel('Deadline (optional, local time)').clear()
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('heading', { name: 'Untitled email' })).toBeVisible()
    expect(work.emails.at(-1)).toMatchObject({ title: null, deadline_at: null, brief: 'Introduce the new collection.', version: 2 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('assigns and replaces future duties with shared versions and Designer separation', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    await login(page)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await page.goto(`/emails/${ids.email}`)
    await page.getByRole('combobox', { name: 'Duty', exact: true }).selectOption('designer')
    const selector = page.getByRole('combobox', { name: 'Staff member' })
    await selector.selectOption(staff[0].id)
    await page.getByRole('button', { name: 'Assign staff' }).click()
    await expect(page.getByText('Assignment saved.')).toBeVisible()
    await page.getByRole('combobox', { name: 'Duty', exact: true }).selectOption('design_approver')
    await expect(selector.getByRole('option', { name: /Alex Rivera/ })).toBeDisabled()
    await selector.selectOption(staff[1].id)
    await page.getByRole('button', { name: 'Assign staff' }).click()
    await expect(page.getByText('Assignment saved.')).toBeVisible()
    await page.getByRole('combobox', { name: 'Duty', exact: true }).selectOption('designer')
    await expect(selector.getByRole('option', { name: /Jamie Cruz/ })).toBeDisabled()
    await page.getByRole('button', { name: 'Next staff page' }).click()
    await selector.selectOption(staff[20].id)
    await page.getByRole('button', { name: 'Replace assignee' }).click()
    await expect(page.getByText('Assignment saved.')).toBeVisible()
    expect(work.calls.filter(call => call.name === 'set_email_assignment').map(call => call.body)).toEqual([
      { p_email: ids.email, p_duty: 'designer', p_user: staff[0].id, p_expected_version: 0 },
      { p_email: ids.email, p_duty: 'design_approver', p_user: staff[1].id, p_expected_version: 1 },
      { p_email: ids.email, p_duty: 'designer', p_user: staff[20].id, p_expected_version: 2 },
    ])
    expect(work.calls.some(call => call.name === 'assignment_staff' && call.body.p_after === staff[19].id)).toBe(true)
  })

  test('refetches on version conflict and requires a deliberate edit before retrying', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    work.conflictNextDraft = true
    await login(page)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await page.goto(`/emails/${ids.email}`)
    await page.getByLabel('Title (optional)').fill('My proposed title')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('alert')).toContainText('This record changed')
    await expect(page.getByRole('heading', { name: 'Updated elsewhere' })).toBeVisible()
    await expect(page.getByLabel('Title (optional)')).toHaveValue('My proposed title')
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(work.calls.filter(call => call.name === 'update_email_draft')).toHaveLength(1)
    await page.getByRole('button', { name: 'Load latest draft' }).click()
    await expect(page.getByLabel('Title (optional)')).toHaveValue('Updated elsewhere')
    await page.getByLabel('Title (optional)').fill('Reviewed title')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('heading', { name: 'Reviewed title' })).toBeVisible()
    expect(work.calls.filter(call => call.name === 'update_email_draft').map(call => call.body.p_expected_version)).toEqual([0, 1])
  })

  test('assigned employee sees only their duties and loses stale work after reassignment', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    work.assign(ids.otherEmail, 'copywriter', user.id)
    work.assign(ids.otherEmail, 'designer', staff[0].id)
    work.assign(ids.otherEmail, 'builder', user.id)
    work.emails[1].brief = 'A scoped brief'
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    await expect(page.getByText('A scoped brief')).toBeVisible()
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' })
    await expect(breadcrumb).toContainText('Mountain Studio')
    await expect(breadcrumb).toContainText('Private series')
    await expect(breadcrumb.getByRole('link')).toHaveCount(1)
    await expect(page.getByText('Copywriter', { exact: true })).toBeVisible()
    await expect(page.getByText('Designer', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
    expect(work.reads.some(call => call.name === 'email_flows' || call.name === 'brands')).toBe(false)
    expect(work.calls.some(call => call.name === 'assignment_staff')).toBe(false)
    await page.goto(`/emails/${ids.email}`)
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    await page.goto(`/emails/${ids.otherEmail}`)
    await expect(page.getByText('A scoped brief')).toBeVisible()
    work.assign(ids.otherEmail, 'copywriter', staff[1].id)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('Copywriter', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Builder', { exact: true })).toBeVisible()
    await expect(page.getByText('A scoped brief')).toBeVisible()
    work.assign(ids.otherEmail, 'builder', staff[0].id)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    await expect(page.getByText('A scoped brief')).toHaveCount(0)
    await page.getByRole('link', { name: 'Back to dashboard' }).click()
    await expect(page.getByText('No assigned emails on this page.')).toBeVisible()
  })

  test('Admin status grants no implicit work access', async ({ page }) => {
    const auth = await mockSupabase(page, { admin: true })
    await mockWork(page, user.id, () => auth.roles)
    await login(page)
    await expect(page.getByRole('link', { name: 'Accounts', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Brands' })).toHaveCount(0)
    await expect(page.getByText('No assigned emails on this page.')).toBeVisible()
    await page.goto(`/brands/${ids.brand}`)
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
    await page.goto(`/emails/${ids.email}`)
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
  })

  test('Strategist cannot browse another brand and can recover from a list error and page its own brands', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    const seed = work.brands[0]
    for (let index = 10; index < 30; index++) work.brands.push({
      ...seed,
      id: `e0000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `Managed brand ${index}`,
    })
    await login(page)
    await expect(page.getByRole('link', { name: 'Harbor Studio' })).toBeVisible()
    work.failNextRead = true
    await page.getByRole('link', { name: 'Brands', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveText('Records could not be loaded.')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('link', { name: 'Harbor Studio' })).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByRole('link', { name: 'Managed brand 29' })).toBeVisible()
    expect(work.reads.at(-1)?.query.get('id')).toBe(`gt.${work.brands[20].id}`)
    await page.getByRole('button', { name: 'Previous page' }).click()
    await expect(page.getByRole('link', { name: 'Harbor Studio' })).toBeVisible()
    for (const url of [`/brands/${ids.otherBrand}`, `/flows/${ids.otherFlow}`, `/emails/${ids.otherEmail}`]) {
      await page.goto(url)
      await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    }
  })
})

test.describe('Sprint 3 workflow', () => {
  async function confirm(page: Page, action: string, evidence?: string) {
    await page.getByRole('button', { name: action, exact: true }).click()
    if (evidence !== undefined) {
      await page.getByRole('region', { name: 'Workflow' }).getByRole('textbox').fill(evidence)
    }
    await page.getByRole('button', { name: `Confirm: ${action}`, exact: true }).click()
  }

  async function refresh(page: Page) {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }

  test('managing Strategist starts copy, reviews the latest copy, handles client revision, and records Check', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[0]
    email.brief = 'Use the synthetic brand voice.'
    email.deadline_at = '2026-12-09T02:00:00Z'
    for (const [index, duty] of ['copywriter', 'designer', 'design_approver', 'builder'].entries()) {
      work.assign(email.id, duty, staff[index].id)
    }
    await login(page)
    const queue = page.getByRole('heading', { name: 'Work queue' }).locator('..')
    await expect(queue.getByText('Your turn')).toBeVisible()
    await expect(queue.locator('time')).toHaveAttribute('datetime', email.deadline_at)
    await queue.getByRole('link', { name: 'Welcome email' }).click()
    const workflow = page.getByRole('region', { name: 'Workflow' })
    await confirm(page, 'Start copywriting')
    await expect(workflow.getByText('Waiting for Copywriter.')).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Duty', exact: true }).getByRole('option', { name: 'Copywriter' })).toHaveCount(0)
    work.record(email, 'submit_copy', staff[0].id, 'First draft')
    await refresh(page)
    await expect(workflow.getByText('First draft', { exact: true })).toBeVisible()
    await confirm(page, 'Request copy revision', 'Shorten the subject line.')
    await expect(workflow.getByText('Waiting for Copywriter.')).toBeVisible()
    work.record(email, 'submit_copy', staff[0].id, 'Revised copy')
    await refresh(page)
    await expect(workflow.getByText('Revised copy', { exact: true })).toBeVisible()
    const copyVersion = email.version
    await confirm(page, 'Approve copy')
    await expect(workflow.getByText('Waiting for Designer.')).toBeVisible()

    work.record(email, 'submit_design', staff[1].id, 'https://design.example.test/first')
    work.record(email, 'approve_design', staff[2].id)
    await refresh(page)
    await confirm(page, 'Record client pending', 'Awaiting client response.')
    await expect(page.getByText('Client approval · On hold')).toBeVisible()
    await confirm(page, 'Record client revision', 'Change the lead design.')
    await expect(workflow.getByText('Change the lead design.', { exact: true })).toBeVisible()
    await expect(workflow.getByRole('button', { name: 'Record client approval', exact: true })).toHaveCount(0)
    work.record(email, 'submit_design', staff[1].id, 'https://design.example.test/revised')
    const currentDesign = email.version
    work.record(email, 'approve_design', staff[2].id)
    await refresh(page)
    await expect(workflow.getByRole('link', { name: 'https://design.example.test/revised' })).toBeVisible()
    await confirm(page, 'Record client approval')
    await expect(workflow.getByText('Waiting for Builder.')).toBeVisible()
    work.record(email, 'complete_build', staff[3].id, 'Build ready.')
    await refresh(page)
    await confirm(page, 'Request build corrections', 'Correct the tracking code.')
    await expect(page.getByText('Build · Revision requested')).toBeVisible()
    work.record(email, 'complete_build', staff[3].id, 'Corrected build.')
    await refresh(page)
    await page.getByRole('button', { name: 'Pass Check', exact: true }).click()
    await page.getByLabel('I confirm the build passed Check.').check()
    await page.getByRole('button', { name: 'Confirm: Pass Check', exact: true }).click()
    await expect(page.getByText('Deployment · Pending')).toBeVisible()
    expect(work.calls.find(call => call.body.p_action === 'approve_copy')?.body.p_evidence_version).toBe(copyVersion)
    expect(work.calls.find(call => call.body.p_action === 'record_client_approval')?.body.p_evidence_version).toBe(currentDesign)
    expect(work.calls.find(call => call.body.p_action === 'pass_check')?.body.p_confirmed).toBe(true)
    const history = page.getByRole('region', { name: 'Activity history' })
    await expect(history.getByText('Correct the tracking code.', { exact: true })).toBeVisible()
    await history.getByRole('button', { name: 'Older activity' }).click()
    await expect(history.getByText('First draft', { exact: true })).toBeVisible()
  })

  test('assigned staff submit copy and revised design, with validated HTTPS evidence and scope', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[1]
    work.assign(email.id, 'copywriter', user.id)
    work.assign(email.id, 'designer', user.id)
    work.assign(email.id, 'design_approver', staff[1].id)
    work.record(email, 'start_copy', staff[0].id)
    await login(page)
    await expect(page.getByText('Your turn')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Welcome email' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Private email' }).click()
    await confirm(page, 'Submit copy', 'Synthetic copy')
    await expect(page.getByText('Waiting for Managing Strategist.')).toBeVisible()
    work.record(email, 'approve_copy', staff[0].id)
    await refresh(page)
    await confirm(page, 'Submit design', 'http://design.example.test/private')
    await expect(page.getByRole('alert')).toContainText('HTTPS design URL')
    expect(work.calls.some(call => call.body.p_action === 'submit_design')).toBe(false)
    await page.getByRole('region', { name: 'Workflow' }).getByRole('textbox').fill('https://design.example.test/private')
    await page.getByRole('button', { name: 'Confirm: Submit design' }).click()
    await expect(page.getByText('Waiting for Design Approver.')).toBeVisible()
    work.record(email, 'request_design_revision', staff[1].id, 'Move the heading.')
    await refresh(page)
    const workflow = page.getByRole('region', { name: 'Workflow' })
    await expect(workflow.getByText('Move the heading.')).toBeVisible()
    await confirm(page, 'Submit design', 'https://design.example.test/revised')
    await expect(workflow.getByRole('link', { name: 'https://design.example.test/revised' })).toBeVisible()
    expect(work.calls.filter(call => call.body.p_action === 'submit_design')).toHaveLength(2)
  })

  test('design approver can request revision and approve a new submission with its version', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[1]
    work.assign(email.id, 'design_approver', user.id)
    const first = work.record(email, 'submit_design', staff[0].id, 'https://design.example.test/first')
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    await confirm(page, 'Request design revision', 'Adjust spacing.')
    await expect(page.getByText('Design · Revision requested')).toBeVisible()
    const next = work.record(email, 'submit_design', staff[0].id, 'https://design.example.test/second')
    await refresh(page)
    await confirm(page, 'Approve design')
    await expect(page.getByText('Client approval · Pending')).toBeVisible()
    expect(work.calls.filter(call => call.name === 'transition_email').map(call => call.body.p_evidence_version))
      .toEqual([first.version, next.version])
  })

  test('Builder records completion and pending deployment, then confirms external deployment', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[1]
    work.assign(email.id, 'builder', user.id)
    work.record(email, 'record_client_approval', staff[0].id)
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    await confirm(page, 'Record build complete', 'Build complete in demonstration.')
    await expect(page.getByText('Waiting for Managing Strategist.')).toBeVisible()
    work.record(email, 'pass_check', staff[0].id)
    await refresh(page)
    await confirm(page, 'Record deployment pending', 'Waiting for scheduled window.')
    await expect(page.getByText('Workflow action recorded.')).toBeVisible()
    await page.getByRole('button', { name: 'Record deployment', exact: true }).click()
    await page.getByRole('button', { name: 'Confirm: Record deployment' }).click()
    expect(work.calls.some(call => call.body.p_action === 'record_deployed')).toBe(false)
    await page.getByLabel('I confirm the email was deployed externally.').check()
    await page.getByRole('button', { name: 'Confirm: Record deployment' }).click()
    await expect(page.getByText('Deployment recorded.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Record deployment', exact: true })).toHaveCount(0)
    expect(work.calls.find(call => call.body.p_action === 'record_deployed')?.body.p_confirmed).toBe(true)
  })

  test('an uncertain result retries identical input; stale versions and lost scope stop actions', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[1]
    work.assign(email.id, 'copywriter', user.id)
    work.record(email, 'start_copy', staff[0].id)
    work.workflowResponse = 'conflict'
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    await confirm(page, 'Submit copy', 'Stale copy')
    await expect(page.getByRole('alert')).toContainText('Review the latest state')
    work.workflowResponse = 'uncertain'
    await confirm(page, 'Submit copy', 'Reconciled copy')
    await expect(page.getByRole('alert')).toContainText('Retry the same request')
    await page.getByRole('button', { name: 'Retry same request' }).click()
    await expect(page.getByText('Workflow action recorded.')).toBeVisible()
    const writes = work.calls.filter(call => call.name === 'transition_email')
    expect(writes).toHaveLength(3)
    expect(writes[1].body).toEqual(writes[2].body)
    expect(writes[0].body.p_request_id).not.toBe(writes[1].body.p_request_id)
    expect(work.events.filter(event => event.action === 'submit_copy')).toHaveLength(1)
    work.record(email, 'request_copy_revision', staff[0].id, 'Try again.')
    await refresh(page)
    await page.getByRole('button', { name: 'Submit copy', exact: true }).click()
    await page.getByLabel('Copy text').fill('Unsent revision')
    work.assign(email.id, 'copywriter', staff[1].id)
    await page.getByRole('button', { name: 'Confirm: Submit copy' }).click()
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    await expect(page.getByText('Reconciled copy', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Submit copy', exact: true })).toHaveCount(0)
  })

  test('self-authored copy has no review actions for a managing Strategist', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    const email = work.emails[0]
    work.assign(email.id, 'copywriter', user.id)
    work.record(email, 'submit_copy', user.id, 'Self-authored synthetic copy')
    await login(page)
    await expect(page.getByText('Waiting for eligible review or current evidence')).toBeVisible()
    await page.getByRole('link', { name: 'Welcome email' }).click()
    await expect(page.getByText('Self-authored synthetic copy', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Approve copy', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Request copy revision', exact: true })).toHaveCount(0)
  })
})

test('Sprint 4 filters and counts only scoped work, resets paging, and clears revoked rows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const auth = await mockSupabase(page)
  const work = await mockWork(page, user.id, () => auth.roles)
  const waiting = work.emails[1]
  waiting.stage = 'client_approval'
  waiting.status = 'on_hold'
  work.assign(waiting.id, 'copywriter', user.id)

  for (let index = 1; index <= 21; index++) {
    const id = `e0000000-0000-4000-8000-${String(300 + index).padStart(12, '0')}`
    work.emails.push({ ...waiting, id, title: `Assigned build ${index}`, stage: 'build', status: 'in_progress' })
    work.assign(id, 'builder', user.id)
  }

  await login(page)
  const counts = page.locator('dl[aria-label="Work queue counts"]')
  const count = (label: string) => counts.locator('div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd')
  await expect(count('Visible emails')).toHaveText('22')
  await expect(count('In progress')).toHaveText('21')
  await expect(count('On hold')).toHaveText('1')
  await expect(page.getByRole('link', { name: 'Welcome email' })).toHaveCount(0)
  await expect(page.getByText('Waiting for Managing Strategist')).toBeVisible()
  await expect(page.getByText('Your turn').first()).toBeVisible()

  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('in_progress')
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('link', { name: 'Assigned build 21' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Stage', exact: true }).selectOption('client_approval')
  await expect(page.getByText('No emails match these filters.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous page' })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('on_hold')
  await expect(page.getByRole('link', { name: 'Private email' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Assigned build 21' })).toHaveCount(0)

  work.assign(waiting.id, 'copywriter', staff[0].id)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('No emails match these filters.')).toBeVisible()
  await expect(count('Visible emails')).toHaveText('21')
  await expect(count('On hold')).toHaveText('0')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByRole('link', { name: 'Assigned build 1', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Private email' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test.describe('Sprint 4 frontend integration', () => {
  const pdf = (name: string, data = 'synthetic content') => ({
    name, mimeType: 'application/pdf', buffer: Buffer.from(data),
  })

  test('search treats wildcards literally, pages by UUID, and follows a flow through scoped work', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    work.flows[1].name = 'Flow %_ blue'
    work.emails[0].title = 'Hidden %_ record'
    work.emails[1].title = 'Scoped %_ record'
    work.assign(ids.otherEmail, 'builder', user.id)
    for (let index = 1; index <= 20; index++) {
      const id = `e0000000-0000-4000-8000-${String(500 + index).padStart(12, '0')}`
      work.emails.push({ ...work.emails[1], id, title: `Assigned %_ ${index}` })
      work.assign(id, 'builder', user.id)
    }
    await login(page)
    const search = page.getByRole('region', { name: 'Search work' })
    const term = search.getByLabel('Search term')
    const searchButton = search.getByRole('button', { name: 'Search', exact: true })
    await term.fill('   ')
    await searchButton.click()
    await expect(search.getByRole('alert')).toContainText('1–200 characters')
    await term.fill('  %_  ')
    await searchButton.click()
    await expect(search.getByRole('link', { name: 'Scoped %_ record' })).toBeVisible()
    await expect(search.getByRole('link', { name: 'Hidden %_ record' })).toHaveCount(0)
    await search.getByRole('button', { name: 'Next page' }).click()
    await expect(search.getByRole('link', { name: 'Assigned %_ 20', exact: true })).toBeVisible()
    expect(work.calls.filter(call => call.name === 'search_work').at(-1)?.body).toMatchObject({
      p_kind: 'email', p_query: '%_', p_limit: 20, p_after: work.emails.at(-2)?.id,
    })
    await search.getByRole('combobox', { name: 'Search by' }).selectOption('flow')
    work.searchError = true
    await searchButton.click()
    await expect(search.getByRole('alert')).toContainText('Records could not be loaded')
    work.searchError = false
    await search.getByRole('button', { name: 'Try again' }).click()
    await search.getByRole('link', { name: 'Flow %_ blue' }).click()
    await expect(page).toHaveURL(new RegExp(`flow=${ids.otherFlow}`))
    await expect(page.getByText('Showing the selected flow.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Scoped %_ record' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Hidden %_ record' })).toHaveCount(0)
  })

  test('managing Strategist archives and restores with current versions and preserved history', async ({ page }) => {
    const auth = await mockSupabase(page)
    auth.roles = ['strategist']
    const work = await mockWork(page, user.id, () => auth.roles)
    work.record(work.emails[0], 'record_deployed', staff[0].id)
    work.record(work.emails[1], 'record_deployed', staff[1].id)
    work.assign(ids.otherEmail, 'builder', user.id)
    await login(page)
    await page.getByRole('link', { name: 'Completed', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Private email' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Welcome email' }).click()
    await expect(page.getByRole('button', { name: 'Upload attachment' })).toHaveCount(0)
    work.archiveConflict = true
    await page.getByRole('button', { name: 'Archive email' }).click()
    await page.getByRole('button', { name: 'Confirm archive' }).click()
    await expect(page.getByRole('alert')).toContainText('This record changed')
    await page.getByRole('button', { name: 'Archive email' }).click()
    await page.getByRole('button', { name: 'Confirm archive' }).click()
    await expect(page.getByText('Email archived.', { exact: true })).toBeVisible()
    await expect(page.getByText('Deployment · Deployed · Archived')).toBeVisible()
    const history = page.getByRole('region', { name: 'Activity history' })
    await expect(history.getByText('Email archived', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Archive', exact: true }).click()
    await page.getByRole('link', { name: 'Welcome email' }).click()
    await page.getByRole('button', { name: 'Restore to completed' }).click()
    await page.getByRole('button', { name: 'Confirm restore' }).click()
    await expect(page.getByText('Email restored to completed.', { exact: true })).toBeVisible()
    await expect(history.getByText('Email restored', { exact: true })).toBeVisible()
    expect(work.emails[0]).toMatchObject({ status: 'deployed', archived_at: null, version: 4 })
    expect(work.calls.filter(call => call.name === 'set_email_archive').map(call => call.body)).toEqual([
      { p_email: ids.email, p_expected_version: 1, p_archive: true },
      { p_email: ids.email, p_expected_version: 2, p_archive: true },
      { p_email: ids.email, p_expected_version: 3, p_archive: false },
    ])
  })

  test('ordinary assignee loses archived detail and history on an existing session', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    work.assign(ids.otherEmail, 'builder', user.id)
    work.record(work.emails[1], 'record_deployed', staff[0].id, 'Scoped deployment event')
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    await expect(page.getByText('Scoped deployment event', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Completed', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Archive email' })).toHaveCount(0)
    work.emails[1].archived_at = new Date().toISOString()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    await expect(page.getByText('Scoped deployment event')).toHaveCount(0)
    await page.goto('/archive')
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  })

  test('uploads raw bytes with filename encoding, validates files, and downloads through the authenticated gateway', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    work.assign(ids.otherEmail, 'builder', user.id)
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    const attachments = page.getByRole('region', { name: 'Attachments' })
    const input = attachments.getByLabel('Choose attachment')
    const upload = attachments.getByRole('button', { name: 'Upload attachment' })
    await input.setInputFiles({ ...pdf('bad.png'), mimeType: 'text/html' })
    await upload.click()
    await expect(attachments.getByRole('alert')).toContainText('matching type')
    await input.setInputFiles({ ...pdf('large.pdf'), buffer: Buffer.alloc(10_000_001) })
    await upload.click()
    await expect(attachments.getByRole('alert')).toContainText('10 MB')
    expect(work.transfers).toHaveLength(0)
    work.uploadMode = 'invalid'
    await input.setInputFiles(pdf('bad.pdf'))
    await upload.click()
    await expect(attachments.getByRole('alert')).toContainText('server rejected')
    const file = pdf('Café 100%.pdf')
    let release!: () => void
    work.holdUpload = new Promise<void>(resolve => { release = resolve })
    try {
      await input.setInputFiles(file)
      await upload.click()
      await expect(attachments.getByRole('progressbar', { name: 'Upload progress' })).toBeVisible()
      await expect.poll(() => work.transfers.length).toBe(2)
    } finally {
      release()
    }
    await expect(attachments.getByText('Attachment uploaded.', { exact: true })).toBeVisible()
    expect(work.transfers.at(-1)).toEqual({
      operation: 'upload', id: ids.otherEmail, header: 'Caf%C3%A9%20100%25.pdf', mediaType: 'application/pdf', bytes: file.buffer.length,
    })
    const downloadButton = attachments.getByRole('button', { name: 'Download Café 100%.pdf' })
    const downloadEvent = page.waitForEvent('download')
    await downloadButton.click()
    expect((await downloadEvent).suggestedFilename()).toBe(file.name)
    work.denyDownload = true
    await downloadButton.click()
    await expect(attachments.getByRole('alert')).toContainText('no longer available')
  })

  test('refetches finalized files on an uncertain upload and checks again before any retry', async ({ page }) => {
    const auth = await mockSupabase(page)
    const work = await mockWork(page, user.id, () => auth.roles)
    work.assign(ids.otherEmail, 'builder', user.id)
    await login(page)
    await page.getByRole('link', { name: 'Private email' }).click()
    const attachments = page.getByRole('region', { name: 'Attachments' })
    const input = attachments.getByLabel('Choose attachment')
    const upload = attachments.getByRole('button', { name: 'Upload attachment' })
    work.uploadMode = 'lost-finalized'
    await input.setInputFiles(pdf('first.pdf'))
    await upload.click()
    await expect(attachments.getByText(/matching finalized attachment was found/)).toBeVisible()
    await expect(attachments.getByRole('button', { name: 'Download first.pdf' })).toBeVisible()
    await expect(attachments.getByRole('button', { name: 'Retry upload' })).toHaveCount(0)
    expect(work.transfers).toHaveLength(1)

    work.uploadMode = 'lost-unwritten'
    await input.setInputFiles(pdf('second.pdf'))
    await upload.click()
    await expect(attachments.getByRole('alert')).toContainText('Upload could not be confirmed')
    const readsBeforeRetry = work.reads.length
    await attachments.getByRole('button', { name: 'Retry upload' }).click()
    await expect(attachments.getByRole('button', { name: 'Download second.pdf' })).toBeVisible()
    expect(work.reads.slice(readsBeforeRetry).some(row => row.name === 'email_attachments' &&
      row.query.get('display_name') === 'eq.second.pdf' && row.query.get('finalized_at') === 'not.is.null')).toBe(true)
    expect(work.transfers).toHaveLength(3)

    work.assign(ids.otherEmail, 'builder', staff[0].id)
    await attachments.getByRole('button', { name: 'Download second.pdf' }).click()
    await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Attachments' })).toHaveCount(0)
  })
})
