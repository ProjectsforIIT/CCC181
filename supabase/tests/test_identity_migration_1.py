"""Offline tests for authorization harness safeguards."""

from contextlib import redirect_stdout
from io import StringIO
import json
from unittest import TestCase, mock
from uuid import uuid4

import identity_migration_1 as harness
from disposable_db import VerificationError


class HarnessSafeguardsTest(TestCase):
    def test_auth_calls_request_the_string_error_code_format(self):
        payload = {"email": "synthetic@example.test", "password": "test-only-password"}
        with mock.patch.object(harness.subprocess, "run") as curl:
            curl.return_value = harness.subprocess.CompletedProcess(
                [], 0, stdout='{"code":"signup_disabled"}\n422',
            )
            self.assertEqual(
                harness.request("test-key", "POST", "/auth/v1/signup", payload),
                (422, {"code": "signup_disabled"}),
            )
            config = curl.call_args.kwargs["input"]
            self.assertIn('header = "X-Supabase-Api-Version: 2024-01-01"', config)
            data = next(line.removeprefix("data = ") for line in config.splitlines() if line.startswith("data = "))
            self.assertEqual(json.loads(json.loads(data)), payload)
            self.assertNotIn(payload["password"], curl.call_args.args[0])

            harness.request("test-key", "GET", "/rest/v1/profiles")
            self.assertNotIn("X-Supabase-Api-Version", curl.call_args.kwargs["input"])

    def test_auth_assertions_reject_wrong_status_or_code_and_sanitize_diagnostics(self):
        for status, body, diagnostic in (
            (422, {"code": 422, "error_code": "signup_disabled"}, "legacy error_code=signup_disabled"),
            (422, {"code": "email_address_invalid"}, "code=email_address_invalid"),
            (429, {"code": "over_request_rate_limit"}, "code=over_request_rate_limit"),
            (200, {"code": "signup_disabled"}, "HTTP 200"),
            (400, {"code": "private-code-value"}, "unrecognized Auth error"),
        ):
            with self.subTest(status=status, diagnostic=diagnostic):
                body["message"] = "private response detail"
                with self.assertRaisesRegex(VerificationError, diagnostic) as error:
                    harness.expect_auth_error(status, body, 422, "signup_disabled", "public registration disabled")
                self.assertNotIn("private", str(error.exception))
        with redirect_stdout(StringIO()):
            harness.expect_auth_error(422, {"code": "signup_disabled"}, 422, "signup_disabled", "signup")
            harness.expect_auth_error(400, {"code": "invalid_credentials"}, 400, "invalid_credentials", "login")
        with self.assertRaisesRegex(VerificationError, "code=signup_disabled"):
            harness.expect_auth_error(400, {"code": "signup_disabled"}, 400, "invalid_credentials", "login")

    def test_installed_verification_blocks_fixture_provisioning(self):
        with (
            mock.patch.dict(harness.os.environ, {
                "DISPOSABLE_SUPABASE_PUBLISHABLE_KEY": "test-publishable",
                "DISPOSABLE_SUPABASE_SECRET_KEY": "test-admin",
            }),
            mock.patch.object(harness, "database") as database,
            mock.patch.object(harness, "verify_installed", side_effect=VerificationError("unverified")),
            mock.patch.object(harness, "request") as request,
        ):
            database.return_value.__enter__.return_value = ({}, "unused")
            with self.assertRaisesRegex(VerificationError, "unverified"):
                harness.main()
        request.assert_not_called()

    def test_cleanup_attempts_every_account_after_database_and_auth_errors(self):
        users = [str(uuid4()) for _ in range(3)]
        output = StringIO()
        with (
            mock.patch.object(harness, "psql", side_effect=VerificationError("private database diagnostic")),
            mock.patch.object(harness, "request", side_effect=[
                (500, None), OSError("private Auth diagnostic"), (204, None),
            ]) as request,
            redirect_stdout(output),
        ):
            self.assertFalse(harness.cleanup({}, "test-admin", users, request))
        self.assertEqual(request.call_args_list, [
            mock.call("test-admin", "DELETE", f"/auth/v1/admin/users/{user_id}") for user_id in users
        ])
        self.assertIn("failed for 2 account(s)", output.getvalue())
        self.assertNotIn("private", output.getvalue())

    def test_local_transport_bypasses_proxies_without_changing_the_hosted_target(self):
        with mock.patch.object(harness.subprocess, "run") as curl:
            curl.return_value = harness.subprocess.CompletedProcess([], 0, stdout="{}\n200")
            harness.local_request("local.legacy.jwt", "GET", "/auth/v1/settings")
            self.assertIn("--noproxy", curl.call_args.args[0])
            self.assertIn("=http", curl.call_args.args[0])
            self.assertIn('url = "http://127.0.0.1:54321/auth/v1/settings"', curl.call_args.kwargs["input"])
            self.assertIn('header = "Authorization: Bearer local.legacy.jwt"', curl.call_args.kwargs["input"])
            harness.local_request("local.legacy.jwt", "GET", "/rest/v1/profiles", token="user-token")
            self.assertIn('header = "Authorization: Bearer user-token"', curl.call_args.kwargs["input"])
            with self.assertRaisesRegex(VerificationError, "Invalid Auth or REST endpoint"):
                harness.local_request("test-key", "GET", "https://example.test")
            harness.request("hosted-key", "GET", "/rest/v1/profiles")
            self.assertIn("=https", curl.call_args.args[0])
            self.assertIn(f'url = "{harness.ORIGIN}/rest/v1/profiles"', curl.call_args.kwargs["input"])
