"""Logical restore drill for the disposable, synthetic Sprint 5 fixture."""
import hashlib
import json
import os
import secrets
import subprocess
import time
from pathlib import Path
from uuid import UUID, uuid4

from disposable_db import VerificationError, psql
from replay_migration_1_local import write_evidence

TABLES = (
    "auth.users", "auth.identities", "public.profiles", "identity_private.system_roles",
    "public.brands", "public.email_flows", "public.emails", "public.email_assignments",
    "work_private.email_draft_events", "public.email_workflow_events", "public.email_attachments",
)


def drill(pg, anon, service, request, source_project, start_target, evidence):
    phase = "create recovery fixtures"

    def checked(response, statuses=(200,)):
        if response[0] not in statuses:
            raise VerificationError(f"{phase}: unexpected HTTP {response[0]}.")
        return response[1]

    def rpc(token, name, args):
        return json.loads(checked(request(anon, "POST", "/rest/v1/rpc/" + name, args, token)))

    def login(credentials):
        return json.loads(checked(request(anon, "POST", "/auth/v1/token?grant_type=password", credentials)))["access_token"]

    def create(name):
        credentials = {"email": name + "@example.test", "password": secrets.token_urlsafe(28)}
        user = json.loads(checked(request(service, "POST", "/auth/v1/admin/users",
            dict(credentials, email_confirm=True)), (200, 201)))
        uid = str(UUID(user["id"]))
        psql(pg, f"insert into public.profiles(id,display_name,active) values ('{uid}','Recovery fixture',true)")
        return credentials, uid

    manager, manager_id = create("recovery-manager")
    worker, worker_id = create("recovery-worker")
    outsider, _ = create("recovery-outsider")
    psql(pg, f"insert into identity_private.system_roles(user_id,role) values ('{manager_id}','strategist')")
    token = login(manager)
    brand = rpc(token, "create_brand", {"p_name": "Recovery fixture"})
    flow = rpc(token, "create_email_flow", {"p_brand": brand["id"], "p_name": "Recovery flow"})
    email = rpc(token, "create_email", {"p_flow": flow["id"], "p_title": "Recovery email"})
    eid = email["id"]
    email = rpc(token, "update_email_draft", {"p_email": eid, "p_expected_version": 0,
        "p_title": "Recovery email", "p_brief": "Synthetic backup"})
    for duty in ("copywriter", "designer", "design_approver", "builder"):
        user_id = manager_id if duty == "design_approver" else worker_id
        email = rpc(token, "set_email_assignment", {"p_email": eid, "p_expected_version": email["version"],
            "p_user": user_id, "p_duty": duty})
    rpc(token, "transition_email", {"p_email": eid, "p_action": "start_copy",
        "p_expected_version": email["version"], "p_request_id": str(uuid4())})
    history = rpc(token, "email_history", {"p_email": eid})
    assert history and history[0]["action"] == "start_copy"
    original = b"%PDF-1.4\nSprint Five recovery fixture\n%%EOF\n"
    edge = "/functions/v1/email-attachments"
    attached = json.loads(checked(request(anon, "POST", edge + "?email_id=" + eid, original,
        login(worker), "application/pdf", {"x-file-name": "recovery.pdf"}), (201,)))["id"]
    browser = subprocess.run(["node", "tests/sprint-5-cross-tab.mjs"], cwd=Path(__file__).resolve().parents[2],
        input=json.dumps({"worker": worker, "outsider": outsider, "emailId": eid, "publishableKey": anon}),
        capture_output=True, text=True, timeout=120, check=False,
        env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"]})
    browser_phase = browser.stdout.strip()
    if not browser_phase or not all(word.isalpha() for word in browser_phase.split()):
        browser_phase = "Browser process stopped without a diagnostic"
    print(f"::notice::Cross tab result {browser.returncode} at {browser_phase}", flush=True)
    write_evidence(evidence, "cross-tab.json", {"status": browser.returncode, "phase": browser_phase})

    snapshot = time.monotonic()
    source_counts = {table: int(psql(pg, f"select count(*) from {table}")) for table in TABLES}
    key = secrets.token_hex(32)
    cipher_env = dict(os.environ, JH_DRILL_KEY=key)

    def run(args, env, payload=None):
        result = subprocess.run(args, env=env, input=payload, capture_output=True, timeout=120, check=False)
        if result.returncode:
            raise VerificationError(f"{phase}: {args[0]} exited {result.returncode}.")
        return result.stdout

    def crypt(data, decrypt=False):
        return run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-pass", "env:JH_DRILL_KEY",
            *(["-d"] if decrypt else ["-salt"])], cipher_env, data)

    phase = "encrypted logical and object backup"
    # Dump in dependency order. PostgreSQL generates INSERTs with explicit column names.
    archive = crypt(b"".join(run(["docker", "exec", f"supabase_db_{source_project}", "pg_dump", "-U", "postgres", "postgres", "--data-only", "--column-inserts",
        "--no-owner", "--no-privileges", "--table", table], os.environ) for table in TABLES))
    object_archive = crypt(checked(request(anon, "GET", edge + "?id=" + attached, token=login(worker))))
    backup_seconds = round(time.monotonic() - snapshot, 3)

    start = time.monotonic()
    phase = "fresh target startup"
    pg, anon, service, target_project = start_target()
    phase = "restore logical records"
    run(["docker", "exec", "-i", f"supabase_db_{target_project}", "psql", "-U", "postgres", "-d", "postgres", "-X", "-v", "ON_ERROR_STOP=1", "--single-transaction"], os.environ, crypt(archive, True))
    phase = "restore object bytes"
    checked(request(service, "POST", "/storage/v1/object/jh-email-attachments/" + attached,
        crypt(object_archive, True), mime="application/pdf"), (200, 201))
    phase = "verify restored access and content"
    assert {table: int(psql(pg, f"select count(*) from {table}")) for table in TABLES} == source_counts
    worker_token = login(worker)
    manager_token = login(manager)
    outsider_token = login(outsider)
    assert rpc(manager_token, "email_history", {"p_email": eid}) == history
    assert rpc(outsider_token, "email_history", {"p_email": eid}) == []
    found = json.loads(checked(request(anon, "GET", "/rest/v1/emails?id=eq." + eid, token=worker_token)))
    assert len(found) == 1 and found[0]["title"] == "Recovery email"
    digest = hashlib.sha256(original).hexdigest()
    restored = checked(request(anon, "GET", edge + "?id=" + attached, token=worker_token))
    assert hashlib.sha256(restored).hexdigest() == digest
    checked(request(anon, "GET", edge + "?id=" + attached, token=outsider_token), (404,))
    elapsed = round(time.monotonic() - start, 3)
    print(f"::notice::Recovery passed backup {backup_seconds} seconds restore and verify {elapsed} seconds sha256 {digest}", flush=True)
    write_evidence(evidence, "recovery.json", {"result": "passed", "backup_seconds": backup_seconds,
        "restore_and_verify_seconds": elapsed, "source_counts": source_counts,
        "attachment_sha256": digest, "restored_history_events": len(history)})
    if browser.returncode:
        raise VerificationError("Cross tab verification remains open.")
