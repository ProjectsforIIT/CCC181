export type CallbackProof =
  | { kind: 'invite'; invite: string; proof: string }
  | { kind: 'recovery'; code: string; flowId?: string }

export function captureCallback(location: Location, history: History) {
  let proof: CallbackProof | undefined
  if (location.pathname === '/auth/invite' || location.pathname === '/auth/recovery') {
    const { search, hash } = location
    const query = new URLSearchParams(search)
    const fragment = new URLSearchParams(hash.slice(1))
    if (search || hash) history.replaceState(history.state, '', location.pathname)

    if (location.pathname === '/auth/invite' && !search && [...fragment].length === 2) {
      const invite = fragment.get('invite') ?? ''
      const token = fragment.get('proof') ?? ''
      if (/^[0-9a-f]{64}$/.test(invite) && /^[A-Za-z0-9_-]{32,256}$/.test(token)) {
        proof = { kind: 'invite', invite, proof: token }
      }
    } else if (location.pathname === '/auth/recovery' && !hash) {
      const code = query.get('code') ?? ''
      const flowId = query.get('sb_flow_id')
      if (/^[A-Za-z0-9_-]{1,256}$/.test(code) &&
          [...query].length === (flowId === null ? 1 : 2) &&
          (flowId === null || /^[A-Za-z0-9_-]{8,64}$/.test(flowId))) {
        proof = { kind: 'recovery', code, flowId: flowId ?? undefined }
      }
    }
  }

  return {
    kind: proof?.kind,
    take(kind: CallbackProof['kind']) {
      if (proof?.kind !== kind) return undefined
      const captured = proof
      proof = undefined
      return captured
    },
  }
}

export type CapturedCallback = ReturnType<typeof captureCallback>
