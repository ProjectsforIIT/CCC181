import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { Workspace } from '../components/layout/Workspace'
import { Login } from '../features/auth/Login'
import { supabase } from '../lib/supabase'

const dashboardModules = [
  { title: 'Accounts and access', description: 'Staff invitations, system roles, and account deactivation.' },
  { title: 'Work and assignments', description: 'Brands, flows, emails, briefs, and per-email assignments.' },
  { title: 'Workflow and handoffs', description: 'Submissions, approvals, and next actions.' },
  { title: 'Files and history', description: 'Attachments, scoped search, and archived work.' },
]

function Placeholder({ title, children }: { title: string; children: string }) {
  return (
    <section className="rounded-lg border border-line bg-white p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted">Placeholder</p>
      <p className="mt-3 text-sm text-muted">{children}</p>
    </section>
  )
}

function Dashboard() {
  return (
    <>
      <h1 className="mb-5 text-2xl font-semibold">Dashboard</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {dashboardModules.map(({ title, description }) => (
          <Placeholder key={title} title={title}>{description}</Placeholder>
        ))}
      </div>
    </>
  )
}

function Area({ title, description }: { title: string; description: string }) {
  return (
    <>
      <h1 className="mb-5 text-2xl font-semibold">{title}</h1>
      <Placeholder title="Workspace">{description}</Placeholder>
    </>
  )
}

function ConfiguredApp({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, current) => setSession(current))
    return () => subscription.unsubscribe()
  }, [client])

  if (session === undefined) return <main className="p-5" role="status">Checking session…</main>
  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<Login client={client} />} />
        <Route path="*" element={<Navigate replace to="/login" />} />
      </Routes>
    )
  }

  return (
    <Workspace client={client}>
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/brands" element={<Area title="Brands" description="Brand and flow records will appear here." />} />
        <Route path="/brands/:id" element={<Area title="Brand" description="Approved brand details will appear here." />} />
        <Route path="/flows/:id" element={<Area title="Email flow" description="Approved flow details will appear here." />} />
        <Route path="/emails/:id" element={<Area title="Email workspace" description="Brief, Copy, Design, Build, History, and Attachments." />} />
        <Route path="/archive" element={<Area title="Archive" description="Scoped completed work will appear here." />} />
        <Route path="/admin/users" element={<Area title="Account management unavailable" description="Account administration requires backend authorization." />} />
        <Route path="/" element={<Navigate replace to="/dashboard" />} />
        <Route path="/login" element={<Navigate replace to="/dashboard" />} />
        <Route path="*" element={<h1 className="text-2xl font-semibold">Page not found</h1>} />
      </Routes>
    </Workspace>
  )
}

export function App() {
  if (supabase) return <ConfiguredApp client={supabase} />
  return (
    <Routes>
      <Route path="/login" element={<Login client={null} />} />
      <Route path="*" element={<Navigate replace to="/login" />} />
    </Routes>
  )
}
