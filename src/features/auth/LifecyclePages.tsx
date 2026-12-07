import type { Session } from '@supabase/supabase-js'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/ui/button'
import { updateCallbackPassword, type AppSupabaseClient } from '../../lib/supabase'
import { acceptInvitation } from '../identity/api'
import type { CapturedCallback } from './callback-link'

const field = 'mt-1 block w-full rounded-md border border-line p-2.5'
const link = 'text-sm text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const invitationField = field + ' focus-visible:outline-2 focus-visible:outline-accent'

const noticeStyles = {
  loading: 'border-line bg-page text-muted',
  success: 'border-accent/20 bg-accent/5 text-accent',
  error: 'border-red-200 bg-red-50 text-red-800',
}

function InvitationNotice({ tone, children }: { tone: keyof typeof noticeStyles; children: ReactNode }) {
  return <p role={tone === 'error' ? 'alert' : 'status'}
    className={`rounded-lg border px-4 py-3 text-sm leading-relaxed ${noticeStyles[tone]}`}>{children}</p>
}

function AuthCard({ title, branded = false, description, children }: {
  title: string; branded?: boolean; description?: string; children: ReactNode
}) {
  if (branded) {
    return (
      <main className="grid min-h-dvh place-items-center px-4 py-8 sm:px-6">
        <section aria-labelledby="invitation-title"
          className="w-full max-w-md rounded-2xl border border-line border-t-4 border-t-accent bg-white p-6 shadow-sm sm:p-8">
          <header className="mb-6 space-y-2">
            <p className="text-sm font-semibold text-accent">JH Studios</p>
            <h1 id="invitation-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            {description && <p className="text-sm leading-relaxed text-muted">{description}</p>}
          </header>
          <div className="space-y-4">{children}</div>
          <div className="mt-6 border-t border-line pt-5 text-center">
            <Link className={`${link} font-semibold`} to="/login">Back to sign in</Link>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center px-5 py-10">
      <section className="space-y-4 rounded-xl border border-line bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children}
        <Link className={link} to="/login">Back to sign in</Link>
      </section>
    </main>
  )
}

export function ForgotPassword({ client }: { client: AppSupabaseClient }) {
  const [state, setState] = useState<'ready' | 'sending' | 'sent' | 'failed'>('ready')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    setState('sending')
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('/auth/recovery', window.location.origin).href,
      })
      // Keep account existence private, including provider-specific rejection codes.
      setState(error && error.status && error.status >= 500 ? 'failed' : 'sent')
    } catch {
      setState('failed')
    }
  }

  return (
    <AuthCard title="Reset your password">
      <p className="text-sm text-muted">Open the recovery link in this browser.</p>
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm font-semibold">Work email
          <input className={field} name="email" type="email" autoComplete="email" required />
        </label>
        <Button type="submit" disabled={state === 'sending'}>Send recovery link</Button>
      </form>
      {state === 'sent' && <p role="status">If the account is eligible, a recovery link will be sent.</p>}
      {state === 'failed' && <p role="alert">Recovery is temporarily unavailable. Try again.</p>}
    </AuthCard>
  )
}

export function LifecycleCallback({ client, callback, kind }: {
  client: AppSupabaseClient; callback: CapturedCallback; kind: 'invite' | 'recovery'
}) {
  const navigate = useNavigate()
  const [ready, setReady] = useState(callback.kind === kind)
  const [verifiedSession, setVerifiedSession] = useState<Pick<Session, 'access_token' | 'expires_at'> | null>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [already, setAlready] = useState(false)

  async function verifyLink() {
    const proof = callback.take(kind)
    if (!proof) {
      setReady(false)
      return
    }
    setReady(false)
    setBusy(true)
    try {
      if (proof.kind === 'invite') {
        const session = await acceptInvitation(client, proof.invite, proof.proof)
        if (session) setVerifiedSession({ access_token: session.access_token, expires_at: session.expires_at })
        else setAlready(true)
      } else {
        let recoveryToken: string | undefined
        const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') recoveryToken = session?.access_token
        })
        try {
          const { data, error } = await client.auth.exchangeCodeForSession(proof.code, { flowId: proof.flowId })
          if (error || !data.session) throw new Error('Recovery session unavailable')
          if (recoveryToken !== data.session.access_token) {
            await client.auth.signOut({ scope: 'local' })
            throw new Error('Unexpected session type')
          }
          setVerifiedSession({ access_token: data.session.access_token, expires_at: data.session.expires_at })
        } finally {
          subscription.unsubscribe()
        }
      }
    } catch {
      setMessage(kind === 'invite' ? 'This invitation is unavailable. It may have expired or been cancelled. Ask an administrator for a new link.'
        : 'This recovery link could not be verified. Request a new link in this browser.')
    } finally {
      setBusy(false)
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    setMessage('')
    if (password !== form.get('confirmation')) {
      setMessage('The passwords do not match.')
      return
    }
    setBusy(true)
    try {
      if (!verifiedSession || !await updateCallbackPassword(verifiedSession, password)) {
        setVerifiedSession(null)
        setMessage('Your verification session ended. Request a new link.')
        return
      }
      void navigate('/dashboard', { replace: true })
    } catch {
      setMessage('Password could not be saved. Check the password requirements and try again.')
    } finally {
      setBusy(false)
    }
  }

  const invitation = kind === 'invite'
  const missingLink = !ready && !busy && !verifiedSession && !message && !already

  return (
    <AuthCard
      branded={invitation}
      title={invitation ? (verifiedSession ? 'Set up your password' : 'Accept your invitation') : 'Choose a new password'}
      description={invitation ? (verifiedSession
        ? 'Choose a unique password and enter it twice to finish setting up your account.'
        : ready ? 'Accept your invitation to set a password for your JH Studios workspace.' : undefined)
        : undefined}
    >
      {ready && <Button className={invitation ? 'w-full' : undefined} type="button" onClick={() => void verifyLink()}>
        {invitation ? 'Accept invitation' : 'Verify recovery link'}
      </Button>}
      {missingLink && (invitation
        ? <InvitationNotice tone="error">This invitation link is missing, invalid, or expired. Ask an administrator for a new link.</InvitationNotice>
        : <p role="alert">This link is missing or invalid.</p>)}
      {busy && !verifiedSession && (invitation
        ? <InvitationNotice tone="loading">Verifying your invitation…</InvitationNotice>
        : <p role="status">Verifying link…</p>)}
      {already && <InvitationNotice tone="success">This invitation was already accepted. Sign in or reset your password.</InvitationNotice>}
      {verifiedSession && (
        <>
          {invitation && <InvitationNotice tone="success">Invitation verified.</InvitationNotice>}
          <form onSubmit={savePassword}>
            <fieldset disabled={invitation && busy} className="space-y-4">
              <label className="block text-sm font-semibold">New password
                <input className={invitation ? invitationField : field} name="password" type="password" autoComplete="new-password" required />
              </label>
              <label className="block text-sm font-semibold">Confirm password
                <input className={invitation ? invitationField : field} name="confirmation" type="password" autoComplete="new-password" required />
              </label>
              <Button type="submit" className={invitation ? 'w-full' : undefined} disabled={busy}>
                {invitation && busy ? 'Saving password…' : 'Save password'}
              </Button>
            </fieldset>
          </form>
        </>
      )}
      {message && (invitation ? <InvitationNotice tone="error">{message}</InvitationNotice>
        : <p role="alert" className="text-sm text-red-800">{message}</p>)}
      {!ready && !busy && !verifiedSession && (kind === 'recovery' || already || verifiedSession === null) &&
        <p><Link className={link} to="/auth/forgot-password">Request password recovery</Link></p>}
    </AuthCard>
  )
}
