import { useCallback, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button } from '../../components/ui/button'
import {
  actionDetails, evidenceAction, latestEvidence, permittedActions, responsibleRole, reviewStage, workflowLabel, workflowNext,
} from '../emails/workflow'
import type { WorkSupabaseClient } from '../../lib/supabase'
import { Breadcrumbs, WorkHeading, WorkList, WorkStatus, field, panel, useWorkMutation, workLink } from './components'
import { deadlineLabel, emailTitle, isWorkId, pageSize, read, useCursor, useWorkRead, type Brand, type Flow } from './data'

const brandsLink = { label: 'Brands', to: '/brands' }

function NamedForm({ label, row, submit, refresh, changed }: {
  label: string
  row?: Pick<Brand, 'name' | 'description' | 'version'>
  submit: (name: string, description: string | undefined, version: number) => Promise<Brand | Flow | null>
  refresh: (clear?: boolean) => void
  changed: (id: string) => void
}) {
  const [baseline, setBaseline] = useState(row)
  const [name, setName] = useState(row?.name ?? '')
  const [description, setDescription] = useState(row?.description ?? '')
  const mutation = useWorkMutation(refresh)
  const stale = Boolean(row && baseline && row.version > baseline.version)

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) {
      mutation.setMessage('Enter a name with at least one non-whitespace character.')
      return
    }
    void mutation.save(() => submit(name.trim(), description || undefined, baseline?.version ?? 0), saved => {
      if (!saved) return
      setBaseline(saved)
      setName(row ? saved.name : '')
      setDescription(row ? saved.description ?? '' : '')
      changed(saved.id)
    })
  }

  return <form className={panel} onSubmit={save}>
    <h2 className="mb-4 text-lg font-semibold">{label}</h2>
    <fieldset className="space-y-4" disabled={mutation.busy || stale}>
      <label className="block text-sm font-semibold">Name<input className={field} value={name} required
        onChange={event => setName(event.target.value)} /></label>
      <label className="block text-sm font-semibold">Description<textarea className={field} rows={3}
        value={description} onChange={event => setDescription(event.target.value)} /></label>
      <Button type="submit">{row ? 'Save changes' : label}</Button>
    </fieldset>
    {mutation.message && <p role="alert" className="mt-3 text-sm text-red-800">{mutation.message}</p>}
    {row && stale && <Button className="mt-3" variant="outline" onClick={() => {
      setBaseline(row)
      setName(row.name)
      setDescription(row.description ?? '')
      mutation.setMessage('')
    }}>Load latest values</Button>}
  </form>
}

export function Brands({ client, heading = true }: { client: WorkSupabaseClient; heading?: boolean }) {
  const navigate = useNavigate()
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) => {
    const query = client.from('brands').select('*').order('id').limit(pageSize)
    return read((after ? query.gt('id', after) : query).abortSignal(signal))
  }, [client, after])
  const { result, reload } = useWorkRead(load)

  return <>
    {heading && <WorkHeading title="Brands" />}
    <div className={heading ? 'grid items-start gap-4 md:grid-cols-[3fr_2fr]' : ''}>
      <section className={panel} aria-label="Managed brands">
        <h2 className="text-lg font-semibold">Managed brands</h2>
        {result.status === 'ready'
          ? <WorkList rows={result.data ?? []} cursor={cursor} empty="No managed brands on this page.">
            {brand => <><Link className={workLink} to={`/brands/${brand.id}`}>{brand.name}</Link>
              {brand.description && <p className="mt-1 text-sm text-muted">{brand.description}</p>}</>}
          </WorkList>
          : <WorkStatus status={result.status} reload={reload} />}
      </section>
      {heading && <NamedForm label="Create brand" refresh={reload} changed={id => void navigate(`/brands/${id}`)}
        submit={(p_name, p_description) => read(client.rpc('create_brand', { p_name, p_description }))} />}
    </div>
  </>
}

export function RecordRoute({ client, kind }: { client: WorkSupabaseClient; kind: 'brand' | 'flow' }) {
  const { id } = useParams()
  if (!isWorkId(id)) return <WorkStatus status="denied" />
  return kind === 'brand' ? <BrandDetail key={id} client={client} id={id} /> : <FlowDetail key={id} client={client} id={id} />
}

function BrandDetail({ client, id }: { client: WorkSupabaseClient; id: string }) {
  const navigate = useNavigate()
  const load = useCallback((signal: AbortSignal) =>
    read(client.from('brands').select('*').eq('id', id).abortSignal(signal).maybeSingle()), [client, id])
  const { result, reload } = useWorkRead(load)
  if (result.status !== 'ready') return <WorkStatus status={result.status} reload={reload} />
  const brand = result.data
  if (!brand) return <WorkStatus status="denied" reload={reload} />

  return <>
    <WorkHeading title={brand.name}><Breadcrumbs items={[brandsLink]} /></WorkHeading>
    <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      <FlowList client={client} brand={brand.id} />
      <div className="space-y-4">
        <NamedForm label="Create flow" changed={flow => void navigate(`/flows/${flow}`)} refresh={reload}
          submit={(p_name, p_description) => read(client.rpc('create_email_flow', { p_brand: id, p_name, p_description }))} />
        <NamedForm label="Edit brand" row={brand} changed={() => reload()} refresh={reload}
          submit={(p_name, p_description, p_expected_version) => read(client.rpc('update_brand', {
            p_brand: id, p_name, p_description, p_expected_version,
          }))} />
      </div>
    </div>
  </>
}

function FlowList({ client, brand }: { client: WorkSupabaseClient; brand: string }) {
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) => {
    const query = client.from('email_flows').select('*').eq('brand_id', brand).order('id').limit(pageSize)
    return read((after ? query.gt('id', after) : query).abortSignal(signal))
  }, [after, brand, client])
  const { result, reload } = useWorkRead(load)
  return <section className={panel}>
    <h2 className="text-lg font-semibold">Email flows</h2>
    {result.status === 'ready'
      ? <WorkList rows={result.data ?? []} cursor={cursor} empty="No flows on this page.">
        {flow => <Link className={workLink} to={`/flows/${flow.id}`}>{flow.name}</Link>}
      </WorkList>
      : <WorkStatus status={result.status} reload={reload} />}
  </section>
}

function FlowDetail({ client, id }: { client: WorkSupabaseClient; id: string }) {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const load = useCallback(async (signal: AbortSignal) => {
    const flow = await read(client.from('email_flows').select('*').eq('id', id).abortSignal(signal).maybeSingle())
    if (!flow || signal.aborted) return null
    const brand = await read(client.from('brands').select('id,name').eq('id', flow.brand_id).abortSignal(signal).maybeSingle())
    return brand ? { flow, brand } : null
  }, [client, id])
  const { result, reload } = useWorkRead(load)
  const mutation = useWorkMutation(reload)
  if (result.status !== 'ready') return <WorkStatus status={result.status} reload={reload} />
  if (!result.data) return <WorkStatus status="denied" reload={reload} />
  const { flow, brand } = result.data

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (title && !title.trim()) {
      mutation.setMessage('Enter a title or leave it blank.')
      return
    }
    void mutation.save(() => read(client.rpc('create_email', { p_flow: id, p_title: title.trim() || undefined })), email => {
      if (email) void navigate(`/emails/${email.id}`)
    })
  }

  return <>
    <WorkHeading title={flow.name}><Breadcrumbs items={[brandsLink, { label: brand.name, to: `/brands/${brand.id}` }]} /></WorkHeading>
    <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      <EmailList client={client} flow={id} />
      <div className="space-y-4">
        <form className={panel} onSubmit={create}>
          <h2 className="mb-4 text-lg font-semibold">Create email draft</h2>
          <fieldset disabled={mutation.busy} className="space-y-4">
            <label className="block text-sm font-semibold">Title (optional)<input className={field} value={title}
              onChange={event => setTitle(event.target.value)} /></label>
            <Button type="submit">Create draft</Button>
          </fieldset>
          {mutation.message && <p role="alert" className="mt-3 text-sm text-red-800">{mutation.message}</p>}
        </form>
        <NamedForm label="Edit flow" row={flow} changed={() => reload()} refresh={reload}
          submit={(p_name, p_description, p_expected_version) => read(client.rpc('update_email_flow', {
            p_flow: id, p_name, p_description, p_expected_version,
          }))} />
      </div>
    </div>
  </>
}

export function EmailList({ client, flow, viewer, strategist }: {
  client: WorkSupabaseClient; flow?: string; viewer?: string; strategist?: boolean
}) {
  const cursor = useCursor()
  const { after } = cursor
  const [stage, setStage] = useState('')
  const [status, setStatus] = useState('')
  const load = useCallback(async (signal: AbortSignal) => {
    const query = viewer && !strategist
      ? client.from('emails').select('*,email_assignments!inner(user_id)').eq('email_assignments.user_id', viewer)
      : client.from('emails').select('*')
    const scoped = flow ? query.eq('flow_id', flow) : query
    scoped.is('archived_at', null)
    if (stage) scoped.eq('stage', stage)
    if (status) scoped.eq('status', status)
    if (after) scoped.gt('id', after)
    const emails = await read(scoped.order('id').limit(pageSize).abortSignal(signal)) ?? []
    return Promise.all(emails.map(async email => {
      if (!viewer) return { email, id: email.id }
      const next = await workflowNext(client, email.id, signal)
      const submission = next === viewer && reviewStage(email.stage)
        ? await latestEvidence(client, email.id, evidenceAction(email.stage), email.version, signal) : null
      const allowed = permittedActions(email, next ?? null, viewer, submission)
      return { email, id: email.id, next, actions: allowed.map(action => actionDetails(action).label) }
    }))
  }, [after, client, flow, stage, status, strategist, viewer])
  const { result, reload } = useWorkRead(load)
  return <section className={panel}>
    <h2 className="text-lg font-semibold">{strategist ? 'Work queue' : viewer ? 'Assigned work' : 'Emails'}</h2>
    {viewer && <>
      <EmailCounts client={client} viewer={viewer} strategist={Boolean(strategist)} flow={flow} />
      <fieldset className="mt-4 grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-semibold">Filter work</legend>
        <label className="block text-sm font-medium">Stage
          <select className={field} value={stage} onChange={event => { setStage(event.target.value); cursor.reset() }}>
            <option value="">All stages</option>
            {stages.map(value => <option key={value} value={value}>{workflowLabel(value)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Status
          <select className={field} value={status} onChange={event => { setStatus(event.target.value); cursor.reset() }}>
            <option value="">All statuses</option>
            {statuses.map(value => <option key={value} value={value}>{workflowLabel(value)}</option>)}
          </select>
        </label>
        {(stage || status) && <Button variant="outline" className="justify-self-start sm:col-span-2"
          onClick={() => { setStage(''); setStatus(''); cursor.reset() }}>Clear filters</Button>}
      </fieldset>
    </>}
    {result.status === 'ready'
      ? <WorkList rows={result.data} cursor={cursor} empty={stage || status ? 'No emails match these filters.'
        : strategist ? 'No visible emails on this page.' : viewer ? 'No assigned emails on this page.' : 'No emails on this page.'}>
        {({ email, next, actions }) => (
          <div className="space-y-1">
            <Link className={workLink} to={`/emails/${email.id}`}>{emailTitle(email)}</Link>
            <p className="text-sm text-muted">
              {workflowLabel(email.stage)} · {workflowLabel(email.status)}
              {email.deadline_at && <> · Due <time dateTime={email.deadline_at}>{deadlineLabel(email.deadline_at)}</time></>}
            </p>
            {viewer && email.status !== 'deployed' && <p className="text-sm text-muted">
              {actions?.length ? <><strong className="text-accent">Your turn</strong> · {actions.join(' / ')}</>
                : next === viewer ? 'Waiting for eligible review or current evidence'
                : next ? `Waiting for ${responsibleRole(email.stage)}` : 'Waiting for an active assignee'}
            </p>}
          </div>
        )}
      </WorkList>
      : <WorkStatus status={result.status} reload={reload} />}
  </section>
}

const stages = ['brief', 'copywriting', 'copy_approval', 'design', 'design_approval', 'client_approval', 'build', 'check', 'deployment']
const statuses = ['draft', 'in_progress', 'awaiting_review', 'revision_requested', 'pending', 'on_hold', 'deployed']
const counters = [
  { label: 'Visible emails', status: '' },
  { label: 'In progress', status: 'in_progress' },
  { label: 'Awaiting review', status: 'awaiting_review' },
  { label: 'On hold', status: 'on_hold' },
]

function EmailCounts({ client, viewer, strategist, flow }: {
  client: WorkSupabaseClient; viewer: string; strategist: boolean; flow?: string
}) {
  const load = useCallback((signal: AbortSignal) => Promise.all(counters.map(async ({ label, status }) => {
    const query = strategist
      ? client.from('emails').select('id', { head: true, count: 'exact' })
      : client.from('emails').select('id,email_assignments!inner(user_id)', { head: true, count: 'exact' })
        .eq('email_assignments.user_id', viewer)
    query.is('archived_at', null)
    if (flow) query.eq('flow_id', flow)
    if (status) query.eq('status', status)
    const { count, error } = await query.abortSignal(signal)
    if (error) throw error
    if (count === null) throw new Error('Email count unavailable')
    return { label, count }
  })), [client, flow, strategist, viewer])
  const { result, reload } = useWorkRead(load)
  if (result.status === 'loading') return <p role="status" className="mt-2 text-sm text-muted">Loading work counts…</p>
  if (result.status !== 'ready') return <div className="mt-2">
    <p role="status" className="text-sm text-muted">Work counts unavailable.</p>
    <Button variant="outline" className="mt-2" onClick={() => reload()}>Reload counts</Button>
  </div>

  return <dl aria-label="Work queue counts" className="mt-3 grid grid-cols-2 gap-2">
    {result.data.map(({ label, count }) => <div key={label} className="rounded-lg bg-page px-3 py-2">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{count}</dd>
    </div>)}
  </dl>
}
