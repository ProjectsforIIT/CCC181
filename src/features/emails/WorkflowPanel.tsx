import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/button'
import type { WorkSupabaseClient } from '../../lib/supabase'
import { field, panel, WorkStatus, workLink } from '../work/components'
import { deadlineLabel, errorCode, read, useWorkRead, type Assignment, type Email } from '../work/data'
import {
  actionBlocker, actionDetails, actions, eventLabel, evidenceAction, latestEvidence, permittedActions, responsibleRole,
  safeDesignUrl, type Transition,
} from './workflow'

type Action = keyof typeof actions
type Props = { client: WorkSupabaseClient; email: Email; userId: string; next: string | null; managedAssignments?: Assignment[]; reload: (clear?: boolean) => void }

export function WorkflowPanel({ client, email, userId, next, managedAssignments, reload }: Props) {
  const { id, stage, status, version } = email
  const load = useCallback(async (signal: AbortSignal) => {
    const kind = evidenceAction(stage)
    const [submission, feedback] = await Promise.all([
      kind ? latestEvidence(client, id, kind, version, signal) : null,
      status === 'revision_requested' ? latestEvidence(client, id, undefined, version, signal) : null,
    ])
    return { submission, feedback }
  }, [client, id, stage, status, version])
  const workflow = useWorkRead(load)
  const [selection, setSelection] = useState<{ action: Action; version: number }>()
  const [evidence, setEvidence] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [uncertain, setUncertain] = useState<Transition>()
  const [recorded, setRecorded] = useState<number>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  async function send(payload: Transition) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setNotice('')
    try {
      const receipt = await read(client.rpc('transition_email', payload))
      if (!receipt) throw new Error('Receipt unavailable')
      setRecorded(receipt.version)
      setUncertain(undefined)
      setSelection(undefined)
      reload()
      workflow.reload()
    } catch (error) {
      const code = errorCode(error)
      if (code === '42501' || code === 'PT409' || code === '22023') {
        setUncertain(undefined)
        if (code === '42501') {
          setSelection(undefined)
          setNotice('This action is no longer permitted. Your access is being checked.')
          reload()
          workflow.reload(true)
        } else if (code === 'PT409') {
          setSelection(undefined)
          setNotice('The action could not be applied. Review the latest state, evidence and next assignee before trying again.')
          reload()
          workflow.reload(true)
        } else {
          setNotice('Check the evidence or confirmation and try again.')
        }
      } else {
        setUncertain(payload)
        setNotice('The outcome could not be confirmed. Retry the same request to avoid recording it twice.')
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (workflow.result.status !== 'ready') return <section className={panel}>
    <h2 className="mb-3 text-lg font-semibold">Workflow</h2>
    {notice && <p role="alert" className="mb-3 text-sm text-red-800">{notice}</p>}
    <WorkStatus status={workflow.result.status} reload={workflow.reload} />
  </section>
  const { submission, feedback } = workflow.result.data
  const available = permittedActions(email, next, userId, submission)
  const waitingForState = recorded !== undefined && version < recorded
  const stale = selection !== undefined && (selection.version !== version || !available.includes(selection.action))
  const selected = selection && !stale ? selection.action : undefined
  const definition = selected ? actionDetails(selected) : undefined
  const blocker = selected ? actionBlocker(selected, email, userId, managedAssignments) : null

  function select(action: Action) {
    setSelection({ action, version })
    setEvidence('')
    setConfirmed(false)
    setNotice('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || !definition || blocker || waitingForState || uncertain) return
    const value = evidence.trim()
    if ((definition.required && !value) || (selected === 'submit_design' && !safeDesignUrl(value)) ||
      (definition.confirm && !confirmed)) {
      setNotice(selected === 'submit_design' ? 'Enter a valid HTTPS design URL.' : 'Complete the required evidence or confirmation.')
      return
    }
    void send({
      p_email: id, p_action: selected, p_expected_version: version, p_request_id: crypto.randomUUID(),
      p_evidence: value || undefined, p_evidence_version: definition.review ? submission?.version : undefined,
      p_confirmed: confirmed,
    })
  }

  return <section className={panel} aria-labelledby="workflow-heading">
    <h2 id="workflow-heading" className="text-lg font-semibold">Workflow</h2>
    <p className="mt-2 text-sm text-muted">
      {status === 'deployed' ? 'Deployment recorded.' : next === userId
        ? available.length ? 'Your action is needed.' : 'Waiting for eligible review or current evidence.'
        : next ? `Waiting for ${responsibleRole(stage)}.` : 'Waiting for an active assignee.'}
    </p>
    {submission?.evidence && <div className="mt-4 rounded-lg bg-page p-4">
      <h3 className="text-sm font-semibold">{submission.action === 'submit_copy' ? 'Latest copy' : 'Latest design'} · v{submission.version}</h3>
      <Evidence action={submission.action} value={submission.evidence} />
    </div>}
    {feedback?.evidence && <div className="mt-3 rounded-lg bg-page p-4">
      <h3 className="text-sm font-semibold">Latest revision feedback</h3>
      <Evidence action={feedback.action} value={feedback.evidence} />
    </div>}
    {available.length > 0 && !uncertain && !waitingForState && <div className="mt-4 flex flex-wrap gap-2">
      {available.map(action => <Button key={action} variant={selected === action ? 'default' : 'outline'}
        disabled={busy} aria-pressed={selected === action} onClick={() => select(action)}>{actions[action].label}</Button>)}
    </div>}
    {selected && definition && !uncertain && !waitingForState && <form onSubmit={submit} className="mt-4 space-y-3 border-t border-line pt-4">
      {definition.evidence && <label className="block text-sm font-semibold">
        {definition.evidence}{definition.required ? '' : ' (optional)'}
        <textarea className={field} rows={selected === 'submit_copy' ? 6 : 3} value={evidence}
          required={definition.required} disabled={busy} onChange={event => setEvidence(event.target.value)} />
      </label>}
      {definition.confirm && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={confirmed} required disabled={busy}
          onChange={event => setConfirmed(event.target.checked)} />{definition.confirm}
      </label>}
      {blocker && <p className="text-sm text-muted">{blocker}</p>}
      <Button type="submit" disabled={busy || Boolean(blocker)}>{busy ? 'Recording…' : `Confirm: ${definition.label}`}</Button>
      <Button className="ml-2" variant="outline" disabled={busy} onClick={() => setSelection(undefined)}>Cancel</Button>
    </form>}
    {stale && !uncertain && <p role="status" className="mt-3 text-sm text-muted">The workflow changed. Select an available action again.</p>}
    {notice && <p role="alert" className="mt-3 text-sm text-red-800">{notice}</p>}
    {uncertain && <Button className="mt-3" variant="outline" disabled={busy} onClick={() => void send(uncertain)}>Retry same request</Button>}
    {recorded !== undefined && !waitingForState && !notice && <p role="status" className="mt-3 text-sm text-muted">Workflow action recorded.</p>}
  </section>
}

function Evidence({ action, value }: { action: string; value: string }) {
  const url = action === 'submit_design' ? safeDesignUrl(value) : null
  return <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">
    {url ? <a className={workLink} href={url} target="_blank" rel="noreferrer">{value}</a> : value}
  </p>
}

export function WorkflowHistory({ client, email, userId }: Pick<Props, 'client' | 'email' | 'userId'>) {
  const [cursors, setCursors] = useState<number[]>([])
  const before = cursors.at(-1)
  const { id, version } = email
  const load = useCallback(async (signal: AbortSignal) => {
    const history = await read(client.rpc('email_history', { p_email: id, p_before: before, p_limit: 11 }).abortSignal(signal)) ?? []
    const rows = history.slice(0, 10)
    const versions = rows.filter(row => Object.hasOwn(actions, row.action)).map(row => row.version)
    const events = versions.length ? await read(client.from('email_workflow_events')
      .select('version,evidence').eq('email_id', id).in('version', versions).abortSignal(signal)) : []
    return { rows, events: new Map(events?.map(event => [event.version, event.evidence])), more: history.length > 10, version }
  }, [before, client, id, version])
  const { result, reload } = useWorkRead(load)

  return <section className={panel} aria-labelledby="history-heading">
    <h2 id="history-heading" className="text-lg font-semibold">Activity history</h2>
    {result.status === 'ready' ? <>
      {result.data.rows.length ? <ol className="mt-2 divide-y divide-line">
        {result.data.rows.map(row => {
          const value = result.data.events.get(row.version)
          return <li key={row.version} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold">{eventLabel(row.action)}</span>
              <span className="text-xs text-muted">v{row.version} · <time dateTime={row.occurred_at}>{deadlineLabel(row.occurred_at)}</time></span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {row.actor_id === userId ? 'You' : <span title={row.actor_id}>Team member · {row.actor_id.slice(0, 8)}</span>}
            </p>
            {value && <Evidence action={row.action} value={value} />}
          </li>
        })}
      </ol> : <p className="mt-2 text-sm text-muted">No activity on this page.</p>}
      <div className="flex flex-wrap gap-2">
        {cursors.length > 0 && <Button variant="outline" onClick={() => setCursors(current => current.slice(0, -1))}>Newer activity</Button>}
        {result.data.more && <Button variant="outline" onClick={() => {
          const last = result.data.rows.at(-1)
          if (last) setCursors(current => [...current, last.version])
        }}>Older activity</Button>}
      </div>
    </> : <WorkStatus status={result.status} reload={reload} />}
  </section>
}
