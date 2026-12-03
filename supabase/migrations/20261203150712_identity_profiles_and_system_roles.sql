create schema identity_private;

create table public.profiles (
    id uuid primary key references auth.users (id) on delete restrict,
    display_name text not null,
    active boolean not null default false,
    created_at timestamptz not null default now(),
    constraint profiles_display_name_not_blank
        check (display_name ~ '[^[:space:]]')
);

create table identity_private.system_roles (
    user_id uuid not null references public.profiles (id) on delete restrict,
    role text not null,
    granted_by uuid references public.profiles (id) on delete restrict,
    granted_at timestamptz not null default now(),
    primary key (user_id, role),
    constraint system_roles_allowed_role check (role in ('admin', 'strategist'))
);

create index system_roles_granted_by_idx on identity_private.system_roles (granted_by);

alter table public.profiles enable row level security;
alter table identity_private.system_roles enable row level security;

revoke all on schema identity_private from public, anon, authenticated, service_role;
revoke all on table identity_private.system_roles from public, anon, authenticated, service_role;
revoke all on table public.profiles from public, anon, authenticated, service_role;

grant select (id, display_name, active, created_at) on public.profiles to authenticated;

create policy active_own_profile
    on public.profiles
    for select
    to authenticated
    using (id = (select auth.uid()) and active);
