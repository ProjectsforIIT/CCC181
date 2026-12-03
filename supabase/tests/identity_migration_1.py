"""Real Auth and REST checks for Migration 1. Run only on the approved disposable target."""

import json
import os
import re
import secrets
import subprocess
from uuid import UUID, uuid4

from disposable_db import REF, VerificationError, database, psql, verify_installed

ORIGIN = f"https://{REF}.supabase.co"
LOCAL_ORIGIN = "http://127.0.0.1:54321"
PROFILES = "/rest/v1/profiles"
FIELDS = {"id", "display_name", "active", "created_at"}


def request(key, method, path, payload=None, token=None, schema="public"):
    return _request(ORIGIN, key, method, path, payload, token, schema)


def local_request(key, method, path, payload=None, token=None, schema="public"):
    # A local legacy JWT must reach Auth/PostgREST as a bearer when no user token is supplied.
    bearer = token or (key if re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", key) else None)
    return _request(LOCAL_ORIGIN, key, method, path, payload, bearer, schema)


def _request(origin, key, method, path, payload, token, schema):
    if not path.startswith(("/auth/v1/", "/rest/v1/")) or any(c in path for c in '\r\n"\\'):
        raise VerificationError("Invalid Auth or REST endpoint.")
    headers = [f"apikey: {key}", f"Accept-Profile: {schema}", f"Content-Profile: {schema}"]
    if path.startswith("/auth/v1/"):
        headers.append("X-Supabase-Api-Version: 2024-01-01")
    if token:
        headers.append(f"Authorization: Bearer {token}")
    if any(any(c in h for c in '\r\n"\\') for h in headers):
        raise VerificationError("Unexpected disposable API credential format.")
    config = f'url = "{origin}{path}"\n'
    config += "".join(f'header = "{h}"\n' for h in headers)
    if payload is not None:
        # Keep passwords and session tokens out of argv and diagnostics.
        body = json.dumps(payload).replace("\\", "\\\\").replace('"', '\\"')
        config += f'header = "Content-Type: application/json"\ndata = "{body}"\n'
    transport = ["--noproxy", "*", "--proto", "=http"] if origin == LOCAL_ORIGIN else ["--proto", "=https"]
    result = subprocess.run(
        ["curl", "-q", *transport, "--config", "-", "--request", method, "-sS",
         "--max-time", "20", "-w", "\n%{http_code}"],
        input=config, text=True, capture_output=True, timeout=25,
    )
    raw, _, status = result.stdout.rpartition("\n")
    if result.returncode or not re.fullmatch(r"[1-5][0-9]{2}", status):
        raise VerificationError("Disposable Auth or REST request could not complete.")
    return int(status), json.loads(raw) if raw else None


def expect(condition, label):
    if not condition:
        raise VerificationError(f"FAIL: {label}")
    print(f"PASS: {label}", flush=True)


def expect_auth_error(status, body, expected_status, expected_code, label):
    code = body.get("code") if isinstance(body, dict) else None
    known_codes = (
        "signup_disabled", "invalid_credentials", "email_address_invalid",
        "email_provider_disabled", "validation_failed", "bad_json",
        "captcha_failed", "over_request_rate_limit", "over_email_send_rate_limit",
    )
    if status == expected_status and code == expected_code:
        expect(True, label)
        return
    legacy_code = body.get("error_code") if isinstance(body, dict) else None
    if code in known_codes:
        diagnostic = f"code={code}"
    elif legacy_code in known_codes:
        diagnostic = f"legacy error_code={legacy_code}"
    else:
        diagnostic = "unrecognized Auth error format or code"
    raise VerificationError(f"FAIL: {label} (HTTP {status}, {diagnostic})")


def rejected(response):
    status, body = response
    return status in {401, 403} and isinstance(body, dict) and body.get("code") == "42501"


def snapshot(pg, ids):
    return psql(pg, f"""
        select coalesce(json_agg(p order by p.id), '[]'::json) from public.profiles p
        where p.id in ({ids});
        select coalesce(json_agg(r order by r.user_id, r.role), '[]'::json)
        from identity_private.system_roles r where r.user_id in ({ids});
    """)


def integrity_probes(pg, users_by_name):
    staff = users_by_name["staff-a"][0]
    grantor = users_by_name["staff-b"][0]
    unprofiled = users_by_name["no-profile"][0]
    admin = users_by_name["admin"][0]
    probes = (
        ("orphan profile", "23503",
         f"insert into public.profiles (id, display_name) values ('{uuid4()}', 'orphan')"),
        ("orphan role recipient", "23503",
         f"insert into identity_private.system_roles (user_id, role) values ('{unprofiled}', 'admin')"),
        ("orphan role grantor", "23503",
         "insert into identity_private.system_roles (user_id, role, granted_by) "
         f"values ('{staff}', 'admin', '{unprofiled}')"),
        ("duplicate role grant", "23505",
         f"insert into identity_private.system_roles (user_id, role) values ('{admin}', 'admin')"),
        ("invalid role", "23514",
         f"insert into identity_private.system_roles (user_id, role) values ('{staff}', 'invalid')"),
        ("blank display name", "23514",
         f"update public.profiles set display_name = '   ' where id = '{staff}'"),
        ("auth user with a profile cannot be deleted", "23503",
         f"delete from auth.users where id = '{staff}'"),
        ("profile with a role cannot be deleted", "23503",
         f"delete from public.profiles where id = '{admin}'"),
        ("profile attributed as role grantor cannot be deleted", "23503",
         f"delete from public.profiles where id = '{grantor}'"),
    )
    for label, code, statement in probes:
        try:
            psql(pg, f"""
                begin;
                update identity_private.system_roles set granted_by = '{grantor}'
                    where user_id = '{admin}' and role = 'admin';
                do $probe$
                begin
                    {statement};
                    raise exception 'integrity probe unexpectedly succeeded';
                exception when sqlstate '{code}' then
                    null;
                end;
                $probe$;
                rollback;
            """)
        except VerificationError:
            raise VerificationError(f"FAIL: {label} (expected SQLSTATE {code})") from None
        print(f"PASS: {label} (SQLSTATE {code})", flush=True)


def run(pg, publishable, admin, users, tag, send):
    users_by_name = {}
    for label in ("staff-a", "staff-b", "inactive", "no-profile", "strategist", "admin"):
        email = f"{tag}-{label}@example.test"
        password = secrets.token_urlsafe(24)
        status, user = send(admin, "POST", "/auth/v1/admin/users", {
            "email": email, "password": password, "email_confirm": True,
        })
        if status not in {200, 201}:
            raise VerificationError("Could not provision a synthetic Auth fixture.")
        user_id = str(UUID(user["id"]))
        users.append(user_id)
        users_by_name[label] = (user_id, email, password)

    ids = ", ".join(f"'{user_id}'" for user_id in users)
    for label, (user_id, _, _) in users_by_name.items():
        if label == "no-profile":
            continue
        psql(pg, f"insert into public.profiles (id, display_name) values ('{user_id}', '{label}');")
        if label != "inactive":
            psql(pg, f"update public.profiles set active = true where id = '{user_id}';")
        if label in {"admin", "strategist"}:
            psql(pg, f"insert into identity_private.system_roles (user_id, role) values ('{user_id}', '{label}');")

    before = snapshot(pg, ids)
    staff_id, staff_email, staff_password = users_by_name["staff-a"]
    staff_path = PROFILES + f"?id=eq.{staff_id}"
    expect(rejected(send(publishable, "GET", PROFILES)), "anonymous profile read denied")
    expect(rejected(send(publishable, "POST", PROFILES, {
        "id": users_by_name["no-profile"][0], "display_name": "unauthorized",
    })), "anonymous profile insert denied")
    expect(rejected(send(publishable, "PATCH", staff_path, {"active": False})),
           "anonymous profile update denied")
    expect(rejected(send(publishable, "DELETE", staff_path)), "anonymous profile delete denied")
    status, result = send(publishable, "POST", "/auth/v1/signup", {
        "email": f"{tag}-signup@example.test", "password": secrets.token_urlsafe(24),
    })
    if status < 300 and isinstance(result, dict):
        created = result.get("user") or result
        if created.get("id"):
            users.append(str(UUID(created["id"])))
    expect_auth_error(status, result, 422, "signup_disabled", "public registration disabled")

    status, result = send(publishable, "POST", "/auth/v1/token?grant_type=password", {
        "email": staff_email, "password": staff_password + "-invalid",
    })
    expect_auth_error(status, result, 400, "invalid_credentials", "invalid password denied")

    tokens = {}
    for label, (user_id, email, password) in users_by_name.items():
        status, session = send(publishable, "POST", "/auth/v1/token?grant_type=password", {
            "email": email, "password": password,
        })
        if status != 200 or not session.get("access_token"):
            raise VerificationError(f"Real Auth sign-in failed for {label}.")
        token = tokens[label] = session["access_token"]
        status, rows = send(publishable, "GET", PROFILES + "?select=*", token=token)
        expected = [] if label in {"no-profile", "inactive"} else [user_id]
        expect(status == 200 and isinstance(rows, list) and [row["id"] for row in rows] == expected
               and all(set(row) == FIELDS for row in rows), f"{label} profile visibility")
        expect(rejected(send(publishable, "PATCH", PROFILES + f"?id=eq.{user_id}",
                                {"active": False}, token)), f"{label} status update denied")
        expect(rejected(send(publishable, "POST", PROFILES,
                                {"id": users_by_name["no-profile"][0], "display_name": "unauthorized"}, token)),
               f"{label} profile insert denied")
        expect(rejected(send(publishable, "DELETE", PROFILES + f"?id=eq.{user_id}", token=token)),
               f"{label} profile delete denied")
        for method, path, payload in (
            ("GET", "/rest/v1/system_roles", None),
            ("POST", "/rest/v1/system_roles", {"user_id": user_id, "role": "admin"}),
            ("PATCH", f"/rest/v1/system_roles?user_id=eq.{user_id}", {"role": "admin"}),
            ("DELETE", f"/rest/v1/system_roles?user_id=eq.{user_id}", None),
        ):
            denied, error = send(publishable, method, path, payload, token, "identity_private")
            expect(denied == 406 and isinstance(error, dict) and error.get("code") == "PGRST106",
                   f"{label} private role {method} denied")

    for reader, target in (("staff-a", "staff-b"), ("staff-b", "staff-a")):
        other_id = users_by_name[target][0]
        expect(send(publishable, "GET", PROFILES + f"?id=eq.{other_id}", token=tokens[reader])
               == (200, []), f"{reader} cross-user read denied")
    expect(snapshot(pg, ids) == before, "denied requests left fixture state unchanged")
    integrity_probes(pg, users_by_name)
    expect(snapshot(pg, ids) == before, "integrity probes rolled back fixture changes")

    psql(pg, f"update public.profiles set active = false where id = '{staff_id}';")
    expect(send(publishable, "GET", staff_path, token=tokens["staff-a"])
           == (200, []), "same token denied after deactivation")


def cleanup(pg, admin, users, send):
    if not users:
        return True
    ids = ", ".join(f"'{user_id}'" for user_id in users)
    database_clean = True
    try:
        psql(pg, f"""
            begin;
            delete from identity_private.system_roles where user_id in ({ids});
            delete from public.profiles where id in ({ids});
            commit;
        """)
    except Exception:
        database_clean = False
        print("Synthetic database fixture cleanup failed. Raw diagnostics withheld.", flush=True)

    failures = 0
    for user_id in users:
        try:
            status, _ = send(admin, "DELETE", f"/auth/v1/admin/users/{user_id}")
            if status not in {200, 204}:
                failures += 1
        except Exception:
            failures += 1
    if failures:
        print(f"Synthetic Auth cleanup failed for {failures} account(s). Raw diagnostics withheld.", flush=True)
    return database_clean and failures == 0


def verify_authorization(pg, publishable, admin, send, *, report_fixture_id=False):
    verify_installed(pg)
    tag = uuid4().hex
    if report_fixture_id:
        print(f"Synthetic fixture run ID: {tag}", flush=True)
    users = []
    try:
        run(pg, publishable, admin, users, tag, send)
    finally:
        cleaned = cleanup(pg, admin, users, send)
        if not cleaned and report_fixture_id:
            print(f"Review fixture cleanup for run ID {tag} on the disposable project.", flush=True)
    expect(cleaned, "synthetic fixtures removed")


def main():
    publishable = os.environ.pop("DISPOSABLE_SUPABASE_PUBLISHABLE_KEY", "")
    admin = os.environ.pop("DISPOSABLE_SUPABASE_SECRET_KEY", "")
    if not publishable or not admin:
        raise VerificationError("Disposable publishable and server-side API bindings are required.")
    with database() as (pg, _):
        verify_authorization(pg, publishable, admin, request, report_fixture_id=True)


if __name__ == "__main__":
    try:
        main()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Disposable authorization suite failed. Raw diagnostics withheld.") from None
