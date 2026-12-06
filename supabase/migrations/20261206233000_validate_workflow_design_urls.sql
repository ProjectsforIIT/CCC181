-- Validate new immutable design evidence inside the same transaction as the RPC.
-- A BEFORE INSERT trigger leaves historical receipts and idempotent replays intact.
create function work_private.validate_workflow_design_url() returns trigger
language plpgsql set search_path = ''
as $$
declare
    v_parts text[];
    v_host text;
    v_port text;
    v_octet text;
begin
    v_parts := regexp_match(new.evidence,
        '^https://([A-Za-z0-9.-]+)(?::([0-9]+))?(?:[/?#][^[:space:][:cntrl:]\\]*)?$');
    if v_parts is null or new.evidence ~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then
        raise exception 'A valid HTTPS design link is required' using errcode = '22023';
    end if;

    v_host := v_parts[1];
    if length(v_host) > 253 or v_host !~
        '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$' then
        raise exception 'Invalid HTTPS design host' using errcode = '22023';
    end if;

    -- Browsers interpret a numeric final label as IPv4. Accept only canonical
    -- dotted decimal in that case, avoiding alternate or unparseable IPv4 forms.
    if v_host ~* '(^|\.)([0-9]+|0x[0-9a-f]*)$' then
        if v_host !~ '^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$' then
            raise exception 'Invalid HTTPS design host' using errcode = '22023';
        end if;
        foreach v_octet in array string_to_array(v_host, '.') loop
            if v_octet::integer > 255 then
                raise exception 'Invalid HTTPS design host' using errcode = '22023';
            end if;
        end loop;
    end if;

    if v_parts[2] is not null then
        v_port := ltrim(v_parts[2], '0');
        if length(v_port) not between 1 and 5 then
            raise exception 'Invalid HTTPS design port' using errcode = '22023';
        end if;
        if v_port::integer > 65535 then
            raise exception 'Invalid HTTPS design port' using errcode = '22023';
        end if;
    end if;
    return new;
end;
$$;

revoke all on function work_private.validate_workflow_design_url() from public, anon, authenticated, service_role;
create trigger validate_workflow_design_url before insert on public.email_workflow_events
    for each row when (new.action = 'submit_design')
    execute function work_private.validate_workflow_design_url();
