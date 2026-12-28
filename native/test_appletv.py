"""F612: sign/TVAdvert.swift (an Apple TV's adverts and code) built on Linux with tests/tvadvert/main.swift, and the Lite
plist's Bonjour types for the services Sources/AppleTV.swift browses. Without a Swift toolchain the first skips."""
import os
import plistlib
import re
import shutil
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from test_sign import toolchain  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402

SWIFTC = toolchain()


class Plist(unittest.TestCase):
    def test_browsed_services_are_declared(self):
        with open(os.path.join(HERE, "Sources", "AppleTV.swift"), encoding="utf-8") as f:
            browsed = set(re.findall(r'"(_remotepairing[\w-]*\._tcp)"', f.read()))
        self.assertEqual(len(browsed), 2, browsed)
        with open(os.path.join(HERE, "Info-sideload.plist"), "rb") as f:
            raw = f.read().replace(b"$(", b"(")
        self.assertLessEqual(browsed, set(plistlib.loads(raw)["NSBonjourServices"]))


@unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): TVAdvert not tested")
class Advert(unittest.TestCase):
    def test_advert(self):
        tmp = disktmp.build_dir("ifizbox-tvadvert-")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        env = disktmp.swift_env(dict(os.environ), tmp)
        shim = os.path.join(tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        binary = os.path.join(tmp, "tvadvert")
        r = awakerun.run([SWIFTC, "-swift-version", "5", "-module-cache-path", os.path.join(tmp, "modules"),
                          os.path.join(HERE, "sign", "TVAdvert.swift"),
                          os.path.join(HERE, "tests", "tvadvert", "main.swift"), "-o", binary],
                         600, text=True, env=env)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-4000:])
        out = awakerun.run([binary], 300, text=True, env=env)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("all passed", out.stdout)


if __name__ == "__main__":
    unittest.main()
