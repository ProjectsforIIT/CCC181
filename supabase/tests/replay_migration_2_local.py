"""Stage independently reviewed migrations and verify real Auth on a temporary runner."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time

from disposable_db import VERSION, VerificationError, baseline
from identity_migration_1 import LOCAL_ORIGIN, local_request
from migration_1_catalog import EXPECTED, snapshot
from replay_migration_1_local import (
    BASELINE, ROOT, cleanup_stack, command, container_evidence, local_bindings, verify_runner, wait_for_rest, write_evidence,
)

MANIFEST = Path(__file__).with_name("migration_2_acceptance_manifest.json")
DELIVERY = "https://invite-capture:8443/deliver"
APP = "http://127.0.0.1:4173"
RECOVERY_COOLDOWN_SECONDS = 1


def checked_migrations(path=MANIFEST, migrations=ROOT / "supabase/migrations"):
    manifest = json.loads(path.read_text())
    expected, correction = manifest["migrations"], manifest["operator_factor_correction"]
    if correction is None:
        raise VerificationError("An independent review must approve and pin the operator factor correction.")
    if list(expected)[-1] != correction or list(expected) != sorted(expected) or len(expected) < 3:
        raise VerificationError("The reviewed corrective migration must follow Migration 2.")
    files = sorted(file.name for file in migrations.glob("*.sql"))
    versions = [name[:14] for name in files]
    if (any(not re.fullmatch(r"\d{14}_[a-z0-9_]+\.sql", name) for name in files)
            or len(versions) != len(set(versions))
            or list(expected) != [name for name in files if name[:14] <= correction[:14]]):
        raise VerificationError("The checkout migrations differ from the reviewed manifest.")
    for name, digest in expected.items():
        if (not re.fullmatch(r"\d{14}_[a-z0-9_]+\.sql", name)
                or sha256((migrations / name).read_bytes()).hexdigest() != digest):
            raise VerificationError("A canonical migration differs from its reviewed digest.")
    return expected


def prepare_adapter(work, env, network, project):
    capture = work / "capture"
    capture.mkdir(mode=0o700)
    for args in (
        ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
         "-subj", "/CN=CCC181 ephemeral invitation CA", "-addext", "basicConstraints=critical,CA:TRUE",
         "-keyout", str(work / "ca.key"), "-out", str(capture / "ca.pem")],
        ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=invite-capture",
         "-keyout", str(capture / "private.pem"), "-out", str(work / "adapter.csr")],
    ):
        command(["openssl", *args], env, "Local invitation TLS provision")
    extensions = work / "adapter.ext"
    extensions.write_text("subjectAltName=DNS:invite-capture,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n")
    command(["openssl", "x509", "-req", "-days", "1", "-in", str(work / "adapter.csr"),
             "-CA", str(capture / "ca.pem"), "-CAkey", str(work / "ca.key"), "-CAcreateserial",
             "-extfile", str(extensions), "-out", str(capture / "cert.pem")], env, "Local invitation TLS signing")
    key = secrets.token_hex(32)
    (capture / "key").write_text(key)
    shutil.copyfile(Path(__file__).with_name("local_invitation_capture.py"), capture / "app.py")
    command(["docker", "run", "-d", "--name", f"invite_capture_{project}",
             "--label", f"com.supabase.cli.project={project}", "--network", network,
             "--network-alias", "invite-capture", "--publish", "127.0.0.1:54443:8443",
             "--mount", f"type=bind,src={capture},dst=/capture,readonly",
             "python:3.12-alpine", "python", "/capture/app.py"], env, "Local invitation adapter startup", timeout=120)
    return key, (capture / "ca.pem").read_text()


def prepare_config(work, project, delivery_key, ca, app_origin=APP):
    source = ROOT / "supabase"
    target = work / "supabase"
    (target / "migrations").mkdir(parents=True)
    config = json.loads(re.sub(r"(?m)^\s*//[^\n]*$", "", (source / "config.jsonc").read_text()))
    if ("remotes" in config or config["api"]["schemas"] != ["public"] or config["db"]["major_version"] != 17
            or config["db"]["seed"]["enabled"] or config["auth"]["enable_signup"]
            or config["auth"]["enable_anonymous_sign_ins"]):
        raise VerificationError("Local Supabase configuration is outside the reviewed scope.")
    config["project_id"] = project
    config["auth"].update({
        "site_url": app_origin, "additional_redirect_urls": [f"{app_origin}/auth/recovery"],
        "rate_limit": {"email_sent": 100, "token_verifications": 100},
        "email": {"enabled": True, "enable_confirmations": True, "max_frequency": f"{RECOVERY_COOLDOWN_SECONDS}s", "otp_expiry": 90},
        "mfa": {"totp": {"enroll_enabled": True, "verify_enabled": True}},
    })
    config["edge_runtime"] = {"enabled": True, "policy": "per_worker", "secrets": {
        "IDENTITY_INVITE_REDIRECT_URL": f"{app_origin}/auth/invite",
        "IDENTITY_INVITE_DELIVERY_URL": DELIVERY,
        "IDENTITY_INVITE_DELIVERY_KEY": delivery_key,
    }}
    config["functions"] = {"identity-lifecycle": {"verify_jwt": False, "entrypoint": "./functions/identity-lifecycle/runner.ts"}}
    (target / "config.jsonc").write_text(json.dumps(config))
    dst = target / "functions/identity-lifecycle"
    shutil.copytree(source / "functions/identity-lifecycle", dst, ignore=shutil.ignore_patterns("*.test.ts"))
    # Per-destination TLS trust injection in the temporary entrypoint. The real handler remains unchanged.
    (dst / "runner.ts").write_text(f"""
const delivery = {json.dumps(DELIVERY)}
const tls = Deno.createHttpClient({{ caCerts: [{json.dumps(ca)}] }})
const send = globalThis.fetch
globalThis.fetch = (input, options) => {{
  const url = input instanceof Request ? input.url : String(input)
  return send(input, url === delivery ? {{ ...options, client: tls }} : options)
}}
await import('./index.ts')
""")


def replay(cli, env, work, evidence, project, expected):
    if cli("Supabase CLI version check", "--version").strip() != "3.5.0":
        raise VerificationError("Expected Supabase CLI 3.5.0.")
    write_evidence(evidence, "runner.json", verify_runner(env))
    network = f"supabase_network_{project}"
    command(["docker", "network", "create", "--driver", "bridge",
             "--label", f"com.supabase.cli.project={project}", "--opt",
             "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", network], env, "Local bridge creation")
    key, ca = prepare_adapter(work, env, network, project)
    prepare_config(work, project, key, ca)
    cli("Local Supabase startup", "start", "--network-id", network, timeout=600)
    images = container_evidence(env, project)
    if not any("edge_runtime" in name for name in images) or not any(
            "mailpit" in image.lower() for image in images.values()):
        raise VerificationError("Expected the local Edge runtime and SMTP catcher.")
    write_evidence(evidence, "images.json", images)
    pg, publishable, service = local_bindings(json.loads(cli("Local Supabase bindings", "status", "-o", "json")), env["PATH"])
    status, auth = local_request(publishable, "GET", "/auth/v1/settings")
    external = auth.get("external", {})
    if status != 200 or auth.get("disable_signup") is not True or external.get("anonymous_users") is not False or external.get("email") is not True:
        raise VerificationError("Local Auth signup restrictions could not be verified.")
    if baseline(pg) != (BASELINE, []):
        raise VerificationError("Local database is not at the reviewed fresh baseline.")
    history = []
    for name, digest in expected.items():
        copied = work / "supabase/migrations" / name
        copied.write_bytes((ROOT / "supabase/migrations" / name).read_bytes())
        if sha256(copied.read_bytes()).hexdigest() != digest:
            raise VerificationError("The copied migration failed digest verification.")
        cli("Canonical local migration", "migration", "up", "--local", timeout=120)
        version = name.split("_", 1)[0]
        history.append(version)
        if baseline(pg)[1] != history:
            raise VerificationError("Unexpected local migration history.")
        if version == VERSION and snapshot(pg) != EXPECTED:
            raise VerificationError("Migration 1 catalog differs from accepted evidence.")
    wait_for_rest(publishable)
    write_evidence(evidence, "history.json", {"versions": history, "digests": expected})
    if not publishable.startswith("sb_publishable_"):
        raise VerificationError("Live browser verification requires the local publishable key.")
    inputs = json.dumps({
        "pg": pg, "publishable": publishable, "service": service, "deliveryKey": key, "ca": ca,
        "pgModule": str(evidence.parent / "jh-local-replay-cli/node_modules/pg"),
        "resultsPath": str(evidence / "assertions.json"),
        "invitationCooldownMs": RECOVERY_COOLDOWN_SECONDS * 1000,
    })
    process = subprocess.Popen(["node", str(Path(__file__).with_name("migration_2_live_matrix.mjs"))],
                               cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    try:
        process.communicate(inputs, timeout=750)
    except BaseException:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=5)
        raise
    if process.returncode:
        raise VerificationError("Live identity matrix failed. See retained redacted assertion evidence.")


def main():
    if sys.argv[1:] == ["--check-manifest"]:
        checked_migrations()
        print("Reviewed migration manifest matches the checkout.")
        return
    required = {"GITHUB_ACTIONS": "true", "GITHUB_REPOSITORY": "ProjectsforIIT/CCC181",
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "Linux"}
    if sys.argv[1:] or any(os.environ.get(key) != value for key, value in required.items()):
        raise VerificationError("Requires the separately authorized main-only GitHub-hosted workflow.")
    temp = Path(os.environ["RUNNER_TEMP"]).resolve()
    evidence = temp / "migration-2-local-evidence"
    evidence.mkdir(mode=0o700)

    def interrupted(_sig, _frame):
        raise VerificationError("The live replay was interrupted.")

    signal.signal(signal.SIGTERM, interrupted)
    with tempfile.TemporaryDirectory(prefix="jh-m2-", dir=temp) as dirname:
        work = Path(dirname)
        env = {
            "PATH": os.environ["PATH"], "HOME": dirname, "SUPABASE_HOME": dirname,
            "DOCKER_HOST": "unix:///var/run/docker.sock", "LC_ALL": "C", "DO_NOT_TRACK": "1",
            "PLAYWRIGHT_BROWSERS_PATH": str(temp / "migration-2-browsers"),
        }
        cli_path = temp / "jh-local-replay-cli/node_modules/.bin/supabase"

        def cli(label, *args, timeout=30):
            return command([str(cli_path), "--workdir", dirname, *args], env, label, timeout)

        try:
            expected = checked_migrations()
            replay(cli, env, work, evidence, work.name, expected)
        except BaseException as failure:
            write_evidence(evidence, "failure.json", {
                "error": str(failure) if isinstance(failure, VerificationError) else "Unexpected local failure.",
            })
            raise
        finally:
            try:
                cleanup_stack(cli, env, work.name)
            except VerificationError:
                write_evidence(evidence, "cleanup.json", {"removed": False})
                raise
            else:
                write_evidence(evidence, "cleanup.json", {"removed": True})


if __name__ == "__main__":
    try:
        main()
    except VerificationError as failure:
        raise SystemExit(str(failure)) from None
    except Exception:
        raise SystemExit("Unexpected local verification failure. Raw diagnostics withheld.") from None
