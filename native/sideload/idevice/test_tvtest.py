"""F612b: the tvOS test app (tvtest/) builds on Linux into an IPA that says tvOS, in its Info.plist and its binary."""
import os
import plistlib
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "tvtest"))

import build  # noqa: E402

LC_BUILD_VERSION, PLATFORM_TVOS = 0x32, 3


def platforms(macho):
    ncmds, off, found = struct.unpack_from("<I", macho, 16)[0], 32, []
    for _ in range(ncmds):
        cmd, size = struct.unpack_from("<II", macho, off)
        if cmd == LC_BUILD_VERSION:
            found.append(struct.unpack_from("<I", macho, off + 8)[0])
        off += size
    return found


class TVTestApp(unittest.TestCase):
    def test_builds_a_tvos_ipa(self):
        if not shutil.which("clang") or not build.linker():
            self.skipTest("no clang or ld64.lld")
        with tempfile.TemporaryDirectory() as tmp:
            ipa = os.path.join(tmp, "tv.ipa")
            subprocess.run([sys.executable, os.path.join(HERE, "tvtest", "build.py"), ipa], check=True)
            with zipfile.ZipFile(ipa) as z:
                info = plistlib.loads(z.read("Payload/TVTest.app/Info.plist"))
                binary = z.read("Payload/TVTest.app/TVTest")
        self.assertEqual(info["CFBundleSupportedPlatforms"], ["AppleTVOS"])
        self.assertEqual(info["UIDeviceFamily"], [3])
        self.assertEqual(platforms(binary), [PLATFORM_TVOS])


if __name__ == "__main__":
    unittest.main()
