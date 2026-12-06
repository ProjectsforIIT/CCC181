import { expect, type Page } from '@playwright/test'
import type { Tables } from '../../src/types/database.sprint4'

const origin = 'http://127.0.0.1:54321'
const timestamp = '2026-01-01T00:00:00Z'
const versioned = { version: 0, created_at: timestamp, updated_at: timestamp }
const id = (index: number) => `e0000000-0000-4000-8000-${String(index).padStart(12, '0')}`

export const ids = { brand: id(1), flow: id(2), email: id(3), otherBrand: id(4), otherFlow: id(5), otherEmail: id(6) }
export const staff = Array.from({ length: 23 }, (_, index) => ({
  id: id(100 + index),
  display_name: ['Alex Rivera', 'Jamie Cruz'][index] ?? `Staff ${index + 1}`,
}))

export async function mockWork(page: Page, userId: string, roles: () => string[]) {
  const brands: Tables<'brands'>[] = [
    { ...versioned, id: ids.brand, name: 'Harbor Studio', strategist_id: userId, description: null },
    { ...versioned, id: ids.otherBrand, name: 'Mountain Studio', strategist_id: id(9), description: null },
  ]
  const flows: Tables<'email_flows'>[] = [
    { ...versioned, id: ids.flow, name: 'Welcome series', brand_id: ids.brand, description: null },
    { ...versioned, id: ids.otherFlow, name: 'Private series', brand_id: ids.otherBrand, description: null },
  ]
  const draft = { ...versioned, archived_at: null, archived_by: null, brief: null, deadline_at: null, stage: 'brief', status: 'draft' }
  const emails: Tables<'emails'>[] = [
    { ...draft, id: ids.email, title: 'Welcome email', flow_id: ids.flow },
    { ...draft, id: ids.otherEmail, title: 'Private email', flow_id: ids.otherFlow },
  ]
  const assignments: Tables<'email_assignments'>[] = []
  const events: Tables<'email_workflow_events'>[] = []
  const attachments: Tables<'email_attachments'>[] = []
  const archiveHistory: { email_id: string; action: string; version: number; actor_id: string; occurred_at: string }[] = []
  const attachmentBytes = new Map<string, Buffer>()
  const outcomes: Record<string, [string, string]> = {
    start_copy: ['copywriting', 'in_progress'], submit_copy: ['copy_approval', 'awaiting_review'],
    request_copy_revision: ['copywriting', 'revision_requested'], approve_copy: ['design', 'in_progress'],
    submit_design: ['design_approval', 'awaiting_review'], request_design_revision: ['design', 'revision_requested'],
    approve_design: ['client_approval', 'pending'], record_client_pending: ['client_approval', 'on_hold'],
    record_client_revision: ['design', 'revision_requested'], record_client_approval: ['build', 'in_progress'],
    complete_build: ['check', 'awaiting_review'], fail_check: ['build', 'revision_requested'],
    pass_check: ['deployment', 'pending'], record_deployment_pending: ['deployment', 'pending'],
    record_deployed: ['deployment', 'deployed'],
  }
  const state = {
    brands, flows, emails, assignments, events, attachments,
    archiveConflict: false,
    searchError: false,
    uploadMode: undefined as 'lost-finalized' | 'lost-unwritten' | 'invalid' | undefined,
    holdUpload: undefined as Promise<void> | undefined,
    denyDownload: false,
    transfers: [] as Array<{ operation: string; id: string; header?: string; mediaType?: string; bytes?: number }>,
    workflowResponse: undefined as 'uncertain' | 'conflict' | 'denied' | undefined,
    nextOverride: new Map<string, string | null>(),
    record(email: Tables<'emails'>, action: string, actor: string, evidence?: string, version?: number, confirmed = false,
      requestId: string = crypto.randomUUID()) {
      const [stage, status] = outcomes[action]
      const event = {
        email_id: email.id, action, actor_id: actor, expected_version: email.version, version: email.version + 1,
        request_id: requestId, from_stage: email.stage, from_status: email.status, stage, status,
        evidence: evidence ?? null, evidence_version: version ?? null, occurred_at: timestamp, confirmed, next_user_id: null,
      }
      Object.assign(email, { stage, status, version: event.version })
      events.push(event)
      return event
    },
    calls: [] as { name: string; body: Record<string, unknown> }[],
    reads: [] as { name: string; query: URLSearchParams }[],
    failNextRead: false,
    conflictNextDraft: false,
    assign(emailId: string, duty: string, assigneeId: string) {
      const row = { email_id: emailId, duty, user_id: assigneeId, assigned_by: userId, assigned_at: timestamp }
      const index = assignments.findIndex(existing => existing.email_id === emailId && existing.duty === duty)
      if (index === -1) assignments.push(row)
      else assignments[index] = row
    },
  }
  let nextId = 200
  const ownsBrand = (brandId: string) => roles().includes('strategist') &&
    brands.some(row => row.id === brandId && row.strategist_id === userId)
  const ownsFlow = (flowId: string) => flows.some(row => row.id === flowId && ownsBrand(row.brand_id))
  const ownsEmail = (emailId: string) => emails.some(row => row.id === emailId && ownsFlow(row.flow_id))
  const assigned = (emailId: string) => emails.some(row => row.id === emailId && !row.archived_at) &&
    assignments.some(row => row.email_id === emailId && row.user_id === userId)

  await page.route(`${origin}/rest/v1/**`, async route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const name = pathname.split('/').at(-1) ?? ''
    if (['profiles', 'identity_self_roles'].includes(name) || request.method() === 'OPTIONS') return route.fallback()
    const payload = request.headers().authorization?.split('.')[1]
    expect(payload && JSON.parse(Buffer.from(payload, 'base64url').toString()).sub).toBe(userId)

    if (request.method() === 'GET' || request.method() === 'HEAD') {
      state.reads.push({ name, query: searchParams })
      if (state.failNextRead && name === 'brands') {
        state.failNextRead = false
        return route.fulfill({ status: 400, json: { code: 'PGRST100' } })
      }
      const filters = Object.fromEntries(searchParams)
      const tables = {
        brands: brands.filter(row => ownsBrand(row.id)),
        email_flows: flows.filter(row => ownsBrand(row.brand_id)),
        emails: emails.filter(row => ownsFlow(row.flow_id) || assigned(row.id)),
        email_workflow_events: events.filter(row => ownsEmail(row.email_id) || assigned(row.email_id)),
        email_assignments: assignments.filter(row => ownsEmail(row.email_id) || (row.user_id === userId && assigned(row.email_id))),
        email_attachments: attachments.filter(row => row.finalized_at && (ownsEmail(row.email_id) || assigned(row.email_id))),
      }
      const rows = tables[name as keyof typeof tables]
      expect(rows, name).toBeDefined()
      const filtered = rows.filter(row => Object.entries(filters).every(([key, value]) => {
        const [operator, argument] = value.split('.', 2)
        if (key === 'email_flows.brands.strategist_id') return 'id' in row && ownsEmail(row.id)
        if (operator === 'is') return row[key as keyof typeof row] === null
        if (operator === 'not') return row[key as keyof typeof row] !== null
        if (operator === 'eq') {
          return key === 'email_assignments.user_id'
            ? assignments.some(assignment => 'id' in row && assignment.email_id === row.id && assignment.user_id === argument)
            : String(row[key as keyof typeof row]) === value.slice(3)
        }
        if (operator === 'lte') return 'version' in row && row.version <= Number(argument)
        if (operator === 'in') return 'version' in row && argument.slice(1, -1).split(',').includes(String(row.version))
        return operator !== 'gt' || ('id' in row && row.id > argument)
      }))
      if (filters.order === 'id.asc') filtered.sort((a, b) => 'id' in a && 'id' in b ? a.id.localeCompare(b.id) : 0)
      if (filters.order?.startsWith('finalized_at.desc')) filtered.reverse()
      if (filters.order === 'version.desc') filtered.sort((a, b) =>
        Number('version' in b ? b.version : 0) - Number('version' in a ? a.version : 0))
      if (request.method() === 'HEAD') {
        const range = filtered.length ? `0-${filtered.length - 1}/${filtered.length}` : '*/0'
        return route.fulfill({ headers: { 'content-range': range, 'access-control-expose-headers': 'content-range' } })
      }
      const limit = Number(filters.limit ?? filtered.length)
      return route.fulfill({ json: filtered.slice(0, limit) })
    }

    const body = request.postDataJSON() as Record<string, string>
    const denied = () => route.fulfill({ status: 403, json: { code: '42501' } })
    const conflict = () => route.fulfill({ status: 409, json: { code: 'PT409' } })
    if (name === 'search_work') {
      state.calls.push({ name, body })
      if (state.searchError) return route.fulfill({ status: 400, json: { code: '22023' } })
      const rows = body.p_kind === 'flow'
        ? flows.filter(row => ownsFlow(row.id) || emails.some(email => email.flow_id === row.id && assigned(email.id)))
          .map(row => ({ id: row.id, name: row.name, flow_id: row.id, brand_id: row.brand_id }))
        : emails.filter(row => ownsEmail(row.id) || assigned(row.id)).map(row => ({
          id: row.id, name: row.title, flow_id: row.flow_id, brand_id: flows.find(flow => flow.id === row.flow_id)!.brand_id,
        }))
      return route.fulfill({ json: rows.filter(row => row.name?.toLowerCase().includes(body.p_query.toLowerCase()) &&
        (!body.p_after || row.id > body.p_after)).sort((a, b) => a.id.localeCompare(b.id)).slice(0, Number(body.p_limit)) })
    }
    if (name === 'set_email_archive') {
      state.calls.push({ name, body })
      const email = emails.find(row => row.id === body.p_email)
      if (!email || !ownsEmail(email.id)) return denied()
      if (state.archiveConflict) {
        state.archiveConflict = false
        email.version++
        return conflict()
      }
      const archive = Boolean(body.p_archive)
      if (email.version !== Number(body.p_expected_version) || email.status !== 'deployed' || Boolean(email.archived_at) === archive) return conflict()
      Object.assign(email, { archived_at: archive ? timestamp : null, archived_by: archive ? userId : null, version: email.version + 1 })
      archiveHistory.push({ email_id: email.id, actor_id: userId, action: archive ? 'email_archived' : 'email_restored',
        version: email.version, occurred_at: timestamp })
      return route.fulfill({ json: email })
    }
    if (name === 'email_workflow_next') {
      const email = emails.find(row => row.id === body.p_email)
      if (!email || !(ownsEmail(email.id) || assigned(email.id))) return route.fulfill({ json: [] })
      const flow = flows.find(row => row.id === email.flow_id)!
      const brand = brands.find(row => row.id === flow.brand_id)!
      const duty: Record<string, string> = { copywriting: 'copywriter', design: 'designer', design_approval: 'design_approver', build: 'builder', deployment: 'builder' }
      const next = state.nextOverride.has(email.id) ? state.nextOverride.get(email.id) : email.status === 'deployed'
        ? null : duty[email.stage] ? assignments.find(row => row.email_id === email.id && row.duty === duty[email.stage])?.user_id ?? null
          : brand.strategist_id
      return route.fulfill({ json: [{ next_user_id: next }] })
    }
    if (name === 'email_history') {
      if (!(ownsEmail(body.p_email) || assigned(body.p_email))) return route.fulfill({ json: [] })
      const rows = [...events, ...archiveHistory].filter(event => event.email_id === body.p_email &&
        (!body.p_before || event.version < Number(body.p_before))).sort((a, b) => b.version - a.version)
      return route.fulfill({ json: rows.slice(0, Number(body.p_limit)) })
    }
    if (name === 'transition_email') {
      state.calls.push({ name, body })
      const email = emails.find(row => row.id === body.p_email)
      if (!email || !(ownsEmail(email.id) || assigned(email.id)) || state.workflowResponse === 'denied') return denied()
      if (state.workflowResponse === 'conflict') {
        state.workflowResponse = undefined
        email.version++
        return conflict()
      }
      const existing = events.find(row => row.request_id === body.p_request_id)
      if (existing) return route.fulfill({ json: existing })
      if (email.version !== Number(body.p_expected_version)) return conflict()
      const event = state.record(email, body.p_action, userId, body.p_evidence,
        body.p_evidence_version === undefined ? undefined : Number(body.p_evidence_version),
        Boolean(body.p_confirmed), body.p_request_id)
      if (state.workflowResponse === 'uncertain') {
        state.workflowResponse = undefined
        return route.abort('failed')
      }
      return route.fulfill({ json: event })
    }
    if (name === 'email_parent_context') {
      if (!ownsEmail(body.p_email) && !assigned(body.p_email)) return route.fulfill({ json: [] })
      const email = emails.find(row => row.id === body.p_email)!
      const flow = flows.find(row => row.id === email.flow_id)!
      const brand = brands.find(row => row.id === flow.brand_id)!
      return route.fulfill({ json: [{ brand_id: brand.id, brand_name: brand.name, flow_id: flow.id, flow_name: flow.name }] })
    }
    if (name === 'assignment_staff') {
      if (!ownsEmail(body.p_email)) return denied()
      state.calls.push({ name, body })
      return route.fulfill({ json: staff.filter(row => !body.p_after || row.id > body.p_after).slice(0, Number(body.p_limit)) })
    }
    state.calls.push({ name, body })
    switch (name) {
      case 'create_brand': {
        if (!roles().includes('strategist')) return denied()
        const brand = { ...versioned, id: id(nextId++), name: body.p_name, description: body.p_description ?? null, strategist_id: userId }
        brands.push(brand)
        return route.fulfill({ json: brand })
      }
      case 'create_email_flow': {
        if (!ownsBrand(body.p_brand)) return denied()
        const flow = { ...versioned, id: id(nextId++), name: body.p_name, description: body.p_description ?? null, brand_id: body.p_brand }
        flows.push(flow)
        return route.fulfill({ json: flow })
      }
      case 'create_email': {
        if (!ownsFlow(body.p_flow)) return denied()
        const email = { ...draft, id: id(nextId++), title: body.p_title ?? null, flow_id: body.p_flow }
        emails.push(email)
        return route.fulfill({ json: email })
      }
      case 'update_brand':
      case 'update_email_flow': {
        const brand = name === 'update_brand'
        if (!(brand ? ownsBrand(body.p_brand) : ownsFlow(body.p_flow))) return denied()
        const row = brand ? brands.find(item => item.id === body.p_brand)! : flows.find(item => item.id === body.p_flow)!
        if (row.version !== Number(body.p_expected_version)) return conflict()
        Object.assign(row, { name: body.p_name, description: body.p_description ?? null, version: row.version + 1 })
        return route.fulfill({ json: row })
      }
      case 'update_email_draft':
      case 'set_email_assignment': {
        if (!ownsEmail(body.p_email)) return denied()
        const email = emails.find(row => row.id === body.p_email)!
        if (name === 'update_email_draft' && state.conflictNextDraft) {
          state.conflictNextDraft = false
          Object.assign(email, { title: 'Updated elsewhere', version: email.version + 1 })
        }
        if (email.version !== Number(body.p_expected_version)) return conflict()
        if (name === 'update_email_draft') {
          Object.assign(email, { title: body.p_title ?? null, brief: body.p_brief ?? null, deadline_at: body.p_deadline_at ?? null })
        } else {
          if (!staff.some(row => row.id === body.p_user)) return route.fulfill({ status: 400, json: { code: '22023' } })
          const opposite = body.p_duty === 'designer' ? 'design_approver' : body.p_duty === 'design_approver' ? 'designer' : ''
          if (assignments.some(row => row.email_id === email.id && row.duty === opposite && row.user_id === body.p_user)) {
            return route.fulfill({ status: 409, json: { code: '23505' } })
          }
          state.assign(email.id, body.p_duty, body.p_user)
        }
        email.version++
        return route.fulfill({ json: email })
      }
      default:
        throw new Error(`Unexpected work call: ${name}`)
    }
  })
  await page.route(`${origin}/functions/v1/email-attachments?**`, async route => {
    const request = route.request()
    const headers = {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization, apikey, content-type, x-file-name',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const payload = request.headers().authorization?.split('.')[1]
    expect(payload && JSON.parse(Buffer.from(payload, 'base64url').toString()).sub).toBe(userId)
    const params = new URL(request.url()).searchParams
    if (request.method() === 'GET') {
      const attachmentId = params.get('id') ?? ''
      state.transfers.push({ operation: 'download', id: attachmentId })
      const item = attachments.find(row => row.id === attachmentId)
      if (!item || state.denyDownload || !(ownsEmail(item.email_id) || assigned(item.email_id))) {
        return route.fulfill({ status: 404, headers })
      }
      return route.fulfill({ headers, contentType: 'application/octet-stream',
        body: attachmentBytes.get(item.id) ?? Buffer.alloc(item.byte_size) })
    }
    const emailId = params.get('email_id') ?? ''
    const email = emails.find(row => row.id === emailId)
    const header = request.headers()['x-file-name']
    const mediaType = request.headers()['content-type']
    const body = request.postDataBuffer() ?? Buffer.alloc(0)
    state.transfers.push({ operation: 'upload', id: emailId, header, mediaType, bytes: body.length })
    await state.holdUpload
    if (!email || email.archived_at || email.status === 'deployed' || !(ownsEmail(emailId) || assigned(emailId))) {
      return route.fulfill({ status: 403, headers })
    }
    const mode = state.uploadMode
    state.uploadMode = undefined
    if (mode === 'invalid') return route.fulfill({ status: 415, headers })
    if (mode === 'lost-unwritten') return route.fulfill({ status: 503, headers })
    const attachment = {
      id: id(nextId++), email_id: emailId, uploaded_by: userId, display_name: decodeURIComponent(header ?? ''),
      media_type: mediaType, byte_size: body.length, created_at: timestamp, finalized_at: timestamp, abandoned_at: null,
    }
    attachments.push(attachment)
    attachmentBytes.set(attachment.id, body)
    if (mode === 'lost-finalized') return route.fulfill({ status: 503, headers })
    return route.fulfill({ status: 201, headers, json: { id: attachment.id } })
  })
  return state
}
