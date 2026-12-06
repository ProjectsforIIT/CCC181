import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { Workspace } from '../components/layout/Workspace'
import { Button } from '../components/ui/button'
import type { CapturedCallback } from '../features/auth/callback-link'
import { ForgotPassword, LifecycleCallback } from '../features/auth/LifecyclePages'
import { Login } from '../features/auth/Login'
import { EmailRoute } from '../features/emails/EmailWorkspace'
import { AccountManagement } from '../features/identity/AccountManagement'
import { AdminMfa } from '../features/identity/AdminMfa'
import { useLiveIdentity } from '../features/identity/use-live-identity'
import { CompletedWork } from '../features/work/CompletedWork'
import { WorkSearch } from '../features/work/WorkSearch'
import { isWorkId } from '../features/work/data'
import { Brands, EmailList, RecordRoute } from '../features/work/Records'
import { createWorkSupabase, type AppSupabaseClient } from '../lib/supabase'

function AccessDenied() {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-semibold">Access denied</h1>
      <p>You do not have access to this area.</p>
      <Link className="text-accent underline" to="/dashboard">Back to dashboard</Link>
    </section>
  )
}

function ProtectedWorkspace({ client, session }: { client: AppSupabaseClient; session: Session }) {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const requestedFlow = params.get('flow') ?? undefined
  const flow = isWorkId(requestedFlow) ? requestedFlow : undefined
  const token = session.access_token
  const work = useMemo(() => createWorkSupabase(token), [token])
  const { result, refresh } = useLiveIdentity(client, session, pathname)
  if (result.status !== 'active') {
    return (
      <Workspace client={client}>
        {result.status === 'loading' ? <p role="status">Checking account access…</p> : (
          <section className="space-y-3">
            <h1 className="text-2xl font-semibold">{result.status === 'denied' ? 'Account access unavailable' : 'Account check unavailable'}</h1>
            <p role="alert">{result.status === 'denied'
              ? 'An active employee profile and current session are required. Contact your administrator if you need help.'
              : 'Account access could not be verified. Try again.'}</p>
            <Button variant="outline" onClick={refresh}>Check access again</Button>
          </section>
        )}
      </Workspace>
    )
  }

  const { displayName, roles, aal2 } = result.identity
  const admin = roles.includes('admin')
  const strategist = roles.includes('strategist')
  const links = [{ to: '/dashboard', label: 'Dashboard' }]
  if (strategist) links.push({ to: '/brands', label: 'Brands' }, { to: '/completed', label: 'Completed' })
  if (admin) links.push({ to: '/admin/users', label: 'Accounts' })
  return (
    <Workspace client={client} links={links}>
      <Routes key={JSON.stringify([...roles].sort())}>
        <Route path="/dashboard" element={
          <>
            <h1 className="text-2xl font-semibold">Dashboard</h1>
            <p className="mt-2 font-medium">{displayName}</p>
            <p className="mt-1 text-sm text-muted">{[admin && 'Administrator', strategist && 'Strategist'].filter(Boolean).join(' · ') || 'Employee'}</p>
            <div className="mt-5"><WorkSearch client={work} /></div>
            <div className="mt-4 grid items-start gap-4 md:grid-cols-[3fr_2fr]">
              <div className="min-w-0 space-y-4">
                {flow && <p className="flex flex-wrap items-center gap-2 text-sm">
                  Showing the selected flow. <Link to="/dashboard" className="font-semibold text-accent underline">Show all flows</Link>
                </p>}
                <EmailList key={flow} client={work} flow={flow} viewer={session.user.id} strategist={strategist} />
              </div>
              <div className="min-w-0 space-y-4">
                {strategist && <Brands client={work} heading={false} />}
                {admin && (
                  <section className="rounded-lg border border-line bg-white p-5">
                    <h2 className="text-lg font-semibold">Accounts and access</h2>
                    <Link className="mt-2 inline-block text-accent underline" to="/admin/users">Manage employee accounts</Link>
                  </section>
                )}
              </div>
            </div>
          </>
        } />
        <Route path="/brands" element={strategist ? <Brands client={work} /> : <AccessDenied />} />
        <Route path="/brands/:id" element={strategist ? <RecordRoute client={work} kind="brand" /> : <AccessDenied />} />
        <Route path="/flows/:id" element={strategist ? <RecordRoute client={work} kind="flow" /> : <AccessDenied />} />
        <Route path="/emails/:id" element={<EmailRoute client={work} strategist={strategist} userId={session.user.id} token={token} />} />
        <Route path="/completed" element={strategist
          ? <CompletedWork key="completed" client={work} viewer={session.user.id} archived={false} /> : <AccessDenied />} />
        <Route path="/archive" element={strategist
          ? <CompletedWork key="archive" client={work} viewer={session.user.id} archived /> : <AccessDenied />} />
        <Route path="/admin/users" element={!admin ? <AccessDenied /> : aal2
          ? <AccountManagement client={client} token={session.access_token} onAccessDenied={refresh} />
          : <Navigate replace to="/admin/mfa" />} />
        <Route path="/admin/mfa" element={admin ? <AdminMfa client={client} aal2={aal2} /> : <AccessDenied />} />
        <Route path="/" element={<Navigate replace to="/dashboard" />} />
        <Route path="/login" element={<Navigate replace to="/dashboard" />} />
        <Route path="*" element={<h1 className="text-2xl font-semibold">Page not found</h1>} />
      </Routes>
    </Workspace>
  )
}

function ConfiguredApp({ client, callback }: { client: AppSupabaseClient; callback: CapturedCallback }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, current) => setSession(current))
    return () => subscription.unsubscribe()
  }, [client])

  return (
    <Routes>
      <Route path="/auth/invite" element={<LifecycleCallback key="invite" client={client} callback={callback} kind="invite" />} />
      <Route path="/auth/recovery" element={<LifecycleCallback key="recovery" client={client} callback={callback} kind="recovery" />} />
      <Route path="/auth/forgot-password" element={<ForgotPassword client={client} />} />
      <Route path="*" element={session === undefined ? <main className="p-5" role="status">Checking session…</main>
        : session ? <ProtectedWorkspace client={client} session={session} />
          : <Routes>
            <Route path="/login" element={<Login client={client} />} />
            <Route path="*" element={<Navigate replace to="/login" />} />
          </Routes>} />
    </Routes>
  )
}

export function App({ callback, client }: { callback: CapturedCallback; client: AppSupabaseClient | null }) {
  if (client) return <ConfiguredApp client={client} callback={callback} />
  return (
    <Routes>
      <Route path="/login" element={<Login client={null} />} />
      <Route path="*" element={<Navigate replace to="/login" />} />
    </Routes>
  )
}
