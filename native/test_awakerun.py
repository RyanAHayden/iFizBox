"""awakerun.run: a time limit that a stopped test run doesn't use up (T269). The stop is a jump of a fake clock, so
nothing here depends on how loaded the machine is."""
import itertools
import os
import subprocess
import sys
import unittest

import awakerun


def child(code: str) -> list[str]:
    return [sys.executable, "-c", code]


class AwakeRun(unittest.TestCase):
    def test_a_stop_is_not_counted(self):
        jumps = itertools.count(0, 10_000)  # every look at the clock is hours after the last: the run was stopped
        r = awakerun.run(child("import time; time.sleep(0.3); print('done')"), 60, step=0.05,
                         clock=lambda: next(jumps), text=True)
        self.assertEqual((r.returncode, r.stdout), (0, "done\n"))
        self.assertGreater(next(jumps), 10_000)  # it did wait through at least one such jump

    def test_a_hung_child_still_hits_the_limit(self):
        with self.assertRaises(subprocess.TimeoutExpired) as e:
            awakerun.run(child("import time; time.sleep(600)"), 0.2, step=0.05)
        self.assertEqual(e.exception.timeout, 0.2)

    def test_output_env_and_check(self):
        r = awakerun.run(child("import os, sys; print(os.environ['X']); sys.exit('bad')"), 600, text=True,
                         env=dict(os.environ, X="y"))
        self.assertEqual((r.returncode, r.stdout, r.stderr), (1, "y\n", "bad\n"))
        with self.assertRaises(subprocess.CalledProcessError):
            awakerun.run(child("raise SystemExit(3)"), 600, check=True)


if __name__ == "__main__":
    unittest.main()
