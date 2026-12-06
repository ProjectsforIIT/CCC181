"""Read-only checks on the designated synthetic staging target."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from urllib.parse import urlencode

from apply_disposable_migration_1 import cli
from disposable_db import FILENAME, VERSION, VerificationError, database, psql, verify_installed
from identity_migration_1 import request
from migration_1_catalog import EXPECTED, snapshot


def manifest():
    migrations = Path("supabase/migrations")
    actual = {p.name: sha256(p.read_bytes()).hexdigest() for p in sorted(migrations.glob("*.sql"))}
    expected = json.loads(Path(__file__).with_name("staging_migration_manifest.json").read_text())
    if actual != expected or not actual or next(iter(actual)) != FILENAME:
        raise VerificationError("Canonical migration files differ from the reviewed manifest.")
    return list(actual)


def verify_baseline(pg):
    verify_installed(pg)
    if snapshot(pg) != EXPECTED:
        raise VerificationError("The hosted M1 catalog differs from accepted replay evidence.")
    result = psql(pg, """
        BEGIN READ ONLY;
        SET LOCAL statement_timeout = '10s';
        SELECT
            (SELECT count(*) = 0 FROM auth.users)
            AND (SELECT count(*) = 0 FROM public.profiles)
            AND (SELECT count(*) = 0 FROM identity_private.system_roles)
            AND (SELECT count(*) = 0 FROM storage.buckets)
            AND (SELECT count(*) = 0 FROM storage.objects)
            AND to_regnamespace('work_private') IS NULL
            AND NOT EXISTS (
                SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'identity_private'
            )
            AND (SELECT count(*) = 1 FROM supabase_migrations.schema_migrations
                WHERE version = '20261203150712'
                  AND name = 'identity_profiles_and_system_roles'
                  AND cardinality(statements) > 0);
        ROLLBACK;
    """).strip()
    if result != "t":
        raise VerificationError("Unexpected staging data, objects, or M1 migration metadata.")


def main():
    files = manifest()
    if (
        os.getenv("GITHUB_ACTIONS") != "true"
        or os.getenv("GITHUB_REPOSITORY", "").lower() != "projectsforiit/ccc181"
        or os.getenv("GITHUB_REF") != "refs/heads/main"
        or os.getenv("GITHUB_EVENT_NAME") != "workflow_dispatch"
    ):
        raise VerificationError("Use the protected manual workflow on repository main.")
    if Path("supabase/.temp/project-ref").exists():
        raise VerificationError("The checkout must be unlinked.")

    publishable = os.environ.pop("DISPOSABLE_SUPABASE_PUBLISHABLE_KEY", "")
    admin = os.environ.pop("DISPOSABLE_SUPABASE_SECRET_KEY", "")
    if not re.fullmatch(r"sb_publishable_[\w-]+", publishable) or not re.fullmatch(r"sb_secret_[\w-]+", admin):
        raise VerificationError("Expected the disposable publishable and server-side API key bindings.")

    executable = Path(os.environ["RUNNER_TEMP"]) / "jh-supabase-cli/node_modules/.bin/supabase"
    cli_env = {"PATH": os.environ["PATH"], "LC_ALL": "C",
               "SUPABASE_HOME": str(Path(os.environ["RUNNER_TEMP"]) / "staging-preflight")}
    if cli(str(executable), ["--version"], cli_env).strip() != "3.5.0":
        raise VerificationError("Expected Supabase CLI 3.5.0.")

    with database() as (pg, uri):
        verify_baseline(pg)
        status, settings = request(publishable, "GET", "/auth/v1/settings")
        if status != 200 or settings.get("disable_signup") is not True:
            raise VerificationError("Publishable credential or invite-only Auth check failed.")
        status, users = request(admin, "GET", "/auth/v1/admin/users?page=1&per_page=1")
        if status != 200 or users.get("users") != []:
            raise VerificationError("Server-side API credential or empty Auth roster check failed.")
        # The reviewed M1 workflow uses this TLS verify-full connection form.
        read_only_uri = uri + "&" + urlencode({"options": "-c default_transaction_read_only=on"})
        plan = cli(str(executable),
                   ["db", "push", f"--remote={read_only_uri}", "--skip-vault", "--dry-run"], cli_env)
        listed = re.findall(r"\b\d{14}_[\w]+\.sql\b", plan)
        if listed != files[1:]:
            raise VerificationError("CLI dry-run did not list exactly the expected pending migrations.")
        verify_baseline(pg)
    print(f"Verified canonical baseline {VERSION}, scoped credentials and empty staging catalog.")
    print("Dry-run pending migrations in canonical order:")
    print("\n".join(files[1:]))
    print("Deployment remains gated on an approved recovery destination, backup evidence and explicit approval.")


if __name__ == "__main__":
    try:
        main()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Staging preflight failed. Raw diagnostics withheld.") from None
