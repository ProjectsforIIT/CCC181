alter table public.emails
    add column archived_at timestamptz,
    add column archived_by uuid references public.profiles(id) on delete restrict,
    add constraint deployed_archive check (
        (archived_at is null and archived_by is null)
        or (archived_at is not null and archived_by is not null and stage = 'deployment' and status = 'deployed')
    );
create index emails_archived_by_idx on public.emails(archived_by) where archived_by is not null;
create index emails_status_stage_id_idx on public.emails(status,stage,id);

create or replace function work_private.is_assigned_to_email(p_email uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
    select (select work_private.is_current_staff()) and exists (
        select 1 from public.email_assignments a join public.emails e on e.id = a.email_id
        where a.email_id = p_email and a.user_id = (select auth.uid()) and e.archived_at is null
    )
$$;

alter policy assignments_own on public.email_assignments
    using (user_id = (select auth.uid()) and work_private.is_assigned_to_email(email_id));

create or replace function work_private.active_assignee(p_email uuid, p_duty text) returns uuid
language sql stable set search_path = ''
as $$
    select a.user_id from public.email_assignments a
    join public.profiles p on p.id = a.user_id and p.active
    join public.emails e on e.id = a.email_id and e.archived_at is null
    where a.email_id = p_email and a.duty = p_duty
$$;

-- Extend the existing append-only email history without rewriting events.
alter table work_private.email_draft_events drop constraint email_draft_events_action_check;
alter table work_private.email_draft_events drop constraint email_draft_events_check;
alter table work_private.email_draft_events add constraint email_draft_events_action_fields check (
    (action in ('draft_updated','email_archived','email_restored') and duty is null and prior_user_id is null and new_user_id is null)
    or (action = 'duty_assigned' and duty is not null and prior_user_id is null and new_user_id is not null)
    or (action = 'duty_reassigned' and duty is not null and prior_user_id is not null
        and new_user_id is not null and prior_user_id <> new_user_id)
);

create function public.set_email_archive(p_email uuid, p_expected_version bigint, p_archive boolean)
returns public.emails language plpgsql security definer set search_path = ''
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
    if p_archive is null or v_email.status <> 'deployed' or p_archive = (v_email.archived_at is not null) then
        raise exception 'Archive operation unavailable' using errcode = 'PT409';
    end if;
    update public.emails set
        archived_at = case when p_archive then clock_timestamp() end,
        archived_by = case when p_archive then auth.uid() end,
        updated_at = clock_timestamp(), version = version + 1
        where id = p_email returning * into v_email;
    insert into work_private.email_draft_events(email_id,email_version,actor_id,action)
        values(p_email,v_email.version,auth.uid(),case when p_archive then 'email_archived' else 'email_restored' end);
    return v_email;
end;
$$;

create function public.search_work(p_query text, p_kind text, p_after uuid default null, p_limit integer default 25)
returns table(id uuid, name text, flow_id uuid, brand_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
    if p_kind is null or p_kind not in ('flow','email') or p_limit is null or p_limit not between 1 and 100
       or p_query is null or length(btrim(p_query)) not between 1 and 200 then
        raise exception 'Invalid work search' using errcode = '22023';
    end if;
    if p_kind = 'flow' then
        return query select f.id,f.name,f.id,f.brand_id from public.email_flows f
            where (p_after is null or f.id > p_after) and strpos(lower(f.name),lower(btrim(p_query))) > 0
              and (work_private.manages_brand(f.brand_id) or exists (
                  select 1 from public.emails e join public.email_assignments a on a.email_id = e.id
                  where e.flow_id = f.id and e.archived_at is null and a.user_id = auth.uid()
                      and work_private.is_current_staff()
              ))
            order by f.id limit p_limit;
    else
        return query select e.id,e.title,f.id,f.brand_id from public.emails e join public.email_flows f on f.id = e.flow_id
            where (p_after is null or e.id > p_after) and strpos(lower(e.title),lower(btrim(p_query))) > 0
              and (work_private.manages_brand(f.brand_id) or work_private.is_assigned_to_email(e.id))
            order by e.id limit p_limit;
    end if;
end;
$$;

revoke all on function public.set_email_archive(uuid,bigint,boolean), public.search_work(text,text,uuid,integer)
    from public, anon, authenticated, service_role;
grant execute on function public.set_email_archive(uuid,bigint,boolean), public.search_work(text,text,uuid,integer)
    to authenticated;
