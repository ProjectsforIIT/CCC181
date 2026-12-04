import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { Button } from '../../components/ui/button'
import type { AppSupabaseClient } from '../../lib/supabase'

export function AdminMfa({ client, aal2 }: { client: AppSupabaseClient; aal2: boolean }) {
  const [factorId, setFactorId] = useState<string | null>()
  const [listError, setListError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (aal2) return
    let current = true
    void client.auth.mfa.listFactors().then(({ data, error }) => {
      if (!current) return
      if (error) setListError(true)
      else setFactorId(data.totp[0]?.id ?? null)
    }).catch(() => { if (current) setListError(true) })
    return () => { current = false }
  }, [aal2, attempt, client])

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!factorId) return
    const form = event.currentTarget
    const code = String(new FormData(form).get('code')).trim()
    setBusy(true)
    setError('')
    try {
      const result = await client.auth.mfa.challengeAndVerify({ factorId, code })
      if (result.error) throw result.error
    } catch {
      form.reset()
      setError('Verification failed. Enter a current code from your authenticator.')
    } finally {
      setBusy(false)
    }
  }

  if (aal2) return <Navigate replace to="/admin/users" />
  return (
    <section className="max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">Verify administrator access</h1>
      <p className="text-sm text-muted">Use an authenticator app to verify this session before managing accounts.</p>
      {listError && <>
        <p role="alert">Authenticator setup could not be loaded.</p>
        <Button onClick={() => { setListError(false); setAttempt(value => value + 1) }}>Try again</Button>
      </>}
      {!listError && factorId === undefined && <p role="status">Checking your authenticators…</p>}
      {factorId === null && (
        <p role="alert">No verified authenticator is available. Contact your authorized operator for MFA recovery.</p>
      )}
      {factorId && (
        <form className="space-y-4" onSubmit={verify}>
          <label className="block text-sm font-semibold">Authenticator code
            <input className="mt-1 block rounded-md border border-line p-2.5" name="code" autoComplete="one-time-code"
              type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
          </label>
          <Button type="submit" disabled={busy}>Verify code</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <p><Link to="/dashboard" className="text-sm text-accent underline">Back to dashboard</Link></p>
    </section>
  )
}
