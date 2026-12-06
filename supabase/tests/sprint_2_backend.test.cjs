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
  const response = await fetch(origin + path, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  const text = await response.text()
  return { status: response.status, data: text ? JSON.parse(text) : null }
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
    grant anon, authenticated to authenticator;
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
    assert.deepEqual(expect(await rpc(worker.token, 'email_parent_context', { p_email: email.id }), 200), [{
      brand_id: brand.id, brand_name: brand.name, flow_id: flow.id, flow_name: flow.name,
    }])
    for (const id of [sibling.id, foreign.id, randomUUID()]) {
      assert.deepEqual(expect(await rpc(worker.token, 'email_parent_context', { p_email: id }), 200), [])
    }
    email = expect(await assign(owner, email.id, email.version, 'copywriter', replacement.id), 200)
    assert.deepEqual(await list(worker.token, 'emails'), [])
    assert.deepEqual(await list(worker.token, 'email_assignments', 'duty'), [])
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
})
