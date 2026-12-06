import { expect, type Page } from '@playwright/test'
import type { Tables } from '../../src/types/database.sprint2'

const origin = 'http://127.0.0.1:54321'
const timestamp = '2026-01-01T00:00:00Z'
const versioned = { version: 0, created_at: timestamp, updated_at: timestamp }
const id = (index: number) => `e0000000-0000-4000-8000-${String(index).padStart(12, '0')}`

export const ids = { brand: id(1), flow: id(2), email: id(3), otherBrand: id(4), otherFlow: id(5), otherEmail: id(6) }
export const staff = Array.from({ length: 23 }, (_, index) => ({
  id: id(100 + index),
  display_name: ['Alex Rivera', 'Jamie Cruz'][index] ?? `Staff ${index + 1}`,
}))

export async function mockSprint2(page: Page, userId: string, roles: () => string[]) {
  const brands: Tables<'brands'>[] = [
    { ...versioned, id: ids.brand, name: 'Harbor Studio', strategist_id: userId, description: null },
    { ...versioned, id: ids.otherBrand, name: 'Mountain Studio', strategist_id: id(9), description: null },
  ]
  const flows: Tables<'email_flows'>[] = [
    { ...versioned, id: ids.flow, name: 'Welcome series', brand_id: ids.brand, description: null },
    { ...versioned, id: ids.otherFlow, name: 'Private series', brand_id: ids.otherBrand, description: null },
  ]
  const draft = { ...versioned, brief: null, deadline_at: null, stage: 'brief', status: 'draft' }
  const emails: Tables<'emails'>[] = [
    { ...draft, id: ids.email, title: 'Welcome email', flow_id: ids.flow },
    { ...draft, id: ids.otherEmail, title: 'Private email', flow_id: ids.otherFlow },
  ]
  const assignments: Tables<'email_assignments'>[] = []
  const state = {
    brands, flows, emails, assignments,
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
  const assigned = (emailId: string) => assignments.some(row => row.email_id === emailId && row.user_id === userId)

  await page.route(`${origin}/rest/v1/**`, async route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const name = pathname.split('/').at(-1) ?? ''
    if (['profiles', 'identity_self_roles'].includes(name) || request.method() === 'OPTIONS') return route.fallback()
    const payload = request.headers().authorization?.split('.')[1]
    expect(payload && JSON.parse(Buffer.from(payload, 'base64url').toString()).sub).toBe(userId)

    if (request.method() === 'GET') {
      state.reads.push({ name, query: searchParams })
      if (state.failNextRead) {
        state.failNextRead = false
        return route.fulfill({ status: 400, json: { code: 'PGRST100' } })
      }
      const filters = Object.fromEntries(searchParams)
      const tables = {
        brands: brands.filter(row => ownsBrand(row.id)),
        email_flows: flows.filter(row => ownsBrand(row.brand_id)),
        emails: emails.filter(row => ownsFlow(row.flow_id) || assigned(row.id)),
        email_assignments: assignments.filter(row => ownsEmail(row.email_id) || row.user_id === userId),
      }
      const rows = tables[name as keyof typeof tables]
      expect(rows, name).toBeDefined()
      const filtered = rows.filter(row => Object.entries(filters).every(([key, value]) => {
        const [operator, argument] = value.split('.', 2)
        if (operator === 'eq') {
          return key === 'email_assignments.user_id'
            ? assignments.some(assignment => 'id' in row && assignment.email_id === row.id && assignment.user_id === argument)
            : row[key as keyof typeof row] === argument
        }
        return operator !== 'gt' || ('id' in row && row.id > argument)
      }))
      const limit = Number(filters.limit ?? filtered.length)
      return route.fulfill({ json: filtered.slice(0, limit) })
    }

    const body = request.postDataJSON() as Record<string, string>
    const denied = () => route.fulfill({ status: 403, json: { code: '42501' } })
    const conflict = () => route.fulfill({ status: 409, json: { code: 'PT409' } })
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
  return state
}
