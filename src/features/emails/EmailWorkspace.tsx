import { useCallback, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { Button } from '../../components/ui/button'
import type { WorkSupabaseClient } from '../../lib/supabase'
import { Breadcrumbs, WorkHeading, WorkStatus, field, panel, useWorkMutation } from '../work/components'
import { deadlineLabel, duties, emailTitle, isWorkId, pageSize, read, useCursor, useWorkRead, type Assignment, type Duty, type Email } from '../work/data'

import { ArchiveControl } from '../work/CompletedWork'
import { Attachments } from './Attachments'
import { WorkflowHistory, WorkflowPanel } from './WorkflowPanel'
import { canChangeDuty, workflowLabel, workflowNext } from './workflow'

type Scope = { client: WorkSupabaseClient; strategist: boolean; userId: string; token: string }
type Refresh = (clear?: boolean) => void

export function EmailRoute(props: Scope) {
  const { id } = useParams()
  if (!isWorkId(id)) return <WorkStatus status="denied" />
  return <EmailWorkspace key={id} id={id} {...props} />
}

function EmailWorkspace({ client, id, strategist, userId, token }: Scope & { id: string }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const email = await read(client.from('emails').select('*').eq('id', id).abortSignal(signal).maybeSingle())
    if (!email || signal.aborted) return null
    const [context, flow, assignments, next] = await Promise.all([
      read(client.rpc('email_parent_context', { p_email: id }).abortSignal(signal)),
      strategist ? read(client.from('email_flows').select('id,brand_id')
        .eq('id', email.flow_id).abortSignal(signal).maybeSingle()) : null,
      read(client.from('email_assignments').select('*').eq('email_id', id).abortSignal(signal)),
      workflowNext(client, id, signal),
    ])
    const parent = context?.[0]
    if (!parent || parent.flow_id !== email.flow_id) return null
    const manage = flow?.id === parent.flow_id && flow.brand_id === parent.brand_id
    const visibleAssignments = (assignments ?? []).filter(row => manage || row.user_id === userId)
    return manage || visibleAssignments.length ? { email, parent, manage, next, assignments: visibleAssignments } : null
  }, [client, id, strategist, userId])
  const { result, reload } = useWorkRead(load)
  if (result.status !== 'ready') return <WorkStatus status={result.status} reload={reload} />
  if (!result.data) return <WorkStatus status="denied" reload={reload} />
  const { email, parent, manage, next, assignments } = result.data
  if (email.archived_at && !manage) return <WorkStatus status="denied" />
  const editable = !email.archived_at && manage && email.stage === 'brief' && email.status === 'draft'
  const editAssignments = !email.archived_at && manage && duties.some(([duty]) => canChangeDuty(email, duty))

  return <>
    <WorkHeading title={emailTitle(email)}>
      <Breadcrumbs items={[
        { label: email.archived_at ? 'Archive' : manage ? 'Brands' : 'Dashboard',
          to: email.archived_at ? '/archive' : manage ? '/brands' : '/dashboard' },
        { label: parent.brand_name, to: manage ? `/brands/${parent.brand_id}` : undefined },
        { label: parent.flow_name, to: manage ? `/flows/${parent.flow_id}` : undefined },
      ]} />
      <p className="text-sm font-medium text-muted">{workflowLabel(email.stage)} · {workflowLabel(email.status)}{email.archived_at ? ' · Archived' : ''}</p>
    </WorkHeading>
    {manage && email.status === 'deployed' && <div className="mb-4">
      <ArchiveControl client={client} email={email} reload={reload} />
    </div>}
    <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      {editable ? <DraftForm client={client} email={email} reload={reload} /> : <section className={panel}>
        <h2 className="text-lg font-semibold">Brief</h2>
        <p className="mt-2 break-words whitespace-pre-wrap text-sm">{email.brief ?? 'No brief has been added.'}</p>
        <h2 className="mt-6 text-lg font-semibold">Deadline</h2>
        <p className="mt-2 text-sm">{email.deadline_at ? deadlineLabel(email.deadline_at) : 'No deadline set.'}</p>
      </section>}
      {editAssignments ? <AssignmentEditor key={email.stage} client={client} email={email} assignments={assignments} reload={reload} />
        : <section className={panel}>
          <h2 className="text-lg font-semibold">{manage ? 'Assignments' : 'Your duties'}</h2>
          {assignments.length ? <ul className="mt-3 space-y-2 text-sm">{duties.filter(([duty]) =>
            assignments.some(row => row.duty === duty)).map(([duty, label]) => <li key={duty}>{label}</li>)}</ul>
            : <p className="mt-3 text-sm text-muted">No duties assigned.</p>}
        </section>}
    </div>
    <div className="mt-4 grid items-start gap-4 md:grid-cols-[3fr_2fr]">
      {!email.archived_at && <WorkflowPanel client={client} email={email} userId={userId} next={next} managedAssignments={manage ? assignments : undefined} reload={reload} />}
      <WorkflowHistory client={client} email={email} userId={userId} />
    </div>
    <div className="mt-4">
      <Attachments key={token} client={client} emailId={id} userId={userId} token={token}
        canUpload={!email.archived_at && email.status !== 'deployed'} recheckAccess={reload} />
    </div>
  </>
}

function localDeadline(timestamp: string | null) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime()) || date.getFullYear() < 1 || date.getFullYear() > 9999) return ''
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

type DraftValues = { title: string; brief: string; deadline: string }

function draftValues(email: Email): DraftValues {
  return { title: email.title ?? '', brief: email.brief ?? '', deadline: localDeadline(email.deadline_at) }
}

function DraftForm({ client, email, reload }: { client: WorkSupabaseClient; email: Email; reload: Refresh }) {
  const [edited, setEdited] = useState<{ base: Email; values: DraftValues }>()
  const [saved, setSaved] = useState<Email>()
  const current = saved && saved.version > email.version ? saved : email
  const base = edited?.base ?? current
  const { title, brief, deadline } = edited?.values ?? draftValues(current)
  const mutation = useWorkMutation(reload)
  const stale = current.version > base.version

  function edit(key: keyof DraftValues, value: string) {
    setEdited({ base, values: { title, brief, deadline, [key]: value } })
    setSaved(undefined)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (stale) return
    if ((title && !title.trim()) || (brief && !brief.trim())) {
      mutation.setMessage('Enter a title or brief with text, or leave the field empty.')
      return
    }
    const date = deadline ? new Date(deadline) : null
    if (date && (!Number.isFinite(date.getTime()) || localDeadline(date.toISOString()) !== deadline)) {
      mutation.setMessage('Enter a valid deadline in your local time.')
      return
    }
    const p_deadline_at = deadline === localDeadline(base.deadline_at)
      ? base.deadline_at ?? undefined
      : date?.toISOString()
    void mutation.save(() => read(client.rpc('update_email_draft', {
      p_email: email.id, p_expected_version: base.version, p_title: title.trim() || undefined,
      p_brief: brief || undefined, p_deadline_at,
    })), updated => {
      if (!updated) return
      setEdited(undefined)
      setSaved(updated)
      reload()
    })
  }

  return <form className={panel} onSubmit={save}>
    <h2 className="mb-4 text-lg font-semibold">Edit draft</h2>
    <fieldset className="space-y-4" disabled={mutation.busy || stale}>
      <label className="block text-sm font-semibold">Title (optional)<input className={field}
        value={title} onChange={event => edit('title', event.target.value)} /></label>
      <label className="block text-sm font-semibold">Brief (optional)<textarea className={field} rows={7}
        value={brief} onChange={event => edit('brief', event.target.value)} /></label>
      <label className="block text-sm font-semibold">Deadline (optional, local time)<input className={field}
        type="datetime-local" value={deadline} onChange={event => edit('deadline', event.target.value)} /></label>
      <Button type="submit">Save draft</Button>
    </fieldset>
    {saved?.version === current.version && !mutation.busy && !mutation.message &&
      <p role="status" className="mt-3 text-sm text-muted">Draft saved.</p>}
    {mutation.message && <p role="alert" className="mt-3 text-sm text-red-800">{mutation.message}</p>}
    {stale && <div className="mt-3 space-y-2">
      <p className="text-sm text-muted">A newer version is available. Loading it discards unsaved fields.</p>
      <Button variant="outline" onClick={() => { setEdited(undefined); mutation.setMessage('') }}>Load latest draft</Button>
    </div>}
  </form>
}

function AssignmentEditor({ client, email, assignments, reload }: {
  client: WorkSupabaseClient; email: Email; assignments: Assignment[]; reload: Refresh
}) {
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) =>
    read(client.rpc('assignment_staff', { p_email: email.id, p_after: after, p_limit: pageSize }).abortSignal(signal)),
  [client, email.id, after])
  const staffRead = useWorkRead(load)
  const editableDuties = duties.filter(([duty]) => canChangeDuty(email, duty))
  const [duty, setDuty] = useState<Duty>(editableDuties[0]?.[0] ?? 'copywriter')
  const [selected, setSelected] = useState('')
  const [expected, setExpected] = useState(email.version)
  const [savedVersion, setSavedVersion] = useState<number>()
  const mutation = useWorkMutation(reload)
  const staff = staffRead.result.status === 'ready' ? staffRead.result.data ?? [] : []
  const last = staff.at(-1)
  const assignmentsByDuty = new Map(assignments.map(row => [row.duty, row.user_id]))
  const names = new Map(staff.map(person => [person.id, person.display_name]))
  const opposingDuty = duty === 'designer' ? 'design_approver' : duty === 'design_approver' ? 'designer' : null
  const ineligible = opposingDuty ? assignmentsByDuty.get(opposingDuty) : undefined
  const conflict = Boolean(selected) && expected !== email.version
  const waiting = savedVersion !== undefined && email.version < savedVersion

  function changeSelection(id: string) {
    setSelected(id)
    setExpected(email.version)
    setSavedVersion(undefined)
    mutation.setMessage('')
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canChangeDuty(email, duty) || conflict || !names.has(selected) || selected === ineligible || selected === assignmentsByDuty.get(duty)) return
    void mutation.save(() => read(client.rpc('set_email_assignment', {
      p_email: email.id, p_duty: duty, p_user: selected, p_expected_version: expected,
    })), updated => {
      if (!updated) return
      changeSelection('')
      setSavedVersion(updated.version)
      reload()
      staffRead.reload()
    })
  }

  return <section className={panel}>
    <h2 className="text-lg font-semibold">Assignments</h2>
    <dl className="my-4 divide-y divide-line text-sm">
      {duties.map(([code, label]) => {
        const id = assignmentsByDuty.get(code)
        return <div key={code} className="grid grid-cols-2 gap-2 py-2">
          <dt className="font-semibold">{label}</dt>
          <dd className="break-words text-muted">{id ? names.get(id) ?? 'Assigned' : 'Unassigned'}</dd>
        </div>
      })}
    </dl>
    {staffRead.result.status === 'ready'
      ? <form className="space-y-3 border-t border-line pt-4" onSubmit={save}>
        <fieldset disabled={mutation.busy || waiting} className="space-y-3">
          <label className="block text-sm font-semibold">Duty<select className={field} value={duty} onChange={event => {
            const next = editableDuties.find(([code]) => code === event.target.value)
            if (next) setDuty(next[0])
            changeSelection('')
          }}>{editableDuties.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <label className="block text-sm font-semibold">Staff member<select className={field} value={selected}
            onChange={event => changeSelection(event.target.value)} required>
            <option value="">{staff.length ? 'Select active staff' : 'No active staff on this page'}</option>
            {staff.map(person => <option key={person.id} value={person.id}
              disabled={person.id === ineligible || person.id === assignmentsByDuty.get(duty)}>
              {person.display_name}{person.id === ineligible ? ' (conflicting duty)' : person.id === assignmentsByDuty.get(duty) ? ' (current)' : ''}
            </option>)}
          </select></label>
          {(cursor.previous || staff.length === pageSize) && <div className="flex flex-wrap gap-2">
            {cursor.previous && <Button variant="outline" onClick={() => { changeSelection(''); cursor.previous?.() }}>Previous staff page</Button>}
            {last && staff.length === pageSize && <Button variant="outline" onClick={() => {
              changeSelection('')
              cursor.next(last.id)
            }}>Next staff page</Button>}
          </div>}
          <Button type="submit" disabled={!names.has(selected) || selected === ineligible || conflict}>
            {assignmentsByDuty.has(duty) ? 'Replace assignee' : 'Assign staff'}
          </Button>
        </fieldset>
        {conflict && <p className="text-sm text-muted">The draft changed. Review the assignments and reselect a staff member.</p>}
        {savedVersion !== undefined && !waiting && <p role="status" className="text-sm text-muted">Assignment saved.</p>}
      </form>
      : <WorkStatus status={staffRead.result.status} reload={staffRead.reload} />}
    {mutation.message && <p role="alert" className="mt-3 text-sm text-red-800">{mutation.message}</p>}
  </section>
}
