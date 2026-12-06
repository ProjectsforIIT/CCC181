import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { verifyIdentity } from './sprint-5-identity.mjs'
import { verifyWorkflow } from './sprint-5-workflow.mjs'

const appOrigin = 'http://127.0.0.1:4173'
const apiOrigin = 'http://127.0.0.1:54321'
const { publishableKey, worker, outsider, manager, contributor, title, emailId, admin, delivery } = JSON.parse(await readFile('/dev/stdin', 'utf8'))
if (!/^sb_publishable_[\w-]+$/.test(publishableKey)) throw new Error('Expected a local publishable key.')

let vite
let phase = 'start Vite'
let browser

async function startFrontend() {
  vite = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4173', '--strictPort',
  ], {
    stdio: 'ignore',
    env: { ...process.env, VITE_SUPABASE_URL: apiOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey },
  })
  for (let attempt = 0; ; attempt++) {
    if (vite.exitCode !== null || attempt === 50) throw new Error('Vite failed to start.')
    const response = await fetch(appOrigin, { signal: AbortSignal.timeout(500) }).catch(() => null)
    if (response?.ok) return
    await delay(200)
  }
}

async function stopFrontend() {
  if (vite?.exitCode !== null) return
  const exited = once(vite, 'exit')
  vite.kill()
  await exited
}

try {
  await startFrontend()
  browser = await chromium.launch()
  const page = await browser.newPage({ acceptDownloads: true })

  async function signIn(page, account) {
    await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible()
    await page.getByLabel('Work email').fill(account.email)
    await page.getByLabel('Password', { exact: true }).fill(account.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  }

  phase = 'assigned employee signs in through real Auth and opens scoped work'
  await page.goto(appOrigin)
  await signIn(page, worker)
  phase = 'keyboard bypass focuses the workspace main landmark'
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to main content' })
  await expect(skip).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()

  await page.getByRole('link', { name: title, exact: true }).click()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()

  phase = 'second tab loads the shared employee session'
  const previousTab = await page.context().newPage()
  await previousTab.goto(appOrigin)
  await expect(previousTab.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  phase = 'second tab opens the assigned email from its dashboard'
  await previousTab.getByRole('link', { name: title, exact: true }).click()
  await expect(previousTab.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await page.bringToFront()

  phase = 'browser uploads and downloads exact bytes through Edge and Storage'
  const attachments = page.getByRole('region', { name: 'Attachments' })
  const bytes = Buffer.from('%PDF-1.4\nsynthetic browser fixture\n%%EOF\n')
  const filename = 'Sprint 5 fixture.pdf'
  await attachments.getByLabel('Choose attachment').setInputFiles({
    name: filename, mimeType: 'application/pdf', buffer: bytes,
  })
  await attachments.getByRole('button', { name: 'Upload attachment' }).click()
  await expect(attachments.getByText('Attachment uploaded.', { exact: true })).toBeVisible()
  phase = 'attachment survives replacement of the isolated frontend process'
  const previousPid = vite.pid
  await stopFrontend()
  await startFrontend()
  expect(vite.pid).not.toBe(previousPid)
  await page.reload()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    attachments.getByRole('button', { name: 'Download ' + filename }).click(),
  ])
  expect(download.suggestedFilename()).toBe(filename)
  expect(await readFile(await download.path())).toEqual(bytes)

  phase = 'first tab signs out and signs in as unassigned employee'
  await page.bringToFront()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signIn(page, outsider)
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0)
  phase = 'unassigned employee direct request returns no record'
  const denied = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.origin === apiOrigin && url.pathname === '/rest/v1/emails' &&
      url.searchParams.get('id') === 'eq.' + emailId
  })
  await page.goto(appOrigin + '/emails/' + emailId)
  const result = await denied
  expect(result.status()).toBe(200)
  expect(await result.json()).toEqual([])
  await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
  await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Download ' + filename })).toHaveCount(0)
  phase = 'browser history retains current account scope'
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Assigned work' })).toBeVisible()
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0)
  phase = 'previous tab cannot recover protected content after account switch'
  await previousTab.bringToFront()
  await previousTab.goto(appOrigin + '/emails/' + emailId)
  await expect(previousTab.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()
  await expect(previousTab.getByRole('button', { name: 'Download ' + filename })).toHaveCount(0)
  await previousTab.close()
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Record unavailable' })).toBeVisible()

  await verifyWorkflow({
    browser, appOrigin, signIn, accounts: { worker, outsider, manager, contributor },
    setPhase: name => { phase = name },
  })
  await verifyIdentity({ browser, appOrigin, signIn, admin, delivery, setPhase: name => { phase = name } })
} catch {
  process.stderr.write('Browser verification failed during: ' + phase + '\n')
  process.exitCode = 1
} finally {
  await browser?.close()
  await stopFrontend()
}
