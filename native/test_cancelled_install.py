"""B822: an install cancelled on iOS's own prompt must not leave the app recorded as signed. iOS 27 answers
isInstalled nil for every app (B229), so a record counts only once iOS fetched the IPA in full.

Sideload.swift needs UIKit, so the functions that write the record are cut out of its source and built, unchanged,
against stubs of what they call (native/tests/cancelledinstall/). Without a Swift toolchain that part skips."""
import os
import shutil
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from test_sign import toolchain  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402

SWIFTC = toolchain()

# The functions the harness builds; the optional ones exist only where the source has them
NEEDED = ["private static func serveChecked(", "static func hostAndOpen("]
OPTIONAL = ["static func adoptOwnUpdate(", "static func awaitOwnUpdate("]

# serveChecked is private to its file: this is the way in from main.swift
SERVE = """
    static func serveForTest(_ output: URL, server: InstallServer, app: SignedApp, record: SignedRecord, job: SignJob) {
        serveChecked(output, server: server, remote: "https://s", ipaPath: "/t/app.ipa", link: "itms-services://x",
                     app: app, record: record, log: nil, job: job, opened: { _ in }, served: nil, serving: nil)
    }
"""


def source():
    with open(os.path.join(HERE, "Sources", "Sideload.swift")) as f:
        return f.read()


def function(src, start):
    i = src.index(start)
    end = "\n    }\n"
    return "    " + src[i:src.index(end, i) + len(end)]


class SwiftCancelledInstall(unittest.TestCase):
    @unittest.skipUnless(SWIFTC, "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH)")
    def test_record_waits_for_the_fetch(self):
        tmp = disktmp.build_dir("ifizbox-cancelledinstalltest-")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        src = source()
        cut = [function(src, s) for s in NEEDED] + [function(src, s) for s in OPTIONAL if s in src]
        extracted = os.path.join(tmp, "Extracted.swift")
        with open(extracted, "w") as f:
            f.write("import Foundation\nextension Sideload {\n" + "\n".join(cut) + SERVE + "}\n")
        flags = []
        if "static func adoptOwnUpdate(" in src:
            flags = ["-D", "OWN_UPDATE"]
        binary = os.path.join(tmp, "cancelledinstalltest")
        env = disktmp.swift_env(dict(os.environ), tmp)
        shim = os.path.join(tmp, "libshim")
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = shim + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
        folder = os.path.join(HERE, "tests", "cancelledinstall")
        r = awakerun.run([SWIFTC, "-module-cache-path", os.path.join(tmp, "modules"), *flags, extracted,
                          os.path.join(folder, "stubs.swift"), os.path.join(folder, "main.swift"), "-o", binary],
                         600, text=True, env=env)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-4000:])
        r = awakerun.run([binary], 120, text=True, env={**env, "HOME": tmp}) # its UserDefaults go with tmp
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("all passed", r.stdout)


class Wiring(unittest.TestCase):
    def test_confirm_sheet_cancel_records_nothing(self):
        # The sheet's sign-ahead only signs: the record comes from the route that opens the signed copy
        with open(os.path.join(HERE, "Sources", "SignAhead.swift")) as f:
            self.assertNotIn("saveRecords(", f.read())

    def test_own_update_is_recorded_by_the_new_copy(self):
        src = source()
        self.assertIn("adoptOwnUpdate()", function(src, "static func installedJSON("))

    def test_later_self_install_drops_a_cancelled_updates_record(self):
        for start in ("static func installHere(", "private static func serveChecked("):
            self.assertIn('removeObject(forKey: "ifizbox.ownUpdate")', function(source(), start), start)

    def test_failed_install_restores_what_was_there_before_any_save(self):
        body = function(source(), "static func installHere(")
        self.assertLess(body.index("let hostBefore ="), body.index("saveRecords("))


if __name__ == "__main__":
    unittest.main()
