"""Offline tests for the GitHub-hosted Linux migration runner."""

import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest

from apply_disposable_migration_1 import cli
from disposable_db import VerificationError


def is_running(pid):
    try:
        fields = Path(f"/proc/{pid}/stat").read_text().rpartition(") ")[2].split()
    except FileNotFoundError:
        return False
    # An orphan may remain a zombie until the host's PID 1 reaps it.
    return fields[0] not in {"Z", "X"}


class CliTimeoutTest(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "linux", "Uses Linux process status")
    def test_timeout_stops_wrapper_and_term_resistant_child(self):
        wrapper = textwrap.dedent("""
            import subprocess, sys, time
            from pathlib import Path
            import os
            Path(sys.argv[1]).write_text(str(os.getpid()))
            subprocess.Popen([sys.executable, "-c", sys.argv[3], sys.argv[2]],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL)
            print("synthetic sensitive diagnostic", file=sys.stderr, flush=True)
            time.sleep(60)
        """)
        child = textwrap.dedent("""
            import os, signal, sys, time
            from pathlib import Path
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            Path(sys.argv[1]).write_text(str(os.getpid()))
            time.sleep(60)
        """)
        with tempfile.TemporaryDirectory() as directory:
            wrapper_pid = Path(directory) / "wrapper.pid"
            child_pid = Path(directory) / "child.pid"
            try:
                with self.assertRaisesRegex(VerificationError, "CLI timed out") as error:
                    cli(sys.executable, ["-c", wrapper, str(wrapper_pid), str(child_pid), child],
                        os.environ.copy(), timeout=1)
                self.assertNotIn("synthetic sensitive diagnostic", str(error.exception))
                self.assertFalse(Path(f"/proc/{int(wrapper_pid.read_text())}").exists())
                pid = int(child_pid.read_text())
                deadline = time.monotonic() + 2
                while is_running(pid) and time.monotonic() < deadline:
                    time.sleep(0.02)
                self.assertFalse(is_running(pid), "CLI descendant survived the timeout")
            finally:
                for pid_file in (wrapper_pid, child_pid):
                    if pid_file.exists() and is_running(pid := int(pid_file.read_text())):
                        try:
                            os.kill(pid, signal.SIGKILL)
                        except ProcessLookupError:
                            pass

    def test_nonzero_exit_keeps_diagnostics_private(self):
        with self.assertRaisesRegex(VerificationError, "CLI failed") as error:
            cli(sys.executable, ["-c", "raise SystemExit('private detail')"], os.environ.copy())
        self.assertNotIn("private detail", str(error.exception))


if __name__ == "__main__":
    unittest.main()
