create schema work_private;
revoke all on schema work_private from public, anon, authenticated, service_role;

create table public.brands (
    id uuid primary key default gen_random_uuid(),
    strategist_id uuid not null references public.profiles(id) on delete restrict,
    name text not null check (name ~ '[^[:space:]]'),
    description text,
    version bigint not null default 0 check (version >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.email_flows (
    id uuid primary key default gen_random_uuid(),
    brand_id uuid not null references public.brands(id) on delete restrict,
    name text not null check (name ~ '[^[:space:]]'),
    description text,
    version bigint not null default 0 check (version >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.emails (
    id uuid primary key default gen_random_uuid(),
    flow_id uuid not null references public.email_flows(id) on delete restrict,
    title text check (title ~ '[^[:space:]]'),
    stage text not null default 'brief',
    status text not null default 'draft',
    version bigint not null default 0 check (version >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint emails_sprint_2_draft_only check (stage = 'brief' and status = 'draft')
);

create index brands_strategist_idx on public.brands(strategist_id, id);
create index email_flows_brand_idx on public.email_flows(brand_id, id);
create index emails_flow_idx on public.emails(flow_id, id);

alter table public.brands enable row level security;
alter table public.email_flows enable row level security;
alter table public.emails enable row level security;
revoke all on public.brands, public.email_flows, public.emails from public, anon, authenticated, service_role;
grant select on public.brands, public.email_flows, public.emails to authenticated;

create function work_private.is_current_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
    select (select identity_private.live_session()) and exists (
        select 1 from public.profiles p where p.id = (select auth.uid()) and p.active
    )
$$;

create function work_private.manages_brand(p_brand uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
    select (select work_private.is_current_staff()) and exists (
        select 1 from public.brands b
        join identity_private.system_roles r on r.user_id = b.strategist_id and r.role = 'strategist'
        where b.id = p_brand and b.strategist_id = (select auth.uid())
    )
$$;

create function work_private.manages_email(p_email uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.emails e join public.email_flows f on f.id = e.flow_id
        where e.id = p_email and work_private.manages_brand(f.brand_id)
    )
$$;

create function work_private.require_strategist() returns void
language plpgsql set search_path = ''
as $$
begin
    -- Serialize with identity changes before taking any work-record locks.
    perform identity_private.lock_identity();
    if not work_private.is_current_staff() or not exists (
        select 1 from identity_private.system_roles r
        where r.user_id = (select auth.uid()) and r.role = 'strategist'
    ) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
end;
$$;

create function work_private.require_version(p_current bigint, p_expected bigint) returns void
language plpgsql set search_path = ''
as $$
begin
    if p_current is distinct from p_expected then
        raise exception 'Record version conflict' using errcode = 'PT409';
    end if;
end;
$$;

create policy brands_managing_strategist on public.brands for select to authenticated
    using (work_private.manages_brand(id));
create policy flows_managing_strategist on public.email_flows for select to authenticated
    using (work_private.manages_brand(brand_id));
create policy emails_managing_strategist on public.emails for select to authenticated
    using (work_private.manages_email(id));

create function public.create_brand(p_name text, p_description text default null) returns public.brands
language plpgsql security definer set search_path = ''
as $$
declare
    v_brand public.brands;
begin
    perform work_private.require_strategist();
    insert into public.brands (strategist_id, name, description)
        values ((select auth.uid()), btrim(p_name), p_description)
        returning * into v_brand;
    return v_brand;
end;
$$;

create function public.update_brand(p_brand uuid, p_expected_version bigint, p_name text, p_description text default null)
returns public.brands language plpgsql security definer set search_path = ''
as $$
declare
    v_brand public.brands;
begin
    perform work_private.require_strategist();
    if not work_private.manages_brand(p_brand) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    select * into v_brand from public.brands where id = p_brand for update;
    perform work_private.require_version(v_brand.version, p_expected_version);
    update public.brands set name = btrim(p_name), description = p_description,
        version = version + 1, updated_at = clock_timestamp()
        where id = p_brand returning * into v_brand;
    return v_brand;
end;
$$;

create function public.create_email_flow(p_brand uuid, p_name text, p_description text default null)
returns public.email_flows language plpgsql security definer set search_path = ''
as $$
declare
    v_flow public.email_flows;
begin
    perform work_private.require_strategist();
    if not work_private.manages_brand(p_brand) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    insert into public.email_flows (brand_id, name, description)
        values (p_brand, btrim(p_name), p_description) returning * into v_flow;
    return v_flow;
end;
$$;

create function public.update_email_flow(p_flow uuid, p_expected_version bigint, p_name text, p_description text default null)
returns public.email_flows language plpgsql security definer set search_path = ''
as $$
declare
    v_flow public.email_flows;
begin
    perform work_private.require_strategist();
    select * into v_flow from public.email_flows where id = p_flow;
    if not work_private.manages_brand(v_flow.brand_id) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    select * into v_flow from public.email_flows where id = p_flow for update;
    perform work_private.require_version(v_flow.version, p_expected_version);
    update public.email_flows set name = btrim(p_name), description = p_description,
        version = version + 1, updated_at = clock_timestamp()
        where id = p_flow returning * into v_flow;
    return v_flow;
end;
$$;

create function public.create_email(p_flow uuid, p_title text default null)
returns public.emails language plpgsql security definer set search_path = ''
as $$
declare
    v_brand uuid;
    v_email public.emails;
begin
    perform work_private.require_strategist();
    select brand_id into v_brand from public.email_flows where id = p_flow;
    if not work_private.manages_brand(v_brand) then
        raise exception 'Managing Strategist required' using errcode = '42501';
    end if;
    insert into public.emails (flow_id, title) values (p_flow, btrim(p_title))
        returning * into v_email;
    return v_email;
end;
$$;

revoke all on all functions in schema work_private from public, anon, authenticated, service_role;
grant execute on function work_private.manages_brand(uuid), work_private.manages_email(uuid) to authenticated;
revoke all on function public.create_brand(text, text), public.update_brand(uuid, bigint, text, text),
    public.create_email_flow(uuid, text, text), public.update_email_flow(uuid, bigint, text, text),
    public.create_email(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.create_brand(text, text), public.update_brand(uuid, bigint, text, text),
    public.create_email_flow(uuid, text, text), public.update_email_flow(uuid, bigint, text, text),
    public.create_email(uuid, text) to authenticated;
