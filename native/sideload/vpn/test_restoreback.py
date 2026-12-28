"""B736a: RestoreBack.swift itself on Linux (tests/restoreback): a return during the queue or soon after it turns the
own VPN back on unasked; a later one, or a killed app, asks."""
import os
import shutil
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
NATIVE = os.path.normpath(os.path.join(HERE, "..", ".."))

sys.path.insert(0, NATIVE)

import disktmp  # noqa: E402
from test_sign import toolchain  # noqa: E402

SWIFTC = toolchain()


@unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): RestoreBack.swift not tested")
class Returns(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = disktmp.build_dir("ifizbox-restorebacktest-")
        cls.addClassCleanup(shutil.rmtree, cls.tmp, ignore_errors=True)
        env = disktmp.swift_env(dict(os.environ), cls.tmp)
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(os.path.join(cls.tmp, "libshim"))
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(cls.tmp, "libshim", "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = os.path.join(cls.tmp, "libshim") + (
                ":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        cls.env = env
        with open(os.path.join(HERE, "App", "RestoreBack.swift")) as f:
            src = f.read().replace("import UIKit\n", "")  # stubs.swift has what it uses of UIKit
        # a var here, so a case can put the look's next turn out of reach
        again = "static let again: TimeInterval"
        if again not in src:
            raise AssertionError("RestoreBack.swift no longer declares " + repr(again))
        src = src.replace(again, "static var again: TimeInterval")
        back = os.path.join(cls.tmp, "RestoreBack.swift")
        with open(back, "w") as f:
            f.write(src)
        cls.binary = os.path.join(cls.tmp, "restorebacktest")
        tests = os.path.join(HERE, "tests", "restoreback")
        r = subprocess.run([SWIFTC, "-module-cache-path", os.path.join(cls.tmp, "modules"), back,
                            os.path.join(HERE, "App", "RestoreDue.swift"), os.path.join(tests, "stubs.swift"),
                            os.path.join(tests, "main.swift"), "-o", cls.binary],
                           capture_output=True, text=True, env=env, timeout=600)
        if r.returncode:
            raise AssertionError((r.stdout + r.stderr)[-4000:])

    def outcome(self, which, home):
        d = os.path.join(self.tmp, "home-" + home)
        os.makedirs(d, exist_ok=True)
        env = dict(self.env, HOME=d, CFFIXED_USER_HOME=d, XDG_DATA_HOME=os.path.join(d, "data"),
                   XDG_CONFIG_HOME=os.path.join(d, "config"))
        r = subprocess.run([self.binary, which], capture_output=True, text=True, env=env, timeout=60)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return r.stdout.strip()

    def check(self, which, want):
        self.assertEqual(self.outcome(which, which), want)

    def test_back_mid_install(self):
        self.check("midInstall", "back")

    def test_back_while_a_look_reads(self):
        self.check("backMidLook", "back")

    def test_back_a_minute_after(self):
        self.check("after1min", "back")

    def test_asks_ten_minutes_after(self):
        self.check("after10min", "ask")

    def test_left_again(self):
        self.check("leftTwice", "ask")

    def test_tunnel_left_up_is_no_install(self):
        self.check("tunnelLeftUp", "ask")

    def test_never(self):
        self.check("never", "none")

    def test_runs_as_soon_as_active(self):
        """B736b: the return's look comes before iOS calls the app active; becoming active looks again at once."""
        self.check("activeLateBack", "back")

    def test_asks_as_soon_as_active(self):
        self.check("activeLateAsk", "ask")

    def test_active_while_the_look_reads(self):
        self.check("activeMidLook", "back")

    def test_killed(self):
        self.assertEqual(self.outcome("killed", "killed"), "")
        self.assertEqual(self.outcome("relaunch", "killed"), "ask")


if __name__ == "__main__":
    unittest.main()
