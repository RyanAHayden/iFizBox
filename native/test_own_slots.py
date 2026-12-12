"""F532: which own-icon set each kept own icon goes in (native/Sources/OwnSlots.swift: chosen, assign): held icons keep
their set (a switch needs no re-sign), new ones take free sets away from the one on screen. The Swift part is built
by native/tests/ownslots/main.swift with that file alone (Foundation only), and skips with no Swift toolchain; the
wiring checks (AppIcon.swift's re-sign writes every kept icon) are text checks, as it needs the iOS SDK."""
import os
import re
import shutil
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from test_sign import toolchain  # noqa: E402
import disktmp  # noqa: E402

SWIFTC = toolchain()


@unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): native/Sources/OwnSlots.swift not tested")
class SwiftOwnSlots(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = disktmp.build_dir("ifizbox-ownslotstest-")  # off the shared /tmp tmpfs: see native/disktmp.py
        binary = os.path.join(cls.tmp, "ownslotstest")
        env = disktmp.swift_env(dict(os.environ), cls.tmp)
        shim = os.path.join(cls.tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        r = subprocess.run([SWIFTC, "-module-cache-path", os.path.join(cls.tmp, "modules"),
                            os.path.join(HERE, "Sources", "OwnSlots.swift"),
                            os.path.join(HERE, "tests", "ownslots", "main.swift"),
                            "-o", binary], capture_output=True, text=True, env=env, timeout=600)
        cls.build_error = None if r.returncode == 0 else (r.stdout + r.stderr)[-4000:]
        cls.out = None if cls.build_error else subprocess.run([binary], capture_output=True, text=True, timeout=120)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_swift(self):
        self.assertIsNone(self.build_error, self.build_error)
        self.assertEqual(self.out.returncode, 0, self.out.stdout + self.out.stderr)
        self.assertIn("ok   held keep sets", self.out.stdout)
        self.assertIn("all passed", self.out.stdout)


class Wiring(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(HERE, "Sources", "AppIcon.swift")) as f:
            self.src = f.read()

    def test_slots_are_alternates_py(self):
        sys.path.insert(0, os.path.join(HERE, "icon"))
        import alternates
        with open(os.path.join(HERE, "Sources", "OwnSlots.swift")) as f:
            m = re.search(r"static let all = \[(.*?)\]", f.read())
        self.assertEqual(re.findall(r'"(\w)"', m.group(1)), list(alternates.OWN_SLOTS))

    def test_resign_writes_every_kept_icon(self):
        body = self.src[self.src.index("private static func setFiles"):]
        body = body[:body.index("// Copies AppIcons/Apply/")]
        self.assertIn("for (n, slot) in p.layout", body)

    def test_known_icon_is_not_resigned(self):
        # app.icon.ready says ready for an icon some set holds already (plan's write false), and app.icon switches
        self.assertIn('"ready": !p.write && ready(p.slot)', self.src)
        self.assertIn("if p.write, AppMode.current != .jailbreak {", self.src)
        self.assertIn("write: held[name] != slot", self.src)


if __name__ == "__main__":
    unittest.main()
