"""Verify the merged attachment backend against a temporary local Supabase stack."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
import time
import traceback
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
from uuid import UUID

from disposable_db import VerificationError, psql
from replay_migration_1_local import (
    ROOT, cleanup_stack, command, container_evidence, local_bindings, verify_runner, write_evidence,
)

from replay_migration_2_local import APP as APP_ORIGIN, prepare_adapter, prepare_config

ORIGIN = "http://127.0.0.1:54321"
BUCKET = "jh-email-attachments"
PDF = b"%PDF-1.4\nsynthetic fixture\n%%EOF\n"


class BlockRedirects(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def request(key, method, path, data=None, token=None, mime=None, extra=None):
    if not path.startswith("/") or path.startswith("//"):
        raise VerificationError("API path is outside the disposable origin.")
    headers = {
        "apikey": key, "Content-Type": mime or "application/json",
        **(extra or {}),
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if isinstance(data, dict):
        data = json.dumps(data).encode()
    opener = build_opener(ProxyHandler({}), BlockRedirects())
    try:
        with opener.open(Request(ORIGIN + path, data=data, headers=headers, method=method), timeout=45) as response:
            return response.status, response.read(), response.headers
    except HTTPError as error:
        try:
            return error.code, error.read(), error.headers
        finally:
            error.close()


def matrix(pg, anon, service, cleanup_key, evidence, delivery=None):
    completed = []
    browser_accounts = {}

    def check(label, response, allowed, condition=True):
        if response[0] not in allowed or not condition:
            raise VerificationError(f"{label}: unexpected result (HTTP {response[0]}).")
        completed.append(label)
        write_evidence(evidence, "assertions.json", completed)
        print(f"PASS: {label}", flush=True)
        return response[1]

    def rpc(token, name, data, key=anon):
        return request(key, "POST", "/rest/v1/rpc/" + name, data, token)

    def operator(name, data):
        return rpc(service if not service.startswith("sb_secret_") else None, name, data, service)

    def fixture(name):
        email = name + "@example.test"
        password = secrets.token_urlsafe(32)
        payload = {"email": email, "password": password, "email_confirm": True}
        created = request(service, "POST", "/auth/v1/admin/users", payload, None if service.startswith("sb_secret_") else service)
        uid = str(UUID(json.loads(check(f"create {name}", created, (200, 201)))["id"]))
        psql(pg, f"insert into public.profiles(id,display_name,active) values ('{uid}','Synthetic',true)")
        token = request(anon, "POST", "/auth/v1/token?grant_type=password", {"email": email, "password": password})
        if delivery:
            browser_accounts[name] = {"email": email, "password": password, "id": uid}
        return uid, json.loads(check(f"sign in {name}", token, (200,)))["access_token"]

    manager_id, manager = fixture("manager")
    worker_id, worker = fixture("worker")
    outsider_id, outsider = fixture("outsider")
    psql(pg, f"insert into identity_private.system_roles(user_id,role) values ('{manager_id}','strategist')")
    brand = json.loads(check("create managed brand", rpc(manager, "create_brand", {"p_name": "Synthetic"}), (200,)))
    flow = json.loads(check("create managed flow", rpc(manager, "create_email_flow", {"p_brand": brand["id"], "p_name": "Synthetic"}), (200,)))
    email = json.loads(check("create managed email", rpc(manager, "create_email", {"p_flow": flow["id"], "p_title": "Synthetic"}), (200,)))
    email_id = str(UUID(email["id"]))

    def assign(user, version):
        return rpc(manager, "set_email_assignment", {
            "p_email": email_id, "p_expected_version": version, "p_user": user, "p_duty": "builder",
        })

    check("assign active worker", assign(worker_id, 0), (200,))

    edge = "/functions/v1/email-attachments"
    def upload(token, data=PDF, media="application/pdf", name="brief.pdf"):
        return request(anon, "POST", f"{edge}?email_id={email_id}", data, token, media, {"x-file-name": name})

    def download(token, object_id):
        return request(anon, "GET", f"{edge}?id={object_id}", token=token)

    check("anonymous upload denied", upload(None), (401, 403))
    check("out-of-scope upload denied", upload(outsider), (403,))
    check("spoofed PDF rejected", upload(worker, b"not a PDF"), (415,))
    check("extension mismatch rejected", upload(worker, name="brief.png"), (415,))
    check("oversized upload rejected", upload(worker, b"0" * 10_000_001), (413,))
    check("invalid uploads left no record", (200, b""), (200,), psql(pg, "select count(*) from public.email_attachments").strip() == "0")
    attached = str(UUID(json.loads(check("assigned authenticated upload", upload(worker), (201,)))["id"]))
    manage_file = str(UUID(json.loads(check("Strategist authenticated upload", upload(manager), (201,)))["id"]))
    fetched = download(worker, attached)
    check("authenticated byte-for-byte download", fetched, (200,),
          fetched[1] == PDF and fetched[2].get("Cache-Control") == "no-store")
    check("out-of-scope download denied", download(outsider, attached), (404,))

    object_path = f"/storage/v1/object/{BUCKET}/{attached}"
    for label, method, path, data, headers in (
        ("direct authenticated read", "GET", "/storage/v1/object/authenticated/" + BUCKET + "/" + attached, None, None),
        ("direct signed URL", "POST", "/storage/v1/object/sign/" + BUCKET + "/" + attached, {"expiresIn": 3600}, None),
        ("direct arbitrary upload", "POST", f"/storage/v1/object/{BUCKET}/unauthorized", PDF, None),
        ("direct overwrite", "PUT", object_path, PDF, {"x-upsert": "true"}),
    ):
        check(label + " denied", request(anon, method, path, data, worker,
              "application/pdf" if isinstance(data, bytes) else None, headers), (400, 401, 403, 404))
    deletion = request(anon, "DELETE", f"/storage/v1/object/{BUCKET}", {"prefixes": [attached]}, worker)
    check("direct delete denied or no-op", deletion, (200, 400, 401, 403, 404),
          deletion[0] != 200 or json.loads(deletion[1]) == [])
    check("direct Storage operations leave original bytes intact", download(worker, attached), (200,))

    check("reassign away from worker", assign(outsider_id, 1), (200,))
    check("existing worker token loses download", download(worker, attached), (404,))
    check("new assignee can download", download(outsider, attached), (200,))
    check("existing worker token loses upload", upload(worker), (403,))
    # Seed the terminal state as a trusted fixture. Sprint 3 deployment is covered in main CI.
    psql(pg, f"update public.emails set stage='deployment',status='deployed' where id='{email_id}'")
    check("deployed upload denied", upload(manager), (403,))
    archive_args = {"p_email": email_id, "p_expected_version": 2, "p_archive": True}
    check("archive deployed email", rpc(manager, "set_email_archive", archive_args), (200,))
    check("archived attachment hidden from assignee", download(outsider, attached), (404,))
    archived = download(manager, attached)
    check("archived attachment retained for manager", archived, (200,), archived[1] == PDF)
    check("restore archived email", rpc(manager, "set_email_archive", {
        **archive_args, "p_expected_version": 3, "p_archive": False,
    }), (200,))
    restored = download(outsider, attached)
    check("restored attachment visible to assignee", restored, (200,), restored[1] == PDF)

    # A partial Storage object is created by the local service after reservation, before finalization.
    orphan_email = json.loads(check("create cleanup fixture email", rpc(manager, "create_email", {"p_flow": flow["id"]}), (200,)))
    manager_token_claims = json.loads(base64.urlsafe_b64decode(manager.split(".")[1] + "==="))
    session = str(UUID(manager_token_claims["session_id"]))
    orphan = str(UUID(json.loads(check("reserve cleanup fixture", operator("attachment_reserve", {
        "p_actor": manager_id, "p_session": session, "p_email": orphan_email["id"],
        "p_name": "orphan.pdf", "p_type": "application/pdf", "p_size": len(PDF),
    }), (200,)))))
    check("store unfinished object", request(service, "POST", f"/storage/v1/object/{BUCKET}/{orphan}",
          PDF, None if service.startswith("sb_secret_") else service, "application/pdf"), (200, 201))
    check("unfinished object hidden", download(manager, orphan), (404,))
    clean = lambda token: request(anon, "POST", f"{edge}?action=cleanup", token=token)
    check("ordinary cleanup denied", clean(manager), (403,))
    psql(pg, f"update public.email_attachments set created_at=clock_timestamp()-interval '25 hours' where id in ('{orphan}','{manage_file}')")
    result = clean(cleanup_key)
    check("operator deletes exactly one abandoned object", result, (200,), json.loads(result[1]) == {"removed": 1} if result[0] == 200 else False)
    check("aged finalized object survives cleanup", download(manager, manage_file), (200,))
    check("abandoned object removed from Storage catalog", (200, b""), (200,), psql(pg,
          f"select count(*) from storage.objects where bucket_id='{BUCKET}' and name='{orphan}'").strip() == "0")


    if delivery:
        if len(completed) != 44:
            raise VerificationError("Expected the 44 accepted Storage assertions before browser verification.")
        fixture("contributor")
        title = "Sprint 5 assigned email"
        row = json.loads(rpc(manager, "create_email", {"p_flow": flow["id"], "p_title": title})[1])
        browser_email = str(UUID(row["id"]))
        if rpc(manager, "set_email_assignment", {
            "p_email": browser_email, "p_expected_version": 0, "p_user": worker_id, "p_duty": "builder",
        })[0] != 200:
            raise VerificationError("Could not assign the live browser fixture.")
        admin_id, admin_session = fixture("browser-admin")
        auth_prefix = "/auth/v1/factors"
        factor = json.loads(request(anon, "POST", auth_prefix, {"factor_type": "totp"}, admin_session)[1])
        factor_id = str(UUID(factor["id"]))
        secret = factor["totp"]["secret"]
        key = base64.b32decode(secret.upper() + "=" * (-len(secret) % 8))
        challenge = json.loads(request(anon, "POST", f"{auth_prefix}/{factor_id}/challenge", {}, admin_session)[1])
        if 30 - time.time() % 30 < 4:
            time.sleep(30 - time.time() % 30 + 0.3)
        first_step = int(time.time() // 30)
        digest = hmac.digest(key, first_step.to_bytes(8, "big"), "sha1")
        offset = digest[-1] & 15
        code = (int.from_bytes(digest[offset:offset + 4], "big") & 0x7fffffff) % 1_000_000
        verified = request(anon, "POST", f"{auth_prefix}/{factor_id}/verify", {
            "challenge_id": challenge["id"], "code": f"{code:06d}",
        }, admin_session)
        if verified[0] != 200:
            raise VerificationError("Could not verify the synthetic Admin factor.")
        psql(pg, f"""select identity_private.operator_admin('bootstrap', '{admin_id}', 'Synthetic Admin',
            '{factor_id}', 'fixture.operator', 'fixture.approver', 'sprint5-local')""")
        admin = dict(browser_accounts.pop("browser-admin"), key=key.hex(), firstStep=first_step)
        payload = dict(browser_accounts, title=title, emailId=browser_email, publishableKey=anon,
                       admin=admin, delivery=delivery)
        result = subprocess.run(
            ["node", "tests/sprint-5-live.mjs"], cwd=ROOT, input=json.dumps(payload), text=True,
            env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"]},
            capture_output=True, timeout=210, check=False,
        )
        if result.returncode:
            phase = re.search(r"(?m)^Browser verification failed during: [a-zA-Z ]+$", result.stderr)
            message = phase[0] if phase else "The live browser verification failed."
            print(f"::error::{message}", flush=True)
            raise VerificationError(message)
        write_evidence(evidence, "browser.json", {
            "real_auth_and_scoped_dashboard": "passed",
            "edge_storage_round_trip_after_frontend_replacement": "passed",
            "history_reload_scope_and_keyboard_bypass": "passed",
            "multi_duty_admin_denial_and_literal_fields": "passed",
            "same_browser_account_switch_history_and_deep_link": "passed",
            "workflow_revisions_handoffs_search_archive_restore": "passed",
            "admin_mfa_invite_activate_grant_revoke_deactivate": "passed",
        })
        print("PASS: real browser Auth, scoped dashboard, Edge/Storage round trip, account switch, and workflow through archive and restore", flush=True)


def main():
    from sprint_5_recovery import drill
    temp = Path(os.environ["RUNNER_TEMP"])
    cli_path = temp / "jh-storage-cli/node_modules/.bin/supabase"
    evidence = temp / "sprint-4-storage-evidence"
    evidence.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="jh-s4-", dir=temp) as dirname:
        work = Path(dirname)
        env = {"PATH": os.environ["PATH"], "HOME": dirname, "SUPABASE_HOME": dirname,
               "DOCKER_HOST": "unix:///var/run/docker.sock", "LC_ALL": "C", "DO_NOT_TRACK": "1"}
        project = work.name.lower()

        def cli(label, *args, timeout=60):
            return command([str(cli_path), "--workdir", dirname, *args], env, label, timeout)

        if cli("Supabase CLI version check", "--version").strip() != "3.5.0":
            raise VerificationError("Expected Supabase CLI 3.5.0.")
        write_evidence(evidence, "runner.json", verify_runner(env))
        network = f"supabase_network_{project}"
        original_project = project
        try:
            command(["docker", "network", "create", "--driver", "bridge", "--label",
                     f"com.supabase.cli.project={project}", "--opt",
                     "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", network], env, "Local bridge creation")
            source = ROOT / "supabase"
            target = work / "supabase"
            configs = json.loads(re.sub(r"(?m)^\s*//[^\n]*$", "", (source / "config.jsonc").read_text()))
            if "remotes" in configs or configs["api"]["port"] != 54321 or configs["db"]["port"] != 54322:
                raise VerificationError("Unexpected disposable base configuration.")
            delivery = None
            if os.getenv("JH_VERIFY_LIVE_BROWSER") == "1":
                if os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
                    raise VerificationError("Integrated browser verification requires a GitHub-hosted runner.")
                delivery_key, ca = prepare_adapter(work, env, network, project)
                prepare_config(work, project, delivery_key, ca)
                delivery = {"key": delivery_key, "ca": ca}
                configs = json.loads((target / "config.jsonc").read_text())
                configs["functions"]["email-attachments"] = {"verify_jwt": False}
            cleanup_key = secrets.token_hex(32)
            configs.update(project_id=project, edge_runtime={"enabled": True, "policy": "per_worker", "secrets": {
                **configs["edge_runtime"].get("secrets", {}),
                "ATTACHMENTS_APP_ORIGIN": APP_ORIGIN, "ATTACHMENTS_CLEANUP_KEY": cleanup_key,
            }})
            configs["auth"]["email"] = {"enabled": True, "enable_confirmations": True}
            migrations = target / "migrations"
            migrations.mkdir(parents=True, exist_ok=True)
            shutil.copytree(source / "functions/email-attachments", target / "functions/email-attachments")
            (target / "config.jsonc").write_text(json.dumps(configs))
            cli("Disposable Supabase startup", "start", "--network-id", network, timeout=600)
            images = container_evidence(env, project)
            if not all(any(name in image for image in images.values()) for name in ("storage-api", "edge-runtime", "gotrue")):
                raise VerificationError("Required disposable services are missing.")
            write_evidence(evidence, "images.json", images)
            pg, anon, service = local_bindings(json.loads(cli("Disposable status", "status", "-o", "json")), env["PATH"])
            for file in sorted((source / "migrations").glob("*.sql")):
                shutil.copyfile(file, migrations / file.name)
            cli("Canonical migration replay", "migration", "up", "--local", timeout=180)
            versions = [path.name.split("_", 1)[0] for path in sorted(migrations.glob("*.sql"))]
            actual = psql(pg, "select version from supabase_migrations.schema_migrations order by version").splitlines()
            if versions != actual:
                raise VerificationError("Unexpected disposable migration history.")
            write_evidence(evidence, "migrations.json", {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                           for path in sorted(migrations.glob("*.sql"))})
            if os.getenv("JH_VERIFY_RECOVERY") == "1":
                def start_target():
                    nonlocal project
                    cleanup_stack(cli, env, project)
                    project = original_project + "-restore"
                    configs["project_id"] = project
                    (target / "config.jsonc").write_text(json.dumps(configs))
                    target_network = f"supabase_network_{project}"
                    command(["docker", "network", "create", "--driver", "bridge", "--label",
                             f"com.supabase.cli.project={project}", "--opt",
                             "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", target_network],
                            env, "Restore bridge creation")
                    cli("Restore stack startup", "start", "--network-id", target_network, timeout=600)
                    status = json.loads(cli("Restore stack status", "status", "-o", "json"))
                    bindings = local_bindings(status, env["PATH"])
                    if psql(bindings[0], "select version from supabase_migrations.schema_migrations order by version").splitlines() != versions:
                        raise VerificationError("Unexpected recovery target migration history.")
                    return (*bindings, project)
                drill(pg, anon, service, request, project, start_target, evidence)
            else:
                matrix(pg, anon, service, cleanup_key, evidence, delivery)
        except VerificationError as failure:
            print(f"::error::{failure}", flush=True)
            write_evidence(evidence, "failure.json", {"error": str(failure)})
            raise
        except Exception as failure:
            frames = traceback.extract_tb(failure.__traceback__)
            site = ", ".join(f"{Path(frame.filename).name}:{frame.lineno}" for frame in frames[-5:])
            message = f"Verification stopped with {type(failure).__name__} at {site}."
            write_evidence(evidence, "failure.json", {"error": message})
            raise VerificationError(message) from None
        finally:
            cleanup_stack(cli, env, project)
            write_evidence(evidence, "cleanup.json", {"removed": True})


if __name__ == "__main__":
    try:
        main()
    except VerificationError as failure:
        raise SystemExit(str(failure)) from None
    except Exception:
        raise SystemExit("Unexpected verification failure. Raw diagnostics withheld.") from None
