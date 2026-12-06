import { useCallback, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/ui/button'
import type { WorkSupabaseClient } from '../../lib/supabase'
import { field, panel, WorkList, WorkStatus, workLink } from './components'
import { pageSize, read, useCursor, useWorkRead } from './data'

type Search = { query: string; kind: 'email' | 'flow' }

export function WorkSearch({ client }: { client: WorkSupabaseClient }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Search['kind']>('email')
  const [search, setSearch] = useState<Search & { revision: number }>()
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const literal = query.trim()
    if (literal.length < 1 || literal.length > 200) {
      setError('Enter 1–200 characters to search.')
      return
    }
    setError('')
    setSearch(previous => ({ query: literal, kind, revision: (previous?.revision ?? 0) + 1 }))
  }

  return <section className={panel} aria-labelledby="work-search">
    <h2 id="work-search" className="text-lg font-semibold">Search work</h2>
    <form className="mt-3 grid items-end gap-3 md:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)_auto]" onSubmit={submit}>
      <label className="block text-sm font-semibold">Search by
        <select className={field} value={kind} onChange={event => setKind(event.target.value === 'flow' ? 'flow' : 'email')}>
          <option value="email">Email title</option>
          <option value="flow">Flow name</option>
        </select>
      </label>
      <label className="block text-sm font-semibold">Search term
        <input className={field} type="search" value={query} maxLength={200}
          onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Search</Button>
        {search && <Button variant="outline" onClick={() => { setSearch(undefined); setQuery(''); setError('') }}>Clear search</Button>}
      </div>
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    {search && <SearchResults key={search.revision} client={client} search={search} />}
  </section>
}

function SearchResults({ client, search: { query, kind } }: { client: WorkSupabaseClient; search: Search }) {
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) =>
    read(client.rpc('search_work', { p_query: query, p_kind: kind, p_after: after, p_limit: pageSize }).abortSignal(signal)),
  [after, client, kind, query])
  const { result, reload } = useWorkRead(load)
  return <div className="mt-4 border-t border-line pt-3">
    <h3 className="text-sm font-semibold break-words">Results for “{query}”</h3>
    {result.status === 'ready'
      ? <WorkList rows={result.data ?? []} cursor={cursor} empty="No matching work found.">
        {row => <Link className={workLink} to={kind === 'flow'
          ? `/dashboard?flow=${row.flow_id}`
          : `/emails/${row.id}`}>{row.name}</Link>}
      </WorkList>
      : <WorkStatus status={result.status} reload={reload} />}
  </div>
}
