"""F612a: sign/TVSign.swift (the tvOS profile requests and choice, and a tvOS IPA signed with one) built on Linux with
the rest of native/sign/ and tests/tvsign/main.swift. Without a Swift toolchain, openssl or `cryptography` it skips."""
import io
import os
import plistlib
import shutil
import sys
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import test_sign as S  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402


def app_ipa(platform, family, top_shelf=False):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        def bundle(folder, name, bundle_id, extra):
            z.writestr(folder + "Info.plist", plistlib.dumps(dict({
                "CFBundleIdentifier": bundle_id, "CFBundleExecutable": name, "CFBundleName": name,
                "CFBundleShortVersionString": "1.0", "CFBundleSupportedPlatforms": [platform],
                "UIDeviceFamily": family}, **extra)))
            exe = zipfile.ZipInfo(folder + name)
            exe.external_attr = 0o100755 << 16
            z.writestr(exe, S.macho())

        bundle("Payload/Fixture.app/", "Fixture", "com.me.fixture", {})
        if top_shelf:  # F621
            bundle("Payload/Fixture.app/PlugIns/TopShelf.appex/", "TopShelf", "com.me.fixture.TopShelf",
                   {"NSExtension": {"NSExtensionPointIdentifier": "com.apple.tv-top-shelf"}})
    return out.getvalue()


@unittest.skipUnless(S.T, f"the signer's fixtures can't be made: {S.MISSING}")
@unittest.skipUnless(S.SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): TVSign not tested")
@unittest.skipUnless(S.OPENSSL, "openssl not on PATH: nothing can be signed")
class TVSign(unittest.TestCase):
    def test_tvsign(self):
        T, serialization = S.T, S.serialization
        tmp = disktmp.build_dir("ifizbox-tvsign-")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        fx, work = os.path.join(tmp, "fixtures"), os.path.join(tmp, "work")
        os.makedirs(fx)
        os.makedirs(work)

        def w(name, data):
            with open(os.path.join(fx, name), "wb") as f:
                f.write(data)

        key, cert, ca = T.identity()
        _, other, _ = T.identity(name="Apple Development: Someone Else (ZZZZZ99999)")
        der = serialization.Encoding.DER
        w("key.pem", key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                       serialization.NoEncryption()))
        w("cert.der", cert.public_bytes(der))
        w("ca.der", ca.public_bytes(der))
        w("other.der", other.public_bytes(der))

        def profile(file, tvos=True, **kw):
            data = T.profile(key, cert, **kw)
            if tvos:  # the signature over the plist isn't checked, so it is edited in place
                data = data.replace(b"<string>iOS</string>", b"<string>tvOS</string>")
                data = data.replace(b"00008110-0000000000000000", b"TVUDID")
            w(file + ".mobileprovision", data)

        profile("phone", tvos=False, app_id="com.me.fixture")
        profile("tv", app_id="com.me.fixture")
        profile("tv-other", app_id="com.other.id")
        profile("tv-other-long", app_id="com.other.id", days=400)  # B829a: outlasts every profile that fits
        profile("tv-wild-other", app_id="com.other.*")
        profile("tv-long",app_id="com.me.fixture", days=30)
        profile("tv-wild", app_id="*", days=300)
        profile("tv-free", app_id=f"com.me.fixture.{T.TEAM}", name="tvOS Team Provisioning Profile: com.me.fixture")
        profile("tv-expired", app_id="com.me.fixture", days=-1)
        profile("tv-free-shelf", app_id=f"com.me.fixture.{T.TEAM}.TopShelf",
                name="tvOS Team Provisioning Profile: com.me.fixture.TopShelf")
        w("shelf.ipa", app_ipa("AppleTVOS", [3], top_shelf=True))
        w("tvos.ipa", app_ipa("AppleTVOS", [3]))
        w("phone.ipa", app_ipa("iPhoneOS", [1]))

        env = disktmp.swift_env(dict(os.environ), tmp)
        shim = os.path.join(tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        sign = os.path.join(HERE, "sign")
        sources = sorted(os.path.join(sign, f) for f in os.listdir(sign) if f.endswith(".swift"))
        binary = os.path.join(tmp, "tvsign")
        r = awakerun.run([S.SWIFTC, "-module-cache-path", os.path.join(tmp, "modules"),
                          "-import-objc-header", os.path.join(sign, "zlib-shim.h"), *sources,
                          os.path.join(HERE, "tests", "tvsign", "main.swift"), "-lz", "-o", binary],
                         600, text=True, env=env)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-4000:])
        out = awakerun.run([binary, fx, work], 600, text=True, env=env)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("all passed", out.stdout)


if __name__ == "__main__":
    unittest.main()
