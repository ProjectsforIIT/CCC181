import { createHmac, randomBytes } from 'node:crypto'
import { get } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from '@playwright/test'

function captureInvite(email, delivery) {
  const url = new URL('/capture', 'https://127.0.0.1:54443')
  url.searchParams.set('email', email)
  return new Promise((resolve, reject) => {
    const request = get(url, {
      ca: delivery.ca, timeout: 5000, headers: { Authorization: 'Bearer ' + delivery.key },
    }, async response => {
      try {
        if (response.statusCode !== 200) throw new Error('Local mail capture failed.')
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        resolve(JSON.parse(Buffer.concat(chunks)).url)
      } catch (error) {
        reject(error)
      }
    })
    request.on('timeout', () => request.destroy(new Error('Local mail capture timed out.')))
    request.on('error', reject)
  })
}

function totp(key) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const digest = createHmac('sha1', Buffer.from(key, 'hex')).update(counter).digest()
  const offset = digest.at(-1) & 15
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}

export async function verifyIdentity({ browser, appOrigin, signIn, admin, delivery, setPhase }) {
  const operator = await browser.newPage()
  setPhase('Admin signs in and steps up using the approved factor')
  await operator.goto(appOrigin)
  await signIn(operator, admin)
  await operator.getByRole('link', { name: 'Accounts', exact: true }).click()
  await expect(operator.getByRole('heading', { name: 'Verify administrator access' })).toBeVisible()
  const nextStep = Math.max((admin.firstStep + 1) * 30000, Date.now())
  const remaining = 30000 - nextStep % 30000
  await delay(Math.max(0, nextStep - Date.now()) + (remaining < 4000 ? remaining + 300 : 300))
  await operator.getByLabel('Authenticator code').fill(totp(admin.key))
  await operator.getByRole('button', { name: 'Verify code' }).click()
  await expect(operator.getByRole('heading', { name: 'Invite an employee' })).toBeVisible()

  setPhase('Admin invites a synthetic employee through the real browser')
  const employee = { email: 'browser-invited@example.test', password: 'Synthetic!9' + randomBytes(12).toString('hex') }
  const displayName = 'Sprint Five Invited Employee'
  await operator.getByLabel('Display name').fill(displayName)
  await operator.getByLabel('Work email').fill(employee.email)
  await operator.getByRole('button', { name: 'Send invitation' }).click()
  await expect(operator.getByText(employee.email, { exact: true })).toBeVisible()
  const invite = new URL(await captureInvite(employee.email, delivery))
  if (invite.origin !== appOrigin || invite.pathname !== '/auth/invite') throw new Error('Unexpected invitation target.')

  setPhase('employee activates from captured invitation and signs in again')
  const page = await browser.newPage()
  await page.goto(invite.href)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await page.getByLabel('New password', { exact: true }).fill(employee.password)
  await page.getByLabel('Confirm password', { exact: true }).fill(employee.password)
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signIn(page, employee)

  setPhase('existing employee browser session reflects grant revoke and deactivation')
  await operator.reload()
  await operator.getByRole('button', { name: 'Grant Strategist for ' + displayName }).click()
  await expect(operator.getByRole('button', { name: 'Revoke Strategist for ' + displayName })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: 'Brands', exact: true })).toBeVisible()
  await operator.getByRole('button', { name: 'Revoke Strategist for ' + displayName }).click()
  await expect(operator.getByRole('button', { name: 'Grant Strategist for ' + displayName })).toBeVisible()
  await page.goto(appOrigin + '/brands')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  operator.once('dialog', dialog => dialog.accept())
  await operator.getByRole('button', { name: 'Deactivate ' + displayName }).click()
  await expect(operator.getByRole('button', { name: 'Deactivate ' + displayName })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Account access unavailable' })).toBeVisible()
}
