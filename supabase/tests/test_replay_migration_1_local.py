"""Offline replay safety and comparison tests, without Docker or database access."""

from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from disposable_db import FILENAME, VerificationError
from migration_1_catalog import EXPECTED, normalized
import replay_migration_1_local as local

STATUS = {
    "API_URL": "http://127.0.0.1:54321",
    "DB_URL": "postgresql://postgres:local%2Dpassword@127.0.0.1:54322/postgres",
    "PUBLISHABLE_KEY": "local-publishable",
    "SECRET_KEY": "local-secret",
}
SETTINGS = (200, {"disable_signup": True, "external": {"anonymous_users": False, "email": True}})


class ReplayTest(unittest.TestCase):
    def test_rejects_off_runner_invocation(self):
        with patch.dict(local.os.environ, {}, clear=True):
            with self.assertRaisesRegex(VerificationError, "GitHub-hosted Linux"):
                local.main()

    def test_only_exact_loopback_targets_are_accepted(self):
        pg, publishable, admin = local.local_bindings(STATUS, "/usr/bin")
        self.assertEqual((pg["PGHOST"], pg["PGPORT"], pg["PGPASSWORD"]), ("127.0.0.1", "54322", "local-password"))
        self.assertEqual((publishable, admin), ("local-publishable", "local-secret"))
        for field, invalid in (
            ("API_URL", "https://example.test:54321"),
            ("API_URL", local.LOCAL_ORIGIN + "/"),
            ("DB_URL", STATUS["DB_URL"].replace("127.0.0.1", "example.test")),
            ("DB_URL", STATUS["DB_URL"].replace("54322", "5432")),
            ("DB_URL", STATUS["DB_URL"] + "?host=example.test"),
        ):
            with self.subTest(field=field, invalid=invalid):
                with self.assertRaises(VerificationError):
                    local.local_bindings({**STATUS, field: invalid}, "/usr/bin")

    def test_baseline_failure_stops_before_copy_apply_or_fixtures(self):
        def fake_cli(_label, *args, **_options):
            if args == ("--version",):
                return "3.5.0"
            if args == ("status", "-o", "json"):
                return json.dumps(STATUS)
            self.assertEqual(args[:1], ("start",))

        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            with (
                patch.object(local, "command"),
                patch.object(local, "verify_runner", return_value={}),
                patch.object(local, "container_evidence", return_value={}),
                patch.object(local, "local_request", side_effect=[SETTINGS, (200, {})]),
                patch.object(local, "baseline", return_value=(local.BASELINE, ["already-applied"])),
                patch.object(local, "verify_authorization") as fixtures,
            ):
                with self.assertRaisesRegex(VerificationError, "fresh baseline"):
                    local.replay(fake_cli, {"PATH": "/usr/bin"}, work, work, "jh-m1-test")
            self.assertEqual(list((work / "supabase/migrations").iterdir()), [])
            fixtures.assert_not_called()

    def test_cleanup_fallback_only_removes_resources_with_the_run_label(self):
        cli = Mock(side_effect=VerificationError("stop failed"))
        with patch.object(local, "command", side_effect=["container123\n", "", "", "", "", "", ""]) as docker:
            local.cleanup_stack(cli, {}, "jh-m1-test")
        commands = [call.args[0] for call in docker.call_args_list]
        self.assertEqual(commands[1], ["docker", "rm", "-fv", "container123"])
        for command in commands[:1] + commands[2:]:
            self.assertEqual(command[-2:], ["--filter", "label=com.supabase.cli.project=jh-m1-test"])

    def test_cleanup_continues_after_a_container_removal_failure(self):
        cli = Mock()
        with patch.object(local, "command", side_effect=[
            "container123\n", VerificationError("removal failed"), "", "", "", "",
        ]) as docker:
            with self.assertRaisesRegex(VerificationError, "temporary Docker containers"):
                local.cleanup_stack(cli, {}, "jh-m1-test")
        self.assertTrue(any(call.args[0][:3] == ["docker", "network", "ls"] for call in docker.call_args_list))

    def test_startup_diagnostic_classifies_known_failure_without_echoing_output(self):
        process = Mock(returncode=1)
        process.communicate.return_value = ("local-secret-in-stdout", "no space left on device: local-secret-in-stderr")
        with patch.object(local.subprocess, "Popen", return_value=process):
            with self.assertRaisesRegex(VerificationError, "filesystem ran out of space") as error:
                local.command(["supabase", "start"], {}, "Local Supabase start")
        self.assertNotIn("local-secret", str(error.exception))

    def test_rejects_non_loopback_ports_on_optional_services(self):
        services = ("db", "kong", "auth", "rest", "inbucket")
        names = "\n".join(f"supabase_{service}_jh-m1-test" for service in services)
        def inspect_result(port=None, host="127.0.0.1"):
            ports = {"80/tcp": [{"HostIp": host, "HostPort": port}]} if port else {}
            return f'"test-image"\n{json.dumps(ports)}\n'
        with patch.object(local, "command", side_effect=[
            names, inspect_result("54322"), inspect_result("54321"), inspect_result(), inspect_result(),
            inspect_result("54324", "0.0.0.0"),
        ]):
            with self.assertRaisesRegex(VerificationError, "outside loopback"):
                local.container_evidence({}, "jh-m1-test")

    def test_canonical_hash_and_normalized_catalog(self):
        path = local.ROOT / "supabase" / "migrations" / FILENAME
        self.assertEqual(sha256(path.read_bytes()).hexdigest(), local.MIGRATION_SHA256)
        observed = {
            **EXPECTED,
            "policies": {"public.profiles.active_own_profile": [
                "PERMISSIVE", ["authenticated"], "SELECT", "((id = ( SELECT auth.uid() AS uid)) AND active)", None,
            ]},
        }
        self.assertEqual(normalized(observed), EXPECTED)

    def test_public_comparison_ignores_generator_version_but_rejects_added_schemas(self):
        hosted = (local.ROOT / "src/types/database.ts").read_text()
        self.assertEqual(local.public_types(hosted), local.public_types(hosted.replace('"17.1"', '"18.0"')))
        self.assertNotEqual(local.public_types(hosted), local.public_types(hosted.replace("active: boolean", "active: string")))
        with self.assertRaisesRegex(VerificationError, "exclusively describe the public schema"):
            local.public_types(hosted.replace("  public: {", "  auth: {\n  }\n  public: {", 1))
