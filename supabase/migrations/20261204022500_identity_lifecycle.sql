create table identity_private.invitations (
    id uuid primary key default gen_random_uuid(),
    email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 254),
    display_name text not null check (length(btrim(display_name)) between 1 and 120),
    user_id uuid unique references auth.users(id) on delete restrict,
    generation uuid not null unique default gen_random_uuid(),
    state text not null check (state in ('preparing', 'ready', 'accepted', 'cancelled', 'failed')),
    invitation_digest text not null unique check (invitation_digest ~ '^[0-9a-f]{64}$'),
    provider_digest text check (provider_digest ~ '^[0-9a-f]{64}$'),
    expires_at timestamptz not null,
    provisioning_until timestamptz,
    requested_by uuid not null references public.profiles(id) on delete restrict,
    check (state not in ('ready', 'accepted') or (user_id is not null and provider_digest is not null))
);

create table identity_private.identity_audit (
    event_id bigint generated always as identity primary key,
    occurred_at timestamptz not null default clock_timestamp(),
    action text not null check (action in (
        'invite_started', 'invite_resent', 'invite_ready', 'invite_failed', 'invite_cancelled',
        'invite_accepted', 'account_deactivated', 'strategist_granted', 'strategist_revoked',
        'admin_bootstrapped', 'admin_appointed', 'admin_removed', 'admin_recovered'
    )),
    actor_id uuid references public.profiles(id) on delete restrict,
    target_id uuid references public.profiles(id) on delete restrict,
    invitation_id uuid references identity_private.invitations(id) on delete restrict,
    operator_ref text,
    approver_ref text,
    approval_ref text,
    check (
        (actor_id is not null and operator_ref is null and approver_ref is null and approval_ref is null)
        or (actor_id is null and operator_ref is not null and approver_ref is not null and approval_ref is not null
            and operator_ref <> approver_ref)
    )
);
create index identity_audit_target_idx on identity_private.identity_audit(target_id, event_id);

create table identity_private.admin_floor (
    singleton boolean primary key check (singleton),
    established boolean not null
);
insert into identity_private.admin_floor values (true, exists (
    select 1 from identity_private.system_roles r join public.profiles p on p.id = r.user_id
    where r.role = 'admin' and p.active
));

alter table identity_private.invitations enable row level security;
alter table identity_private.identity_audit enable row level security;
alter table identity_private.admin_floor enable row level security;
revoke all on identity_private.invitations, identity_private.identity_audit, identity_private.admin_floor
    from public, anon, authenticated, service_role;
revoke all on sequence identity_private.identity_audit_event_id_seq
    from public, anon, authenticated, service_role;

create function identity_private.lock_identity() returns void
language sql set search_path = ''
as $$
    select pg_catalog.pg_advisory_xact_lock(17856888, 2);
    -- Advancing the guard row forces a stale repeatable-read transaction to abort.
    update identity_private.admin_floor set established = established where singleton;
$$;

create function identity_private.lock_admin_statement() returns trigger
language plpgsql set search_path = ''
as $$
begin
    perform identity_private.lock_identity();
    if tg_op = 'TRUNCATE' then
        raise exception 'Identity history cannot be truncated' using errcode = '23514';
    end if;
    return null;
end;
$$;

create function identity_private.check_admin_floor() returns trigger
language plpgsql set search_path = ''
as $$
begin
    if exists (
        select 1 from identity_private.system_roles r join public.profiles p on p.id = r.user_id
        where r.role = 'admin' and p.active
    ) then
        update identity_private.admin_floor set established = true where singleton and not established;
    elsif exists (select 1 from identity_private.admin_floor where singleton and established) then
        raise exception 'The last active Admin must be retained' using errcode = '23514';
    end if;
    return null;
end;
$$;

create function identity_private.reject_audit_mutation() returns trigger
language plpgsql set search_path = ''
as $$
begin
    raise exception 'Identity audit is append-only' using errcode = '23514';
end;
$$;

create trigger identity_audit_append_only before update or delete or truncate on identity_private.identity_audit
    for each statement execute function identity_private.reject_audit_mutation();

create trigger identity_profile_lock before insert or update or delete or truncate on public.profiles
    for each statement execute function identity_private.lock_admin_statement();
create trigger identity_role_lock before insert or update or delete or truncate on identity_private.system_roles
    for each statement execute function identity_private.lock_admin_statement();
create trigger identity_profile_floor after insert or update or delete on public.profiles
    for each statement execute function identity_private.check_admin_floor();
create trigger identity_role_floor after insert or update or delete on identity_private.system_roles
    for each statement execute function identity_private.check_admin_floor();

create function identity_private.require_admin(p_actor uuid, p_session uuid) returns void
language plpgsql set search_path = ''
as $$
begin
    perform identity_private.lock_identity();
    if not exists (
        select 1 from public.profiles p
        join identity_private.system_roles r on r.user_id = p.id and r.role = 'admin'
        join auth.sessions s on s.user_id = p.id and s.id = p_session
        join auth.mfa_factors f on f.id = s.factor_id and f.user_id = p.id and f.status = 'verified'
        where p.id = p_actor and p.active and s.aal = 'aal2'
          and (s.not_after is null or s.not_after > clock_timestamp())
    ) then
        raise exception 'Current Admin AAL2 session required' using errcode = '42501';
    end if;
end;
$$;

create function identity_private.invite_auth_user(p_invitation uuid, p_email text) returns uuid
language sql set search_path = ''
as $$
    select u.id from auth.users u
    where lower(u.email) = p_email and u.raw_app_meta_data ->> 'jh_employee_invite' = p_invitation::text
$$;

create function identity_private.live_session() returns boolean
language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from auth.sessions s
        where s.user_id = (select auth.uid()) and s.id::text = (select auth.jwt() ->> 'session_id')
          and (s.not_after is null or s.not_after > statement_timestamp())
    )
$$;

create policy live_profile_session on public.profiles as restrictive
    for select to authenticated using ((select identity_private.live_session()));

-- Service-only RPCs are called by the trusted server after validating the caller's signed session.
create function public.identity_reserve_invitation(
    p_actor uuid, p_session uuid, p_email text, p_display_name text, p_digest text, p_resend uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    invitation identity_private.invitations%rowtype;
    resolved_user uuid;
begin
    perform identity_private.require_admin(p_actor, p_session);
    if p_resend is null then
        if exists (select 1 from auth.users where lower(email) = lower(btrim(p_email))) then
            raise exception 'Email already belongs to an Auth account' using errcode = '23505';
        end if;
        insert into identity_private.invitations(email, display_name, state, invitation_digest,
            expires_at, provisioning_until, requested_by)
        values (lower(btrim(p_email)), btrim(p_display_name), 'preparing', p_digest,
                clock_timestamp() + interval '24 hours', clock_timestamp() + interval '5 minutes', p_actor)
        returning * into invitation;
    else
        update identity_private.invitations
        set generation = gen_random_uuid(), state = 'preparing', invitation_digest = p_digest,
            provider_digest = null, expires_at = clock_timestamp() + interval '24 hours',
            provisioning_until = clock_timestamp() + interval '5 minutes', requested_by = p_actor
        where id = p_resend and state <> 'accepted'
          and (provisioning_until is null or provisioning_until <= clock_timestamp())
        returning * into invitation;
        if not found then
            raise exception 'Invitation cannot be resent' using errcode = '23514';
        end if;
    end if;
    resolved_user := identity_private.invite_auth_user(invitation.id, invitation.email);
    if invitation.user_id is not null and resolved_user is distinct from invitation.user_id then
        raise exception 'Invited Auth identity no longer matches the reservation' using errcode = '23514';
    end if;
    insert into identity_private.identity_audit(action, actor_id, invitation_id)
    values (case when p_resend is null then 'invite_started' else 'invite_resent' end, p_actor, invitation.id);
    return jsonb_build_object('id', invitation.id, 'generation', invitation.generation, 'email', invitation.email,
        'userId', resolved_user);
end;
$$;

create function public.identity_finish_invitation(
    p_actor uuid, p_session uuid, p_id uuid, p_generation uuid, p_user uuid, p_provider_digest text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
    invitation identity_private.invitations%rowtype;
begin
    perform identity_private.require_admin(p_actor, p_session);
    select * into invitation from identity_private.invitations where id = p_id and generation = p_generation
        and state = 'preparing' and expires_at > clock_timestamp();
    if not found or p_user is null or identity_private.invite_auth_user(p_id, invitation.email) is distinct from p_user
        or (invitation.user_id is not null and invitation.user_id <> p_user)
        or exists (select 1 from public.profiles where id = p_user and active) then
        raise exception 'Invitation identity or state changed' using errcode = '23514';
    end if;
    insert into public.profiles(id, display_name) values (p_user, invitation.display_name)
        on conflict (id) do nothing;
    update identity_private.invitations set state = 'ready', user_id = p_user,
        provider_digest = p_provider_digest, provisioning_until = null
        where id = p_id;
    insert into identity_private.identity_audit(action, actor_id, target_id, invitation_id)
    values ('invite_ready', p_actor, p_user, p_id);
end;
$$;

create function public.identity_fail_invitation(p_id uuid, p_generation uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
    actor uuid;
begin
    perform identity_private.lock_identity();
    update identity_private.invitations
    set state = case when state = 'cancelled' then state else 'failed' end, provisioning_until = null
    where id = p_id and generation = p_generation
      and (state in ('preparing', 'ready') or (state = 'cancelled' and provisioning_until is not null))
    returning requested_by into actor;
    if found then
        insert into identity_private.identity_audit(action, actor_id, invitation_id)
        values ('invite_failed', actor, p_id);
    end if;
end;
$$;

create function public.identity_cancel_invitation(p_actor uuid, p_session uuid, p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
    perform identity_private.require_admin(p_actor, p_session);
    update identity_private.invitations set state = 'cancelled'
    where id = p_id and state in ('preparing', 'ready', 'failed');
    if not found then raise exception 'Invitation cannot be cancelled' using errcode = '23514'; end if;
    insert into identity_private.identity_audit(action, actor_id, invitation_id)
    values ('invite_cancelled', p_actor, p_id);
end;
$$;

create function public.identity_list_invitations(p_actor uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    perform identity_private.require_admin(p_actor, p_session);
    return coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'state', i.state,
            'expiresAt', i.expires_at) order by i.expires_at desc, i.id)
        from (select id, email, state, expires_at from identity_private.invitations
              order by expires_at desc, id limit 100) i
    ), '[]'::jsonb);
end;
$$;

create function public.identity_invitation_status(p_digest text, p_provider_digest text) returns jsonb
language sql security definer set search_path = ''
as $$
    select jsonb_build_object('userId', user_id, 'accepted', state = 'accepted')
    from identity_private.invitations
    where invitation_digest = p_digest and provider_digest = p_provider_digest
        and (state = 'accepted' or (state = 'ready' and expires_at > clock_timestamp()))
$$;

create function public.identity_accept_invitation(p_digest text, p_provider_digest text, p_verified_user uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    invitation identity_private.invitations%rowtype;
begin
    perform identity_private.lock_identity();
    select * into invitation from identity_private.invitations
    where invitation_digest = p_digest and provider_digest = p_provider_digest and user_id = p_verified_user;
    if not found then raise exception 'Invalid invitation' using errcode = '42501'; end if;
    if invitation.state = 'accepted' then return false; end if;
    if invitation.state <> 'ready' or invitation.expires_at <= clock_timestamp() or not exists (
        select 1 from auth.users u where u.id = p_verified_user and lower(u.email) = invitation.email
           and u.email_confirmed_at is not null
    ) then
        raise exception 'Invalid or expired invitation' using errcode = '42501';
    end if;
    update public.profiles set active = true where id = p_verified_user and not active;
    if not found then raise exception 'Invitation profile unavailable' using errcode = '23514'; end if;
    update identity_private.invitations set state = 'accepted' where id = invitation.id;
    insert into identity_private.identity_audit(action, actor_id, target_id, invitation_id)
        values ('invite_accepted', p_verified_user, p_verified_user, invitation.id);
    return true;
end;
$$;

create function public.identity_change_account(p_actor uuid, p_session uuid, p_target uuid, p_action text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    audit_action text;
begin
    perform identity_private.require_admin(p_actor, p_session);
    if p_action = 'deactivate' then
        update public.profiles set active = false where id = p_target and active;
        audit_action := 'account_deactivated';
    elsif p_action = 'grant_strategist' then
        insert into identity_private.system_roles(user_id, role, granted_by)
            select id, 'strategist', p_actor from public.profiles where id = p_target and active
            on conflict do nothing;
        audit_action := 'strategist_granted';
    elsif p_action = 'revoke_strategist' then
        delete from identity_private.system_roles where user_id = p_target and role = 'strategist';
        audit_action := 'strategist_revoked';
    else
        raise exception 'Unsupported account operation' using errcode = '22023';
    end if;
    if not found then return false; end if;
    insert into identity_private.identity_audit(action, actor_id, target_id) values (audit_action, p_actor, p_target);
    return true;
end;
$$;

create function public.identity_list_accounts(p_actor uuid, p_session uuid, p_after uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    perform identity_private.require_admin(p_actor, p_session);
    return coalesce((
        select jsonb_agg(jsonb_build_object('userId', p.id, 'displayName', p.display_name,
            'active', p.active, 'roles', coalesce((
                select array_agg(r.role order by r.role) from identity_private.system_roles r where r.user_id = p.id
            ), '{}'::text[])) order by p.id)
        from (select id, display_name, active from public.profiles
              where p_after is null or id > p_after order by id limit 100) p
    ), '[]'::jsonb);
end;
$$;

create function public.identity_self_roles() returns text[]
language sql stable security definer set search_path = ''
as $$
    select coalesce(array_agg(r.role order by r.role), '{}'::text[])
    from identity_private.system_roles r join public.profiles p on p.id = r.user_id
    where p.id = (select auth.uid()) and p.active and (select identity_private.live_session())
$$;

-- Execute from a separately authorized operator connection. The evidence references are
-- attestations maintained by company operations, not claims of an automated approval service.
create function identity_private.operator_admin(
    p_action text, p_target uuid, p_display_name text, p_operator text, p_approver text, p_approval text
) returns void language plpgsql set search_path = ''
as $$
declare
    event text;
    established boolean;
begin
    perform identity_private.lock_identity();
    if coalesce(p_operator, '') !~ '^[A-Za-z0-9_.:@-]{1,120}$'
        or coalesce(p_approver, '') !~ '^[A-Za-z0-9_.:@-]{1,120}$'
        or lower(p_operator) = lower(p_approver)
        or coalesce(p_approval, '') !~ '^[A-Za-z0-9_.:-]{1,120}$' then
        raise exception 'Separate operator, approver and approval references are required' using errcode = '22023';
    end if;
    select a.established into established from identity_private.admin_floor a where a.singleton;
    if p_action = 'remove' then
        delete from identity_private.system_roles where user_id = p_target and role = 'admin';
        if not found then raise exception 'Target has no Admin grant' using errcode = '23514'; end if;
        event := 'admin_removed';
    elsif p_action in ('bootstrap', 'appoint', 'recover') then
        if (p_action = 'bootstrap') = established then
            raise exception 'Admin operation does not match the bootstrap state' using errcode = '23514';
        end if;
        if not exists (
            select 1 from auth.users u join auth.mfa_factors f on f.user_id = u.id and f.status = 'verified'
            where u.id = p_target and u.email_confirmed_at is not null
        ) then
            raise exception 'Verified identity and MFA enrollment are required' using errcode = '42501';
        end if;
        if p_action = 'bootstrap' then
            insert into public.profiles(id, display_name, active)
            values (p_target, btrim(p_display_name), true)
            on conflict (id) do update set active = true;
            event := 'admin_bootstrapped';
        elsif p_action = 'appoint' then
            if not exists (select 1 from public.profiles where id = p_target and active) then
                raise exception 'Admin appointment requires an active profile' using errcode = '23514';
            end if;
            event := 'admin_appointed';
        else
            if not exists (select 1 from identity_private.system_roles where user_id = p_target and role = 'admin') then
                raise exception 'Recovery requires an existing Admin grant' using errcode = '23514';
            end if;
            update public.profiles set active = true where id = p_target;
            -- Terminate all pre-recovery sessions. New sign-ins must establish MFA again.
            delete from auth.sessions where user_id = p_target;
            event := 'admin_recovered';
        end if;
        if p_action <> 'recover' then
            insert into identity_private.system_roles(user_id, role) values (p_target, 'admin');
        end if;
    else
        raise exception 'Unknown operator action' using errcode = '22023';
    end if;
    insert into identity_private.identity_audit(action, target_id, operator_ref, approver_ref, approval_ref)
    values (event, p_target, p_operator, p_approver, p_approval);
end;
$$;

revoke all on function
    identity_private.lock_identity(), identity_private.lock_admin_statement(),
    identity_private.check_admin_floor(), identity_private.reject_audit_mutation(),
    identity_private.require_admin(uuid, uuid),
    identity_private.invite_auth_user(uuid, text), identity_private.live_session(),
    identity_private.operator_admin(text, uuid, text, text, text, text)
    from public, anon, authenticated, service_role;
grant execute on function identity_private.live_session() to authenticated;

revoke all on function
    public.identity_reserve_invitation(uuid, uuid, text, text, text, uuid),
    public.identity_finish_invitation(uuid, uuid, uuid, uuid, uuid, text),
    public.identity_fail_invitation(uuid, uuid),
    public.identity_cancel_invitation(uuid, uuid, uuid),
    public.identity_list_invitations(uuid, uuid),
    public.identity_invitation_status(text, text),
    public.identity_accept_invitation(text, text, uuid),
    public.identity_change_account(uuid, uuid, uuid, text),
    public.identity_list_accounts(uuid, uuid, uuid),
    public.identity_self_roles()
    from public, anon, authenticated, service_role;

grant execute on function
    public.identity_reserve_invitation(uuid, uuid, text, text, text, uuid),
    public.identity_finish_invitation(uuid, uuid, uuid, uuid, uuid, text),
    public.identity_fail_invitation(uuid, uuid),
    public.identity_cancel_invitation(uuid, uuid, uuid),
    public.identity_list_invitations(uuid, uuid),
    public.identity_invitation_status(text, text),
    public.identity_accept_invitation(text, text, uuid),
    public.identity_change_account(uuid, uuid, uuid, text),
    public.identity_list_accounts(uuid, uuid, uuid)
    to service_role;
grant execute on function public.identity_self_roles() to authenticated;
