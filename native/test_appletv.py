"""F612: sign/TVAdvert.swift (an Apple TV's adverts and code) built on Linux with tests/tvadvert/main.swift, and the Lite
plist's Bonjour types for the services Sources/AppleTV.swift browses. F625: the Apple TV certificate rules of
sign/TVSign.swift with made-up identities (tests/tvcert/main.swift), and where the app keeps them. Without a Swift
toolchain the builds skip."""
import os
import plistlib
import re
import shutil
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from test_sign import toolchain  # noqa: E402
import test_sign as S  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402

SWIFTC = toolchain()


def source(name):
    with open(os.path.join(HERE, "Sources", name), encoding="utf-8") as f:
        return f.read()


class Kept(unittest.TestCase):
    """F625: the Keychain half can't run on Linux, so its shape is read from the source."""

    def test_beside_the_iphones(self):
        store = source("SignStore.swift")
        tv = store[store.index("extension SignStore {"):store.index("struct KeychainIdentity")]
        self.assertIn('tvService = "com.ryha.ifizbox.signing.tv"', tv)
        self.assertIn("kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly", tv)
        # never an identity item, and nothing of the iPhone's is touched
        for word in ("kSecValueRef", "removeIdentity", "deleteP12", "profileURL", "certKey", "writeKept"):
            self.assertNotIn(word, tv)
        remove = store[store.index("static func removeIdentity()"):store.index("static let p12Service")]
        for word in ("tvService", "tvQuery", "removeTVCertificate"):
            self.assertNotIn(word, remove)
        self.assertIn("SignStore.tvQuery(a)", source("OwnKeychain.swift"))

    def test_profile_alone(self):
        """B829b: appletv.cert.import without a .p12 takes the iPhone's certificate, and keeps no copy of its key."""
        sign = source("AppleTVSign.swift")
        handler = sign[sign.index('b.on("appletv.cert.import")'):sign.index('b.on("appletv.cert.remove")')]
        self.assertNotIn("A .p12 and a .mobileprovision are needed.", handler)
        store = source("SignStore.swift")
        body = store[store.index("static func importTVCertificate("):store.index("static func removeTVCertificate(")]
        self.assertIn("TVSign.aloneProblem(", body)
        self.assertIn("identity()", store[store.index("static func phoneCertificate()"):store.index("static func importTVCertificate(")])
        self.assertNotIn("exportP12", store[store.index("extension SignStore {"):store.index("struct KeychainIdentity")])
        own = sign[sign.index("private static func ownCertificate("):sign.index("private static func readiness(")]
        self.assertIn("TVSign.canSign(", own)

    def test_bridge_calls_and_order(self):
        sign = source("AppleTVSign.swift")
        for call in ("appletv.cert.import", "appletv.cert.list", "appletv.cert.remove"):
            self.assertIn(f'b.on("{call}")', sign)
        for name, after in (("readiness", "sign"), ("sign", "extensionProfiles")):
            body = sign[sign.index(f"private static func {name}("):sign.index(f"private static func {after}(")]
            self.assertLess(body.index("ownCertificate("), body.index("SignStore.identity()"), name)


@unittest.skipUnless(S.T, f"the signer's fixtures can't be made: {S.MISSING}")
@unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): Apple TV certificates not tested")
class Certificates(unittest.TestCase):
    def test_tvcert(self):
        T = S.T
        tmp = disktmp.build_dir("ifizbox-tvcert-")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        fx = os.path.join(tmp, "fixtures")
        os.makedirs(fx)

        def w(name, data):
            with open(os.path.join(fx, name), "wb") as f:
                f.write(data)

        key, cert, _ = T.identity()
        key2, cert2, _ = T.identity(name="Apple Distribution: A Seller (ZZZZZ99999)")
        der = S.serialization.Encoding.DER
        w("cert.der", cert.public_bytes(der))
        w("other.der", cert2.public_bytes(der))

        def profile(file, udid="TVUDID", tvos=True, signed=(key, cert), **kw):
            data = T.profile(*signed, **kw)
            if tvos:  # the signature over the plist isn't checked, so it is edited in place
                data = data.replace(b"<string>iOS</string>", b"<string>tvOS</string>")
                data = data.replace(b"00008110-0000000000000000", udid.encode())
            w(file + ".mobileprovision", data)

        app = "com.me.fixture"
        profile("phone", tvos=False, app_id=app)
        profile("tv", app_id=app)
        profile("tv-long", app_id=app, days=400)
        profile("tv-wild", app_id="*", days=500)
        profile("tv-second", udid="SECOND", app_id=app)
        profile("other-wild", udid="THIRD", signed=(key2, cert2), app_id="*")
        profile("tv-expired", app_id=app, days=-1)

        env = disktmp.swift_env(dict(os.environ), tmp)
        shim = os.path.join(tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        sign = os.path.join(HERE, "sign")
        sources = sorted(os.path.join(sign, f) for f in os.listdir(sign) if f.endswith(".swift"))
        binary = os.path.join(tmp, "tvcert")
        r = awakerun.run([SWIFTC, "-module-cache-path", os.path.join(tmp, "modules"),
                          "-import-objc-header", os.path.join(sign, "zlib-shim.h"), *sources,
                          os.path.join(HERE, "tests", "tvcert", "main.swift"), "-lz", "-o", binary],
                         600, text=True, env=env)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-4000:])
        out = awakerun.run([binary, fx], 300, text=True, env=env)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("all passed", out.stdout)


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
