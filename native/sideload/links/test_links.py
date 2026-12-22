"""F600a: the Safari extension that opens re-signed apps' site links in them.

- Rules: Resources/rules.test.js under node (the URL -> app link table).
- Declared: the extension's Info.plist and manifest, and the App Group on it.
- Wiring: build.sh builds it into the IPA only, the app compiles LinksBridge, the signer hands links over, saveRecords
  refreshes the map. (LinkMap itself is tested in native/sign/tests/main.swift.)
- Built: when native/build.sh has built the IPA, it carries PlugIns/<name>Links.appex with its scripts."""
import json
import os
import plistlib
import shutil
import subprocess
import sys
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
NATIVE = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, NATIVE)
import brand  # noqa: E402


def read(*p):
    with open(os.path.join(*p), encoding="utf-8") as f:
        return f.read()


class Links(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not on PATH")
    def test_rules(self):
        r = subprocess.run(["node", "--test", os.path.join(HERE, "Resources", "rules.test.js"),
                            os.path.join(HERE, "Resources", "content.test.js")],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])

    def test_declared(self):
        with open(os.path.join(HERE, "Info.plist"), "rb") as f:
            info = plistlib.load(f)
        self.assertEqual(info["NSExtension"]["NSExtensionPointIdentifier"], "com.apple.Safari.web-extension")
        self.assertEqual(info["CFBundleIdentifier"], brand.BRAND["BRAND_BUNDLE_ID"] + ".links")
        m = json.loads(read(HERE, "Resources", "manifest.json"))
        self.assertIn("nativeMessaging", m["permissions"])
        self.assertEqual(m["content_scripts"][0]["js"], ["rules.js", "banner.js", "content.js"])
        self.assertEqual(m["content_scripts"][0]["run_at"], "document_start")
        with open(os.path.join(HERE, "entitlements.plist"), "rb") as f:
            self.assertEqual(plistlib.load(f)["com.apple.security.application-groups"], ["group.com.ryha.ifizbox"])

    def test_wiring(self):
        build = read(NATIVE, "build.sh")
        self.assertIn("sideload/links/App/*.swift", build)
        self.assertIn('[ -z "$overlay" ] || SWIFTC=$swiftc', build.split("sideload/links/build.sh")[0].rsplit("\n", 3)[-2])
        self.assertIn("IPASigner.signedLinks?(newID, links)", read(NATIVE, "sign", "IPASigner.swift"))
        # B703: iOS gives a sideloaded app only a grey placeholder for another app's icon, so the signer hands the icon file over
        self.assertIn("IPASigner.signedIcon?(newID, png)", read(NATIVE, "sign", "IPASigner.swift"))
        self.assertIn("IPASigner.signedIcon =", read(HERE, "App", "LinksBridge.swift"))
        self.assertIn("LinkBadge.keep(", read(HERE, "App", "LinksBridge.swift"))
        self.assertIn("LinksBridge.refresh()", read(NATIVE, "Sources", "Sideload.swift"))
        self.assertIn("LinksBridge.register(b)", read(NATIVE, "Sources", "SignBridge.swift"))
        bridge = read(HERE, "App", "LinksBridge.swift") + read(HERE, "App", "LinksSettings.swift") + read(HERE, "App", "LinksMapFile.swift")
        for need in ('b.on("links.status")', 'b.on("links.openSettings")', "LinkMap.file"):
            self.assertIn(need, bridge)
        self.assertIn('"linkmap.json"', read(HERE, "Extension", "SafariWebExtensionHandler.swift"))
        self.assertIn('static let file = "linkmap.json"', read(NATIVE, "sign", "LinkMap.swift"))

    def test_badges(self):
        """B697a: the map carries each app's display name and a small PNG data URL icon for the Open banner."""
        mp = os.path.join(HERE, "App", "LinkBadge.swift")
        self.assertTrue(os.path.exists(mp), "App/LinkBadge.swift missing")
        src = read(mp)
        for need in ('"name"', '"icon"', "data:image/png;base64,", "LinkBadge.json"):
            self.assertIn(need, src + read(HERE, "App", "LinksMapFile.swift"))
        self.assertIn("LinkBadge.json", read(HERE, "App", "LinksMapFile.swift"))
        # the extension passes the map through, so the banner reads name and icon from it
        self.assertIn("m.app?.name", read(HERE, "Resources", "banner.js"))
        self.assertIn("m.app?.icon", read(HERE, "Resources", "banner.js"))

    def test_built(self):
        ipa = os.path.join(NATIVE, "build", brand.NAME + ".ipa")
        if not os.path.exists(ipa):
            self.skipTest("no IPA built")
        names = set(zipfile.ZipFile(ipa).namelist())
        d = "Payload/%s.app/PlugIns/%sLinks.appex/" % (brand.NAME, brand.NAME)
        for f in ("manifest.json", "rules.js", "banner.js", "content.js", "background.js", "Info.plist", brand.NAME + "Links"):
            self.assertIn(d + f, names)
        self.assertFalse(any(n.endswith(".test.js") for n in names if n.startswith(d)))


if __name__ == "__main__":
    unittest.main()
