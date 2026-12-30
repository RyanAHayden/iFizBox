// B822: what is recorded as signed after iOS was handed an install link (native/test_cancelled_install.py).
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) { if !ok { failures += 1; print("FAIL: \(what)") } }
func pump() { RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.1)) }

let app = SignedApp(bundleID: "com.a", originalBundleID: "com.a", name: "A", version: "2.0")
let old = SignedRecord(bundleID: "com.a", originalBundleID: "com.a", name: "A", version: "1.0", url: "u1")
let new = SignedRecord(bundleID: "com.a", originalBundleID: "com.a", name: "A", version: "2.0", url: "u2", sha256: "s2")
let other = SignedRecord(bundleID: "com.b", originalBundleID: "com.b", name: "B", version: "1.0", url: "b")
let ipa = URL(fileURLWithPath: NSTemporaryDirectory() + "b822.ipa")

// iOS is handed the local link
func hand(_ before: [SignedRecord]) -> (InstallServer, SignJob) {
    Sideload.stored = before; Sideload.dropped = []
    let server = InstallServer(), job = SignJob()
    Sideload.serveForTest(ipa, server: server, app: app, record: new, job: job)
    pump()
    return (server, job)
}

for before in [[other], [other, old]] {
    let with = before.count == 1 ? "a new app" : "over an earlier record"
    var (server, job) = hand(before)
    check(Sideload.stored == before, "\(with): link handed over, IPA not fetched: records \(Sideload.stored.map { $0.bundleID + " " + $0.version })")
    job.cancel(); pump()
    check(Sideload.stored == before, "\(with): cancelled: records \(Sideload.stored.map { $0.bundleID + " " + $0.version })")
    check(Sideload.dropped == ["s2"], "\(with): cancelled: the staged IPA goes")
    (server, job) = hand(before)
    server.route!.onServed(); pump()
    check(Sideload.stored == [other, new], "\(with): fetched in full: records \(Sideload.stored.map { $0.bundleID + " " + $0.version })")
}

// iFizBox's own update through the Signing Server: nothing is recorded while iOS's prompt is up
Sideload.stored = [old]
Sideload.hostAndOpen(ipa, server: "https://s", app: app, record: new, opened: { _ in }, served: nil)
pump()
check(Sideload.stored == [old], "own update, link handed over: records \(Sideload.stored.map { $0.version })")
#if OWN_UPDATE
Sideload.adoptOwnUpdate(path: Bundle.main.bundlePath, version: "1.0")
check(Sideload.stored == [old], "own update cancelled, the same copy runs on: the earlier record stays")
Sideload.adoptOwnUpdate(path: "/elsewhere", version: "1.0")
check(Sideload.stored == [old], "another version installed some other way: not recorded")
Sideload.hostAndOpen(ipa, server: "https://s", app: app, record: new, opened: { _ in }, served: nil)
pump()
Sideload.adoptOwnUpdate(path: "/elsewhere", version: "2.0")
check(Sideload.stored == [new], "the new copy runs: recorded \(Sideload.stored.map { $0.version })")
#endif

print(failures == 0 ? "all passed" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
