-- Employee reactivation is deliberately unavailable while grants or work remain assigned.
alter table identity_private.identity_audit
    drop constraint identity_audit_action_check,
    add constraint identity_audit_action_check check (action in (
        'invite_started', 'invite_resent', 'invite_ready', 'invite_failed', 'invite_cancelled',
        'invite_accepted', 'account_deactivated', 'account_reactivated', 'strategist_granted', 'strategist_revoked',
        'admin_bootstrapped', 'admin_appointed', 'admin_removed', 'admin_recovered'
    ));

create or replace function public.identity_change_account(p_actor uuid, p_session uuid, p_target uuid, p_action text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    audit_action text;
    target_email text;
begin
    perform identity_private.require_admin(p_actor, p_session);
    if p_action = 'deactivate' then
        update public.profiles set active = false where id = p_target and active;
        audit_action := 'account_deactivated';
    elsif p_action = 'reactivate' then
        -- Lock the provider identity before deleting sessions. New Auth sessions
        -- must reference this row and cannot pass the lock until commit.
        select lower(btrim(u.email)) into target_email
        from auth.users u
        where u.id = p_target and u.email_confirmed_at is not null and btrim(u.email) <> ''
        for update;
        if not found or not exists (
            select 1 from public.profiles where id = p_target and not active
        ) or (
            select a.action from identity_private.identity_audit a
            where a.target_id = p_target and a.action in ('account_deactivated', 'account_reactivated')
            order by a.event_id desc limit 1
        ) is distinct from 'account_deactivated' then
            return false;
        end if;
        -- An inactive profile created during provisioning is not an account
        -- that management may activate outside the invitation flow.
        if exists (
            select 1 from identity_private.invitations i
            where (i.user_id = p_target or i.email = target_email) and i.state <> 'accepted'
        ) or exists (
            select 1 from identity_private.system_roles where user_id = p_target
        ) or exists (
            select 1 from public.email_assignments where user_id = p_target
        ) or exists (
            select 1 from public.brands where strategist_id = p_target
        ) then
            return false;
        end if;
        delete from auth.sessions where user_id = p_target;
        update public.profiles set active = true where id = p_target and not active;
        audit_action := 'account_reactivated';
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
