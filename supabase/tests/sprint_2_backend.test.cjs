/* Real PostgREST against a fresh socket-only PostgreSQL cluster with a synthetic Auth catalog. */
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { createHmac, randomBytes, randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { lstatSync, readdirSync, readFileSync } = require('node:fs')
const { isAbsolute, join } = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')

const socket = process.env.JH_TEST_PG_SOCKET
const pgPackage = process.env.JH_TEST_PG_PACKAGE
const postgrest = process.env.JH_TEST_POSTGREST
const port = 55429
const origin = 'http://127.0.0.1:55430'

function signToken(secret, claims) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const payload = encode({ ...claims, exp: Math.floor(Date.now() / 1000) + 300 })
  const input = `${encode({ alg: 'HS256', typ: 'JWT' })}.${payload}`
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`
}

async function request(path, { token, method = 'GET', body } = {}) {
  const headers = { 'Accept-Profile': 'public', 'Content-Profile': 'public' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method === 'HEAD') headers.Prefer = 'count=exact'
  const response = await fetch(origin + path, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  const text = await response.text()
  return { status: response.status, data: text ? JSON.parse(text) : null, range: response.headers.get('content-range') }
}

function expect(result, status, code) {
  assert.equal(result.status, status, `Unexpected API status (code: ${result.data?.code ?? 'none'})`)
  if (code) assert.equal(result.data?.code, code)
  return result.data
}

const rpc = (token, name, body) => request(`/rpc/${name}`, { token, method: 'POST', body })
const list = async (token, table, select = 'id') => expect(await request(`/${table}?select=${select}`, { token }), 200)

async function provision(db, secret, name, role, active = true) {
  const id = randomUUID()
  const session = randomUUID()
  await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${name}@example.test`])
  await db.query('insert into public.profiles(id,display_name,active) values ($1,$2,$3)', [id, name, active])
  await db.query("insert into auth.sessions(id,user_id,aal) values ($1,$2,'aal1')", [session, id])
  if (role) await db.query('insert into identity_private.system_roles(user_id,role) values ($1,$2)', [id, role])
  const token = signToken(secret, { role: 'authenticated', sub: id, session_id: session })
  return { id, session, token }
}

async function fixtureSchema(db) {
  await db.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role authenticator login noinherit;
    grant anon, authenticated, service_role to authenticator;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean not null,
      file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text not null, name text not null, metadata jsonb, primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated, service_role;
    grant all on storage.objects to anon, authenticated, service_role;
    create policy synthetic_permissive_storage on storage.objects for all using (true) with check (true);
    create schema auth;
    grant usage on schema auth to authenticated, anon, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb, email_confirmed_at timestamptz);
    create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users, status text);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users,
        factor_id uuid references auth.mfa_factors, aal text, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  const directory = join(__dirname, '../migrations')
  const files = readdirSync(directory).filter(file => file.endsWith('.sql')).sort()
  for (const file of files) {
    await db.query(readFileSync(join(directory, file), 'utf8'))
  }
}

async function startRest(t, secret, ownerToken, ownerBrand) {
  const dbUri = new URL('postgresql://authenticator@localhost/postgres')
  dbUri.searchParams.set('host', socket)
  dbUri.searchParams.set('port', port)
  const child = spawn(postgrest, [], {
    env: {
      PGRST_DB_URI: dbUri.href, PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon',
      PGRST_JWT_SECRET: secret, PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: new URL(origin).port,
      PGRST_LOG_LEVEL: 'crit',
    },
    stdio: 'ignore',
  })
  const closed = new Promise(resolve => {
    child.once('close', resolve)
    child.once('error', resolve)
  })
  t.after(async () => {
    child.kill('SIGTERM')
    if (!await Promise.race([closed.then(() => true), delay(1500, false, { ref: false })])) child.kill('SIGKILL')
    await closed
  })
  await once(child, 'spawn')
  for (let attempt = 0; attempt < 40; attempt++) {
    assert.equal(child.exitCode, null, 'PostgREST stopped before it was ready')
    const probe = await request('/brands?select=id', { token: ownerToken }).catch(() => null)
    if (probe?.status === 200 && probe.data.some(row => row.id === ownerBrand)) return
    await delay(125)
  }
  assert.fail('Isolated PostgREST did not return the synthetic baseline')
}

test('Sprint 2 core records and duties through PostgREST', { timeout: 60000 }, async t => {
  assert.ok(socket && isAbsolute(socket) && lstatSync(join(socket, `.s.PGSQL.${port}`)).isSocket())
  assert.ok(pgPackage && isAbsolute(pgPackage) && postgrest && isAbsolute(postgrest))
  const { Client } = require(pgPackage)
  const db = new Client({
    host: socket, port, user: 'postgres', database: 'postgres', password: 'fixture-only', ssl: false,
    connectionTimeoutMillis: 5000, statement_timeout: 10000,
  })
  await db.connect()
  t.after(() => db.end())
  const { rows: [baseline] } = await db.query(`
    select inet_server_addr() is null and current_user = 'postgres'
      and current_database() = 'postgres' and current_setting('server_version_num')::int/10000 = 17
      and to_regnamespace('auth') is null and to_regclass('public.brands') is null as fresh
  `)
  assert.equal(baseline.fresh, true, 'requires a fresh isolated PostgreSQL 17 cluster')
  await fixtureSchema(db)

  const secret = randomBytes(48).toString('hex')
  const owner = await provision(db, secret, 'owner', 'strategist')
  const other = await provision(db, secret, 'other-owner', 'strategist')
  const worker = await provision(db, secret, 'worker')
  const replacement = await provision(db, secret, 'replacement')
  const inactive = await provision(db, secret, 'inactive', null, false)
  const admin = await provision(db, secret, 'account-admin', 'admin')
  const { rows: [baselineBrand] } = await db.query(
    "insert into public.brands (strategist_id, name) values ($1,'REST readiness fixture') returning id", [owner.id],
  )
  await startRest(t, secret, owner.token, baselineBrand.id)

  let brand, otherBrand, flow, otherFlow, email, sibling, foreign
  await t.test('T03 creates and updates only the managing Strategist’s parents and draft emails', async () => {
    brand = expect(await rpc(owner.token, 'create_brand', { p_name: 'Brand A' }), 200)
    otherBrand = expect(await rpc(other.token, 'create_brand', { p_name: 'Brand B' }), 200)
    expect(await rpc(admin.token, 'create_brand', { p_name: 'Admin brand' }), 403, '42501')
    expect(await rpc(owner.token, 'create_email_flow', { p_brand: otherBrand.id, p_name: 'Wrong brand' }), 403, '42501')
    expect(await rpc(owner.token, 'create_email_flow', { p_brand: randomUUID(), p_name: 'Unknown' }), 403, '42501')
    brand = expect(await rpc(owner.token, 'update_brand', {
      p_brand: brand.id, p_expected_version: 0, p_name: 'Brand A renamed', p_description: 'Management notes',
    }), 200)
    assert.equal(brand.version, 1)
    expect(await rpc(owner.token, 'update_brand', {
      p_brand: brand.id, p_expected_version: 0, p_name: 'Stale', p_description: null,
    }), 409, 'PT409')
    flow = expect(await rpc(owner.token, 'create_email_flow', { p_brand: brand.id, p_name: 'Flow A' }), 200)
    assert.equal(flow.brand_id, brand.id)
    flow = expect(await rpc(owner.token, 'update_email_flow', {
      p_flow: flow.id, p_expected_version: 0, p_name: 'Flow A renamed', p_description: 'Flow notes',
    }), 200)
    assert.equal(flow.version, 1)
    otherFlow = expect(await rpc(other.token, 'create_email_flow', { p_brand: otherBrand.id, p_name: 'Flow B' }), 200)
    const create = (actor, id) => rpc(actor.token, 'create_email', { p_flow: id })
    expect(await create(owner, otherFlow.id), 403, '42501')
    expect(await create(owner, randomUUID()), 403, '42501')
    email = expect(await create(owner, flow.id), 200)
    sibling = expect(await create(owner, flow.id), 200)
    foreign = expect(await create(other, otherFlow.id), 200)
    assert.equal(email.flow_id, flow.id)
    assert.equal(email.title, null)
    assert.deepEqual(await list(other.token, 'brands'), [{ id: otherBrand.id }])
    assert.deepEqual(await list(other.token, 'emails'), [{ id: foreign.id }])
    assert.deepEqual(await list(worker.token, 'emails'), [])
  })

  const assign = (actor, id, version, duty, user) => rpc(actor.token, 'set_email_assignment', {
    p_email: id, p_expected_version: version, p_duty: duty, p_user: user,
  })
  await t.test('Anonymous requests, direct writes, cross-scope RPCs and incorrect relationships are denied', async () => {
    for (const table of ['brands', 'email_flows', 'emails', 'email_assignments']) {
      expect(await request(`/${table}`), 401, '42501')
      expect(await request(`/${table}`, { method: 'POST', body: {} }), 401, '42501')
      const key = table === 'email_assignments' ? 'email_id' : 'id'
      const data = { [key]: randomUUID() }
      const filter = `?${key}=eq.${email.id}`
      for (const method of ['POST', 'PATCH', 'DELETE']) {
        expect(await request(`/${table}${method === 'POST' ? '' : filter}`, {
          token: owner.token, method, body: method === 'DELETE' ? undefined : data,
        }), 403, '42501')
      }
    }
    const anonCreate = await rpc(undefined, 'create_brand', { p_name: 'Anonymous' })
    assert.ok([401, 404].includes(anonCreate.status))
    expect(await assign(other, email.id, 0, 'builder', worker.id), 403, '42501')
    expect(await assign(worker, email.id, 0, 'builder', replacement.id), 403, '42501')
    expect(await assign(admin, email.id, 0, 'builder', worker.id), 403, '42501')
    expect(await assign(owner, email.id, 0, 'designer', inactive.id), 400, '22023')
    expect(await assign(owner, email.id, 0, 'design_lead', worker.id), 400, '22023')
    expect(await assign(owner, email.id, 0, 'copywriter', randomUUID()), 400, '22023')
    expect(await request('/email_draft_events', { token: owner.token }), 404, 'PGRST205')
    const missing = randomUUID()
    await assert.rejects(db.query("insert into public.email_flows (brand_id,name) values ($1,'orphan')", [missing]), { code: '23503' })
    await assert.rejects(db.query('insert into public.emails (flow_id) values ($1)', [missing]), { code: '23503' })
    await assert.rejects(db.query("insert into public.email_assignments values ($1,'builder',$2,$3)", [missing, worker.id, owner.id]), { code: '23503' })
    await assert.rejects(db.query('delete from public.brands where id=$1', [brand.id]), { code: '23503' })
    await assert.rejects(db.query('delete from public.email_flows where id=$1', [flow.id]), { code: '23503' })
    await assert.rejects(db.query("update public.emails set stage='design' where id=$1", [email.id]), { code: '23514' })
  })

  await t.test('T04 validates a draft, limits staff directory and checks first-handoff prerequisites', async () => {
    const draft = overrides => rpc(owner.token, 'update_email_draft', {
      p_email: email.id, p_expected_version: 0, p_title: 'Email A', p_brief: 'Synthetic brief',
      p_deadline_at: null, ...overrides,
    })
    const handoff = () => db.query('select work_private.require_first_handoff($1)', [email.id])
    await assert.rejects(handoff(), { code: '23514' })
    expect(await draft({ p_brief: '\t ' }), 400, '23514')
    expect(await draft({ p_deadline_at: 'infinity' }), 400, '23514')
    expect(await draft({ p_deadline_at: 'not a timestamp' }), 400, '22007')
    const due = expect(await rpc(owner.token, 'update_email_draft', {
      p_email: sibling.id, p_expected_version: 0, p_deadline_at: '2026-12-01T12:30:00+08:00',
    }), 200)
    assert.equal(new Date(due.deadline_at).toISOString(), '2026-12-01T04:30:00.000Z')
    const cleared = expect(await rpc(owner.token, 'update_email_draft', {
      p_email: sibling.id, p_expected_version: due.version,
    }), 200)
    assert.equal(cleared.deadline_at, null)
    email = expect(await draft(), 200)
    assert.equal(email.deadline_at, null)
    await assert.rejects(handoff(), { code: '23514' })
    const directory = expect(await rpc(owner.token, 'assignment_staff', { p_email: email.id }), 200)
    assert.ok(directory.some(entry => entry.id === worker.id))
    assert.ok(directory.every(entry => entry.id !== inactive.id && Object.keys(entry).sort().join(',') === 'display_name,id'))
    const page = expect(await rpc(owner.token, 'assignment_staff', { p_email: email.id, p_limit: 1 }), 200)
    assert.deepEqual(page, directory.slice(0, 1))
    const next = expect(await rpc(owner.token, 'assignment_staff', { p_email: email.id, p_after: page[0].id }), 200)
    assert.deepEqual(next, directory.slice(1))
    expect(await rpc(other.token, 'assignment_staff', { p_email: email.id }), 403, '42501')
    expect(await rpc(worker.token, 'assignment_staff', { p_email: email.id }), 403, '42501')
    email = expect(await assign(owner, email.id, email.version, 'copywriter', worker.id), 200)
    await handoff()
    expect(await assign(owner, email.id, email.version, 'copywriter', worker.id), 409, 'PT409')
  })

  await t.test('Assignee sees one email and minimal parent context; an existing token loses assignment-derived scope', async () => {
    assert.deepEqual(await list(worker.token, 'emails'), [{ id: email.id }])
    assert.deepEqual(await list(worker.token, 'brands'), [])
    assert.deepEqual(await list(worker.token, 'email_flows'), [])
    const assignedDrafts = '/emails?select=id,email_assignments!inner(user_id)&stage=eq.brief&status=eq.draft'
      + `&email_assignments.user_id=eq.${worker.id}`
    const countDrafts = (token, path = assignedDrafts) => request(path, { token, method: 'HEAD' })
    const scopedCount = await countDrafts(worker.token)
    expect(scopedCount, 200)
    assert.equal(scopedCount.range, '0-0/1')
    const foreignCount = await countDrafts(worker.token, `${assignedDrafts}&id=eq.${foreign.id}`)
    expect(foreignCount, 200)
    assert.match(foreignCount.range, /\/0$/)
    const adminCount = await countDrafts(admin.token, '/emails?select=id&status=eq.draft')
    expect(adminCount, 200)
    assert.match(adminCount.range, /\/0$/)
    const anonymousCount = await countDrafts(undefined, '/emails?select=id')
    expect(anonymousCount, 401)
    assert.equal(anonymousCount.range, null)
    assert.deepEqual(expect(await rpc(worker.token, 'email_parent_context', { p_email: email.id }), 200), [{
      brand_id: brand.id, brand_name: brand.name, flow_id: flow.id, flow_name: flow.name,
    }])
    for (const id of [sibling.id, foreign.id, randomUUID()]) {
      assert.deepEqual(expect(await rpc(worker.token, 'email_parent_context', { p_email: id }), 200), [])
    }
    email = expect(await assign(owner, email.id, email.version, 'copywriter', replacement.id), 200)
    assert.deepEqual(await list(worker.token, 'emails'), [])
    assert.deepEqual(await list(worker.token, 'email_assignments', 'duty'), [])
    const revokedCount = await countDrafts(worker.token)
    expect(revokedCount, 200)
    assert.match(revokedCount.range, /\/0$/)
    assert.deepEqual(expect(await rpc(worker.token, 'email_parent_context', { p_email: email.id }), 200), [])
    assert.deepEqual(await list(replacement.token, 'emails'), [{ id: email.id }])
    const event = await db.query('select action, prior_user_id, new_user_id, actor_id from work_private.email_draft_events where email_id=$1 and email_version=$2', [email.id, email.version])
    assert.deepEqual(event.rows, [{
      action: 'duty_reassigned', prior_user_id: worker.id, new_user_id: replacement.id, actor_id: owner.id,
    }])
    await assert.rejects(db.query('delete from work_private.email_draft_events'), { code: '23514' })
  })

  await t.test('Concurrent writers share a version and incompatible duties leave no partial change', async () => {
    const raced = await Promise.all(['designer', 'design_approver'].map(duty =>
      assign(owner, email.id, email.version, duty, worker.id)))
    assert.deepEqual(raced.map(result => result.status).sort(), [200, 409])
    const previousVersion = email.version
    email = expect(raced.find(result => result.status === 200), 200)
    assert.equal(email.version, previousVersion + 1)
    const duties = await list(worker.token, 'email_assignments', 'duty')
    assert.equal(duties.length, 1)
    const conflicting = duties[0].duty === 'designer' ? 'design_approver' : 'designer'
    expect(await assign(owner, email.id, email.version, conflicting, worker.id), 409, '23505')
    assert.deepEqual(await list(worker.token, 'email_assignments', 'duty'), duties)
    const { rows: [state] } = await db.query(`
      select version, (select count(*) from work_private.email_draft_events where email_id=$1) as events
      from public.emails where id=$1
    `, [email.id])
    assert.equal(Number(state.version), email.version)
    assert.equal(Number(state.events), email.version)
  })

  await t.test('Live profile, role and session changes gate subsequent requests with the same tokens', async () => {
    await db.query('update public.profiles set active=false where id=$1', [replacement.id])
    assert.deepEqual(await list(replacement.token, 'emails'), [])
    await assert.rejects(db.query('select work_private.require_first_handoff($1)', [email.id]), { code: '23514' })
    await db.query('delete from auth.sessions where id=$1', [worker.session])
    assert.deepEqual(await list(worker.token, 'emails'), [])
    await db.query("delete from identity_private.system_roles where user_id=$1 and role='strategist'", [owner.id])
    assert.deepEqual(await list(owner.token, 'brands'), [])
    assert.deepEqual(await list(owner.token, 'emails'), [])
    expect(await assign(owner, email.id, email.version, 'builder', worker.id), 403, '42501')
    assert.deepEqual(await list(other.token, 'emails'), [{ id: foreign.id }])
  })
  await t.test('Sprint 3 workflow evidence, live actors, revisions, concurrency and rollback', async () => {
    const writer = await provision(db, secret, 'workflow-writer')
    const designer = await provision(db, secret, 'workflow-designer')
    const reviewer = await provision(db, secret, 'workflow-reviewer')
    const builder = await provision(db, secret, 'workflow-builder')
    let draft = expect(await rpc(other.token, 'create_email', { p_flow: otherFlow.id, p_title: 'Workflow' }), 200)
    draft = expect(await rpc(other.token, 'update_email_draft', {
      p_email: draft.id, p_expected_version: draft.version, p_title: 'Workflow', p_brief: 'Brief',
    }), 200)
    for (const [duty, staff] of Object.entries({ copywriter: other, designer, design_approver: reviewer, builder })) {
      draft = expect(await assign(other, draft.id, draft.version, duty, staff.id), 200)
    }
    const body = (action, fields) => ({
      p_email: draft.id, p_expected_version: draft.version, p_request_id: randomUUID(), p_action: action, ...fields,
    })
    const send = (actor, args) => rpc(actor?.token, 'transition_email', args)
    const run = async (actor, action, fields) => {
      const row = expect(await send(actor, body(action, fields)), 200)
      draft.version = row.version
      return row
    }
    const denied = await send(undefined, body('start_copy'))
    assert.ok([401, 404].includes(denied.status))
    expect(await send(writer, body('start_copy')), 403, '42501')

    // Self-review is denied using persisted submission authorship.
    const self = draft
    await run(other, 'start_copy')
    const ownCopy = await run(other, 'submit_copy', { p_evidence: 'Own draft' })
    expect(await send(other, body('approve_copy', { p_evidence_version: ownCopy.version })), 403, '42501')
    expect(await assign(other, self.id, self.version, 'copywriter', writer.id), 409, 'PT409')

    draft = expect(await rpc(other.token, 'create_email', { p_flow: otherFlow.id, p_title: 'Second workflow' }), 200)
    draft = expect(await rpc(other.token, 'update_email_draft', {
      p_email: draft.id, p_expected_version: 0, p_title: 'Second workflow', p_brief: 'Brief',
    }), 200)
    for (const [duty, staff] of Object.entries({ copywriter: writer, designer, design_approver: reviewer, builder: other })) {
      draft = expect(await assign(other, draft.id, draft.version, duty, staff.id), 200)
    }
    const start = body('start_copy')
    const competingStart = body('start_copy')
    const [a, b] = await Promise.all([send(other, start), send(other, competingStart)])
    assert.deepEqual([a.status, b.status].sort(), [200, 409])
    const [receipt, acceptedRequest] = a.status === 200 ? [a, start] : [b, competingStart]
    assert.deepEqual(await send(other, acceptedRequest), receipt)
    expect(await send(other, { ...acceptedRequest, p_evidence: 'Mismatch' }), 409, 'PT409')
    draft.version = (a.status === 200 ? a : b).data.version
    const copy = await run(writer, 'submit_copy', { p_evidence: 'Approved copy' })
    expect(await send(other, body('approve_copy', { p_evidence_version: copy.version - 1 })), 409, 'PT409')
    await run(other, 'request_copy_revision', { p_evidence_version: copy.version, p_evidence: 'Clarify' })
    const copy2 = await run(writer, 'submit_copy', { p_evidence: 'Revised copy' })
    await run(other, 'approve_copy', { p_evidence_version: copy2.version })
    const statePath = '/emails?id=eq.' + draft.id + '&select=stage,status,version'
    const evidencePath = '/email_workflow_events?email_id=eq.' + draft.id + '&order=version.asc'
    const snapshot = async () => ({
      state: expect(await request(statePath, { token: designer.token }), 200),
      evidence: expect(await request(evidencePath, { token: designer.token }), 200),
      history: expect(await rpc(designer.token, 'email_history', { p_email: draft.id }), 200),
    })
    const beforeInvalidLinks = await snapshot()
    for (const url of [
      'https://example.test:99999/design', 'https://example.test:65536/design',
      'https://example.test:0/design', 'https://example.test:-1/design', 'https://example.test:abc/design',
      'https://example.test:99999999999999999999999/design', 'https://example..test/design',
      'https://example.-test/design', 'https://test_.example/design', 'https://256.0.0.1/design',
      'https://example.123/design', 'https://user@example.test/design', 'https:///design',
      'http://example.test/design', 'ftp://example.test/design',
      ' https://example.test/design', 'https://example.test/design ', 'https://example.test/a\u00a0b',
      'https://example.test/a\tb',
    ]) {
      expect(await send(designer, body('submit_design', { p_evidence: url })), 400, '22023')
      assert.deepEqual(await snapshot(), beforeInvalidLinks)
    }
    const design = await run(designer, 'submit_design', { p_evidence: 'https://design.example.test:65535/review?q=one%20two#draft' })
    assert.equal(design.evidence, 'https://design.example.test:65535/review?q=one%20two#draft')
    await run(reviewer, 'approve_design', { p_evidence_version: design.version })
    await run(other, 'record_client_pending', { p_evidence_version: design.version })
    await run(other, 'record_client_revision', { p_evidence_version: design.version, p_evidence: 'Change layout' })
    expect(await send(other, body('record_client_approval', { p_evidence_version: design.version })), 409, 'PT409')
    const design2 = await run(designer, 'submit_design', { p_evidence: 'https://example.test/revised' })
    await run(reviewer, 'approve_design', { p_evidence_version: design2.version })
    expect(await send(other, body('record_client_approval', { p_evidence_version: design2.version })), 409, 'PT409')
    draft = expect(await assign(other, draft.id, draft.version, 'builder', builder.id), 200)
    await run(other, 'record_client_approval', { p_evidence_version: design2.version })
    await run(builder, 'complete_build')
    expect(await send(builder, body('pass_check', { p_confirmed: true })), 403, '42501')
    expect(await send(other, body('pass_check')), 400, '22023')
    await run(other, 'fail_check', { p_evidence: 'Correct spacing' })
    expect(await send(other, body('pass_check', { p_confirmed: true })), 409, 'PT409')
    await run(builder, 'complete_build')
    await run(other, 'pass_check', { p_confirmed: true })
    const pending = await run(builder, 'record_deployment_pending')
    const auditPath = '/email_workflow_events?email_id=eq.' + draft.id
    expect(await request(auditPath, { token: builder.token, method: 'PATCH', body: { evidence: 'edit' } }), 403, '42501')
    expect(await request('/emails?id=eq.' + draft.id, { token: other.token, method: 'PATCH', body: { stage: 'brief' } }), 403, '42501')
    const deploy = body('record_deployed', { p_confirmed: true })
    // Force a failure after the state update, while attempting to insert the audit receipt.
    await db.query(`
      create function work_private.test_reject_receipt() returns trigger language plpgsql as $$
      begin raise exception 'Synthetic audit failure' using errcode = '23514'; end;
      $$;
      create trigger test_reject_receipt before insert on public.email_workflow_events
          for each row execute function work_private.test_reject_receipt();
    `)
    expect(await send(builder, deploy), 400, '23514')
    await db.query('drop trigger test_reject_receipt on public.email_workflow_events; drop function work_private.test_reject_receipt()')
    const unchanged = expect(await request('/emails?id=eq.' + draft.id, { token: builder.token }), 200)
    assert.equal(unchanged[0].version, pending.version)
    const deployed = expect(await send(builder, deploy), 200)
    const history = expect(await rpc(builder.token, 'email_history', { p_email: draft.id, p_limit: 2 }), 200)
    assert.deepEqual(history.map(event => event.version), [deployed.version, pending.version])
    assert.deepEqual(expect(await rpc(builder.token, 'email_workflow_next', { p_email: draft.id }), 200), [{ next_user_id: null }])
    assert.deepEqual(expect(await rpc(inactive.token, 'email_history', { p_email: draft.id }), 200), [])
    await db.query('update public.profiles set active=false where id=$1', [builder.id])
    expect(await send(builder, deploy), 403, '42501')
    assert.deepEqual(expect(await request(auditPath, { token: builder.token }), 200), [])
  })

  await t.test('Sprint 4 live scope, protected attachments, and archive/restore retention', async () => {
    const lead = await provision(db, secret, 'archive-owner', 'strategist')
    const employee = await provision(db, secret, 'archive-assignee')
    const observer = await provision(db, secret, 'archive-outsider', 'strategist')
    const service = signToken(secret, { role: 'service_role' })
    const scope = { p_actor: employee.id, p_session: employee.session }
    const manager = { p_actor: lead.id, p_session: lead.session }
    const b = expect(await rpc(lead.token, 'create_brand', { p_name: 'Archive source' }), 200)
    const f = expect(await rpc(lead.token, 'create_email_flow', { p_brand: b.id, p_name: 'Scoped Campaign %' }), 200)
    let e = expect(await rpc(lead.token, 'create_email', { p_flow: f.id, p_title: 'Scoped Email %' }), 200)
    const sibling = expect(await rpc(lead.token, 'create_email', { p_flow: f.id, p_title: 'Scoped Email sibling' }), 200)
    e = expect(await assign(lead, e.id, e.version, 'builder', employee.id), 200)
    const search = (token, q, kind, options) => rpc(token, 'search_work', {
      p_query: q, p_kind: kind, ...options,
    })
    assert.deepEqual(expect(await search(employee.token, 'cAmPaIgN %', 'flow'), 200).map(row => row.id), [f.id])
    assert.deepEqual(expect(await search(employee.token, 'SCOPED email', 'email'), 200).map(row => row.id), [e.id])
    assert.deepEqual(expect(await search(observer.token, 'Scoped', 'flow'), 200), [])
    assert.deepEqual(expect(await search(employee.token, 'sibling', 'email'), 200), [])
    const page = expect(await search(lead.token, 'Scoped Email', 'email', { p_limit: 1 }), 200)
    const next = expect(await search(lead.token, 'Scoped Email', 'email', { p_limit: 1, p_after: page[0].id }), 200)
    assert.deepEqual([page[0].id, next[0].id].sort(), [e.id, sibling.id].sort())
    const reserve = (actor, email = e.id, size = 31) => rpc(service, 'attachment_reserve', {
      ...actor, p_email: email, p_name: 'evidence.pdf', p_type: 'application/pdf', p_size: size,
    })
    const readAttachment = (actor, id) => rpc(service, 'attachment_download', { ...actor, p_id: id })
    const finalize = (actor, id) => rpc(service, 'attachment_finalize', { ...actor, p_id: id })
    const archive = (token, active, version = e.version) => rpc(token, 'set_email_archive', {
      p_email: e.id, p_expected_version: version, p_archive: active,
    })
    expect(await reserve(scope, sibling.id), 403, '42501')
    expect(await reserve(scope, e.id, 10_000_001), 400, '23514')
    const direct = await rpc(employee.token, 'attachment_reserve', {
      ...scope, p_email: e.id, p_name: 'evidence.pdf', p_type: 'application/pdf', p_size: 31,
    })
    assert.ok([403, 404].includes(direct.status))
    expect(await archive(lead.token, true), 409, 'PT409')
    const pending = expect(await reserve(scope), 200)
    assert.deepEqual(await list(employee.token, 'email_attachments'), [])
    expect(await finalize(scope, pending), 400, '23514')
    await db.query("insert into storage.objects values ('jh-email-attachments',$1,$2)", [pending, { size: 31, mimetype: 'application/pdf' }])
    await db.query('begin')
    try {
      await db.query('set local role authenticated')
      assert.deepEqual((await db.query('select * from storage.objects')).rows, [])
      await assert.rejects(db.query("insert into storage.objects values ('jh-email-attachments','arbitrary','{}')"), { code: '42501' })
    } finally {
      await db.query('rollback')
    }
    expect(await finalize(scope, pending), 204)
    assert.deepEqual(await list(employee.token, 'email_attachments'), [{ id: pending }])
    assert.deepEqual(expect(await readAttachment(scope, pending), 200), [{ media_type: 'application/pdf', byte_size: 31 }])
    assert.deepEqual(expect(await readAttachment({ p_actor: observer.id, p_session: observer.session }, pending), 200), [])
    const abandoned = expect(await reserve(scope), 200)
    expect(await rpc(service, 'attachment_cleanup_batch', {}), 200)
    await db.query("update public.email_attachments set created_at = clock_timestamp() - interval '25 hours' where id=any($1::uuid[])", [[pending, abandoned]])
    assert.deepEqual(expect(await rpc(service, 'attachment_cleanup_batch', {}), 200), [abandoned])
    await db.query("insert into storage.objects values ('jh-email-attachments',$1,'{}')", [abandoned])
    assert.deepEqual(expect(await rpc(service, 'attachment_cleanup_batch', {}), 200), [abandoned])
    await db.query('delete from storage.objects where name=$1', [abandoned]) // synthetic Storage deletion
    assert.deepEqual(expect(await rpc(service, 'attachment_cleanup_batch', {}), 200), [])
    expect(await finalize(scope, abandoned), 403, '42501')

    // Deployment is pre-verified by the Sprint 3 matrix. Seed terminal state for archive protocol checks.
    await db.query("update public.emails set stage='deployment',status='deployed' where id=$1", [e.id])
    expect(await reserve(scope), 403, '42501')
    expect(await archive(observer.token, true), 403, '42501')
    expect(await archive(employee.token, true), 403, '42501')
    const completedVersion = e.version
    const attempts = await Promise.all([archive(lead.token, true), archive(lead.token, true)])
    assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409])
    e = expect(attempts.find(result => result.status === 200), 200)
    assert.equal(e.version, completedVersion + 1)
    assert.equal(e.archived_by, lead.id)
    assert.deepEqual(await list(employee.token, 'email_attachments'), [])
    assert.deepEqual(expect(await readAttachment(scope, pending), 200), [])
    assert.deepEqual(expect(await search(employee.token, 'Scoped', 'email'), 200), [])
    assert.deepEqual(expect(await search(employee.token, 'Scoped', 'flow'), 200), [])
    assert.deepEqual(expect(await readAttachment(manager, pending), 200), [{ media_type: 'application/pdf', byte_size: 31 }])
    e = expect(await archive(lead.token, false), 200)
    assert.equal(e.status, 'deployed')
    assert.equal(e.archived_at, null)
    assert.deepEqual(await list(employee.token, 'email_attachments'), [{ id: pending }])
    assert.deepEqual(expect(await rpc(lead.token, 'email_history', { p_email: e.id, p_limit: 2 }), 200)
      .map(item => item.action), ['email_restored', 'email_archived'])
    await db.query('delete from auth.sessions where id=$1', [employee.session])
    assert.deepEqual(expect(await readAttachment(scope, pending), 200), [])
    assert.deepEqual(await list(employee.token, 'email_attachments'), [])
  })

})
