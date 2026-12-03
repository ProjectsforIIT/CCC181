"""Real Auth and REST checks for Migration 1. Run only on the approved disposable target."""

import json
import os
import re
import secrets
import subprocess
from uuid import UUID, uuid4

from disposable_db import REF, VerificationError, database, psql, verify_installed

ORIGIN = f"https://{REF}.supabase.co"
PROFILES = "/rest/v1/profiles"
FIELDS = {"id", "display_name", "active", "created_at"}


def request(key, method, path, payload=None, token=None, schema="public"):
    headers = [f"apikey: {key}", f"Accept-Profile: {schema}", f"Content-Profile: {schema}"]
    if token:
        headers.append(f"Authorization: Bearer {token}")
    if any(any(c in h for c in '\r\n"\\') for h in headers):
        raise VerificationError("Unexpected disposable API credential format.")
    config = f'url = "{ORIGIN}{path}"\n'
    config += "".join(f'header = "{h}"\n' for h in headers)
    if payload is not None:
        # Keep passwords and session tokens out of argv and diagnostics.
        body = json.dumps(payload).replace("\\", "\\\\").replace('"', '\\"')
        config += f'header = "Content-Type: application/json"\ndata = "{body}"\n'
    result = subprocess.run(
        ["curl", "-q", "--config", "-", "--request", method, "-sS",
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


def run(pg, publishable, admin, users):
    tag = uuid4().hex
    users_by_name = {}
    for label in ("staff-a", "staff-b", "inactive", "no-profile", "strategist", "admin"):
        email = f"{tag}-{label}@example.test"
        password = secrets.token_urlsafe(24)
        status, user = request(admin, "POST", "/auth/v1/admin/users", {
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

    expect(rejected(request(publishable, "GET", PROFILES)), "anonymous profile read denied")
    status, result = request(publishable, "POST", "/auth/v1/signup", {
        "email": f"{tag}-signup@example.test", "password": secrets.token_urlsafe(24),
    })
    if status < 300 and isinstance(result, dict):
        created = result.get("user") or result
        if created.get("id"):
            users.append(str(UUID(created["id"])))
    expect(status >= 400 and isinstance(result, dict) and result.get("code") == "signup_disabled",
           "public registration disabled")

    before = snapshot(pg, ids)
    tokens = {}
    for label, (user_id, email, password) in users_by_name.items():
        status, session = request(publishable, "POST", "/auth/v1/token?grant_type=password", {
            "email": email, "password": password,
        })
        if status != 200 or not session.get("access_token"):
            raise VerificationError(f"Real Auth sign-in failed for {label}.")
        token = tokens[label] = session["access_token"]
        status, rows = request(publishable, "GET", PROFILES + "?select=*", token=token)
        expected = [] if label in {"no-profile", "inactive"} else [user_id]
        expect(status == 200 and isinstance(rows, list) and [row["id"] for row in rows] == expected
               and all(set(row) == FIELDS for row in rows), f"{label} profile visibility")
        expect(rejected(request(publishable, "PATCH", PROFILES + f"?id=eq.{user_id}",
                                {"active": False}, token)), f"{label} status update denied")
        expect(rejected(request(publishable, "POST", PROFILES,
                                {"id": user_id, "display_name": "unauthorized"}, token)),
               f"{label} profile insert denied")
        expect(rejected(request(publishable, "DELETE", PROFILES + f"?id=eq.{user_id}", token=token)),
               f"{label} profile delete denied")
        for method, path, payload in (
            ("GET", "/rest/v1/system_roles", None),
            ("POST", "/rest/v1/system_roles", {"user_id": user_id, "role": "admin"}),
            ("PATCH", f"/rest/v1/system_roles?user_id=eq.{user_id}", {"role": "admin"}),
            ("DELETE", f"/rest/v1/system_roles?user_id=eq.{user_id}", None),
        ):
            denied, error = request(publishable, method, path, payload, token, "identity_private")
            expect(denied == 406 and isinstance(error, dict) and error.get("code") == "PGRST106",
                   f"{label} private role {method} denied")

    for reader, target in (("staff-a", "staff-b"), ("staff-b", "staff-a")):
        other_id = users_by_name[target][0]
        expect(request(publishable, "GET", PROFILES + f"?id=eq.{other_id}", token=tokens[reader])
               == (200, []), f"{reader} cross-user read denied")
    expect(snapshot(pg, ids) == before, "denied requests left fixture state unchanged")

    staff_id = users_by_name["staff-a"][0]
    psql(pg, f"update public.profiles set active = false where id = '{staff_id}';")
    expect(request(publishable, "GET", PROFILES + f"?id=eq.{staff_id}", token=tokens["staff-a"])
           == (200, []), "same token denied after deactivation")


def main():
    publishable = os.environ.pop("DISPOSABLE_SUPABASE_PUBLISHABLE_KEY", "")
    admin = os.environ.pop("DISPOSABLE_SUPABASE_SECRET_KEY", "")
    if not publishable or not admin:
        raise VerificationError("Disposable publishable and server-side API bindings are required.")
    with database() as (pg, _):
        verify_installed(pg)
        users = []
        try:
            run(pg, publishable, admin, users)
        finally:
            if users:
                ids = ", ".join(f"'{user_id}'" for user_id in users)
                psql(pg, f"""
                    begin;
                    delete from identity_private.system_roles where user_id in ({ids});
                    delete from public.profiles where id in ({ids});
                    commit;
                """)
                for user_id in users:
                    status, _ = request(admin, "DELETE", f"/auth/v1/admin/users/{user_id}")
                    if status not in {200, 204}:
                        raise VerificationError("Synthetic Auth cleanup failed. Review the disposable Auth account list.")


if __name__ == "__main__":
    try:
        main()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Disposable authorization suite failed. Raw diagnostics withheld.") from None
