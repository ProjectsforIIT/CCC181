/* Run only against a fresh disposable PostgreSQL instance on a private Unix socket. */
const assert = require('node:assert/strict')
const { lstatSync, readFileSync } = require('node:fs')
const { isAbsolute, join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { test } = require('node:test')

const socket = process.env.JH_TEST_PG_SOCKET
const modulePath = process.env.JH_TEST_PG_PACKAGE
const port = 55429
if (!socket || !isAbsolute(socket) || !lstatSync(join(socket, `.s.PGSQL.${port}`)).isSocket() ||
    !modulePath || !isAbsolute(modulePath)) {
  throw new Error('Supply a disposable Unix socket and absolute path to the pinned pg package.')
}
const { Client } = require(modulePath)
const connect = async () => {
  const db = new Client({
    host: socket, port, user: 'postgres', database: 'postgres', password: 'disposable-test-only',
    ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000,
  })
  await db.connect()
  return db
}

const admin = '10000000-0000-4000-8000-000000000001'
const backup = '10000000-0000-4000-8000-000000000002'
const staff = '10000000-0000-4000-8000-000000000003'
const other = '10000000-0000-4000-8000-000000000004'
const factor = '20000000-0000-4000-8000-000000000001'
const backupFactor = '20000000-0000-4000-8000-000000000002'
const session = '30000000-0000-4000-8000-000000000001'
const lowSession = '30000000-0000-4000-8000-000000000002'
const staffSession = '30000000-0000-4000-8000-000000000003'
const backupSession = '30000000-0000-4000-8000-000000000004'
const digest = character => character.repeat(64)

async function roles(db, userId, sessionId) {
  await db.query('begin')
  try {
    await db.query('set local role authenticated')
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({
      sub: userId, session_id: sessionId,
    })])
    const result = await db.query('select public.identity_self_roles() as roles')
    const visible = await db.query('select id from public.profiles')
    return { roles: result.rows[0].roles, visible: visible.rows.map(row => row.id) }
  } finally {
    await db.query('rollback')
  }
}

const operator = (db, action, user) => db.query(
  "select identity_private.operator_admin($1, $2, 'Synthetic', 'operator-ref', 'approver-ref', 'ticket-1')",
  [action, user],
)
const change = (db, action, target, actor = admin, actorSession = session) => db.query(
  'select public.identity_change_account($1,$2,$3,$4) as changed', [actor, actorSession, target, action],
)

test('I4/I5 permissions, invitation and recovery integrity, and serialized Admin removal', async t => {
  const db = await connect()
  t.after(() => db.end())
  const check = await db.query(`
    select inet_server_addr() is null and current_user = 'postgres'
      and current_database()='postgres' and current_setting('server_version_num')::int/10000 = 17
      and to_regnamespace('auth') is null and to_regclass('public.profiles') is null as fresh
  `)
  assert.equal(check.rows[0].fresh, true, 'requires a fresh disposable PostgreSQL 17 cluster')

  // Minimal provider schema for SQL tests. Real GoTrue AAL2, mail and OTP still require deployment validation.
  await db.query(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    grant usage on schema auth to authenticated, anon, service_role;
    create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb, email_confirmed_at timestamptz);
    create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users, status text);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users,
        factor_id uuid references auth.mfa_factors, aal text, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  for (const file of ['20261203150712_identity_profiles_and_system_roles.sql', '20261204022500_identity_lifecycle.sql']) {
    await db.query(readFileSync(join(__dirname, '../migrations', file), 'utf8'))
  }
  await db.query(`
    insert into auth.users values
      ($1,'admin@example.test','{}',now()),($2,'backup@example.test','{}',now()),
      ($3,'other@example.test','{}',now());
  `, [admin, backup, other])
  await db.query("insert into auth.mfa_factors values ($1,$2,'verified'),($3,$4,'verified')",
    [factor, admin, backupFactor, backup])
  await db.query(`
    insert into auth.sessions values ($1,$2,$3,'aal2',null),($4,$2,null,'aal1',null),
      ($5,$6,$7,'aal2',null)
  `, [session, admin, factor, lowSession, backupSession, backup, backupFactor])

  await t.test('operator bootstrap, service-only mutations, and live Admin MFA', async () => {
    await assert.rejects(operator(db, 'bootstrap', other), { code: '42501' })
    await assert.rejects(db.query("select identity_private.operator_admin('bootstrap',$1,'Synthetic','same','SAME','ticket')",
      [admin]), { code: '22023' })
    await operator(db, 'bootstrap', admin)
    await assert.rejects(operator(db, 'bootstrap', backup), { code: '23514' })
    await assert.rejects(change(db, 'grant_strategist', admin, admin, lowSession), { code: '42501' })
    await assert.rejects(change(db, 'grant_strategist', admin, backup, backupSession), { code: '42501' })
    await assert.rejects(change(db, 'deactivate', admin), { code: '23514' })
    await assert.rejects(db.query("delete from identity_private.system_roles where role='admin'"), { code: '23514' })
    await db.query('begin')
    try {
      await db.query('set local role authenticated')
      await assert.rejects(change(db, 'deactivate', admin), { code: '42501' })
    } finally {
      await db.query('rollback')
    }
    await db.query('begin')
    try {
      await db.query('set local role service_role')
      await assert.rejects(db.query('select * from identity_private.identity_audit'), { code: '42501' })
    } finally {
      await db.query('rollback')
    }
    const rls = await db.query(`
      select count(*)::int as count from pg_class where relrowsecurity and oid in (
       'identity_private.invitations'::regclass,'identity_private.identity_audit'::regclass,
       'identity_private.admin_floor'::regclass)
    `)
    assert.equal(rls.rows[0].count, 3)
  })

  await t.test('partial provisioning, stale generations, cancellation, expiry, and one-time activation', async () => {
    const reserve = async (token, id = null) => (await db.query(
      "select public.identity_reserve_invitation($1,$2,'staff@example.test','Staff',$3,$4) as invite",
      [admin, session, digest(token), id],
    )).rows[0].invite
    const finish = (current, proof, user = staff) => db.query(
      'select public.identity_finish_invitation($1,$2,$3,$4,$5,$6)',
      [admin, session, current.id, current.generation, user, digest(proof)],
    )
    const status = async (token, proof) => (await db.query(
      'select public.identity_invitation_status($1,$2) as status', [digest(token), digest(proof)],
    )).rows[0].status
    const accept = (token, proof, user) => db.query(
      'select public.identity_accept_invitation($1,$2,$3) as changed', [digest(token), digest(proof), user],
    )
    const first = await reserve('a')
    await assert.rejects(reserve('z', first.id), { code: '23514' })
    await db.query("insert into auth.users values ($1,'staff@example.test',$2,null)",
      [staff, { jh_employee_invite: first.id }])
    await db.query("insert into auth.sessions values ($1,$2,null,'aal1',null)", [staffSession, staff])
    assert.deepEqual(await roles(db, staff, staffSession), { roles: [], visible: [] })
    await assert.rejects(finish(first, 'b', other), { code: '23514' })
    await db.query('select public.identity_fail_invitation($1,$2)', [first.id, first.generation])
    const second = await reserve('c', first.id)
    assert.equal(second.userId, staff)
    await assert.rejects(finish(first, 'b'), { code: '23514' })
    await finish(second, 'd')
    assert.equal(await status('a', 'b'), null)
    assert.deepEqual(await status('c', 'd'), { userId: staff, accepted: false })
    await assert.rejects(accept('c', 'd', other), { code: '42501' })
    await assert.rejects(accept('c', 'd', staff), { code: '42501' })
    await db.query('select public.identity_cancel_invitation($1,$2,$3)', [admin, session, first.id])
    assert.equal(await status('c', 'd'), null)
    const third = await reserve('e', first.id)
    await finish(third, 'f')
    await db.query("update identity_private.invitations set expires_at=now()-interval '1 second' where id=$1", [first.id])
    assert.equal(await status('e', 'f'), null)
    await assert.rejects(accept('e', 'f', staff), { code: '42501' })
    const fourth = await reserve('1', first.id)
    await finish(fourth, '2')
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [staff])
    assert.equal((await accept('1', '2', staff)).rows[0].changed, true)
    assert.equal((await accept('1', '2', staff)).rows[0].changed, false)
    assert.deepEqual(await roles(db, staff, staffSession), { roles: [], visible: [staff] })
    await assert.rejects(reserve('3', first.id), { code: '23514' })
    const audit = await db.query('select count(*)::int as count from identity_private.identity_audit where action=$1',
      ['invite_accepted'])
    assert.equal(audit.rows[0].count, 1)
  })

  await t.test('existing token loses Strategist access and profile visibility after mutations', async () => {
    assert.equal((await change(db, 'grant_strategist', staff)).rows[0].changed, true)
    assert.deepEqual(await roles(db, staff, staffSession), { roles: ['strategist'], visible: [staff] })
    const listed = await db.query('select public.identity_list_accounts($1,$2,$3) as accounts', [admin, session, admin])
    assert.deepEqual(listed.rows[0].accounts, [
      { userId: staff, displayName: 'Staff', active: true, roles: ['strategist'] },
    ])
    await assert.rejects(db.query('select public.identity_list_accounts($1,$2,null)', [staff, staffSession]),
      { code: '42501' })
    assert.equal((await change(db, 'revoke_strategist', staff)).rows[0].changed, true)
    assert.deepEqual(await roles(db, staff, staffSession), { roles: [], visible: [staff] })
    assert.equal((await change(db, 'deactivate', staff)).rows[0].changed, true)
    assert.deepEqual(await roles(db, staff, staffSession), { roles: [], visible: [] })
  })

  await t.test('independent transactions cannot both remove the last Admins', async () => {
    await db.query("insert into public.profiles values ($1,'Synthetic backup',true,now())", [backup])
    for (const repeatable of [false, true]) {
      await operator(db, 'appoint', backup)
      const first = await connect()
      const second = await connect()
      try {
        await first.query('begin')
        if (repeatable) {
          await second.query('begin isolation level repeatable read')
          const initial = await second.query("select count(*)::int as admins from identity_private.system_roles where role='admin'")
          assert.equal(initial.rows[0].admins, 2)
        }
        await operator(first, 'remove', backup)
        const blocked = assert.rejects(operator(second, 'remove', admin), { code: repeatable ? '40001' : '23514' })
        let waiting = false
        const deadline = Date.now() + 3000
        while (!waiting && Date.now() < deadline) {
          const locks = await db.query("select exists(select from pg_locks where locktype='advisory' and not granted) as waiting")
          waiting = locks.rows[0].waiting
          if (!waiting) await delay(20)
        }
        await first.query('commit')
        await blocked
        assert.equal(waiting, true, 'second operation must wait for the common lock')
        const current = await db.query(`
          select r.user_id from identity_private.system_roles r join public.profiles p on p.id=r.user_id
          where r.role='admin' and p.active
        `)
        assert.deepEqual(current.rows, [{ user_id: admin }])
      } finally {
        await first.query('rollback')
        await second.query('rollback')
        await first.end()
        await second.end()
      }
    }
  })

  await t.test('audited emergency recovery invalidates old Admin sessions', async () => {
    await operator(db, 'recover', admin)
    assert.deepEqual(await roles(db, admin, session), { roles: [], visible: [] })
    await assert.rejects(change(db, 'grant_strategist', admin), { code: '42501' })
    const audit = await db.query(`
      select actor_id, target_id, operator_ref, approver_ref, approval_ref
      from identity_private.identity_audit order by event_id desc limit 1
    `)
    assert.deepEqual(audit.rows[0], {
      actor_id: null, target_id: admin, operator_ref: 'operator-ref',
      approver_ref: 'approver-ref', approval_ref: 'ticket-1',
    })
    await assert.rejects(db.query('delete from identity_private.identity_audit'), { code: '23514' })
  })
})
