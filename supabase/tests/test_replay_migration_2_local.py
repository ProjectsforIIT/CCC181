from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from disposable_db import VerificationError
from replay_migration_2_local import checked_migrations, prepare_config


class ManifestTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.versions = ["20261203000100_identity.sql", "20261204000100_lifecycle.sql", "20261204000200_factor.sql"]
        for name in self.versions:
            (self.root / name).write_bytes(b"-- reviewed fixture")
        self.manifest = self.root / "manifest.json"
        self.payload = {
            "migrations": dict.fromkeys(self.versions, sha256(b"-- reviewed fixture").hexdigest()),
            "operator_factor_correction": self.versions[-1],
        }

    def check(self):
        self.manifest.write_text(json.dumps(self.payload))
        return checked_migrations(self.manifest, self.root)

    def test_reviewed_files_must_match(self):
        self.assertEqual(list(self.check()), self.versions)
        (self.root / self.versions[-1]).write_bytes(b"-- changed")
        with self.assertRaisesRegex(VerificationError, "digest"):
            self.check()

    def test_missing_corrective_file_fails(self):
        (self.root / self.versions[-1]).unlink()
        with self.assertRaisesRegex(VerificationError, "manifest"):
            self.check()

    def test_historical_replay_stages_only_its_reviewed_migration_prefix(self):
        (self.root / "20261205000100_core_records.sql").write_bytes(b"-- subsequent sprint")
        self.assertEqual(list(self.check()), self.versions)
        (self.root / "20261204000200_other.sql").write_bytes(b"-- duplicate version")
        with self.assertRaisesRegex(VerificationError, "manifest"):
            self.check()
        (self.root / "20261204000200_other.sql").unlink()
        (self.root / "20261204000130_unreviewed.sql").write_bytes(b"-- unreviewed earlier change")
        with self.assertRaisesRegex(VerificationError, "manifest"):
            self.check()

    def test_unreviewed_correction_fails(self):
        self.payload["operator_factor_correction"] = None
        with self.assertRaisesRegex(VerificationError, "independent review"):
            self.check()

    def test_config_opens_only_local_inputs(self):
        prepare_config(self.root, "jh-m2-test", "synthetic-key", "synthetic-ca")
        config = json.loads((self.root / "supabase/config.jsonc").read_text())
        self.assertFalse(config["auth"]["enable_signup"])
        self.assertTrue(config["auth"]["email"]["enabled"])
        self.assertEqual(config["auth"]["additional_redirect_urls"], ["http://127.0.0.1:4173/auth/recovery"])
        self.assertEqual(config["api"]["schemas"], ["public"])
        self.assertEqual(list(config["functions"]), ["identity-lifecycle"])
        self.assertFalse(config["functions"]["identity-lifecycle"]["verify_jwt"])
        self.assertFalse(any((self.root / "supabase/migrations").iterdir()))


if __name__ == "__main__":
    unittest.main()
