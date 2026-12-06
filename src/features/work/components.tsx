import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/ui/button'
import { errorCode, pageSize } from './data'

export const panel = 'min-w-0 rounded-xl border border-line bg-white p-4 sm:p-6'
export const field = 'mt-1 block min-h-10 w-full rounded-md border border-line bg-white px-3 py-2 font-normal'
export const workLink = 'font-semibold text-accent underline decoration-accent/35 underline-offset-4 hover:decoration-current'

export function WorkHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="mb-5 space-y-2">
    {children}
    <h1 className="break-words text-2xl font-semibold sm:text-3xl">{title}</h1>
  </header>
}

export function Breadcrumbs({ items }: { items: { label: string; to?: string }[] }) {
  return <nav aria-label="Breadcrumb" className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted">
    {items.map(({ label, to }, index) => <span key={index} className="min-w-0 break-words">
      {index > 0 && <span aria-hidden="true" className="mr-2">/</span>}
      {to ? <Link className={workLink} to={to}>{label}</Link> : label}
    </span>)}
  </nav>
}

export function WorkStatus({ status, reload }: { status: 'loading' | 'error' | 'denied'; reload?: () => void }) {
  if (status === 'loading') return <p role="status" className="text-muted">Loading records…</p>
  if (status === 'denied') return <section className={panel}>
    <h2 className="text-lg font-semibold">Record unavailable</h2>
    <p className="my-2 text-sm text-muted">This record is outside your current access or no longer exists.</p>
    <Link className={workLink} to="/dashboard">Back to dashboard</Link>
  </section>
  return <div className="space-y-3">
    <p role="alert">Records could not be loaded.</p>
    {reload && <Button variant="outline" onClick={reload}>Try again</Button>}
  </div>
}

export function WorkList<T extends { id: string }>({ rows, cursor, empty, children }: {
  rows: T[]
  cursor: { previous?: () => void; next: (id: string) => void }
  empty: string
  children: (row: T) => ReactNode
}) {
  const last = rows.at(-1)
  return <>
    {last ? <ul className="divide-y divide-line">{rows.map(row =>
      <li key={row.id} className="min-w-0 break-words py-3">{children(row)}</li>
    )}</ul> : <p className="py-3 text-sm text-muted">{empty}</p>}
    {(cursor.previous || rows.length === pageSize) && <div className="mt-3 flex flex-wrap gap-2">
      {cursor.previous && <Button variant="outline" onClick={cursor.previous}>Previous page</Button>}
      {last && rows.length === pageSize && <Button variant="outline" onClick={() => cursor.next(last.id)}>Next page</Button>}
    </div>}
  </>
}

export function useWorkMutation(refresh: (clear?: boolean) => void) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const lifecycle = useRef<AbortController>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])
  async function save<T>(operation: () => Promise<T>, onSuccess?: (value: T) => void) {
    const signal = lifecycle.current?.signal
    if (!signal || signal.aborted) return
    setMessage('')
    setBusy(true)
    try {
      const value = await operation()
      if (!signal.aborted) onSuccess?.(value)
    } catch (error) {
      if (signal.aborted) return
      switch (errorCode(error)) {
        case '42501':
          setMessage('Your access changed. This change was not saved.')
          refresh(true)
          break
        case 'PT409':
          setMessage('This record changed. Review the latest version before editing again.')
          refresh()
          break
        case '23505':
          setMessage('Choose different people for Designer and Design Approver.')
          break
        case '22023':
        case '23514':
        case '22007':
        case '22008':
        case '22P02':
          setMessage('Check the supplied values or staff eligibility and try again.')
          break
        default:
          setMessage('The change could not be saved. Try again.')
      }
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  return { busy, message, setMessage, save }
}
