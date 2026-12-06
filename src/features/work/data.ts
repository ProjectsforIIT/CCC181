import { useCallback, useEffect, useRef, useState } from 'react'
import type { Tables, Database } from '../../types/database.sprint4'

export type Brand = Tables<'brands'>
export type Flow = Tables<'email_flows'>
export type Email = Tables<'emails'>
export type Assignment = Tables<'email_assignments'>
export type Staff = Database['public']['Functions']['assignment_staff']['Returns'][number]

export const pageSize = 20

export function isWorkId(id: string | undefined): id is string {
  return id !== undefined && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
}
export const duties = [
  ['copywriter', 'Copywriter'],
  ['designer', 'Designer'],
  ['design_approver', 'Design Approver'],
  ['builder', 'Builder'],
] as const
export type Duty = (typeof duties)[number][0]

export async function read<T>(request: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const result = await request
  if (result.error) throw result.error
  return result.data
}

export function errorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
}

type Load<T> = (signal: AbortSignal) => Promise<T>
type Result<T> = { status: 'loading' | 'error' | 'denied' } | { status: 'ready'; data: T }

export function useWorkRead<T>(load: Load<T>) {
  const [snapshot, setSnapshot] = useState<{ load: Load<T>; result: Result<T> }>()
  const recheck = useRef<(clear: boolean) => void>(undefined)
  const reload = useCallback((clear = false) => recheck.current?.(clear), [])

  useEffect(() => {
    let controller: AbortController
    function check(clear: boolean) {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      if (clear) setSnapshot({ load, result: { status: 'loading' } })
      void load(signal).then(data => {
        if (!signal.aborted) setSnapshot({ load, result: { status: 'ready', data } })
      }).catch((error: unknown) => {
        if (!signal.aborted) setSnapshot({
          load, result: { status: errorCode(error) === '42501' ? 'denied' : 'error' },
        })
      })
    }

    function onFocus() {
      if (document.visibilityState === 'visible') check(false)
    }
    recheck.current = check
    check(false)
    const timer = window.setInterval(onFocus, 30_000)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      controller.abort()
      recheck.current = undefined
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [load])

  const result: Result<T> = snapshot?.load === load ? snapshot.result : { status: 'loading' }
  return { result, reload }
}

export function useCursor() {
  const [history, setHistory] = useState<string[]>([])
  return {
    after: history.at(-1),
    reset: () => setHistory([]),
    previous: history.length ? () => setHistory(current => current.slice(0, -1)) : undefined,
    next: (id: string) => setHistory(current => [...current, id]),
  }
}

export function emailTitle(email: Email) {
  return email.title ?? 'Untitled email'
}

export function deadlineLabel(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : value
}
