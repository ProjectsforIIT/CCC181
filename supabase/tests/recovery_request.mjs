import { setTimeout as sleep } from 'node:timers/promises'

export async function requestRecovery(send, { invitationCooldownMs = 0, wait = sleep } = {}) {
  const response = await send()
  // GoTrue uses the same cooldown for generation of an invitation magic link and recovery.
  if (invitationCooldownMs > 0 && response.status === 429 && response.code === 'over_email_send_rate_limit') {
    await wait(invitationCooldownMs)
    return send()
  }
  return response
}
