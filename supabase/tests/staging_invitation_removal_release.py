"""Incremental synthetic staging release against the reviewed ten-version baseline."""
import hashlib
import json
import os
from pathlib import Path
import re
from urllib.parse import urlencode

from apply_disposable_migration_1 import cli
from disposable_db import REF, VerificationError, database, psql
from staging_release import BACKUP, backup

BASELINE_FILE = "20261207120000_employee_reactivation.sql"
FILENAME = "20261207130000_remove_cancelled_invitations.sql"
VERSION, NAME = FILENAME.removesuffix(".sql").split("_", 1)
BASELINE_DIGEST = "431ea23870be8defc879188f987fea3bfb9d34c2a0672e6f90b5340c7b251796"
DIGEST = "f85aca35bd50b2b4624c87e17341db16c6c1dd0dfb22ab1d7cc539ba33fe7cc3"
ARCHIVE = "staging-before-invitation-removal.sql.gpg"
TABLES = (
    "auth.users", "public.profiles", "identity_private.system_roles",
    "identity_private.invitations", "identity_private.identity_audit", "public.brands",
    "public.email_flows", "public.emails", "public.email_assignments",
    "public.email_workflow_events", "work_private.email_draft_events",
    "public.email_attachments", "storage.objects",
)


def checked_migrations():
    root = Path("supabase/migrations")
    expected = json.loads(Path(__file__).with_name("staging_migration_manifest.json").read_text())
    expected[BASELINE_FILE] = BASELINE_DIGEST
    expected[FILENAME] = DIGEST
    actual = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(root.glob("*.sql"))}
    if actual != expected or len(expected) != 11 or sorted(expected)[-1] != FILENAME:
        raise VerificationError("Checkout does not match the reviewed eleven-migration manifest.")
    return [name.split("_", 1)[0] for name in sorted(expected)], (root / FILENAME).read_text()


def inventory(pg):
    # Counts are used only inside this runner to detect unexpected changes.
    counts = ", ".join(f"'{table}', (select count(*) from {table})" for table in TABLES)
    raw = psql(pg, f"""
        BEGIN READ ONLY;
        SELECT json_build_object(
            'versions', (select json_agg(version order by version) from supabase_migrations.schema_migrations),
            'private_bucket', (select count(*) = 1 from storage.buckets where id='jh-email-attachments' and not public),
            'counts', json_build_object({counts})
        );
        ROLLBACK;
    """)
    return json.loads(raw)


def dry_run(uri):
    executable = Path(os.environ["RUNNER_TEMP"]) / "jh-supabase-cli/node_modules/.bin/supabase"
    env = {"PATH": os.environ["PATH"], "LC_ALL": "C",
           "SUPABASE_HOME": str(BACKUP.parent / "staging-invitation-removal-cli")}
    if cli(str(executable), ["--version"], env).strip() != "3.5.0":
        raise VerificationError("Expected Supabase CLI 3.5.0.")
    readonly = uri + "&" + urlencode({"options": "-c default_transaction_read_only=on"})
    plan = cli(str(executable), ["db", "push", f"--remote={readonly}", "--skip-vault", "--dry-run"], env)
    if re.findall(r"\b\d{14}_[\w]+\.sql\b", plan) != [FILENAME]:
        raise VerificationError("Dry-run did not identify only the approved cancelled-invitation removal migration.")


def assert_versions(versions):
    expected = ", ".join(f"'{version}'::text" for version in versions)
    return f"""
        DO $assert_history$
        BEGIN
            IF (SELECT array_agg(version::text ORDER BY version) FROM supabase_migrations.schema_migrations)
                    IS DISTINCT FROM ARRAY[{expected}] THEN
                RAISE EXCEPTION 'Unexpected staging migration history';
            END IF;
        END
        $assert_history$;
    """


def apply(pg, versions, sql, before):
    delimiter = "$reviewed_invitation_removal$"
    if delimiter in sql:
        raise VerificationError("Unexpected SQL delimiter in canonical migration.")
    counts = " OR ".join(f"(SELECT count(*) FROM {table}) <> {int(before['counts'][table])}" for table in TABLES)
    # Submit only the checked migration, with history and data checks in the same transaction.
    psql(pg, f"""
        BEGIN;
        SET LOCAL lock_timeout = '5s';
        SET LOCAL statement_timeout = '20s';
        LOCK TABLE supabase_migrations.schema_migrations IN EXCLUSIVE MODE;
        {assert_versions(versions[:-1])}
        {sql}
        INSERT INTO supabase_migrations.schema_migrations(version, name, statements)
            VALUES ('{VERSION}', '{NAME}', ARRAY[{delimiter}{sql}{delimiter}]);
        {assert_versions(versions)}
        DO $assert_records$
        BEGIN
            IF {counts} OR NOT EXISTS (
                SELECT 1 FROM storage.buckets WHERE id='jh-email-attachments' AND NOT public
            ) THEN
                RAISE EXCEPTION 'Unexpected changes to staging records';
            END IF;
            IF to_regprocedure('public.identity_change_account(uuid,uuid,uuid,text)') IS NULL
                OR NOT has_function_privilege('service_role', 'public.identity_remove_invitation(uuid,uuid,uuid)', 'EXECUTE')
                OR has_function_privilege('anon', 'public.identity_remove_invitation(uuid,uuid,uuid)', 'EXECUTE')
                OR has_function_privilege('authenticated', 'public.identity_remove_invitation(uuid,uuid,uuid)', 'EXECUTE')
            THEN
                RAISE EXCEPTION 'Unexpected staging identity function privileges';
            END IF;
        END
        $assert_records$;
        COMMIT;
    """)


def main(bindings):
    if ((os.getenv("GITHUB_ACTIONS"), os.getenv("GITHUB_REPOSITORY"), os.getenv("GITHUB_REF"),
         os.getenv("GITHUB_EVENT_NAME")) != ("true", "ProjectsforIIT/CCC181", "refs/heads/main", "workflow_dispatch")
            or os.environ["APPROVED_SHA"] != os.environ["GITHUB_SHA"]):
        raise VerificationError("Use the independently approved workflow on the exact main SHA.")
    versions, sql = checked_migrations()
    action = os.environ["STAGING_RELEASE_ACTION"]
    if action not in ("backup", "apply"):
        raise VerificationError("Unknown incremental release action.")
    with database() as (pg, uri):
        before = inventory(pg)
        if before["versions"] != versions[:-1] or not before["private_bucket"]:
            raise VerificationError("Expected exactly ten canonical versions and the private attachment bucket.")
        dry_run(uri)
    if action == "backup":
        objects = before["counts"]["storage.objects"]
        if objects and not os.getenv("STAGING_STORAGE_BACKUP_REFERENCE", "").strip():
            raise VerificationError("Existing Storage objects require an approved separate encrypted export reference.")
        # database() consumes the connection bindings. The caller retains them only within this runner.
        os.environ.update(bindings)
        backup(name=ARCHIVE, storage_objects=objects, include_work=True)
        with (BACKUP.parent / "invitation-removal-baseline.json").open("x") as evidence:
            json.dump(before, evidence)
        print("Verified ten canonical versions and prepared an encrypted incremental backup.")
        return

    evidence = json.loads((BACKUP / "evidence.json").read_text())
    baseline = json.loads((BACKUP.parent / "invitation-removal-baseline.json").read_text())
    if (evidence["commit"] != os.environ["GITHUB_SHA"] or evidence["target"] != REF
            or evidence["encrypted_sha256"] != hashlib.sha256((BACKUP / ARCHIVE).read_bytes()).hexdigest()
            or baseline != before):
        raise VerificationError("Backup evidence or staging baseline changed before application.")
    os.environ.update(bindings)
    with database() as (pg, _):
        apply(pg, versions, sql, before)
        if inventory(pg) != dict(before, versions=versions):
            raise VerificationError("Post-apply history or staging inventory differs from the approved result.")
    print("Verified eleven canonical versions, unchanged record counts and the private attachment bucket.")


if __name__ == "__main__":
    try:
        bindings = {name: os.environ[name] for name in ("DISPOSABLE_SUPABASE_DB_URL", "DISPOSABLE_SUPABASE_CA_CERT")}
        main(bindings)
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Incremental staging release failed. Raw diagnostics withheld.") from None
