import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'

const { worker, outsider, emailId, publishableKey } = JSON.parse(await readFile('/dev/stdin', 'utf8'))
const origin = 'http://127.0.0.1:4173'
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  stdio: 'ignore',
  env: { ...process.env, VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey },
})
let browser
let phase = 'start frontend'
let secondary
try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 50) throw new Error('Frontend did not start.')
    if ((await fetch(origin).catch(() => null))?.ok) break
    await delay(200)
  }
  browser = await chromium.launch()
  const context = await browser.newContext()
  const first = await context.newPage()

  async function login(page, account) {
    await page.getByLabel('Work email').fill(account.email)
    await page.getByLabel('Password', { exact: true }).fill(account.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 12000 })
  }

  const record = origin + '/emails/' + emailId
  const work = page => page.getByRole('heading', { name: 'Recovery email', exact: true })
  phase = 'worker login and protected record'
  await first.goto(origin)
  await login(first, worker)
  await first.goto(record)
  await expect(work(first)).toBeVisible({ timeout: 12000 })
  phase = 'second tab session establishment'
  secondary = await context.newPage()
  await secondary.goto(record)
  await expect(work(secondary)).toBeVisible({ timeout: 15000 })
  phase = 'cross tab sign out clears protected content'
  await first.bringToFront()
  await first.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(secondary.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible({ timeout: 12000 })
  await expect(work(secondary)).toHaveCount(0)
  phase = 'cross tab account switch keeps former record denied'
  await login(first, outsider)
  await expect(secondary.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({ timeout: 12000 })
  await secondary.goto(record)
  await expect(secondary.getByRole('heading', { name: 'Record unavailable' })).toBeVisible({ timeout: 12000 })
  await expect(work(secondary)).toHaveCount(0)
  console.log('all cross tab checks passed')
} catch {
  const state = await secondary?.evaluate(() => {
    if (document.body.innerText.includes('Checking session')) return 'pending session'
    if (document.body.innerText.includes('Checking account access')) return 'pending access'
    if (document.querySelector('input[type=password]')) return 'sign in form'
    if (document.body.innerText.includes('Record unavailable')) return 'record denied'
    return 'other view'
  }).catch(() => 'unavailable view')
  console.log(phase + (state ? ' with ' + state : ''))
  process.exitCode = 1
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
}
