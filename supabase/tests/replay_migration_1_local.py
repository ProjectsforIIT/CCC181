"""Replay Migration 1 on an isolated GitHub-hosted Docker runner."""

from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
from urllib.parse import unquote, urlsplit

from disposable_db import FILENAME, VERSION, VerificationError, baseline
from identity_migration_1 import LOCAL_ORIGIN, PROFILES, local_request, rejected, verify_authorization
from migration_1_catalog import EXPECTED, snapshot

ROOT = Path(__file__).resolve().parents[2]
MIGRATION_SHA256 = "b639422329661c197199aafe6f9c81cf8da9b2e988dc4a54b881f1be78479c1e"
HOSTED_ASSERTIONS_SHA256 = "95a747d5f0562d137df241304490661f60bd1a6981e2743a57552aef72a00c89"
MIN_DOCKER_BYTES = 8 * 1024**3
BASELINE = {
    "postgres_major": 17, "role_matches": True, "database_matches": True,
    "auth_present": True, "authenticated_public_usage": True,
    "profile_present": False, "private_schema_present": False, "public_tables": 0,
}
COMMAND_FAILURE_HINTS = (
    ("Docker data filesystem ran out of space or quota.", ("no space left on device", "disk quota exceeded")),
    ("A local service port is already in use.", ("port is already allocated", "address already in use")),
    ("Docker daemon or socket is unavailable.", ("cannot connect to the docker daemon", "docker.sock: connect")),
    ("An image registry denied the request.", ("pull access denied", "unauthorized", "403 forbidden", "429 too many requests")),
    ("A registry or container network request failed.", ("no such host", "i/o timeout", "connection refused")),
    ("A local service failed its health check.", ("unhealthy", "health check failed", "healthcheck failed")),
)


def command(args, env, label, timeout=30):
    try:
        process = subprocess.Popen(
            args, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, start_new_session=True,
        )
    except OSError:
        raise VerificationError(f"{label} could not start.") from None
    try:
        stdout, stderr = process.communicate(timeout=timeout)
    except BaseException as error:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.stdout.close()
        process.stderr.close()
        process.wait(timeout=5)
        if isinstance(error, subprocess.TimeoutExpired):
            raise VerificationError(f"{label} timed out.") from None
        raise
    if process.returncode:
        combined = (stdout + stderr).lower()
        hint = next((description for description, markers in COMMAND_FAILURE_HINTS
                     if any(marker in combined for marker in markers)), "")
        raise VerificationError(" ".join(part for part in (
            f"{label} failed (exit status {process.returncode}).", hint, "Raw output withheld.",
        ) if part))
    return stdout


def local_bindings(status, path):
    if not isinstance(status, dict) or status.get("API_URL") != LOCAL_ORIGIN:
        raise VerificationError("Unexpected local API origin.")
    try:
        target = urlsplit(status["DB_URL"])
        password = unquote(target.password or "")
        valid = (
            target.scheme in {"postgres", "postgresql"}
            and target.hostname == "127.0.0.1" and target.port == 54322
            and target.username == "postgres" and target.path == "/postgres"
            and not target.query and not target.fragment and password
            and not any(ord(c) < 32 or ord(c) == 127 for c in password)
        )
    except (KeyError, TypeError, ValueError):
        raise VerificationError("Invalid local database status.") from None
    if not valid:
        raise VerificationError("Refusing a database target outside loopback.")
    publishable, admin = status.get("PUBLISHABLE_KEY"), status.get("SECRET_KEY")
    if not publishable or not admin:
        publishable, admin = status.get("ANON_KEY"), status.get("SERVICE_ROLE_KEY")
    if not all(isinstance(key, str) and re.fullmatch(r"[A-Za-z0-9_.-]+", key) for key in (publishable, admin)):
        raise VerificationError("Local API key pair is missing or invalid.")
    pg = {
        "PATH": path, "LC_ALL": "C", "PGHOST": "127.0.0.1", "PGPORT": "54322",
        "PGUSER": "postgres", "PGDATABASE": "postgres", "PGPASSWORD": password,
        "PGSSLMODE": "disable", "PGGSSENCMODE": "disable", "PGCONNECT_TIMEOUT": "5",
    }
    return pg, publishable, admin


def public_types(source):
    database = re.search(r"^export type Database = \{\n(.*?)^\}", source, re.M | re.S)
    if not database:
        raise VerificationError("Could not identify generated database types.")
    fields = re.findall(r"^  (\w+): \{", database[1], re.M)
    if fields not in (["public"], ["__InternalSupabase", "public"]):
        raise VerificationError("Generated types do not exclusively describe the public schema.")
    public = re.search(r"^  public: \{\n(.*?)^  \}", database[1], re.M | re.S)
    if not public:
        raise VerificationError("Missing generated public schema.")
    # The hosted generator adds version and helper metadata outside this block.
    return re.sub(r"\s+", "", public[1])


def write_evidence(directory, filename, evidence):
    (directory / filename).write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")


def verify_runner(env):
    docker = json.loads(command(["docker", "info", "--format", "{{json .}}"], env, "Docker readiness"))
    root = Path(docker["DockerRootDir"])
    if not root.is_absolute():
        raise VerificationError("Docker did not report a local data path.")
    disk = command(["sudo", "-n", "df", "--block-size=1", "--output=avail", "--", str(root)],
                   env, "Docker disk capacity")
    free = int(disk.splitlines()[-1].strip())
    print(f"Docker driver: {docker['Driver']}. Free space on its data filesystem: {free} bytes.", flush=True)
    if free < MIN_DOCKER_BYTES:
        raise VerificationError("Docker data filesystem has less than 8 GiB available for image extraction.")
    return {"docker_driver": docker["Driver"], "docker_free_bytes_before_start": free}


def container_evidence(env, project):
    images = {}
    label = f"label=com.supabase.cli.project={project}"
    names = command(["docker", "ps", "--filter", label, "--format", "{{.Names}}"],
                    env, "Stack container inventory").splitlines()
    required = {f"supabase_{service}_{project}": port
                for service, port in (("db", "54322"), ("kong", "54321"), ("auth", None), ("rest", None))}
    if not required.keys() <= set(names):
        raise VerificationError("The replay stack is missing a required running container.")
    for name in names:
        output = command(
            ["docker", "inspect", "--format", "{{json .Config.Image}}\n{{json .NetworkSettings.Ports}}", name],
            env, "Stack container verification",
        )
        image, ports = map(json.loads, output.splitlines())
        bindings = [binding for group in (ports or {}).values() for binding in (group or [])]
        if any(binding["HostIp"] != "127.0.0.1" for binding in bindings):
            raise VerificationError("A replay container published a port outside loopback.")
        port = required.get(name)
        if port and not any(binding["HostPort"] == port for binding in bindings):
            raise VerificationError("A required local port was not published by the replay stack.")
        images[name] = image
    return images


def wait_for_rest(publishable):
    for _ in range(10):
        if rejected(local_request(publishable, "GET", PROFILES)):
            return
        time.sleep(1)
    raise VerificationError("PostgREST did not return the expected denial for the installed profile table.")


def cleanup_stack(cli, env, project):
    try:
        cli("Local stack cleanup", "stop", "--project-id", project, "--no-backup", timeout=60)
    except VerificationError:
        print("Supabase stop failed. Checking only this job's labeled Docker resources.", flush=True)
    label = f"label=com.supabase.cli.project={project}"
    failures = []
    for resource, list_args, remove_args in (
        ("containers", ["ps", "-aq"], ["rm", "-fv"]),
        ("volumes", ["volume", "ls", "-q"], ["volume", "rm"]),
        ("networks", ["network", "ls", "-q"], ["network", "rm"]),
    ):
        try:
            find = ["docker", *list_args, "--filter", label]
            remaining = command(find, env, "Local Docker cleanup inventory").split()
            if remaining:
                command(["docker", *remove_args, *remaining], env, "Local Docker resource removal")
            if command(find, env, "Local Docker cleanup verification").strip():
                failures.append(resource)
        except VerificationError:
            failures.append(resource)
    if failures:
        raise VerificationError(f"Could not verify removal of temporary Docker {', '.join(failures)}.")
    print("Temporary Supabase resources removed.", flush=True)


def replay(cli, env, work, evidence, project):
    if cli("3.5.0 version check", "--version").strip() != "3.5.0":
        raise VerificationError("Expected Supabase CLI 3.5.0.")
    write_evidence(evidence, "runner.json", {
        **verify_runner(env), "cli_version": "3.5.0", "runner_image": os.environ.get("ImageVersion", "unknown"),
    })
    source = ROOT / "supabase"
    work_supabase = work / "supabase"
    migrations = work_supabase / "migrations"
    migrations.mkdir(parents=True)
    config = json.loads(re.sub(r"(?m)^\s*//[^\n]*$", "", (source / "config.jsonc").read_text()))
    if (
        "remotes" in config or config["api"]["schemas"] != ["public"]
        or config["db"]["seed"]["enabled"] or config["db"]["major_version"] != 17
        or config["auth"]["enable_signup"] or config["auth"]["enable_anonymous_sign_ins"]
    ):
        raise VerificationError("Local config does not match the reviewed replay baseline.")
    config["project_id"] = project
    (work_supabase / "config.jsonc").write_text(json.dumps(config))
    canonical = source / "migrations" / FILENAME
    migration = canonical.read_bytes()
    if sorted(p.name for p in canonical.parent.iterdir()) != [FILENAME] or sha256(migration).hexdigest() != MIGRATION_SHA256:
        raise VerificationError("Canonical migration set or checksum changed.")

    network = f"supabase_network_{project}"
    command(["docker", "network", "create", "--driver", "bridge",
             "--label", f"com.supabase.cli.project={project}", "--opt",
             "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", network], env, "Loopback bridge creation")
    cli("Local Supabase start", "start", "--network-id", network, timeout=480)
    write_evidence(evidence, "images.json", container_evidence(env, project))
    pg, publishable, admin = local_bindings(json.loads(cli("Local Supabase status", "status", "-o", "json")), env["PATH"])
    status, auth = local_request(publishable, "GET", "/auth/v1/settings")
    external = auth.get("external", {}) if isinstance(auth, dict) else {}
    if (
        status != 200 or not isinstance(auth, dict) or auth.get("disable_signup") is not True
        or external.get("anonymous_users") is not False or external.get("email") is not True
    ):
        raise VerificationError("Local Auth does not report the required signup restrictions.")
    if local_request(publishable, "GET", "/rest/v1/")[0] != 200:
        raise VerificationError("Local PostgREST root is unavailable.")
    fresh, history = baseline(pg)
    if fresh != BASELINE or history:
        raise VerificationError("Local database is not at the expected fresh baseline.")
    write_evidence(evidence, "baseline.json", {"catalog": fresh, "migration_history": history})

    (migrations / FILENAME).write_bytes(migration)
    if sha256((migrations / FILENAME).read_bytes()).hexdigest() != MIGRATION_SHA256:
        raise VerificationError("Copied migration checksum changed.")
    cli("Local Migration 1 apply", "migration", "up", "--local", timeout=120)
    catalog = snapshot(pg)
    installed, history = baseline(pg)
    write_evidence(evidence, "catalog.json", {
        "catalog": catalog, "installed": installed, "migration_history": history,
        "expected_catalog_source": "reviewed canonical SQL",
    })
    if history != [VERSION] or catalog != EXPECTED:
        raise VerificationError("Migration history or normalized catalog does not match the reviewed contract.")
    wait_for_rest(publishable)

    output = StringIO()
    try:
        with redirect_stdout(output):
            verify_authorization(pg, publishable, admin, local_request)
    finally:
        passed = [line.removeprefix("PASS: ") for line in output.getvalue().splitlines() if line.startswith("PASS: ")]
        write_evidence(evidence, "authorization.json", {"assertions_passed": passed, "count": len(passed)})
        for label in passed:
            print(f"PASS: {label}", flush=True)
    assertion_digest = sha256(("\n".join(passed) + "\n").encode()).hexdigest()
    if len(passed) != 69 or assertion_digest != HOSTED_ASSERTIONS_SHA256:
        raise VerificationError("Expected all 69 hosted authorization and integrity assertions.")
    generated = cli("Local TypeScript type generation", "gen", "types", "--local", "--lang", "typescript",
                    "--schema", "public", timeout=120)
    hosted = (ROOT / "src/types/database.ts").read_text()
    public_shape = public_types(generated)
    (evidence / "database.local.ts").write_text(generated)
    if public_shape != public_types(hosted):
        raise VerificationError("Generated public type shape differs from retained hosted output.")
    write_evidence(evidence, "comparison.json", {
        "migration_version": VERSION, "migration_sha256": MIGRATION_SHA256,
        "authorization_assertions_passed": len(passed), "public_types_match": True,
        "authorization_assertions_sha256": assertion_digest,
        "normalized_catalog_matches_canonical_sql": True,
        "hosted_apply_run": 47147650141, "hosted_authorization_run": 47153319649,
        "full_observed_hosted_catalog_available": False,
    })


def main():
    required = {
        "GITHUB_ACTIONS": "true", "GITHUB_REPOSITORY": "ProjectsforIIT/CCC181",
        "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
        "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "Linux",
    }
    if any(os.environ.get(key) != value for key, value in required.items()):
        raise VerificationError("Use the authorized main-only replay workflow on a GitHub-hosted Linux runner.")
    def interrupted(_signal, _frame):
        raise VerificationError("Local replay was interrupted.")

    signal.signal(signal.SIGTERM, interrupted)
    temp = Path(os.environ["RUNNER_TEMP"]).resolve()
    evidence = temp / "migration-1-replay-evidence"
    evidence.mkdir(mode=0o700)
    executable = temp / "jh-local-replay-cli/node_modules/.bin/supabase"
    with tempfile.TemporaryDirectory(prefix="jh-m1-", dir=temp) as directory:
        work = Path(directory)
        project = work.name
        env = {
            "PATH": os.environ["PATH"], "HOME": directory, "SUPABASE_HOME": directory,
            "DOCKER_HOST": "unix:///var/run/docker.sock", "LC_ALL": "C", "DO_NOT_TRACK": "1",
        }

        def cli(label, *args, timeout=30):
            return command([str(executable), "--workdir", directory, *args], env, label, timeout)

        replay_failed = False
        try:
            replay(cli, env, work, evidence, project)
        except BaseException as error:
            replay_failed = True
            reason = str(error) if isinstance(error, VerificationError) else "Unexpected replay failure. Raw output withheld."
            write_evidence(evidence, "failure.json", {"error": reason})
            raise
        finally:
            if (work / "supabase/config.jsonc").exists():
                try:
                    cleanup_stack(cli, env, project)
                except VerificationError as error:
                    write_evidence(evidence, "cleanup.json", {"removed": False, "error": str(error)})
                    print(str(error), flush=True)
                    if not replay_failed:
                        raise
                else:
                    write_evidence(evidence, "cleanup.json", {"removed": True})


if __name__ == "__main__":
    try:
        main()
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Local replay failed. Raw diagnostics withheld.") from None
