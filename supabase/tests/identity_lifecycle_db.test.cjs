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
const replacementFactor = '20000000-0000-4000-8000-000000000003'
const pendingFactor = '20000000-0000-4000-8000-000000000004'
const session = '30000000-0000-4000-8000-000000000001'
const lowSession = '30000000-0000-4000-8000-000000000002'
const staffSession = '30000000-0000-4000-8000-000000000003'
const backupSession = '30000000-0000-4000-8000-000000000004'
const replacementSession = '30000000-0000-4000-8000-000000000005'
const recoveredSession = '30000000-0000-4000-8000-000000000006'
const formerFactorSession = '30000000-0000-4000-8000-000000000007'
const factorMigration = '20261204072312_operator_approved_admin_factors.sql'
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

const operator = (db, action, user, approvedFactor = null) => db.query(
  "select identity_private.operator_admin($1, $2, 'Synthetic', $3, 'operator-ref', 'approver-ref', 'ticket-1')",
  [action, user, approvedFactor],
)
const change = (db, action, target, actor = admin, actorSession = session) => db.query(
  'select public.identity_change_account($1,$2,$3,$4) as changed', [actor, actorSession, target, action],
)
const list = (db, actor = admin, actorSession = session) => db.query(
  'select public.identity_list_accounts($1,$2,null) as accounts', [actor, actorSession],
)
const apply = (db, file) => db.query(readFileSync(join(__dirname, '../migrations', file), 'utf8'))

async function asRole(db, role, operation) {
  await db.query('begin')
  try {
    await db.query('select set_config($1, $2, true)', ['role', role])
    return await operation()
  } finally {
    await db.query('rollback')
  }
}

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
    create table auth.refresh_tokens (session_id uuid references auth.sessions(id) on delete cascade);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  for (const file of ['20261203150712_identity_profiles_and_system_roles.sql', '20261204022500_identity_lifecycle.sql']) {
    await apply(db, file)
  }
  await db.query(`
    insert into auth.users values
      ($1,'admin@example.test','{}',now()),($2,'backup@example.test','{}',now()),
      ($3,'other@example.test','{}',now());
  `, [admin, backup, other])
  await db.query(`
    insert into auth.mfa_factors values ($1,$2,'verified'),($3,$4,'verified'),($5,$2,'verified'),($6,$2,'unverified')
  `, [factor, admin, backupFactor, backup, replacementFactor, pendingFactor])
  await db.query(`
    insert into auth.sessions values ($1,$2,$3,'aal2',null),($4,$2,null,'aal1',null),
      ($5,$6,$7,'aal2',null),($8,$2,$9,'aal2',null)
  `, [session, admin, factor, lowSession, backupSession, backup, backupFactor, replacementSession, replacementFactor])

  await t.test('upgrade fails closed for a previous Admin grant and does not auto-approve an Auth factor', async () => {
    await db.query('begin')
    try {
      await db.query("select identity_private.operator_admin('bootstrap',$1,'Synthetic','operator','approver','pre-upgrade')",
        [admin])
      assert.equal((await list(db)).rows[0].accounts[0].userId, admin)
      await apply(db, factorMigration)
      const { rows } = await db.query('select count(*)::int as count from identity_private.approved_admin_factors')
      assert.equal(rows[0].count, 0)
      await db.query('savepoint unbound_admin')
      await assert.rejects(list(db), { code: '42501' })
      await db.query('rollback to savepoint unbound_admin')
      await operator(db, 'recover', admin, factor)
      const nextSession = await db.query('select count(*)::int as count from auth.sessions where user_id=$1', [admin])
      assert.equal(nextSession.rows[0].count, 0)
    } finally {
      await db.query('rollback')
    }
  })
  await apply(db, factorMigration)

  await t.test('operator bootstrap, service-only mutations, and live Admin MFA', async () => {
    await assert.rejects(operator(db, 'bootstrap', other, factor), { code: '42501' })
    await assert.rejects(operator(db, 'bootstrap', admin, pendingFactor), { code: '42501' })
    await assert.rejects(operator(db, 'bootstrap', admin), { code: '42501' })
    await assert.rejects(db.query("select identity_private.operator_admin('bootstrap',$1,'Synthetic',$2,'same','SAME','ticket')",
      [admin, factor]), { code: '22023' })
    await operator(db, 'bootstrap', admin, factor)
    await assert.rejects(operator(db, 'bootstrap', backup, backupFactor), { code: '23514' })
    await assert.rejects(operator(db, 'appoint', backup, backupFactor), { code: '23514' })
    await assert.rejects(operator(db, 'remove', admin, factor), { code: '22023' })
    assert.equal((await list(db)).rows[0].accounts[0].userId, admin)
    await assert.rejects(list(db, admin, replacementSession), { code: '42501' })
    await assert.rejects(asRole(db, 'service_role',
      () => change(db, 'grant_strategist', admin, admin, replacementSession)), { code: '42501' })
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
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await assert.rejects(asRole(db, role,
        () => operator(db, 'recover', admin, replacementFactor)), { code: '42501' })
      const { rows } = await db.query(`
        select has_table_privilege($1, 'identity_private.approved_admin_factors',
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as table_access,
          has_function_privilege($1, 'identity_private.operator_admin(text,uuid,text,uuid,text,text,text)',
            'EXECUTE') as operator_access
      `, [role])
      assert.deepEqual(rows[0], { table_access: false, operator_access: false })
    }
    const rls = await db.query(`
      select count(*)::int as count from pg_class where relrowsecurity and oid in (
       'identity_private.invitations'::regclass,'identity_private.identity_audit'::regclass,
       'identity_private.admin_floor'::regclass,'identity_private.approved_admin_factors'::regclass)
    `)
    assert.equal(rls.rows[0].count, 4)
    const oldOperator = await db.query("select to_regprocedure('identity_private.operator_admin(text,uuid,text,text,text,text)') as signature")
    assert.equal(oldOperator.rows[0].signature, null)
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
      await operator(db, 'appoint', backup, backupFactor)
      const authorized = await list(db, backup, backupSession)
      assert.equal(authorized.rows[0].accounts.length, 3)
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
        const approved = await db.query('select user_id, factor_id from identity_private.approved_admin_factors')
        assert.deepEqual(approved.rows, [{ user_id: admin, factor_id: factor }])
        await assert.rejects(list(db, backup, backupSession), { code: '42501' })
      } finally {
        await first.query('rollback')
        await second.query('rollback')
        await first.end()
        await second.end()
      }
    }
  })

  await t.test('reactivation requires a deactivated confirmed employee without retained access', async () => {
    for (const file of [
      '20261205090000_sprint_2_core_records.sql',
      '20261205091000_sprint_2_briefs_and_assignments.sql',
      '20261207120000_employee_reactivation.sql',
    ]) await apply(db, file)

    const blocked = async target => {
      assert.equal((await change(db, 'reactivate', target)).rows[0].changed, false)
    }
    await assert.rejects(change(db, 'reactivate', staff, admin, lowSession), { code: '42501' })
    await assert.rejects(change(db, 'reactivate', staff, staff, staffSession), { code: '42501' })
    await assert.rejects(asRole(db, 'authenticated', () => change(db, 'reactivate', staff)), { code: '42501' })

    await db.query('update auth.users set email_confirmed_at=null where id=$1', [staff])
    await blocked(staff)
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [staff])

    const pendingUser = '10000000-0000-4000-8000-000000000005'
    await db.query("insert into auth.users values ($1,'reactivation-pending@example.test','{}',now())", [pendingUser])
    await db.query("insert into public.profiles(id, display_name) values ($1, 'Pending employee')", [pendingUser])
    await blocked(pendingUser)
    // A pending invite must block even an account with historical deactivation evidence.
    const pending = await db.query(`
      insert into identity_private.invitations(email, display_name, state, invitation_digest, expires_at, requested_by)
      values ('reactivation-pending@example.test','Pending employee','preparing',$1,now()+interval '1 day',$2) returning id
    `, [digest('f'), admin])
    await db.query(`
      insert into identity_private.identity_audit(action, actor_id, target_id)
      values ('account_deactivated', $1, $2)
    `, [admin, pendingUser])
    await blocked(pendingUser)
    assert.equal((await db.query('select state from identity_private.invitations where id=$1',
      [pending.rows[0].id])).rows[0].state, 'preparing')

    for (const role of ['admin', 'strategist']) {
      await db.query('insert into identity_private.system_roles(user_id, role) values ($1,$2)', [staff, role])
      await blocked(staff)
      await db.query('delete from identity_private.system_roles where user_id=$1 and role=$2', [staff, role])
    }
    const { rows: [brand] } = await db.query(
      "insert into public.brands(strategist_id,name) values ($1,'Retained brand') returning id", [staff])
    await blocked(staff)
    await db.query('update public.brands set strategist_id=$1 where id=$2', [admin, brand.id])
    const { rows: [flow] } = await db.query(
      "insert into public.email_flows(brand_id,name) values ($1,'Retained flow') returning id", [brand.id])
    const { rows: [email] } = await db.query('insert into public.emails(flow_id) values ($1) returning id', [flow.id])
    await db.query(`
      insert into public.email_assignments(email_id,duty,user_id,assigned_by)
      values ($1,'copywriter',$2,$3)
    `, [email.id, staff, admin])
    await blocked(staff)
    await db.query('delete from public.email_assignments where email_id=$1', [email.id])

    const { rows: [inactiveSession] } = await db.query(
      "insert into auth.sessions(id,user_id,aal) values (gen_random_uuid(),$1,'aal1') returning id", [staff])
    await db.query('insert into auth.refresh_tokens values ($1),($2)', [staffSession, inactiveSession.id])
    assert.equal((await change(db, 'reactivate', staff)).rows[0].changed, true)
    assert.deepEqual(await roles(db, staff, inactiveSession.id), { roles: [], visible: [] })
    assert.deepEqual((await db.query('select session_id from auth.refresh_tokens')).rows, [])
    assert.deepEqual(await roles(db, staff, staffSession), { roles: [], visible: [] })
    const { rows: [fresh] } = await db.query(
      "insert into auth.sessions(id,user_id,aal) values (gen_random_uuid(),$1,'aal1') returning id", [staff])
    assert.deepEqual(await roles(db, staff, fresh.id), { roles: [], visible: [staff] })
    await blocked(staff)
    const { rows: audit } = await db.query(`
      select actor_id,target_id from identity_private.identity_audit where action = 'account_reactivated'
    `)
    assert.deepEqual(audit, [{ actor_id: admin, target_id: staff }])
  })

  await t.test('removed cancelled invitations retain inactive identities and reject every old path', async () => {
    await apply(db, '20261207130000_remove_cancelled_invitations.sql')
    const reserve = async (email, token, id = null) => (await db.query(
      "select public.identity_reserve_invitation($1,$2,$3,'Synthetic employee',$4,$5) as invite",
      [admin, session, email, digest(token), id],
    )).rows[0].invite
    const remove = (id, actor = admin, actorSession = session) => db.query(
      'select public.identity_remove_invitation($1,$2,$3) as changed', [actor, actorSession, id],
    )
    const cancel = id => db.query('select public.identity_cancel_invitation($1,$2,$3)', [admin, session, id])
    const finish = (invite, uid, proof) => db.query(
      'select public.identity_finish_invitation($1,$2,$3,$4,$5,$6)',
      [admin, session, invite.id, invite.generation, uid, digest(proof)],
    )
    const listIds = async () => (await db.query(
      'select public.identity_list_invitations($1,$2) as invitations', [admin, session],
    )).rows[0].invitations.map(invite => invite.id)

    const wrong = '10000000-0000-4000-8000-000000000006'
    const wrongSession = '30000000-0000-4000-8000-000000000008'
    const invite = await reserve('tyop@example.test', '4')
    await db.query("insert into auth.users values ($1,'tyop@example.test',$2,now())",
      [wrong, { jh_employee_invite: invite.id }])
    await db.query("insert into auth.sessions values ($1,$2,null,'aal1',null)", [wrongSession, wrong])
    await finish(invite, wrong, '5')
    assert.equal((await remove(invite.id)).rows[0].changed, false)
    await cancel(invite.id)
    assert.ok((await listIds()).includes(invite.id))
    await assert.rejects(remove(invite.id, admin, lowSession), { code: '42501' })
    await assert.rejects(remove(invite.id, wrong, wrongSession), { code: '42501' })
    await assert.rejects(asRole(db, 'authenticated', () => remove(invite.id)), { code: '42501' })
    const accepted = await db.query("select id from identity_private.invitations where state='accepted'")
    assert.equal((await remove(accepted.rows[0].id)).rows[0].changed, false)
    assert.equal((await remove(invite.id)).rows[0].changed, true)
    assert.equal((await remove(invite.id)).rows[0].changed, false)
    assert.ok(!(await listIds()).includes(invite.id))
    await assert.rejects(reserve(null, '6', invite.id), { code: '23514' })
    await assert.rejects(reserve('tyop@example.test', '6'), { code: '23505' })
    const status = await db.query('select public.identity_invitation_status($1,$2) as status', [digest('4'), digest('5')])
    assert.equal(status.rows[0].status, null)
    await assert.rejects(db.query('select public.identity_accept_invitation($1,$2,$3)',
      [digest('4'), digest('5'), wrong]), { code: '42501' })
    const retained = await db.query(`
      select p.active, i.removed_at is not null as removed, i.provider_digest
      from identity_private.invitations i join auth.users u on u.id=i.user_id
      join public.profiles p on p.id=u.id where i.id=$1
    `, [invite.id])
    assert.deepEqual(retained.rows, [{ active: false, removed: true, provider_digest: null }])
    assert.deepEqual(await roles(db, wrong, wrongSession), { roles: [], visible: [] })
    assert.equal((await change(db, 'reactivate', wrong)).rows[0].changed, false)
    const audit = await db.query(
      "select actor_id from identity_private.identity_audit where action='invite_removed' and invitation_id=$1", [invite.id])
    assert.deepEqual(audit.rows, [{ actor_id: admin }])

    const abandoned = await reserve('abandoned@example.test', '7')
    await cancel(abandoned.id)
    assert.equal((await remove(abandoned.id)).rows[0].changed, true)
    // A provider user created after cancellation cannot finish a stale in-flight reservation.
    const late = '10000000-0000-4000-8000-000000000007'
    await db.query("insert into auth.users values ($1,'abandoned@example.test',$2,null)",
      [late, { jh_employee_invite: abandoned.id }])
    await assert.rejects(finish(abandoned, late, '8'), { code: '23514' })
    assert.deepEqual((await db.query('select id from public.profiles where id=$1', [late])).rows, [])
    const corrected = await reserve('typo@example.test', '9')
    assert.notEqual(corrected.id, invite.id)
    assert.equal(corrected.userId, null)
    assert.ok((await listIds()).includes(corrected.id))
  })

  await t.test('approved recovery audits the replacement and invalidates all prior sessions', async () => {
    await assert.rejects(operator(db, 'recover', admin, factor), { code: '23514' })
    await assert.rejects(operator(db, 'recover', admin, backupFactor), { code: '42501' })
    await assert.rejects(operator(db, 'recover', admin, pendingFactor), { code: '42501' })
    await assert.rejects(operator(db, 'recover', backup, backupFactor), { code: '23514' })
    assert.equal((await list(db)).rows[0].accounts[0].userId, admin)

    await operator(db, 'recover', admin, replacementFactor)
    for (const stale of [session, lowSession, replacementSession]) {
      assert.deepEqual(await roles(db, admin, stale), { roles: [], visible: [] })
      await assert.rejects(list(db, admin, stale), { code: '42501' })
    }
    await db.query("insert into auth.sessions values ($1,$2,$3,'aal2',null),($4,$2,$5,'aal2',null)",
      [recoveredSession, admin, replacementFactor, formerFactorSession, factor])
    await assert.rejects(list(db, admin, formerFactorSession), { code: '42501' })
    const authorized = await asRole(db, 'service_role', () => list(db, admin, recoveredSession))
    assert.equal(authorized.rows[0].accounts[0].userId, admin)
    const audit = await db.query(`
      select action, actor_id, target_id, operator_ref, approver_ref, approval_ref, approved_factor_id
      from identity_private.identity_audit where action = 'admin_recovered' order by event_id
    `)
    assert.deepEqual(audit.rows, [{
      action: 'admin_recovered', actor_id: null, target_id: admin, operator_ref: 'operator-ref',
      approver_ref: 'approver-ref', approval_ref: 'ticket-1', approved_factor_id: replacementFactor,
    }])
    await assert.rejects(db.query('delete from identity_private.identity_audit'), { code: '23514' })

    // Model the provider removing the factor. The live binding is removed and audit history stays.
    await db.query('delete from auth.sessions where id=$1', [recoveredSession])
    await db.query('delete from auth.mfa_factors where id=$1', [replacementFactor])
    await assert.rejects(list(db, admin, formerFactorSession), { code: '42501' })
    const bound = await db.query('select factor_id from identity_private.approved_admin_factors')
    assert.deepEqual(bound.rows, [])
    const historical = await db.query("select approved_factor_id from identity_private.identity_audit where action='admin_recovered'")
    assert.deepEqual(historical.rows, [{ approved_factor_id: replacementFactor }])
  })
})
