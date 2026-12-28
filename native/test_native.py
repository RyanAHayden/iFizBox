"""N1: the .deb writer/checker (mkdeb.py) and the shell's plists. The real build (build.sh) needs the Swift toolchain
and the iOS SDK; tools/check.sh runs it when they are set up, and mkdeb.py checks what it made."""
import hashlib
import os
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mkdeb  # noqa: E402
import brand  # noqa: E402


def fake_macho(cpu=0x0100000C, minos=(15, 0), signed=True):
    cmds = struct.pack("<II", 0x32, 24) + struct.pack("<IIII", 2, (minos[0] << 16) | (minos[1] << 8), 0, 0)
    if signed:
        cmds += struct.pack("<IIII", 0x1D, 16, 0, 0)
    head = struct.pack("<IiiIIII", 0xFEEDFACF, cpu, 0, 2, 2 if signed else 1, len(cmds), 0) + b"\0" * 4
    return head[:32] + cmds


def signed_fake(entitlements):
    """fake_macho() whose LC_CODE_SIGNATURE points at a SuperBlob holding an entitlements blob."""
    xml = plistlib.dumps(entitlements)
    ent = struct.pack(">II", 0xFADE7171, 8 + len(xml)) + xml
    sb = struct.pack(">III", 0xFADE0CC0, 20 + len(ent), 1) + struct.pack(">II", 5, 20) + ent
    head = bytearray(fake_macho())
    struct.pack_into("<II", head, len(head) - 8, len(head), len(sb))
    return bytes(head) + sb


DAEMON_ENTS = {mkdeb.NOTIFY_ENTITLEMENT: ["com.ryha.ifizbox"], "platform-application": True,
               "com.apple.private.security.no-sandbox": True}
HELPER_ENTS = {"platform-application": True, "com.apple.private.security.no-container": True}


def plist(version="0.1.0", build="7"):
    with open(os.path.join(HERE, "Info.plist")) as f:
        text = f.read().replace("@VERSION@", version).replace("@BUILD@", build).replace("@MIN@", "15.0")
    return text.replace("$(BRAND_NAME)", brand.NAME).encode()


def copy_launch(app):
    """B180: the launch screen as build.sh lays it out: the compiled storyboard and its loose PNGs (native/launch/)."""
    for name in sorted(os.listdir(os.path.join(HERE, "launch"))):
        if name.endswith(".png"):
            shutil.copy(os.path.join(HERE, "launch", name), app)
    shutil.copytree(os.path.join(HERE, "launch", "LaunchScreen.storyboardc"),
                    os.path.join(app, "LaunchScreen.storyboardc"))
    # B203: every theme's set (launch/make.py), as LaunchThemes/
    shutil.copytree(os.path.join(HERE, "launch", "themes"), os.path.join(app, "LaunchThemes"))


def copy_icons(app, lite=False):
    """B179: the icon as build.sh lays it out: every size loose as AppIcon<pt>x<pt>@<s>x.png and the build's Assets.car."""
    src = "AppIconLite" if lite else "AppIcon"
    for pt in (20, 29, 40, 60):
        for s in (2, 3):
            shutil.copy(os.path.join(HERE, "icon", "%s%dx%d@%dx.png" % (src, pt, pt, s)),
                        os.path.join(app, "AppIcon%dx%d@%dx.png" % (pt, pt, s)))
            for slot in "ABCDEFGH":  # F329: your own icon's loose sets, the primary until the helper writes one
                shutil.copy(os.path.join(HERE, "icon", "%s%dx%d@%dx.png" % (src, pt, pt, s)),
                            os.path.join(app, "IconOwn%s%dx%d@%dx.png" % (slot, pt, pt, s)))
    shutil.copy(os.path.join(HERE, "icon", "AssetsLite.car" if lite else "Assets.car"), os.path.join(app, "Assets.car"))


class Deb(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.root = os.path.join(self.tmp, "root")
        self.app = os.path.join(self.root, "var/jb/Applications/iFizBox.app")
        self.debian = os.path.join(self.tmp, "debian")
        os.makedirs(os.path.join(self.app, "web/nav"))
        os.makedirs(self.debian)
        self.write(self.app, "iFizBox", fake_macho(), 0o755)
        self.write(self.app, "Info.plist", plist())
        self.write(self.app, "bridge.js", b"x")
        os.makedirs(os.path.join(self.root, "var/jb/usr/libexec/ifizbox"))
        self.write(self.root, mkdeb.HELPER[len("./"):], signed_fake(HELPER_ENTS), 0o755)
        self.write(self.root, mkdeb.DAEMON[len("./"):], signed_fake(DAEMON_ENTS), 0o755)
        os.makedirs(os.path.join(self.root, "var/jb/Library/LaunchDaemons"))
        shutil.copy(os.path.join(HERE, "daemon/com.ryha.ifizbox.upgrades.plist"),
                    os.path.join(self.root, mkdeb.DAEMON_JOB[len("./"):]))
        os.chmod(os.path.join(self.root, mkdeb.DAEMON_JOB[len("./"):]), 0o644)
        copy_icons(self.app)
        copy_launch(self.app)
        for name in ("index.html", "app.js", "style.css", "router.js", "nav/stack.js"):
            self.write(self.app, "web/" + name, b"x")
        with open(os.path.join(HERE, "deb/control")) as f:
            self.write(self.debian, "control", f.read().replace("@VERSION@", "0.1.0-7").encode())
        for name in ("postinst", "prerm"):  # build.sh puts BRAND_NAME in them (F180)
            with open(os.path.join(HERE, "deb", name)) as f:
                self.write(self.debian, name, f.read().replace("$(BRAND_NAME)", brand.NAME).encode(), 0o755)
        self.deb = os.path.join(self.tmp, "iFizBox.deb")

    @staticmethod
    def write(base, rel, data, mode=0o644):
        p = os.path.join(base, rel)
        with open(p, "wb") as f:
            f.write(data)
        os.chmod(p, mode)

    def problems(self):
        mkdeb.build(self.root, self.debian, self.deb, mtime=0)
        return mkdeb.check(self.deb)[0]

    def problems_with_mode(self, name, mode):
        """problems() for a package whose entry name has mode (build() itself only writes 0755 and 0644)."""
        walk = mkdeb._walk

        def walk_with_mode(root):
            entries, size = walk(root)
            return [(n, d, mode if n == name else m) for n, d, m in entries], size
        mkdeb._walk = walk_with_mode
        self.addCleanup(setattr, mkdeb, "_walk", walk)
        return self.problems()

    def test_good_package(self):
        self.assertEqual(self.problems(), [])
        members = mkdeb.read_ar(open(self.deb, "rb").read())
        self.assertEqual([n for n, _ in members], ["debian-binary", "control.tar.xz", "data.tar.xz"])
        _, summary = mkdeb.check(self.deb)
        self.assertIn("0.1.0-7 (iphoneos-arm64)", summary)

    def test_launch_image_missing_flagged(self):
        os.remove(os.path.join(self.app, "LaunchNavTop@3x.png"))
        self.assertIn("launch image LaunchNavTop@3x.png missing", self.problems())

    def test_launch_storyboard_missing_flagged(self):
        """B180: the .deb carries the compiled launch storyboard."""
        shutil.rmtree(os.path.join(self.app, "LaunchScreen.storyboardc"))
        self.assertTrue(any("LaunchScreen.storyboardc missing" in p for p in self.problems()))

    def test_relations_flagged(self):
        """F66: install-ipa needs unzip (Depends) and wants ldid (Recommends)."""
        self.assertEqual(mkdeb.relation_names("firmware (>= 15.0), uikittools, a | b:any"),
                         ["firmware", "uikittools", "a", "b"])
        path = os.path.join(self.debian, "control")
        text = open(path).read()
        self.assertIn("unzip", text)
        self.write(self.debian, "control",
                   text.replace(", unzip\n", "\n").replace("Recommends: ldid\n", "").encode())
        p = " | ".join(self.problems())
        self.assertIn("control Depends lacks unzip", p)
        self.assertIn("control Recommends lacks ldid", p)

    def test_build_is_reproducible(self):
        mkdeb.build(self.root, self.debian, self.deb, mtime=0)
        first = open(self.deb, "rb").read()
        mkdeb.build(self.root, self.debian, self.deb, mtime=0)
        self.assertEqual(first, open(self.deb, "rb").read())

    def test_installed_size_filled(self):
        mkdeb.build(self.root, self.debian, self.deb, mtime=0)
        self.assertNotIn("@SIZE@", open(self.deb, "rb").read().decode("latin1"))

    def test_rootful_path_flagged(self):
        os.makedirs(os.path.join(self.root, "Applications"))
        self.write(self.root, "Applications/stray", b"x")
        self.assertTrue(any("not under /var/jb" in p for p in self.problems()))

    def test_tests_in_bundle_flagged(self):
        self.write(self.app, "web/router.test.js", b"x")
        self.assertTrue(any("tests shipped" in p for p in self.problems()))

    def test_fixtures_in_bundle_flagged(self):
        os.makedirs(os.path.join(self.app, "web/core/fixtures"))
        self.write(self.app, "web/core/fixtures/test.p12", b"x")
        self.assertTrue(any("test fixtures shipped" in p for p in self.problems()))

    def test_wrong_binary_flagged(self):
        self.write(self.app, "iFizBox", fake_macho(cpu=0x01000007, minos=(14, 0), signed=False), 0o755)
        p = " | ".join(self.problems())
        self.assertIn("not arm64", p)
        self.assertIn("minos 14.0", p)
        self.assertIn("no code signature", p)

    def test_version_mismatch_flagged(self):
        self.write(self.app, "Info.plist", plist(build="8"))
        self.assertTrue(any("CFBundleVersion" in p for p in self.problems()))


    def test_helper_flagged(self):
        """N3: the helper ships at its rootless path, 0755 and an arm64 iOS executable."""
        helper = os.path.join(self.root, mkdeb.HELPER[len("./"):])
        os.remove(helper)
        self.assertTrue(any("no helper" in p for p in self.problems()))
        self.write(self.root, mkdeb.HELPER[len("./"):], fake_macho(cpu=0x01000007), 0o755)
        self.assertTrue(any("helper is not" in p for p in self.problems()))

    def test_unsandboxed_flagged(self):
        """N6: on a rootless jailbreak the helper and daemon die at launch without no-container or no-sandbox."""
        self.assertEqual(self.problems(), [])
        self.write(self.root, mkdeb.HELPER[len("./"):], signed_fake({"platform-application": True}), 0o755)
        self.assertTrue(any("helper has neither" in p for p in self.problems()))
        self.write(self.root, mkdeb.HELPER[len("./"):], signed_fake(HELPER_ENTS), 0o755)
        self.write(self.root, mkdeb.DAEMON[len("./"):], signed_fake({mkdeb.NOTIFY_ENTITLEMENT: ["com.ryha.ifizbox"]}),
                   0o755)
        self.assertTrue(any("daemon has neither" in p for p in self.problems()))

    def test_bridge_script_flagged(self):
        os.remove(os.path.join(self.app, "bridge.js"))
        self.assertTrue(any("bridge.js" in p for p in self.problems()))


    def test_daemon_flagged(self):
        """T5: N5's daemon ships 0755, signed arm64, with the notification entitlement."""
        rel = mkdeb.DAEMON[len("./"):]
        os.remove(os.path.join(self.root, rel))
        self.assertTrue(any("no upgrade daemon" in p for p in self.problems()))
        self.write(self.root, rel, fake_macho(), 0o755)  # signed, but without entitlements
        self.assertTrue(any("usernotifications" in p for p in self.problems()))
        self.write(self.root, rel, signed_fake({mkdeb.NOTIFY_ENTITLEMENT: ["com.example"]}), 0o755)
        self.assertTrue(any("usernotifications" in p for p in self.problems()))
        self.write(self.root, rel, fake_macho(cpu=0x01000007, signed=False), 0o755)
        self.assertTrue(any("daemon is not" in p for p in self.problems()))
        self.write(self.root, rel, signed_fake(DAEMON_ENTS), 0o755)
        self.assertTrue(any("daemon mode is 4755" in p for p in self.problems_with_mode(mkdeb.DAEMON, 0o4755)))

    def test_daemon_job_flagged(self):
        rel = mkdeb.DAEMON_JOB[len("./"):]
        path = os.path.join(self.root, rel)
        os.remove(path)
        self.assertTrue(any("no launchd job" in p for p in self.problems()))
        self.write(self.root, rel, plistlib.dumps({"Label": "x", "ProgramArguments": ["/usr/bin/true"]}))
        p = " | ".join(self.problems_with_mode(mkdeb.DAEMON_JOB, 0o666))
        self.assertIn("launchd job mode is 666", p)
        self.assertIn("Label is 'x'", p)
        self.assertIn("does not run /var/jb/usr/libexec/ifizbox/ifizbox-upgrades", p)

    def test_postinst_must_load_daemon(self):
        self.write(self.debian, "postinst", b"#!/bin/sh\nuicache -p /var/jb/Applications/iFizBox.app\n", 0o755)
        self.write(self.debian, "prerm", b"#!/bin/sh\nexit 0\n", 0o755)
        p = " | ".join(self.problems())
        self.assertIn("postinst does not launchctl load", p)
        self.assertIn("launchctl unload", p)


class Plists(unittest.TestCase):
    def test_launch_screen_keys(self):
        """B180: Info.plist names the launch storyboard (no UILaunchScreen), compiled, with every image it names."""
        info = plistlib.loads(plist())
        import launch_check
        self.assertIn("storyboardc missing", launch_check.problems(info, {}, "")[0])
        launch = os.path.join(HERE, "launch")
        files = {}
        for root, _, names in os.walk(launch):
            for name in names:
                if name.endswith(".png") or ".storyboardc" in root:
                    rel = os.path.relpath(os.path.join(root, name), launch)
                    with open(os.path.join(root, name), "rb") as f:  # B203: themes/ goes in as LaunchThemes/
                        files[("Launch" + rel[0].upper() + rel[1:]) if rel.startswith("themes/") else rel] = f.read()
        self.assertEqual(launch_check.problems(info, files, ""), [])
        info["UILaunchScreen"] = {}
        self.assertIn("UILaunchScreen", launch_check.problems(info, files, "")[0])
        self.assertIn("UILaunchStoryboardName", launch_check.problems({}, files, "")[0])

    def test_launch_storyboard_names_checked_images(self):
        """B180: launch_check.IMAGES is every image LaunchScreen.storyboard names, and make.py writes each one."""
        import launch_check
        sys.path.insert(0, os.path.join(HERE, "launch"))
        import make
        with open(os.path.join(HERE, "launch", "LaunchScreen.storyboard")) as f:
            sb = f.read()
        named = set(re.findall(r'image="([^"]+)"', sb))
        self.assertEqual(named, set(launch_check.IMAGES))
        self.assertEqual(set(re.findall(r'<image name="([^"]+)"', sb)), named)
        made = {n.rsplit("@", 1)[0] for n in make.images()}
        self.assertEqual(made, named)

    def test_launch_storyboard_compiled_from_sources(self):
        """B180: LaunchScreen.storyboardc was compiled from the storyboard and images as they are now (rerun
        native/launch/storyboard.sh <mac> after changing either, and commit what it writes)."""
        launch = os.path.join(HERE, "launch")
        with open(os.path.join(launch, "storyboard.sources")) as f:
            recorded = dict(reversed(line.split()) for line in f if line.strip())
        now = {}
        for name in sorted(os.listdir(launch)):
            if name == "LaunchScreen.storyboard" or (name.startswith("Launch") and name.endswith(".png")):
                with open(os.path.join(launch, name), "rb") as f:
                    now[name] = hashlib.sha256(f.read()).hexdigest()
        self.assertEqual(recorded, now)

    def test_launch_images_match_make(self):
        """native/launch/*.png are what launch/make.py makes (rerun it if not)."""
        sys.path.insert(0, os.path.join(HERE, "launch"))
        import make
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        make.main(tmp)
        for name in sorted(os.listdir(tmp)):
            if name.endswith(".png"):
                with open(os.path.join(tmp, name), "rb") as a, open(os.path.join(HERE, "launch", name), "rb") as b:
                    self.assertEqual(a.read(), b.read(), name)
        # B180: SplashBoard refuses a launch screen whose images' estimated size (w x h x 4 bytes, summed) is over
        # 25,000,000 bytes; a full-screen stripes image at 1800x3600 px was over it. Keep them all far below.
        total = 0
        for name in os.listdir(os.path.join(HERE, "launch")):
            if name.endswith(".png"):
                with open(os.path.join(HERE, "launch", name), "rb") as f:
                    w, h = struct.unpack(">II", f.read(24)[16:24])
                total += w * h * 4
        self.assertLess(total, 2_500_000)
        with open(os.path.join(HERE, "launch", "LaunchStripes@3x.png"), "rb") as f:
            w, h = struct.unpack(">II", f.read(24)[16:24])
        self.assertEqual(w, 1800)  # 600 pt: wider than any iPhone (the storyboard pins it at that width)

    def test_info_plist(self):
        p = plistlib.loads(plist())
        self.assertTrue(p["CADisableMinimumFrameDurationOnPhone"])
        self.assertEqual(p["MinimumOSVersion"], "15.0")
        self.assertIn("UIApplicationSceneManifest", p)  # iOS 27 refuses apps without the scene lifecycle
        self.assertEqual(p["CFBundleIcons"]["CFBundlePrimaryIcon"]["CFBundleIconFiles"],
                         ["AppIcon20x20", "AppIcon29x29", "AppIcon40x40", "AppIcon60x60"])
        self.assertEqual(p["CFBundleIcons"]["CFBundlePrimaryIcon"]["CFBundleIconName"], "AppIcon")

    def test_entitlements(self):
        with open(os.path.join(HERE, "entitlements.plist"), "rb") as f:
            e = plistlib.load(f)
        self.assertTrue(e["platform-application"])
        self.assertTrue(e["com.apple.private.security.no-container"])
        self.assertTrue(e["com.apple.private.persona-mgmt"])  # N3: spawning ifizbox-helper as root

    def test_paid_entitlements(self):
        """F57 (Paid.swift): the Keychain group for payment secrets, the UDID key, and Face ID's usage string."""
        with open(os.path.join(HERE, "entitlements.plist"), "rb") as f:
            e = plistlib.load(f)
        self.assertEqual(e["keychain-access-groups"], ["com.ryha.ifizbox"])
        self.assertEqual(e["com.apple.private.MobileGestalt.AllowedProtectedKeys"], ["UniqueDeviceID"])
        with open(os.path.join(HERE, "Info.plist"), "rb") as f:
            self.assertIn("Face ID", plistlib.load(f)["NSFaceIDUsageDescription"])

    def test_own_keychain_group(self):
        """B233: every secret iFizBox adds to the Keychain goes in its own group (OwnKeychain.scoped), and the stores
        read without a prompt are moved there at launch (OwnKeychain.moveAll)."""
        src = os.path.join(HERE, "Sources")
        for name in ("SignStore.swift", "ASC.swift", "Account.swift", "Paid.swift", "SignBridge.swift"):
            with open(os.path.join(src, name)) as f:
                text = f.read()
            adds = re.findall(r"SecItemAdd\(([^\n]*)", text)
            self.assertTrue(adds, name)
            for a in adds:
                self.assertTrue(a.startswith("add as") or a.startswith("OwnKeychain.scoped("), f"{name}: SecItemAdd({a}")
            assigns = re.findall(r"(?:var|let) add\b[^=\n]*=\s*(.*)\n", text)
            self.assertTrue(assigns or all(a.startswith("OwnKeychain.scoped(") for a in adds), name)
            for a in assigns:
                self.assertTrue(a.startswith("OwnKeychain.scoped("), f"{name}: add = {a}")
        with open(os.path.join(src, "OwnKeychain.swift")) as f:
            own = f.read()
        body = own[own.index("static func moveAll()"):own.index("static func entitlement(")]
        for q in ("SignStore.p12Query", "SignStore.identityQueries()", "ASC.query", "AccountKey.query", "ReviewToken.query"):
            self.assertIn(q, body)
        with open(os.path.join(src, "SignBridge.swift")) as f:
            self.assertIn("OwnKeychain.moveAll()", f.read())

    def test_daemon_entitlements(self):
        with open(os.path.join(HERE, "daemon/entitlements.plist"), "rb") as f:
            e = plistlib.load(f)
        self.assertEqual(e[mkdeb.NOTIFY_ENTITLEMENT], ["com.ryha.ifizbox"])

    def test_helper_entitlements(self):
        """N6: the helper's signing entitlements keep it out of the sandbox (else palera1n SIGKILLs it)."""
        with open(os.path.join(HERE, "helper/entitlements.plist"), "rb") as f:
            e = plistlib.load(f)
        self.assertTrue(any(e.get(k) is True for k in mkdeb.UNSANDBOXED))

    def test_local_notifications_key(self):
        """N6: without SBAppUsesLocalNotifications iOS keeps no notification permission for a /Applications app."""
        with open(os.path.join(HERE, "Info.plist"), "rb") as f:
            self.assertIs(plistlib.load(f).get("SBAppUsesLocalNotifications"), True)

    def test_version_file(self):
        with open(os.path.join(HERE, "VERSION")) as f:
            self.assertRegex(f.read().strip(), r"^\d+\.\d+\.\d+$")


# B770: the jailbreak widget extension as built. iOS 15 launches it whatever its MinimumOSVersion says (uicache registers
# every PlugIns/ appex), so it must load there.
WIDGET = os.path.join(HERE, "build", "root", "var", "jb", "Applications", brand.NAME + ".app", "PlugIns",
                      brand.NAME + "Widget.appex", brand.NAME + "Widget")


def widget_built():
    """The built appex is there and newer than the widget's sources (else a stale build would be tested)."""
    if not os.path.exists(WIDGET):
        return False
    d = os.path.join(HERE, "widget")
    return os.path.getmtime(WIDGET) >= max(os.path.getmtime(os.path.join(d, f)) for f in os.listdir(d)
                                           if f.endswith((".swift", ".sh", ".h")))


def load_commands(path):
    """(command, its bytes) for each load command of a thin 64-bit Mach-O."""
    with open(path, "rb") as f:
        b = f.read()
    off = 32
    for _ in range(struct.unpack_from("<I", b, 16)[0]):
        cmd, size = struct.unpack_from("<II", b, off)
        yield cmd, b[off:off + size]
        off += size


def entry_symbol(path):
    """The imported function a thin 64-bit Mach-O starts in (its stub's name), or None when it starts in its own code."""
    base = entry = None
    for cmd, data in load_commands(path):
        if cmd == 0x19 and data[8:24].rstrip(b"\0") == b"__TEXT":  # LC_SEGMENT_64
            base = struct.unpack_from("<Q", data, 24)[0]
        elif cmd == 0x80000028:  # LC_MAIN
            entry = struct.unpack_from("<Q", data, 8)[0]
    out = subprocess.run([shutil.which("llvm-objdump"), "--macho", "--indirect-symbols", path],
                         capture_output=True, text=True, check=True).stdout
    stubs = {int(a, 16): name for a, name in re.findall(r"^(0x[0-9a-f]+)\s+\d+\s+(\S+)$", out, re.M)}
    return stubs.get(base + entry)


# B782: iOS 27 traps a widget that starts in its own main (ExtensionFoundation's _EXRunningExtension, never set up);
# Xcode links every app extension with -e _NSExtensionMain. Both builds' appex.
@unittest.skipUnless(widget_built() and shutil.which("llvm-objdump"), "no fresh widget build, or no llvm-objdump")
class WidgetEntry(unittest.TestCase):
    def test_starts_in_nsextensionmain(self):
        sideload = os.path.join(HERE, "build", "ipa", brand.NAME + ".app", "PlugIns", brand.NAME + "Widget.appex",
                                brand.NAME + "Widget")
        for name, path in (("jailbreak", WIDGET), ("sideload", sideload)):
            with self.subTest(name):
                self.assertEqual(entry_symbol(path), "_NSExtensionMain")


@unittest.skipUnless(widget_built(), "native/build has no fresh .deb (tools/check.sh builds it where the toolchain is)")
class WidgetOnIOS15(unittest.TestCase):
    def test_appintents_is_weak(self):
        """AppIntents is iOS 16+: a strong link is dyld's "Library not loaded" at every launch on iOS 15."""
        strong = []
        for cmd, data in load_commands(WIDGET):
            if cmd in (0xC, 0x8000001F):  # LC_LOAD_DYLIB, LC_REEXPORT_DYLIB (weak is 0x80000018)
                name = data[struct.unpack_from("<I", data, 8)[0]:].split(b"\0")[0].decode()
                if re.search(r"/_?AppIntents(_\w+)?\.framework/", name):
                    strong.append(name)
        self.assertEqual(strong, [])

    def test_built_for_ios_15(self):
        """Built for a later iOS, the newer SwiftUI and WidgetKit symbols are strong: "Symbol not found" at launch."""
        minos = [struct.unpack_from("<I", d, 12)[0] >> 16 for c, d in load_commands(WIDGET) if c == 0x32]
        self.assertEqual(minos, [15])


if __name__ == "__main__":
    unittest.main()
