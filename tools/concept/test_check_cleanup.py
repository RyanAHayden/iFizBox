"""tools/concept/check.mjs leaves no Chromium and no profile folder behind, however its run ends:
tools/concept/check_cleanup.test.mjs under node."""
import os
import shutil
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
NODE = shutil.which("node")
CHROMIUM = shutil.which(os.environ.get("CHROMIUM", "chromium"))


class CheckCleanup(unittest.TestCase):
    @unittest.skipUnless(NODE and CHROMIUM and Path("/proc").is_dir(), "needs node, Chromium and /proc")
    def test_check_mjs_cleans_up(self):
        r = subprocess.run([NODE, "--test", str(HERE / "check_cleanup.test.mjs")],
                           capture_output=True, text=True, timeout=180)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
