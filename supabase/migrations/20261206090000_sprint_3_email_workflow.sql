alter table public.emails drop constraint emails_sprint_2_draft_only;
alter table public.emails add constraint emails_workflow_state check ((stage, status) in (
    ('brief','draft'), ('copywriting','in_progress'), ('copywriting','revision_requested'),
    ('copy_approval','awaiting_review'), ('design','in_progress'), ('design','revision_requested'),
    ('design_approval','awaiting_review'), ('client_approval','pending'), ('client_approval','on_hold'),
    ('build','in_progress'), ('build','revision_requested'), ('check','awaiting_review'),
    ('deployment','pending'), ('deployment','deployed')
));

-- The accepted event is also the immutable evidence and idempotency receipt.
create table public.email_workflow_events (
    email_id uuid not null references public.emails(id) on delete restrict,
    version bigint not null check (version > 0),
    request_id uuid not null,
    actor_id uuid not null references public.profiles(id) on delete restrict,
    action text not null,
    from_stage text not null,
    from_status text not null,
    stage text not null,
    status text not null,
    expected_version bigint not null check (expected_version = version - 1),
    evidence text,
    evidence_version bigint,
    confirmed boolean not null,
    next_user_id uuid references public.profiles(id) on delete restrict,
    occurred_at timestamptz not null default clock_timestamp(),
    primary key (email_id, version),
    unique (email_id, request_id),
    foreign key (email_id, evidence_version) references public.email_workflow_events(email_id, version) on delete restrict,
    check (evidence_version < version)
);
create index email_workflow_events_actor_idx on public.email_workflow_events(actor_id);
create index email_workflow_events_next_user_idx on public.email_workflow_events(next_user_id);
alter table public.email_workflow_events enable row level security;
revoke all on public.email_workflow_events from public, anon, authenticated, service_role;
grant select on public.email_workflow_events to authenticated;
create policy email_workflow_events_scoped on public.email_workflow_events for select to authenticated
    using (work_private.manages_email(email_id) or work_private.is_assigned_to_email(email_id));
create trigger email_workflow_events_append_only before update or delete or truncate
    on public.email_workflow_events for each statement execute function identity_private.reject_audit_mutation();

create function work_private.active_assignee(p_email uuid, p_duty text) returns uuid
language sql stable set search_path = ''
as $$
    select a.user_id from public.email_assignments a
    join public.profiles p on p.id = a.user_id and p.active
    where a.email_id = p_email and a.duty = p_duty
$$;
revoke all on function work_private.active_assignee(uuid,text) from public, anon, authenticated, service_role;

create function public.transition_email(
    p_email uuid, p_expected_version bigint, p_request_id uuid, p_action text,
    p_evidence text default null, p_evidence_version bigint default null, p_confirmed boolean default false
) returns public.email_workflow_events
language plpgsql security definer set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_email public.emails;
    v_receipt public.email_workflow_events;
    v_submission public.email_workflow_events;
    v_previous public.email_workflow_events;
    v_manager uuid;
    v_duty text;
    v_next_duty text;
    v_next uuid;
    v_stage text;
    v_status text;
    v_review_kind text;
begin
    perform identity_private.lock_identity();
    if not work_private.is_current_staff() then
        raise exception 'Current staff required' using errcode = '42501';
    end if;
    if p_action is null or p_action not in (
        'start_copy','submit_copy','request_copy_revision','approve_copy','submit_design',
        'request_design_revision','approve_design','record_client_pending','record_client_revision',
        'record_client_approval','complete_build','fail_check','pass_check','record_deployment_pending','record_deployed'
    ) or p_request_id is null or p_expected_version is null or p_confirmed is null then
        raise exception 'Invalid workflow request' using errcode = '22023';
    end if;
    select * into v_email from public.emails where id = p_email for update;
    select b.strategist_id into v_manager from public.email_flows f
        join public.brands b on b.id = f.brand_id where f.id = v_email.flow_id;
    v_duty := case p_action
        when 'submit_copy' then 'copywriter'
        when 'submit_design' then 'designer'
        when 'request_design_revision' then 'design_approver'
        when 'approve_design' then 'design_approver'
        when 'complete_build' then 'builder'
        when 'record_deployment_pending' then 'builder'
        when 'record_deployed' then 'builder'
    end;
    if v_email.id is null
       or (v_duty is null and not work_private.manages_email(p_email))
       or (v_duty is not null and work_private.active_assignee(p_email, v_duty) is distinct from v_actor) then
        raise exception 'Workflow action unavailable' using errcode = '42501';
    end if;
    if p_action in ('pass_check','fail_check') and work_private.active_assignee(p_email,'builder') = v_actor then
        raise exception 'Check requires a Strategist distinct from the Builder' using errcode = '42501';
    end if;
    select * into v_receipt from public.email_workflow_events
        where email_id = p_email and request_id = p_request_id;
    if found then
        if (v_receipt.actor_id, v_receipt.action, v_receipt.expected_version, v_receipt.evidence,
            v_receipt.evidence_version, v_receipt.confirmed)
            is distinct from (v_actor,p_action,p_expected_version,p_evidence,p_evidence_version,p_confirmed) then
            raise exception 'Workflow request conflict' using errcode = 'PT409';
        end if;
        return v_receipt;
    end if;
    perform work_private.require_version(v_email.version, p_expected_version);
    select * into v_previous from public.email_workflow_events
        where email_id = p_email order by version desc limit 1;

    if p_action in ('submit_copy','request_copy_revision','request_design_revision','record_client_revision','fail_check')
        and (p_evidence is null or p_evidence !~ '[^[:space:]]') then
        raise exception 'Evidence required' using errcode = '22023';
    end if;
    if p_action = 'submit_design'
        and (p_evidence is null or p_evidence !~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]+)?([/?#][^[:space:]\\]*)?$') then
        raise exception 'An HTTPS design link is required' using errcode = '22023';
    end if;
    if p_action in ('pass_check','record_deployed') and not p_confirmed then
        raise exception 'Explicit confirmation required' using errcode = '22023';
    end if;
    if p_action in ('approve_copy','request_copy_revision') then
        v_review_kind := 'submit_copy';
    elsif p_action in ('approve_design','request_design_revision','record_client_pending',
        'record_client_revision','record_client_approval') then
        v_review_kind := 'submit_design';
    end if;
    if v_review_kind is not null then
        select * into v_submission from public.email_workflow_events
            where email_id = p_email and action = v_review_kind order by version desc limit 1;
        if v_submission.version is null or v_submission.version is distinct from p_evidence_version then
            raise exception 'Evidence is stale or unavailable' using errcode = 'PT409';
        end if;
        if p_action in ('approve_copy','request_copy_revision','approve_design','request_design_revision')
            and v_submission.actor_id = v_actor then
            raise exception 'Submission authors cannot review their own work' using errcode = '42501';
        end if;
        if p_action in ('approve_design','request_design_revision')
            and work_private.active_assignee(p_email,'designer') = v_actor then
            raise exception 'Designer cannot review design' using errcode = '42501';
        end if;
    elsif p_evidence_version is not null then
        raise exception 'Unexpected evidence reference' using errcode = '22023';
    end if;

    case
        when p_action = 'start_copy' and v_email.stage = 'brief' then
            perform work_private.require_first_handoff(p_email);
            v_stage := 'copywriting'; v_status := 'in_progress'; v_next_duty := 'copywriter';
        when p_action = 'submit_copy' and v_email.stage = 'copywriting' then
            v_stage := 'copy_approval'; v_status := 'awaiting_review';
        when p_action = 'request_copy_revision' and v_email.stage = 'copy_approval' then
            v_stage := 'copywriting'; v_status := 'revision_requested'; v_next_duty := 'copywriter';
        when p_action = 'approve_copy' and v_email.stage = 'copy_approval' then
            v_stage := 'design'; v_status := 'in_progress'; v_next_duty := 'designer';
        when p_action = 'submit_design' and v_email.stage = 'design' then
            v_stage := 'design_approval'; v_status := 'awaiting_review'; v_next_duty := 'design_approver';
        when p_action = 'request_design_revision' and v_email.stage = 'design_approval' then
            v_stage := 'design'; v_status := 'revision_requested'; v_next_duty := 'designer';
        when p_action = 'approve_design' and v_email.stage = 'design_approval' then
            v_stage := 'client_approval'; v_status := 'pending';
        when p_action = 'record_client_pending' and v_email.stage = 'client_approval' then
            v_stage := 'client_approval'; v_status := 'on_hold';
        when p_action = 'record_client_revision' and v_email.stage = 'client_approval' then
            v_stage := 'design'; v_status := 'revision_requested'; v_next_duty := 'designer';
        when p_action = 'record_client_approval' and v_email.stage = 'client_approval' then
            v_stage := 'build'; v_status := 'in_progress'; v_next_duty := 'builder';
        when p_action = 'complete_build' and v_email.stage = 'build' then
            if v_manager = v_actor then
                raise exception 'Build requires a separate managing Strategist for Check' using errcode = 'PT409';
            end if;
            v_stage := 'check'; v_status := 'awaiting_review';
        when p_action = 'fail_check' and v_email.stage = 'check' and v_previous.action = 'complete_build' then
            v_stage := 'build'; v_status := 'revision_requested'; v_next_duty := 'builder';
        when p_action = 'pass_check' and v_email.stage = 'check' and v_previous.action = 'complete_build' then
            v_stage := 'deployment'; v_status := 'pending'; v_next_duty := 'builder';
        when p_action in ('record_deployed','record_deployment_pending')
            and (v_email.stage,v_email.status) = ('deployment','pending') then
            v_stage := 'deployment';
            v_status := case p_action when 'record_deployed' then 'deployed' else 'pending' end;
            if v_status = 'pending' then v_next_duty := 'builder'; end if;
        else
            raise exception 'Action unavailable in current workflow state' using errcode = 'PT409';
    end case;

    if v_next_duty is not null then
        v_next := work_private.active_assignee(p_email,v_next_duty);
        if v_stage = 'build' and p_action = 'record_client_approval' and v_next = v_manager then
            raise exception 'Assign a Builder distinct from the managing Strategist' using errcode = 'PT409';
        end if;
    elsif v_status <> 'deployed' and exists (
        select 1 from public.profiles p join identity_private.system_roles r on r.user_id = p.id
        where p.id = v_manager and p.active and r.role = 'strategist'
    ) then
        v_next := v_manager;
    end if;
    if v_status <> 'deployed' and v_next is null then
        raise exception 'Active next assignee required' using errcode = 'PT409';
    end if;
    update public.emails set stage = v_stage, status = v_status, version = version + 1, updated_at = clock_timestamp()
        where id = p_email;
    insert into public.email_workflow_events (email_id,version,request_id,actor_id,action,from_stage,from_status,
        stage,status,expected_version,evidence,evidence_version,confirmed,next_user_id)
    values (p_email,p_expected_version + 1,p_request_id,v_actor,p_action,v_email.stage,v_email.status,
        v_stage,v_status,p_expected_version,p_evidence,p_evidence_version,p_confirmed,v_next)
    returning * into v_receipt;
    return v_receipt;
end;
$$;
revoke all on function public.transition_email(uuid,bigint,uuid,text,text,bigint,boolean)
    from public, anon, authenticated, service_role;
grant execute on function public.transition_email(uuid,bigint,uuid,text,text,bigint,boolean) to authenticated;

create function public.email_workflow_next(p_email uuid) returns table(next_user_id uuid)
language sql stable security definer set search_path = ''
as $$
    select case e.stage
        when 'copywriting' then work_private.active_assignee(e.id,'copywriter')
        when 'design' then work_private.active_assignee(e.id,'designer')
        when 'design_approval' then work_private.active_assignee(e.id,'design_approver')
        when 'build' then work_private.active_assignee(e.id,'builder')
        when 'deployment' then case when e.status = 'pending' then work_private.active_assignee(e.id,'builder') end
        else (select p.id from public.profiles p join identity_private.system_roles r on r.user_id = p.id
            where p.id = b.strategist_id and p.active and r.role = 'strategist')
    end
    from public.emails e join public.email_flows f on f.id = e.flow_id join public.brands b on b.id = f.brand_id
    where e.id = p_email and (work_private.manages_email(e.id) or work_private.is_assigned_to_email(e.id))
$$;
revoke all on function public.email_workflow_next(uuid) from public, anon, authenticated, service_role;
grant execute on function public.email_workflow_next(uuid) to authenticated;

create or replace function public.set_email_assignment(p_email uuid, p_expected_version bigint, p_duty text, p_user uuid)
returns public.emails language plpgsql security definer set search_path = ''
as $$
declare
    v_email public.emails;
    v_prior_user uuid;
    v_actor uuid := auth.uid();
begin
    perform work_private.require_strategist();
    if not work_private.manages_email(p_email) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    select * into v_email from public.emails where id = p_email for update;
    perform work_private.require_version(v_email.version, p_expected_version);
    if p_duty is null or p_duty not in ('copywriter', 'designer', 'design_approver', 'builder') then
        raise exception 'Invalid email duty' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_user and p.active) then
        raise exception 'Active assignee required' using errcode = '22023';
    end if;
    if v_email.stage <> 'brief' and not (
        (p_duty in ('designer','design_approver') and v_email.stage in ('copywriting','copy_approval'))
        or (p_duty = 'builder' and v_email.stage in ('copywriting','copy_approval','design','design_approval','client_approval')
            and not exists (select 1 from public.email_workflow_events e
                where e.email_id = p_email and e.action = 'record_client_approval'))
    ) then
        raise exception 'Only future duties may be reassigned' using errcode = 'PT409';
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


create function public.email_history(p_email uuid, p_before bigint default null, p_limit integer default 50)
returns table(version bigint, action text, actor_id uuid, occurred_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
    if p_limit is null or p_limit not between 1 and 100 then
        raise exception 'Limit must be between 1 and 100' using errcode = '22023';
    end if;
    if not (work_private.manages_email(p_email) or work_private.is_assigned_to_email(p_email)) then
        return;
    end if;
    return query select history.event_version, history.event_action, history.event_actor, history.event_time
    from (
        select d.email_version as event_version, d.action as event_action, d.actor_id as event_actor, d.occurred_at as event_time
            from work_private.email_draft_events d where d.email_id = p_email
        union all
        select e.version, e.action, e.actor_id, e.occurred_at from public.email_workflow_events e where e.email_id = p_email
    ) history
    where p_before is null or history.event_version < p_before
    order by history.event_version desc limit p_limit;
end;
$$;
revoke all on function public.email_history(uuid,bigint,integer) from public, anon, authenticated, service_role;
grant execute on function public.email_history(uuid,bigint,integer) to authenticated;
