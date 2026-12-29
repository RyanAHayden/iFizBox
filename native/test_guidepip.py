"""F630: the floating guide's step parsing and guide.* bridge calls. native/tests/guidepip/main.swift is built with
native/Sources/GuidePiP.swift (its picture-in-picture half is behind canImport(AVKit)) by the Swift toolchain; the
bridge registering it and the background mode it needs are checked as text. Without a Swift toolchain the Swift part
skips and says so."""
import os
import plistlib
import shutil
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from test_sign import toolchain  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402

SWIFTC = toolchain()


def read(*path):
    with open(os.path.join(HERE, *path), "rb") as f:
        return f.read()


@unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): native/Sources/GuidePiP.swift not tested")
class SwiftGuide(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = disktmp.build_dir("ifizbox-guidepiptest-")  # off the shared /tmp tmpfs: see native/disktmp.py
        binary = os.path.join(cls.tmp, "guidepiptest")
        env = disktmp.swift_env(dict(os.environ), cls.tmp)
        shim = os.path.join(cls.tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        r = awakerun.run([SWIFTC, "-module-cache-path", os.path.join(cls.tmp, "modules"),
                          os.path.join(HERE, "Sources", "GuidePiP.swift"),
                          os.path.join(HERE, "tests", "guidepip", "main.swift"),
                          "-o", binary], 600, text=True, env=env)
        cls.build_error = None if r.returncode == 0 else (r.stdout + r.stderr)[-4000:]
        cls.out = None if cls.build_error else awakerun.run([binary], 120, text=True)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_swift(self):
        self.assertIsNone(self.build_error, self.build_error)
        self.assertEqual(self.out.returncode, 0, self.out.stdout + self.out.stderr)
        self.assertIn("all passed", self.out.stdout)


class Wiring(unittest.TestCase):
    def test_bridge_registers_it(self):
        self.assertIn(b"GuidePiP.register(self)", read("Sources", "Bridge.swift"))

    def test_both_builds_play_in_the_background(self):
        for name in ("Info.plist", "Info-sideload.plist"):
            # Info.plist is a template: its @VERSION@ and $(BRAND_NAME) are plain strings to plistlib
            self.assertIn("audio", plistlib.loads(read(name))["UIBackgroundModes"], name)


if __name__ == "__main__":
    unittest.main()
