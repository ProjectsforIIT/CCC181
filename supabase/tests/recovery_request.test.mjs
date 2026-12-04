import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestRecovery } from './recovery_request.mjs'

const rateLimited = { status: 429, code: 'over_email_send_rate_limit' }

test('pending invitation recovery waits out the provider cooldown and retries once', async () => {
  const attemptsAt = []
  let now = 0
  const response = await requestRecovery(async () => {
    attemptsAt.push(now)
    return now < 1000 ? rateLimited : { status: 200 }
  }, {
    invitationCooldownMs: 1000,
    wait: async duration => { now += duration },
  })
  assert.deepEqual(attemptsAt, [0, 1000])
  assert.deepEqual(response, { status: 200 })
})

test('normal recovery and unrelated failures do not retry', async () => {
  for (const [response, invitationCooldownMs] of [
    [{ status: 200 }, 1000], [{ status: 500 }, 1000], [{ status: 429, code: 'over_request_rate_limit' }, 1000],
    [rateLimited, 0],
  ]) {
    let attempts = 0
    assert.deepEqual(await requestRecovery(async () => {
      attempts++
      return response
    }, { invitationCooldownMs, wait: () => assert.fail('Unexpected wait') }), response)
    assert.equal(attempts, 1)
  }
})

test('a second cooldown rejection is returned as a failure without another retry', async () => {
  let attempts = 0
  const response = await requestRecovery(async () => {
    attempts++
    return rateLimited
  }, { invitationCooldownMs: 1000, wait: async () => {} })
  assert.equal(attempts, 2)
  assert.deepEqual(response, rateLimited)
})
