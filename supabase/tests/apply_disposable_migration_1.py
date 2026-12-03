"""Apply the single reviewed migration from the approved GitHub environment."""

import os
from pathlib import Path
import signal
import subprocess
import time

from disposable_db import FILENAME, VerificationError, baseline, database, verify_installed


def signal_group(pid, sig):
    try:
        os.killpg(pid, sig)
    except ProcessLookupError:
        pass


def cli(executable, args, env, *, timeout=90):
    try:
        process = subprocess.Popen(
            [executable, *args], env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            start_new_session=True,
        )
    except OSError:
        raise VerificationError("Supabase CLI could not start. Raw diagnostics withheld.") from None
    try:
        stdout, stderr = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        signal_group(process.pid, signal.SIGTERM)
        # A native child can disregard TERM even if the wrapper exits.
        time.sleep(1)
        signal_group(process.pid, signal.SIGKILL)
        try:
            process.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            process.stdout.close()
            process.stderr.close()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                raise VerificationError(
                    "Supabase CLI timed out and could not be reaped. Inspect read-only history and catalog."
                ) from None
        raise VerificationError(
            "Supabase CLI timed out. Raw diagnostics withheld. Inspect read-only history and catalog."
        ) from None
    if process.returncode:
        raise VerificationError(
            f"Supabase CLI failed (exit status {process.returncode}). "
            "Raw diagnostics withheld. Inspect read-only history and catalog."
        )
    return stdout + stderr


def main():
    if (
        os.getenv("GITHUB_ACTIONS") != "true"
        or os.getenv("GITHUB_REPOSITORY", "").lower() != "projectsforiit/ccc181"
        or os.getenv("GITHUB_REF") != "refs/heads/main"
        or os.getenv("GITHUB_EVENT_NAME") != "workflow_dispatch"
    ):
        raise VerificationError("Use the reviewed manual workflow on ProjectsforIIT/CCC181 main.")

    root = Path(__file__).resolve().parents[2]
    os.chdir(root)
    supabase = root / "supabase"
    files = sorted(p.name for p in (supabase / "migrations").iterdir())
    if files != [FILENAME] or (supabase / ".temp" / "project-ref").exists():
        raise VerificationError("Expected one canonical migration in an unlinked checkout.")

    executable = str(Path(os.environ["RUNNER_TEMP"]) / "jh-supabase-cli/node_modules/.bin/supabase")
    env = {
        "PATH": os.environ["PATH"],
        "SUPABASE_HOME": str(Path(os.environ["RUNNER_TEMP"]) / "jh-supabase-state"),
        "LC_ALL": "C",
    }
    if cli(executable, ["--version"], env).strip() != "3.5.0":
        raise VerificationError("Supabase CLI version does not match 3.5.0.")

    with database() as (pg, uri):
        expected = {
            "postgres_major": 17, "role_matches": True, "database_matches": True,
            "auth_present": True, "authenticated_public_usage": True,
            "profile_present": False, "private_schema_present": False,
            "public_tables": 0,
        }
        args = ["db", "push", f"--remote={uri}", "--skip-vault"]
        catalog, history = baseline(pg)
        if catalog != expected or history:
            raise VerificationError("The target is not at the reviewed fresh baseline.")
        plan = cli(executable, [*args, "--dry-run"], env)
        if FILENAME not in plan:
            raise VerificationError("CLI dry run did not list the reviewed migration.")
        if baseline(pg) != (expected, []):
            raise VerificationError("The target baseline changed after the dry run.")
        print(f"Disposable target verified. Applying {FILENAME}.", flush=True)
        # Scope noninteractive CLI consent to this one invocation, after environment approval.
        cli(executable, [*args, "--yes"], env)
        verify_installed(pg)
        print("Migration applied and canonical version verified.")


if __name__ == "__main__":
    try:
        main()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Migration runner failed. Raw diagnostics withheld. Inspect read-only history and catalog.") from None
