insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('jh-email-attachments','jh-email-attachments',false,10000000,array[
    'application/pdf','image/jpeg','image/png','image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);

-- Service-only transport keeps Storage signing, upsert and raw reads unavailable to clients.
create policy attachments_no_direct_storage_access on storage.objects
    as restrictive for all to anon, authenticated
    using (bucket_id <> 'jh-email-attachments') with check (bucket_id <> 'jh-email-attachments');

create table public.email_attachments (
    id uuid primary key default gen_random_uuid(),
    email_id uuid not null references public.emails(id) on delete restrict,
    uploaded_by uuid not null references public.profiles(id) on delete restrict,
    display_name text not null check (length(display_name) between 1 and 200 and display_name !~ '[[:cntrl:]/\\]'),
    media_type text not null check (media_type in (
        'application/pdf','image/jpeg','image/png','image/webp',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )),
    byte_size integer not null check (byte_size between 1 and 10000000),
    created_at timestamptz not null default clock_timestamp(),
    finalized_at timestamptz,
    abandoned_at timestamptz,
    check (finalized_at is null or abandoned_at is null)
);
create index email_attachments_email_idx on public.email_attachments(email_id,id);
create index email_attachments_uploader_idx on public.email_attachments(uploaded_by);
create index email_attachments_pending_idx on public.email_attachments(created_at) where finalized_at is null;

alter table public.email_attachments enable row level security;
revoke all on public.email_attachments from public, anon, authenticated, service_role;
grant select (id,email_id,uploaded_by,display_name,media_type,byte_size,created_at,finalized_at)
    on public.email_attachments to authenticated;
create policy email_attachments_read on public.email_attachments for select to authenticated
    using (finalized_at is not null and
        (work_private.manages_email(email_id) or work_private.is_assigned_to_email(email_id)));

create function work_private.attachments_session(p_actor uuid, p_session uuid) returns boolean
language sql stable set search_path = ''
as $$
    select exists (
        select 1 from public.profiles p join auth.sessions s on s.user_id = p.id
        where p.id = p_actor and p.active and s.id = p_session
            and (s.not_after is null or s.not_after > statement_timestamp())
    )
$$;

create function work_private.attachment_scope(p_actor uuid,p_email uuid,p_upload boolean) returns boolean
language sql stable set search_path = ''
as $$
    select exists (
        select 1 from public.emails e join public.email_flows f on f.id = e.flow_id
        join public.brands b on b.id = f.brand_id
        where e.id = p_email
          and (not p_upload or (e.archived_at is null and e.status <> 'deployed'))
          and ((b.strategist_id = p_actor and exists (
              select 1 from identity_private.system_roles r where r.user_id = p_actor and r.role = 'strategist'
          )) or (e.archived_at is null and exists (
              select 1 from public.email_assignments a where a.email_id = e.id and a.user_id = p_actor
          )))
    )
$$;

create function public.attachment_reserve(
    p_actor uuid,p_session uuid,p_email uuid,p_name text,p_type text,p_size integer
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
    perform identity_private.lock_identity();
    perform 1 from public.emails where id = p_email for update;
    if not work_private.attachments_session(p_actor,p_session) or not work_private.attachment_scope(p_actor,p_email,true) then
        raise exception 'Attachment unavailable' using errcode = '42501';
    end if;
    insert into public.email_attachments(email_id,uploaded_by,display_name,media_type,byte_size)
        values(p_email,p_actor,p_name,p_type,p_size) returning id into v_id;
    return v_id;
end;
$$;

create function public.attachment_finalize(p_actor uuid,p_session uuid,p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_item public.email_attachments;
begin
    perform identity_private.lock_identity();
    select * into v_item from public.email_attachments where id = p_id for update;
    if v_item.id is null or v_item.uploaded_by <> p_actor or v_item.abandoned_at is not null
        or v_item.created_at <= clock_timestamp() - interval '24 hours'
        or not work_private.attachments_session(p_actor,p_session)
        or not work_private.attachment_scope(p_actor,v_item.email_id,true) then
        raise exception 'Attachment unavailable' using errcode = '42501';
    end if;
    if not exists (select 1 from storage.objects o
        where o.bucket_id = 'jh-email-attachments' and o.name = v_item.id::text
          and o.metadata ->> 'mimetype' = v_item.media_type and o.metadata ->> 'size' = v_item.byte_size::text) then
        raise exception 'Validated object unavailable' using errcode = '23514';
    end if;
    update public.email_attachments set finalized_at = clock_timestamp()
        where id = p_id and finalized_at is null;
end;
$$;

create function public.attachment_download(p_actor uuid,p_session uuid,p_id uuid)
returns table(media_type text,byte_size integer)
language sql stable security definer set search_path = ''
as $$
    select a.media_type,a.byte_size from public.email_attachments a
    where a.id = p_id and a.finalized_at is not null
        and work_private.attachments_session(p_actor,p_session)
        and work_private.attachment_scope(p_actor,a.email_id,false)
$$;

-- Keep a tombstone so a late Storage write can be discovered on a later sweep.
-- Repeated sweeps only return tombstones while the corresponding object exists.
create function public.attachment_cleanup_batch() returns setof uuid
language plpgsql security definer set search_path = ''
as $$
begin
    return query
    with candidates as (
        select a.id from public.email_attachments a
        where a.finalized_at is null and a.created_at <= clock_timestamp() - interval '24 hours'
            and (a.abandoned_at is null or exists (
                select 1 from storage.objects o where o.bucket_id = 'jh-email-attachments' and o.name = a.id::text
            ))
        order by a.created_at,a.id limit 100 for update skip locked
    )
    update public.email_attachments a set abandoned_at = coalesce(a.abandoned_at,clock_timestamp())
        from candidates c where a.id = c.id returning a.id;
end;
$$;

revoke all on function work_private.attachments_session(uuid,uuid),
    work_private.attachment_scope(uuid,uuid,boolean) from public, anon, authenticated, service_role;
revoke all on function public.attachment_reserve(uuid,uuid,uuid,text,text,integer),
    public.attachment_finalize(uuid,uuid,uuid), public.attachment_download(uuid,uuid,uuid),
    public.attachment_cleanup_batch() from public, anon, authenticated, service_role;
grant execute on function public.attachment_reserve(uuid,uuid,uuid,text,text,integer),
    public.attachment_finalize(uuid,uuid,uuid), public.attachment_download(uuid,uuid,uuid),
    public.attachment_cleanup_batch() to service_role;
