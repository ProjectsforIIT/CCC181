import type { WorkSupabaseClient } from '../../lib/supabase'
import type { Database, Tables } from '../../types/database.sprint3'
import { duties, read, type Assignment, type Email } from '../work/data'

export type Transition = Database['public']['Functions']['transition_email']['Args']
type WorkflowEvent = Tables<'email_workflow_events'>

type ActionDefinition = {
  stage: string
  label: string
  evidence?: string
  required?: boolean
  confirm?: string
  review?: boolean
}

export const actions = {
  start_copy: { stage: 'brief', label: 'Start copywriting' },
  submit_copy: { stage: 'copywriting', label: 'Submit copy', evidence: 'Copy text', required: true },
  request_copy_revision: { stage: 'copy_approval', label: 'Request copy revision', evidence: 'Revision feedback', required: true, review: true },
  approve_copy: { stage: 'copy_approval', label: 'Approve copy', evidence: 'Approval notes', review: true },
  submit_design: { stage: 'design', label: 'Submit design', evidence: 'HTTPS design URL', required: true },
  request_design_revision: { stage: 'design_approval', label: 'Request design revision', evidence: 'Revision feedback', required: true, review: true },
  approve_design: { stage: 'design_approval', label: 'Approve design', evidence: 'Approval notes', review: true },
  record_client_pending: { stage: 'client_approval', label: 'Record client pending', evidence: 'Client notes', review: true },
  record_client_revision: { stage: 'client_approval', label: 'Record client revision', evidence: 'Client feedback', required: true, review: true },
  record_client_approval: { stage: 'client_approval', label: 'Record client approval', evidence: 'Client approval notes', review: true },
  complete_build: { stage: 'build', label: 'Record build complete', evidence: 'Build notes' },
  fail_check: { stage: 'check', label: 'Request build corrections', evidence: 'Correction notes', required: true },
  pass_check: { stage: 'check', label: 'Pass Check', evidence: 'Check notes', confirm: 'I confirm the build passed Check.' },
  record_deployment_pending: { stage: 'deployment', label: 'Record deployment pending', evidence: 'Deployment notes' },
  record_deployed: { stage: 'deployment', label: 'Record deployment', evidence: 'Deployment notes', confirm: 'I confirm the email was deployed externally.' },
} satisfies Record<string, ActionDefinition>

type Action = keyof typeof actions
const actionNames = Object.keys(actions) as Action[]

export function actionDetails(action: Action): ActionDefinition {
  return actions[action]
}

export function workflowLabel(value: string) {
  const label = value.replaceAll('_', ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function eventLabel(action: string) {
  if (Object.hasOwn(actions, action)) return actions[action as Action].label
  return workflowLabel(action)
}

const byStage: Record<string, string> = {
  copywriting: 'Copywriter', design: 'Designer', design_approval: 'Design Approver',
  build: 'Builder', deployment: 'Builder',
}

export function responsibleRole(stage: string) {
  return byStage[stage] ?? 'Managing Strategist'
}

export async function workflowNext(client: WorkSupabaseClient, email: string, signal: AbortSignal) {
  const rows = await read(client.rpc('email_workflow_next', { p_email: email }).abortSignal(signal))
  if (!rows?.length) throw { code: '42501' }
  return rows[0].next_user_id ?? null
}

export async function latestEvidence(client: WorkSupabaseClient, email: string, action: string | undefined, version: number, signal: AbortSignal) {
  const query = client.from('email_workflow_events').select('*').eq('email_id', email).lte('version', version)
  if (action) query.eq('action', action)
  return read(query.order('version', { ascending: false }).limit(1).abortSignal(signal).maybeSingle())
}

export function evidenceAction(stage: string) {
  if (stage === 'copy_approval' || stage === 'design') return 'submit_copy'
  if (['design_approval', 'client_approval', 'build', 'check', 'deployment'].includes(stage)) return 'submit_design'
}

export function reviewStage(stage: string) {
  return ['copy_approval', 'design_approval', 'client_approval'].includes(stage)
}

const actionableStates: Record<string, string[]> = {
  brief: ['draft'], copywriting: ['in_progress', 'revision_requested'], copy_approval: ['awaiting_review'],
  design: ['in_progress', 'revision_requested'], design_approval: ['awaiting_review'],
  client_approval: ['pending', 'on_hold'], build: ['in_progress', 'revision_requested'],
  check: ['awaiting_review'], deployment: ['pending'],
}

export function permittedActions(email: Email, next: string | null, user: string, submission?: Pick<WorkflowEvent, 'actor_id'> | null) {
  if (next !== user || !actionableStates[email.stage]?.includes(email.status)) return []
  if (reviewStage(email.stage) && !submission) return []
  if (['copy_approval', 'design_approval'].includes(email.stage) && submission?.actor_id === user) return []
  return actionNames.filter(action => actions[action].stage === email.stage)
}

const handoffDuty: Partial<Record<Action, Assignment['duty']>> = {
  start_copy: 'copywriter', request_copy_revision: 'copywriter', approve_copy: 'designer',
  record_client_revision: 'designer', record_client_approval: 'builder', fail_check: 'builder', pass_check: 'builder',
}

export function actionBlocker(action: Action, email: Email, userId: string, assignments?: Assignment[]) {
  if (action === 'start_copy' && (!email.title?.trim() || !email.brief?.trim())) return 'Add a title and brief to start copywriting.'
  const duty = handoffDuty[action]
  if (!duty || !assignments) return null
  const assignee = assignments.find(row => row.duty === duty)
  if (!assignee) return `Assign a ${duties.find(([key]) => key === duty)?.[1]} first.`
  if (assignee.user_id === userId && ['record_client_approval', 'fail_check', 'pass_check'].includes(action)) {
    return 'Check requires a managing Strategist distinct from the Builder.'
  }
  return null
}

export function canChangeDuty(email: Email, duty: Assignment['duty']) {
  if (email.stage === 'brief' && email.status === 'draft') return true
  if (['copywriting', 'copy_approval'].includes(email.stage)) return duty !== 'copywriter'
  return duty === 'builder' && ['design', 'design_approval', 'client_approval'].includes(email.stage)
}

export function safeDesignUrl(value: string) {
  // Match the backend's URL shape and reject addresses the browser cannot parse.
  if (!/^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]+)?(?:[/?#][^\s\\]*)?$/.test(value)) return null
  const url = URL.parse(value)
  return url?.protocol === 'https:' ? url.href : null
}
