"""B741: removing the staged IPA is cleanup after a step, so it must not take that step's name: watched's FAILED
line names the step the install stopped in. The real Watch, watched and removeStaged, built on Linux over a stand-in
session."""
import os
import shutil
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.normpath(os.path.join(HERE, "..", "..")))

from test_sign import toolchain  # noqa: E402
import awakerun  # noqa: E402
import disktmp  # noqa: E402

STANDIN = """
import Foundation
struct Failure: Error, LocalizedError { let code: String, text: String; var errorDescription: String? { text } }
var logged: [String] = []
var afcRefused = false
func adapter_close(_ a: OpaquePointer) -> OpaquePointer? { nil }
func adapter_free(_ a: OpaquePointer) {}
func idevice_error_free(_ e: OpaquePointer) {}
func afc_remove_path(_ c: OpaquePointer?, _ p: String) -> OpaquePointer? { nil }
func afc_client_free(_ c: OpaquePointer?) {}
enum HereRecheck { enum CopyQuiet { static let ceiling: TimeInterval = 60 } }
enum AppFront { static var now: Bool { true } }
final class Session {
    let watch: IDevice.Watch
    init(_ w: IDevice.Watch) { watch = w }
    func afc() throws -> OpaquePointer? {
        watch.begin("connecting to AFC", IDevice.Limit.service)
        if afcRefused { throw Failure(code: "afc_failed", text: "no AFC") }
        return OpaquePointer(bitPattern: 1)
    }
}
"""

CASES = """
func check(_ ok: Bool, _ what: String) { if !ok { print("failed: \\(what)\\n" + logged.joined(separator: "\\n")); exit(1) } }
for refused in [false, true] {
    afcRefused = refused
    logged = []
    var limit: TimeInterval = 0
    do {
        try IDevice.watched("install") { (w: IDevice.Watch) -> Void in
            w.begin("copying the IPA to iOS (AFC)", IDevice.Limit.upload)
            IDevice.removeStaged("x.ipa", session: Session(w), watch: w)
            limit = w.now.limit
            throw Failure(code: "cancelled", text: "Cancelled")
        }
        check(false, "watched throws")
    } catch {}
    check(logged.contains { $0.hasPrefix("install: FAILED at copying the IPA to iOS (AFC) after ") },
          "the FAILED line names the stopped step, AFC refused: \\(refused)")
    check(limit == IDevice.Limit.upload, "the stopped step keeps its limit")
    check(logged.contains("step: connecting to AFC (limit 20 s)"), "the cleanup still logs its own steps")
}
print("all passed")
"""


def block(src, start):
    """The declaration starting at the line `start`, to the closing brace at the same indent."""
    i = src.index(start)
    indent = start[:len(start) - len(start.lstrip())]
    end = "\n" + indent + "}\n"
    return src[i:src.index(end, i) + len(end)]


@unittest.skipUnless(toolchain(), "no Swift toolchain (SWIFT_TOOLCHAIN or swiftc on PATH): the FAILED step not tested")
class FailedStep(unittest.TestCase):
    def test_cleanup_keeps_the_stopped_steps_name(self):
        with open(os.path.join(HERE, "IDevice.swift")) as f:
            src = f.read()
        parts = [block(src, start) for start in (
            "    enum Limit {\n",
            "    final class Watch {\n",
            "    private final class Outcome<T> {\n",
            "    static func watched<T>(",
            "    private static func removeStaged(",
        )]
        code = "".join(parts).replace("private static func removeStaged", "static func removeStaged")
        tmp = disktmp.build_dir("ifizbox-failedstep-")
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        main = os.path.join(tmp, "main.swift")
        with open(main, "w") as f:
            f.write(STANDIN
                    + "enum IDevice {\n    static let libraryLogStarted = true\n"
                    + "    static func ilog(_ s: String) { logged.append(s) }\n    static func relayLibraryLog() {}\n"
                    + code + "}\n" + CASES)
        env = disktmp.swift_env(dict(os.environ), tmp)
        # The ubuntu toolchain wants libncurses.so.6; Arch has only the wide one (as native/build.sh does).
        if os.path.exists("/usr/lib/libncursesw.so.6") and not os.path.exists("/usr/lib/libncurses.so.6"):
            shim = os.path.join(tmp, "libshim")
            os.makedirs(shim)
            os.symlink("/usr/lib/libncursesw.so.6", os.path.join(shim, "libncurses.so.6"))
            env["LD_LIBRARY_PATH"] = ":".join(p for p in (shim, env.get("LD_LIBRARY_PATH")) if p)
        binary = os.path.join(tmp, "failedstep")
        r = awakerun.run([toolchain(), "-swift-version", "5", "-module-cache-path", os.path.join(tmp, "modules"),
                          main, "-o", binary], 600, text=True, env=env)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-4000:])
        out = awakerun.run([binary], 300, text=True, env=env)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("all passed", out.stdout)


if __name__ == "__main__":
    unittest.main()
