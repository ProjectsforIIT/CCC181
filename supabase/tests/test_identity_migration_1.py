"""Offline tests for authorization harness safeguards."""

from contextlib import redirect_stdout
from io import StringIO
from unittest import TestCase, mock
from uuid import uuid4

import identity_migration_1 as harness
from disposable_db import VerificationError


class HarnessSafeguardsTest(TestCase):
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
            self.assertFalse(harness.cleanup({}, "test-admin", users))
        self.assertEqual(request.call_args_list, [
            mock.call("test-admin", "DELETE", f"/auth/v1/admin/users/{user_id}") for user_id in users
        ])
        self.assertIn("failed for 2 account(s)", output.getvalue())
        self.assertNotIn("private", output.getvalue())
