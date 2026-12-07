"""Back up and apply the reviewed synthetic staging suffix on an approved runner."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

from apply_disposable_migration_1 import cli
from disposable_db import REF, VerificationError, database, psql
from staging_preflight import main as preflight, manifest

BACKUP = Path(os.environ["RUNNER_TEMP"]) / "staging-backup"


def run(args, *, env=None, data=None):
    process = subprocess.run(args, env=env, input=data, capture_output=True, timeout=150)
    if process.returncode:
        raise VerificationError(f"{args[0]} failed. Raw diagnostics withheld.")
    return process.stdout


def backup(*, name="staging-m1.sql.gpg", storage_objects=0, include_work=False):
    fingerprint = os.environ["BACKUP_FINGERPRINT"].upper()
    if not re.fullmatch(r"[0-9A-F]{40}", fingerprint):
        raise VerificationError("An approved recovery recipient fingerprint is required.")
    BACKUP.mkdir(mode=0o700)
    home = BACKUP.parent / "staging-recovery-gpg"
    home.mkdir(mode=0o700)
    gpg = ["gpg", "--batch", "--homedir", str(home)]
    run(gpg + ["--import"], data=os.environ["STAGING_BACKUP_PUBLIC_KEY"].encode())
    encrypted = BACKUP / name
    with database() as (pg, _):
        # The caller verifies the staging inventory and arranges any separate object-byte export.
        dump_env = dict(pg, PGOPTIONS="-c default_transaction_read_only=on")
        container = ["docker", "run", "--rm", "--network", "host",
                     "--mount", f"type=bind,source={pg['PGSSLROOTCERT']},target=/staging-ca.pem,readonly"]
        dump_env["PGSSLROOTCERT"] = "/staging-ca.pem"
        for name in dump_env:
            if name.startswith("PG"):
                container += ["--env", name]
        sql = run(container + ["postgres:17.12-bookworm", "pg_dump", "--no-owner",
                              "--schema=public", "--schema=identity_private", "--schema=auth",
                              "--schema=storage", "--schema=supabase_migrations",
                              *(["--schema=work_private"] if include_work else [])], env=dump_env)
        if not all(marker in sql for marker in (b"CREATE TABLE public.profiles", b"CREATE TABLE auth.users",
                                                b"CREATE TABLE storage.objects", b"20261203150712")):
            raise VerificationError("Backup is missing expected baseline records.")
        run(gpg + ["--trust-model", "always", "--recipient", fingerprint,
                   "--output", str(encrypted), "--encrypt"], data=sql)
    evidence = {"target": REF, "commit": os.environ["GITHUB_SHA"], "storage_objects": storage_objects,
                "recipient_fingerprint": fingerprint, "encrypted_sha256": hashlib.sha256(encrypted.read_bytes()).hexdigest()}
    (BACKUP / "evidence.json").write_text(json.dumps(evidence, indent=2) + "\n")


def apply():
    with database() as (pg, uri):
        executable = Path(os.environ["RUNNER_TEMP"]) / "jh-supabase-cli/node_modules/.bin/supabase"
        env = {"PATH": os.environ["PATH"], "LC_ALL": "C",
               "SUPABASE_HOME": str(BACKUP.parent / "staging-apply-cli")}
        cli(str(executable), ["db", "push", f"--remote={uri}", "--skip-vault", "--yes"], env)
        versions = psql(pg, "BEGIN READ ONLY; SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; ROLLBACK;")
        if versions.splitlines() != [name.split("_", 1)[0] for name in manifest()]:
            raise VerificationError("Post-apply history does not match the canonical manifest.")
        controls = psql(pg, """BEGIN READ ONLY;
            SELECT to_regclass('public.email_workflow_events') IS NOT NULL
                AND to_regclass('public.email_attachments') IS NOT NULL
                AND (SELECT count(*) = 1 FROM storage.buckets WHERE id = 'jh-email-attachments' AND NOT public);
            ROLLBACK;""").strip()
        if controls != "t":
            raise VerificationError("Post-apply workflow or private Storage verification failed.")
    print("Verified the canonical nine-version history and private attachment bucket.")


if __name__ == "__main__":
    try:
        action = os.environ["STAGING_RELEASE_ACTION"]
        if action not in ("backup", "apply"):
            raise VerificationError("Unknown staging release action.")
        if os.environ["APPROVED_SHA"] != os.environ["GITHUB_SHA"]:
            raise VerificationError("Dispatch SHA differs from the approved main commit.")
        bindings = {key: os.environ[key] for key in (
            "DISPOSABLE_SUPABASE_DB_URL", "DISPOSABLE_SUPABASE_CA_CERT",
            "DISPOSABLE_SUPABASE_PUBLISHABLE_KEY", "DISPOSABLE_SUPABASE_SECRET_KEY",
        )}
        preflight()
        os.environ.update(bindings)
        if action == "backup":
            backup()
        else:
            evidence = json.loads((BACKUP / "evidence.json").read_text())
            encrypted = BACKUP / "staging-m1.sql.gpg"
            if (evidence["commit"] != os.environ["GITHUB_SHA"] or evidence["target"] != REF
                    or evidence["encrypted_sha256"] != hashlib.sha256(encrypted.read_bytes()).hexdigest()):
                raise VerificationError("Verified backup evidence is required before application.")
            apply()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Protected staging release failed. Raw diagnostics withheld.") from None
