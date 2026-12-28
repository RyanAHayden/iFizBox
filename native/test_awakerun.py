"""awakerun.run: a time limit that a stopped (T269) or CPU-starved (T275) test run doesn't use up. The stop and the
starvation are faked (clock, CPU used), so nothing here depends on how loaded the machine is."""
import itertools
import os
import subprocess
import sys
import unittest

import awakerun


def child(code: str) -> list[str]:
    return [sys.executable, "-c", code]


def seconds():
    """A fake clock: a second has passed at every look."""
    ticks = itertools.count()
    return lambda: float(next(ticks))


class AwakeRun(unittest.TestCase):
    def test_a_stop_is_not_counted(self):
        jumps = itertools.count(0, 10_000)  # every look at the clock is hours after the last: the run was stopped
        r = awakerun.run(child("import time; time.sleep(0.3); print('done')"), 60, step=0.05,
                         clock=lambda: next(jumps), text=True)
        self.assertEqual((r.returncode, r.stdout), (0, "done\n"))
        self.assertGreater(next(jumps), 10_000)  # it did wait through at least one such jump

    def test_a_hung_child_still_hits_the_limit(self):
        with self.assertRaises(subprocess.TimeoutExpired) as e:
            awakerun.run(child("import time; time.sleep(600)"), 3, step=0.05, clock=seconds())
        self.assertEqual(e.exception.timeout, 3)

    def test_a_starved_child_is_not_hung(self):
        # Ten steps pass for every 0.02 s of CPU the child gets: far past the limit of 3, but always getting on.
        looks = itertools.count()
        r = awakerun.run(child("import time; time.sleep(0.5); print('done')"), 3, step=0.05, clock=seconds(),
                         cpu=lambda pid: next(looks) // 10 * 0.02, text=True)
        self.assertEqual(r.stdout, "done\n")
        self.assertGreater(next(looks), 4)

    def test_a_spinning_child_hits_the_limit(self):
        looks = itertools.count()
        with self.assertRaises(subprocess.TimeoutExpired):
            awakerun.run(child("import time; time.sleep(600)"), 3, step=0.05, clock=seconds(),
                         cpu=lambda pid: float(next(looks)))

    def test_many_cores_do_not_use_up_the_limit_early(self):
        # A parallel build: far more CPU seconds than the limit, well within the limit's time.
        r = awakerun.run(child("import time; time.sleep(0.3); print('done')"), 600, step=0.05,
                         cpu=lambda pid: 10_000.0, text=True)
        self.assertEqual(r.stdout, "done\n")

    @unittest.skipUnless(os.path.exists("/proc/self/stat"), "Linux's /proc only")
    def test_cpu_used_counts_the_whole_tree(self):
        # A child that used CPU and was waited for, then one still running that has used some: both count.
        burn = "import time\nwhile time.process_time() < 0.3: pass\n"
        code = (f"import subprocess, sys; subprocess.run([sys.executable, '-c', {burn!r}]); "
                f"subprocess.run([sys.executable, '-c', {burn + 'print(flush=True); input()'!r}])")
        with subprocess.Popen(child(code), stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
            p.stdout.readline()
            used = awakerun._cpu_used(p.pid)
            p.communicate(b"\n")
        self.assertGreater(used, 0.5)

    def test_output_env_and_check(self):
        r = awakerun.run(child("import os, sys; print(os.environ['X']); sys.exit('bad')"), 600, text=True,
                         env=dict(os.environ, X="y"))
        self.assertEqual((r.returncode, r.stdout, r.stderr), (1, "y\n", "bad\n"))
        with self.assertRaises(subprocess.CalledProcessError):
            awakerun.run(child("raise SystemExit(3)"), 600, check=True)


if __name__ == "__main__":
    unittest.main()
