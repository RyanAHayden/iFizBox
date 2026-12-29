"""memretry.py: a compile killed for memory runs again once there is room; any other failure doesn't."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

import memretry

HERE = Path(__file__).parent


class Run(unittest.TestCase):
    def go(self, results, free=(99.0,)):
        results, free, self.slept, now = list(results), list(free), 0, [0.0]

        def sleep(s):
            self.slept += 1
            now[0] += s

        with tempfile.TemporaryDirectory() as d:
            rc = memretry.run(["cc"], attempt=lambda argv: results.pop(0), clock=lambda: now[0], sleep=sleep,
                              available=lambda: free.pop(0) if len(free) > 1 else free[0],
                              lock=os.path.join(d, "new", "lock"))
        self.left = len(results)
        return rc

    def test_success_and_compile_error_run_once(self):
        self.assertEqual(self.go([(0, False), (0, False)]), 0)
        self.assertEqual(self.left, 1)
        self.assertEqual(self.go([(1, False), (0, False)]), 1)
        self.assertEqual(self.left, 1)

    def test_killed_waits_for_memory_then_retries(self):
        self.assertEqual(self.go([(1, True), (0, False)], free=(2.0, 3.0, 8.0)), 0)
        self.assertEqual(self.slept, 2)

    def test_retry_anyway_when_memory_never_frees(self):
        self.assertEqual(self.go([(1, True), (0, False)], free=(1.0,)), 0)
        self.assertEqual(self.slept, memretry.WAIT_S // 5)

    def test_gives_up(self):
        self.assertEqual(self.go([(1, True)] * (memretry.RETRIES + 1)), 1)
        self.assertEqual(self.left, 0)


class Attempt(unittest.TestCase):
    def child(self, code):
        return memretry.attempt([sys.executable, "-c", code])

    def test_reads_the_kill(self):
        self.assertEqual(self.child("import os, signal; os.kill(os.getpid(), signal.SIGKILL)"), (137, True))
        # what swiftc's driver prints when its frontend is killed
        self.assertEqual(self.child("import sys; sys.exit('error: compile command failed due to signal 9')"), (1, True))
        self.assertEqual(self.child("import sys; sys.exit('error: no such module')"), (1, False))
        self.assertEqual(self.child("pass"), (0, False))

    def test_build_compiles_through_it(self):
        self.assertIn('python3 memretry.py "$swiftc" -parse-as-library', (HERE / "build.sh").read_text())


if __name__ == "__main__":
    unittest.main()
