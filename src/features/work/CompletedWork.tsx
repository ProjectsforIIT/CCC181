import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/ui/button'
import type { WorkSupabaseClient } from '../../lib/supabase'
import { WorkHeading, WorkList, WorkStatus, panel, useWorkMutation, workLink } from './components'
import { deadlineLabel, emailTitle, pageSize, read, useCursor, useWorkRead, type Email } from './data'

export function CompletedWork({ client, viewer, archived }: { client: WorkSupabaseClient; viewer: string; archived: boolean }) {
  const cursor = useCursor()
  const { after } = cursor
  const load = useCallback((signal: AbortSignal) => {
    // Also constrain ownership explicitly: a Strategist can be assigned to another Strategist's email.
    const query = client.from('emails').select('id,title,deadline_at,archived_at,email_flows!inner(brands!inner(strategist_id))')
      .eq('email_flows.brands.strategist_id', viewer).eq('status', 'deployed').order('id').limit(pageSize)
    if (archived) query.not('archived_at', 'is', null)
    else query.is('archived_at', null)
    if (after) query.gt('id', after)
    return read(query.abortSignal(signal))
  }, [after, archived, client, viewer])
  const { result, reload } = useWorkRead(load)
  return <>
    <WorkHeading title={archived ? 'Archived work' : 'Completed work'} />
    <nav aria-label="Completed work" className="mb-4 flex flex-wrap gap-4">
      <Link className={workLink} to="/completed" aria-current={!archived ? 'page' : undefined}>Completed emails</Link>
      <Link className={workLink} to="/archive" aria-current={archived ? 'page' : undefined}>Archived emails</Link>
    </nav>
    <section className={panel} aria-label={archived ? 'Archived emails list' : 'Completed emails list'}>
      {result.status === 'ready' ? <WorkList rows={result.data ?? []} cursor={cursor}
        empty={archived ? 'No archived emails in your managed brands.' : 'No completed emails in your managed brands.'}>
        {email => <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Link className={workLink} to={`/emails/${email.id}`}>{email.title ?? 'Untitled email'}</Link>
          {email.archived_at && <span className="text-sm text-muted">Archived {deadlineLabel(email.archived_at)}</span>}
        </div>}
      </WorkList> : <WorkStatus status={result.status} reload={reload} />}
    </section>
  </>
}

export function ArchiveControl({ client, email, reload }: {
  client: WorkSupabaseClient; email: Email; reload: (clear?: boolean) => void
}) {
  const [confirmVersion, setConfirmVersion] = useState<number>()
  const [attemptedVersion, setAttemptedVersion] = useState<number>()
  const [receipt, setReceipt] = useState<Email>()
  const mutation = useWorkMutation(reload)
  const archived = Boolean(email.archived_at)
  const waiting = receipt !== undefined && receipt.version > email.version
  const reloadRequired = Boolean(mutation.message) && attemptedVersion === email.version
  const confirm = confirmVersion === email.version
  const action = archived ? 'Restore to completed' : 'Archive email'

  function save() {
    if (!confirm || waiting || reloadRequired) return
    setConfirmVersion(undefined)
    setAttemptedVersion(email.version)
    void mutation.save(() => read(client.rpc('set_email_archive', {
      p_email: email.id, p_expected_version: email.version, p_archive: !archived,
    })), updated => {
      if (updated) setReceipt(updated)
      reload()
    })
  }

  return <section className={panel} aria-label="Archive controls">
    <h2 className="text-lg font-semibold">{archived ? 'Archived email' : 'Completed email'}</h2>
    <div className="mt-3 flex flex-wrap gap-2">
      {confirm ? <>
        <Button disabled={mutation.busy} onClick={save}>{archived ? 'Confirm restore' : 'Confirm archive'}</Button>
        <Button disabled={mutation.busy} variant="outline" onClick={() => setConfirmVersion(undefined)}>Cancel</Button>
      </> : <Button disabled={mutation.busy || waiting || reloadRequired} variant="outline"
        onClick={() => { mutation.setMessage(''); setConfirmVersion(email.version) }}>{action}</Button>}
    </div>
    {confirm && <p className="mt-2 text-sm text-muted">{archived
      ? 'Restore this email to the completed list. Current assignees regain their ordinary access.'
      : `Archive ${emailTitle(email)}? The archive retains its history and attachments.`}</p>}
    {confirmVersion !== undefined && !confirm && <p role="status" className="mt-2 text-sm">The email changed. Review its latest state.</p>}
    {receipt && !waiting && <p role="status" className="mt-2 text-sm">{receipt.archived_at ? 'Email archived.' : 'Email restored to completed.'}</p>}
    {mutation.message && <p role="alert" className="mt-2 text-sm text-red-800">{mutation.message}</p>}
    {reloadRequired && <Button className="mt-2" variant="outline" onClick={() => reload(true)}>Reload email</Button>}
  </section>
}
