import { useEffect, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import type { AppSupabaseClient } from '../../lib/supabase'
import { lifecycle, LifecycleAccessDenied, type AdminAction, type Invitation } from './api'

const accountList = z.object({ accounts: z.array(z.object({
  userId: z.string(), displayName: z.string(), active: z.boolean(), roles: z.array(z.string()),
})) })
const invitationList = z.object({ invitations: z.array(z.object({
  id: z.string(), email: z.string(), state: z.string(), expiresAt: z.string().nullable(),
})) })
const pageSize = 100
const mutationMessages: Record<AdminAction['action'], string> = {
  invite: 'Invitation sent.',
  resend: 'New invitation sent.',
  cancel: 'Invitation cancelled.',
  remove_invitation: 'Invitation removed.',
  deactivate: 'Account deactivated.',
  reactivate: 'Account reactivated. The employee must sign in again.',
  grant_strategist: 'Strategist access granted.',
  revoke_strategist: 'Strategist access revoked.',
}
const field = 'mt-1 block w-full rounded-md border border-line p-2.5'
const invitationStates: Record<string, string> = {
  accepted: 'Accepted', cancelled: 'Cancelled', failed: 'Delivery failed', preparing: 'Preparing', ready: 'Ready',
}

function invitationState(invitation: Invitation) {
  if (invitation.state === 'ready' && invitation.expiresAt && Date.parse(invitation.expiresAt) <= Date.now()) {
    return 'Expired'
  }
  return invitationStates[invitation.state] ?? 'Unknown'
}

export function AccountManagement({ client, token, onAccessDenied }: {
  client: AppSupabaseClient; token: string; onAccessDenied: () => void
}) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const after = cursors.at(-1)
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<{
    after?: string; revision: number; accounts: z.infer<typeof accountList>['accounts']; invitations: Invitation[]
  }>()
  const [loadError, setLoadError] = useState<{ after?: string; revision: number; denied: boolean }>()
  const [result, setResult] = useState<{ error: boolean; text: string }>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let current = true
    void Promise.all([
      lifecycle<unknown>(client, { action: 'list_accounts', after }, token).then(data => accountList.parse(data)),
      lifecycle<unknown>(client, { action: 'list_invitations' }, token).then(data => invitationList.parse(data)),
    ]).then(([{ accounts }, { invitations }]) => {
      if (current) setSnapshot({ after, revision, accounts, invitations })
    }).catch((error: unknown) => {
      if (current) setLoadError({ after, revision, denied: error instanceof LifecycleAccessDenied })
    })
    return () => { current = false }
  }, [after, client, revision, token])

  async function mutate(action: AdminAction) {
    setBusy(true)
    setResult(undefined)
    try {
      const reply = await lifecycle<unknown>(client, action, token)
      const changed = action.action === 'invite' || action.action === 'resend'
        ? Boolean(z.object({ invitationId: z.uuid() }).parse(reply).invitationId)
        : z.object({ changed: z.boolean() }).parse(reply).changed
      const unchanged = action.action === 'reactivate' ? 'The account could not be reactivated.'
        : action.action === 'remove_invitation' ? 'The invitation was not removed.'
        : 'No change was needed.'
      setResult({ error: false, text: changed ? mutationMessages[action.action] : unchanged })
      setRevision(value => value + 1)
      return true
    } catch (error) {
      if (error instanceof LifecycleAccessDenied) {
        setLoadError({ after, revision, denied: true })
        setSnapshot(undefined)
      } else if (action.action === 'reactivate') {
        setRevision(value => value + 1)
      }
      setResult({
        error: true,
        text: action.action === 'reactivate'
          ? 'Reactivation could not be confirmed. Check the account status before trying again.'
          : 'The change could not be confirmed. Reload the directory before trying again.',
      })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const displayName = String(values.get('name')).trim()
    const email = String(values.get('email')).trim()
    if (!displayName || !email) {
      setResult({ error: true, text: 'Enter a display name and work email.' })
      return
    }
    if (await mutate({ action: 'invite', displayName, email })) form.reset()
  }

  const error = loadError?.after === after && loadError?.revision === revision ? loadError : undefined
  const lists = snapshot?.after === after && snapshot?.revision === revision ? snapshot : undefined
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Employee accounts</h1>
      {result && <p role={result.error ? 'alert' : 'status'}>{result.text}</p>}
      {error ? (
        <section className="space-y-3">
          <p role="alert">{error.denied ? 'The server denied account management access.' : 'The directory could not be loaded.'}</p>
          <Button variant="outline" onClick={error.denied ? onAccessDenied : () => setRevision(value => value + 1)}>
            {error.denied ? 'Check access again' : 'Reload directory'}
          </Button>
        </section>
      ) : !lists ? <p role="status">Loading employee accounts and invitations…</p> : (
        <>
          <section className="space-y-4 rounded-lg border border-line bg-white p-5">
            <h2 className="text-lg font-semibold">Invite an employee</h2>
            <form className="space-y-4" onSubmit={invite}>
              <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold">Display name
                  <input className={field} name="name" maxLength={120} required />
                </label>
                <label className="text-sm font-semibold">Work email
                  <input className={field} type="email" name="email" autoComplete="off" required />
                </label>
              </fieldset>
              <Button type="submit" disabled={busy}>Send invitation</Button>
            </form>
          </section>
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Recent invitations</h2>
            {lists.invitations.length === 0 ? <p className="text-muted">No invitations yet.</p> : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-white">
                {lists.invitations.map(invitation => (
                  <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 break-words">
                      <p className="font-medium">{invitation.email}</p>
                      <p className="text-sm text-muted">{invitationState(invitation)}
                        {invitation.state === 'ready' && invitation.expiresAt &&
                          <> · Expires by <time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleString()}</time></>}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {invitation.state !== 'accepted' && <Button variant="outline" disabled={busy}
                        aria-label={`Resend invitation to ${invitation.email}`}
                        onClick={() => {
                          if (window.confirm(`Send a new invitation to ${invitation.email}? The previous link will stop working.`)) {
                            void mutate({ action: 'resend', invitationId: invitation.id })
                          }
                        }}>Resend</Button>}
                      {['preparing', 'ready', 'failed'].includes(invitation.state) && <Button variant="outline" disabled={busy}
                        aria-label={`Cancel invitation to ${invitation.email}`}
                        onClick={() => {
                          if (window.confirm(`Cancel the invitation to ${invitation.email}?`)) {
                            void mutate({ action: 'cancel', invitationId: invitation.id })
                          }
                        }}>Cancel invitation</Button>}
                      {invitation.state === 'cancelled' && <Button variant="outline" disabled={busy}
                        aria-label={`Remove invitation to ${invitation.email}`}
                        onClick={() => {
                          if (window.confirm(`Remove the cancelled invitation to ${invitation.email}?`)) {
                            void mutate({ action: 'remove_invitation', invitationId: invitation.id })
                          }
                        }}>Remove</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Account directory</h2>
            {lists.accounts.length === 0 ? <p className="text-muted">No accounts on this page.</p> : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-white">
                {lists.accounts.map(account => {
                  const strategist = account.roles.includes('strategist')
                  const roles = [account.roles.includes('admin') && 'Administrator', strategist && 'Strategist'].filter(Boolean)
                  return (
                    <li key={account.userId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0 break-words">
                        <p className="font-medium">{account.displayName}</p>
                        <p className="text-sm text-muted">{account.active ? 'Active' : 'Inactive'} · {roles.join(', ') || 'Employee'}</p>
                        <p className="break-all text-xs text-muted">{account.userId}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(account.active || strategist) && <Button variant="outline" disabled={busy}
                          aria-label={`${strategist ? 'Revoke' : 'Grant'} Strategist for ${account.displayName}`}
                          onClick={() => void mutate({ action: strategist ? 'revoke_strategist' : 'grant_strategist', userId: account.userId })}>
                          {strategist ? 'Revoke Strategist' : 'Grant Strategist'}
                        </Button>}
                        {account.active && <Button variant="outline" disabled={busy}
                          aria-label={`Deactivate ${account.displayName}`}
                          onClick={() => {
                            if (window.confirm(`Deactivate ${account.displayName}?`)) {
                              void mutate({ action: 'deactivate', userId: account.userId })
                            }
                          }}>Deactivate</Button>}
                        {!account.active && account.roles.length === 0 && <Button variant="outline" disabled={busy}
                          aria-label={`Reactivate account for ${account.displayName}`}
                          onClick={() => {
                            if (window.confirm(`Reactivate ${account.displayName}? They will need to sign in again.`)) {
                              void mutate({ action: 'reactivate', userId: account.userId })
                            }
                          }}>Reactivate Account</Button>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              {cursors.length > 1 && <Button variant="outline" disabled={busy}
                onClick={() => setCursors(values => values.slice(0, -1))}>Previous accounts</Button>}
              {lists.accounts.length === pageSize && <Button variant="outline" disabled={busy}
                onClick={() => setCursors(values => [...values, lists.accounts[pageSize - 1].userId])}>Next accounts</Button>}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
