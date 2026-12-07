-- Keep the email reservation and audit foreign keys even after directory removal.
alter table identity_private.invitations
    add column removed_at timestamptz,
    add constraint removed_invitation_is_cancelled check (
        removed_at is null or (state = 'cancelled' and provider_digest is null and provisioning_until is null)
    );

alter table identity_private.identity_audit
    drop constraint identity_audit_action_check,
    add constraint identity_audit_action_check check (action in (
        'invite_started', 'invite_resent', 'invite_ready', 'invite_failed', 'invite_cancelled', 'invite_removed',
        'invite_accepted', 'account_deactivated', 'account_reactivated', 'strategist_granted', 'strategist_revoked',
        'admin_bootstrapped', 'admin_appointed', 'admin_removed', 'admin_recovered'
    ));

create or replace function public.identity_reserve_invitation(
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
        where id = p_resend and state <> 'accepted' and removed_at is null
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

create or replace function public.identity_list_invitations(p_actor uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    perform identity_private.require_admin(p_actor, p_session);
    return coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'state', i.state,
            'expiresAt', i.expires_at) order by i.expires_at desc, i.id)
        from (select id, email, state, expires_at from identity_private.invitations
              where removed_at is null
              order by expires_at desc, id limit 100) i
    ), '[]'::jsonb);
end;
$$;

create function public.identity_remove_invitation(p_actor uuid, p_session uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
    perform identity_private.require_admin(p_actor, p_session);
    update identity_private.invitations
    set removed_at = clock_timestamp(), provider_digest = null, provisioning_until = null
    where id = p_id and state = 'cancelled' and removed_at is null;
    if not found then return false; end if;
    insert into identity_private.identity_audit(action, actor_id, invitation_id)
    values ('invite_removed', p_actor, p_id);
    return true;
end;
$$;

revoke all on function public.identity_remove_invitation(uuid, uuid, uuid)
    from public, anon, authenticated, service_role;
grant execute on function public.identity_remove_invitation(uuid, uuid, uuid) to service_role;
