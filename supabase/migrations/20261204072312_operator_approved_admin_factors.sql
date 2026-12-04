-- A provider-verified factor is necessary but only the operator may authorize it for Admin access.
-- Preserve historical factor IDs in the private audit even if Auth later removes a factor.
create table identity_private.approved_admin_factors (
    user_id uuid primary key,
    role text generated always as ('admin'::text) stored,
    factor_id uuid not null unique references auth.mfa_factors(id) on delete cascade,
    foreign key (user_id, role) references identity_private.system_roles(user_id, role) on delete cascade
);
alter table identity_private.approved_admin_factors enable row level security;
revoke all on identity_private.approved_admin_factors from public, anon, authenticated, service_role;

alter table identity_private.identity_audit
    add column approved_factor_id uuid,
    add constraint identity_audit_operator_factor
        check (approved_factor_id is null or action in (
            'admin_bootstrapped', 'admin_appointed', 'admin_removed', 'admin_recovered'
        ));

create or replace function identity_private.require_admin(p_actor uuid, p_session uuid) returns void
language plpgsql set search_path = ''
as $$
begin
    perform identity_private.lock_identity();
    if not exists (
        select 1 from public.profiles p
        join identity_private.system_roles r on r.user_id = p.id and r.role = 'admin'
        join identity_private.approved_admin_factors approved on approved.user_id = p.id
        join auth.sessions s on s.user_id = p.id and s.id = p_session and s.factor_id = approved.factor_id
        join auth.mfa_factors f on f.id = approved.factor_id and f.user_id = p.id and f.status = 'verified'
        where p.id = p_actor and p.active and s.aal = 'aal2'
          and (s.not_after is null or s.not_after > clock_timestamp())
    ) then
        raise exception 'Current Admin AAL2 session using an operator-approved factor required'
            using errcode = '42501';
    end if;
end;
$$;

-- The previous signature cannot record explicit factor approval.
drop function identity_private.operator_admin(text, uuid, text, text, text, text);

create function identity_private.operator_admin(
    p_action text, p_target uuid, p_display_name text, p_factor uuid,
    p_operator text, p_approver text, p_approval text
) returns void language plpgsql set search_path = ''
as $$
declare
    event text;
    established boolean;
    previous_factor uuid;
begin
    perform identity_private.lock_identity();
    if coalesce(p_operator, '') !~ '^[A-Za-z0-9_.:@-]{1,120}$'
        or coalesce(p_approver, '') !~ '^[A-Za-z0-9_.:@-]{1,120}$'
        or lower(p_operator) = lower(p_approver)
        or coalesce(p_approval, '') !~ '^[A-Za-z0-9_.:-]{1,120}$' then
        raise exception 'Separate operator, approver and approval references are required' using errcode = '22023';
    end if;
    select a.established into established from identity_private.admin_floor a where a.singleton;
    select approved.factor_id into previous_factor
    from identity_private.approved_admin_factors approved where approved.user_id = p_target;
    if p_action = 'remove' then
        if p_factor is not null then
            raise exception 'Admin removal does not approve a factor' using errcode = '22023';
        end if;
        delete from identity_private.system_roles where user_id = p_target and role = 'admin';
        if not found then raise exception 'Target has no Admin grant' using errcode = '23514'; end if;
        event := 'admin_removed';
    elsif p_action in ('bootstrap', 'appoint', 'recover') then
        if (p_action = 'bootstrap') = established then
            raise exception 'Admin operation does not match the bootstrap state' using errcode = '23514';
        end if;
        if not exists (
            select 1 from auth.users u join auth.mfa_factors f on f.user_id = u.id
            where u.id = p_target and u.email_confirmed_at is not null
              and f.id = p_factor and f.status = 'verified'
        ) then
            raise exception 'Verified identity and selected verified MFA factor are required' using errcode = '42501';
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
            if not exists (
                select 1 from identity_private.system_roles where user_id = p_target and role = 'admin'
            ) then
                raise exception 'Recovery requires an existing Admin grant' using errcode = '23514';
            end if;
            if p_factor = previous_factor then
                raise exception 'Recovery requires a replacement MFA factor' using errcode = '23514';
            end if;
            update public.profiles set active = true where id = p_target;
            -- Require fresh verification after recovery, including sessions using the replacement factor.
            delete from auth.sessions where user_id = p_target;
            event := 'admin_recovered';
        end if;
        if p_action <> 'recover' then
            insert into identity_private.system_roles(user_id, role) values (p_target, 'admin');
        end if;
        insert into identity_private.approved_admin_factors(user_id, factor_id) values (p_target, p_factor)
        on conflict (user_id) do update set factor_id = excluded.factor_id;
    else
        raise exception 'Unknown operator action' using errcode = '22023';
    end if;
    insert into identity_private.identity_audit(
        action, target_id, operator_ref, approver_ref, approval_ref, approved_factor_id
    ) values (event, p_target, p_operator, p_approver, p_approval, coalesce(p_factor, previous_factor));
end;
$$;

revoke all on function identity_private.operator_admin(text, uuid, text, uuid, text, text, text)
    from public, anon, authenticated, service_role;
