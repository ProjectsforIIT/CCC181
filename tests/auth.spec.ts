import { expect, test } from '@playwright/test'

const authOrigin = 'http://127.0.0.1:54321'
const email = 'member@example.test'
const password = 'synthetic-example-only'
const user = {
  id: 'b47fefb4-dd04-4432-8967-c248b83ad1fb',
  email,
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}

test.beforeEach(async ({ page }) => {
  await page.route(`${authOrigin}/auth/v1/token?grant_type=password`, async (route) => {
    const credentials = route.request().postDataJSON()
    if (credentials.email !== email || credentials.password !== password) {
      await route.fulfill({
        status: 400,
        json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' },
      })
      return
    }
    const exp = Math.floor(Date.now() / 1000) + 3600
    const payload = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')
    await route.fulfill({
      json: {
        access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.c3ludGhldGlj`,
        expires_in: 3600,
        token_type: 'bearer',
        refresh_token: 'synthetic-refresh-token',
        user,
      },
    })
  })
  await page.route(`${authOrigin}/auth/v1/logout?scope=local`, (route) => route.fulfill({ status: 204 }))
})

test('anonymous visitors to deep links are sent to sign-in', async ({ page }) => {
  await page.goto('/emails/synthetic')
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible()
})

test('invalid sign-in stays on the form', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill('incorrect')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Sign-in failed. Check your credentials and try again.')
  await expect(page).toHaveURL('/login')
})

test('a synthetic session survives refresh and logout clears protected navigation', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await page.goto('/emails/synthetic')
  await expect(page.getByRole('heading', { name: 'Email workspace' })).toBeVisible()
  for (const name of ['Brief', 'Deadline', 'Assignments']) {
    await expect(page.getByRole('region', { name })).toContainText('Placeholder')
  }
  await page.goto('/admin/users')
  await expect(page.getByRole('heading', { name: 'Account management unavailable' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/dashboard')
  await expect(page).toHaveURL('/login')
})
