import type { ReactNode } from 'react'
import type { AppSupabaseClient } from '../../lib/supabase'
import { useState } from 'react'
import { NavLink } from 'react-router'
import { Button } from '../ui/button'

type WorkspaceLink = { to: string; label: string }

export function Workspace({ client, links = [], children }: {
  client: AppSupabaseClient; links?: WorkspaceLink[]; children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function signOut() {
    setBusy(true)
    setError(false)
    try {
      const result = await client.auth.signOut({ scope: 'local' })
      setError(Boolean(result.error))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <a href="#workspace-main" className="absolute top-0 left-4 z-10 -translate-y-full rounded-md bg-white px-3 py-2 font-semibold text-accent focus:translate-y-2 focus:outline-2 focus:outline-accent">
        Skip to main content
      </a>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span className="font-semibold">JH Studios</span>
          <nav aria-label="Workspace" className="flex flex-wrap gap-2">
            {links.map(({ to, label }) => (
              <NavLink key={to} to={to} className={({ isActive }) =>
                `rounded-md px-3 py-2 text-sm font-semibold ${isActive ? 'bg-page text-accent' : 'text-muted'}`
              }>{label}</NavLink>
            ))}
          </nav>
          <Button variant="outline" disabled={busy} onClick={() => void signOut()}>
            {busy ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      </header>
      <main id="workspace-main" tabIndex={-1} className="mx-auto max-w-5xl px-5 py-8">
        {error && <p role="alert" className="mb-4 text-sm text-red-800">Sign-out failed. Try again.</p>}
        {children}
      </main>
    </>
  )
}
