alter table public.emails
    add column brief text check (brief ~ '[^[:space:]]'),
    add column deadline_at timestamptz check (isfinite(deadline_at));

create table public.email_assignments (
    email_id uuid not null references public.emails(id) on delete restrict,
    duty text not null check (duty in ('copywriter', 'designer', 'design_approver', 'builder')),
    user_id uuid not null references public.profiles(id) on delete restrict,
    assigned_by uuid not null references public.profiles(id) on delete restrict,
    assigned_at timestamptz not null default now(),
    primary key (email_id, duty)
);

create unique index email_assignments_design_separation
    on public.email_assignments(email_id, user_id) where duty in ('designer', 'design_approver');
create index email_assignments_user_idx on public.email_assignments(user_id, email_id);
create index email_assignments_assigned_by_idx on public.email_assignments(assigned_by);

create table work_private.email_draft_events (
    email_id uuid not null references public.emails(id) on delete restrict,
    email_version bigint not null check (email_version > 0),
    actor_id uuid not null references public.profiles(id) on delete restrict,
    action text not null check (action in ('draft_updated', 'duty_assigned', 'duty_reassigned')),
    duty text check (duty in ('copywriter', 'designer', 'design_approver', 'builder')),
    prior_user_id uuid references public.profiles(id) on delete restrict,
    new_user_id uuid references public.profiles(id) on delete restrict,
    occurred_at timestamptz not null default clock_timestamp(),
    primary key (email_id, email_version),
    check (
        (action = 'draft_updated' and duty is null and prior_user_id is null and new_user_id is null)
        or (action = 'duty_assigned' and duty is not null and prior_user_id is null and new_user_id is not null)
        or (action = 'duty_reassigned' and duty is not null and prior_user_id is not null
            and new_user_id is not null and prior_user_id <> new_user_id)
    )
);
create index email_draft_events_actor_idx on work_private.email_draft_events(actor_id);
create index email_draft_events_prior_user_idx on work_private.email_draft_events(prior_user_id);
create index email_draft_events_new_user_idx on work_private.email_draft_events(new_user_id);

alter table public.email_assignments enable row level security;
alter table work_private.email_draft_events enable row level security;
revoke all on public.email_assignments, work_private.email_draft_events from public, anon, authenticated, service_role;
grant select on public.email_assignments to authenticated;

create trigger email_draft_events_append_only before update or delete or truncate
    on work_private.email_draft_events
    for each statement execute function identity_private.reject_audit_mutation();

create function work_private.is_assigned_to_email(p_email uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
    select (select work_private.is_current_staff()) and exists (
        select 1 from public.email_assignments a
        where a.email_id = p_email and a.user_id = (select auth.uid())
    )
$$;

create policy emails_current_assignee on public.emails for select to authenticated
    using (work_private.is_assigned_to_email(id));
create policy assignments_managing_strategist on public.email_assignments for select to authenticated
    using (work_private.manages_email(email_id));
create policy assignments_own on public.email_assignments for select to authenticated
    using (user_id = (select auth.uid()) and (select work_private.is_current_staff()));

create function public.email_parent_context(p_email uuid)
returns table(brand_id uuid, brand_name text, flow_id uuid, flow_name text)
language sql stable security definer set search_path = ''
as $$
    select b.id, b.name, f.id, f.name
    from public.emails e join public.email_flows f on f.id = e.flow_id
    join public.brands b on b.id = f.brand_id
    where e.id = p_email
      and (work_private.manages_email(e.id) or work_private.is_assigned_to_email(e.id))
$$;

create function public.assignment_staff(p_email uuid, p_after uuid default null, p_limit integer default 50)
returns table(id uuid, display_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
    if not work_private.manages_email(p_email) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    if p_limit is null or p_limit not between 1 and 100 then
        raise exception 'Limit must be between 1 and 100' using errcode = '22023';
    end if;
    return query select p.id, p.display_name from public.profiles p
        where p.active and (p_after is null or p.id > p_after)
        order by p.id limit p_limit;
end;
$$;

create function work_private.lock_managed_draft(p_email uuid, p_expected_version bigint) returns public.emails
language plpgsql set search_path = ''
as $$
declare
    v_email public.emails;
begin
    perform work_private.require_strategist();
    if not work_private.manages_email(p_email) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    select * into v_email from public.emails where id = p_email for update;
    perform work_private.require_version(v_email.version, p_expected_version);
    if v_email.stage <> 'brief' or v_email.status <> 'draft' then
        raise exception 'Only draft work may be changed' using errcode = 'PT409';
    end if;
    return v_email;
end;
$$;

create function public.update_email_draft(p_email uuid, p_expected_version bigint, p_title text default null,
    p_brief text default null, p_deadline_at timestamptz default null)
returns public.emails language plpgsql security definer set search_path = ''
as $$
declare
    v_email public.emails;
begin
    perform work_private.lock_managed_draft(p_email, p_expected_version);
    update public.emails set title = btrim(p_title), brief = p_brief, deadline_at = p_deadline_at,
        version = version + 1, updated_at = clock_timestamp()
        where id = p_email returning * into v_email;
    insert into work_private.email_draft_events (email_id, email_version, actor_id, action)
        values (p_email, v_email.version, (select auth.uid()), 'draft_updated');
    return v_email;
end;
$$;

create function public.set_email_assignment(p_email uuid, p_expected_version bigint, p_duty text, p_user uuid)
returns public.emails language plpgsql security definer set search_path = ''
as $$
declare
    v_email public.emails;
    v_prior_user uuid;
    v_actor uuid := auth.uid();
begin
    perform work_private.lock_managed_draft(p_email, p_expected_version);
    if p_duty is null or p_duty not in ('copywriter', 'designer', 'design_approver', 'builder') then
        raise exception 'Invalid email duty' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_user and p.active) then
        raise exception 'Active assignee required' using errcode = '22023';
    end if;
    select user_id into v_prior_user from public.email_assignments where email_id = p_email and duty = p_duty;
    if v_prior_user = p_user then
        raise exception 'User already assigned to duty' using errcode = 'PT409';
    end if;
    insert into public.email_assignments (email_id, duty, user_id, assigned_by, assigned_at)
        values (p_email, p_duty, p_user, v_actor, clock_timestamp())
        on conflict (email_id, duty) do update
        set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at;
    update public.emails set version = version + 1, updated_at = clock_timestamp()
        where id = p_email returning * into v_email;
    insert into work_private.email_draft_events
        (email_id, email_version, actor_id, action, duty, prior_user_id, new_user_id)
        values (p_email, v_email.version, v_actor,
            case when v_prior_user is null then 'duty_assigned' else 'duty_reassigned' end, p_duty, v_prior_user, p_user);
    return v_email;
end;
$$;

-- Internal prerequisite for a future workflow mutation, called with the draft locked.
-- No caller can advance stage/status through Sprint 2 grants or the draft-only constraint.
create function work_private.require_first_handoff(p_email uuid) returns void
language plpgsql set search_path = ''
as $$
begin
    if not exists (
        select 1 from public.emails e
        join public.email_assignments a on a.email_id = e.id and a.duty = 'copywriter'
        join public.profiles p on p.id = a.user_id and p.active
        where e.id = p_email and e.title is not null and e.brief is not null
    ) then
        raise exception 'Title, brief and an active Copywriter are required' using errcode = '23514';
    end if;
end;
$$;

revoke all on function work_private.is_assigned_to_email(uuid), work_private.lock_managed_draft(uuid, bigint),
    work_private.require_first_handoff(uuid) from public, anon, authenticated, service_role;
grant execute on function work_private.is_assigned_to_email(uuid), work_private.is_current_staff() to authenticated;
revoke all on function public.email_parent_context(uuid), public.assignment_staff(uuid, uuid, integer),
    public.update_email_draft(uuid, bigint, text, text, timestamptz),
    public.set_email_assignment(uuid, bigint, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.email_parent_context(uuid), public.assignment_staff(uuid, uuid, integer),
    public.update_email_draft(uuid, bigint, text, text, timestamptz),
    public.set_email_assignment(uuid, bigint, text, uuid) to authenticated;
