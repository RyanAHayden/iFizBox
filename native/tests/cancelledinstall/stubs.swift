// B822: just enough of what Sideload.swift's record-writing functions call, for native/test_cancelled_install.py.
// Nothing here decides what gets recorded: that is the source's own code (Extracted.swift).
import Foundation

struct Brand { static let name = "App" }

struct SignedApp { let bundleID: String, originalBundleID: String, name: String, version: String }

struct SignedRecord: Codable, Equatable {
    let bundleID: String, originalBundleID: String, name: String, version: String, url: String
    var sha256: String? = nil
}

enum SignedRecords {
    static func adding(_ r: SignedRecord, to list: [SignedRecord]) -> [SignedRecord] {
        list.filter { $0.bundleID != r.bundleID } + [r]
    }
}

enum Sideload {
    struct Failed: Error { let text: String }
    static var stored: [SignedRecord] = []
    static var dropped: [String] = []
    static let servedGrace: TimeInterval = 0, frozenGrace: TimeInterval = 0
    static func records() -> [SignedRecord] { stored }
    static func saveRecords(_ list: [SignedRecord]) { stored = list }
    static func reschedule() {}
    static func dropOriginal(_ bid: String, sha256: String?) { dropped.append(sha256 ?? "") }
    static func size(_ u: URL) -> String { "1 MB" }
    static func yieldPageHold(_ still: () -> Bool) {}
    static func hostAfterFreeze(_ output: URL, remote: String, app: SignedApp, state: HostFallback, job: SignJob?,
                                note: @escaping (String) -> Void, done: @escaping (Bool) -> Void) {}
    final class HostFallback {
        var hosting = false
        init(hold: InstallPrompt.Awake) {}
        func finish() {}
    }
}

enum SignBridge { static let queue = DispatchQueue.main }
enum Workspace { static func isInstalled(_ id: String) -> Bool? { nil } } // iOS 27: no answer for any app
enum BackgroundCheck { static func appHandedOff(ids: [String], version: String) {} }

final class Once {
    private var done = false
    func first() -> Bool { defer { done = true }; return !done }
}

final class SignJob {
    static let cancelledError = Sideload.Failed(text: "cancelled")
    private(set) var cancelled = false
    private var handlers: [() -> Void] = []
    func onCancel(_ f: @escaping () -> Void) { handlers = [f] }
    func cancel() { cancelled = true; handlers.forEach { $0() } }
    func end() { handlers = [] }
}

final class InstallServer {
    struct Route {
        enum Body { case file(URL) }
        let type: String, body: Body, log: (String) -> Void, onServed: () -> Void
        var note: ((String) -> Void)? = nil
        var onFrozen: (((from: Date, to: Date)) -> Void)? = nil
        init(type: String, body: Body, log: @escaping (String) -> Void, onServed: @escaping () -> Void) {
            self.type = type; self.body = body; self.log = log; self.onServed = onServed
        }
    }
    var route: Route?
    func serve(_ path: String, _ r: Route) { route = r }
    func remove(_ path: String) {}
    func cancel(_ path: String) {}
    func asked(_ path: String, since: Date) -> Bool { false }
}

enum InstallPrompt {
    final class Awake {
        init(bundleID: String, name: String) {}
        func start() {}
        func over() {}
        func end() {}
        func slept(from: Date) -> Bool { false }
    }
    static func heard(_ bid: String, hold: Awake) {}
    static func end(_ bid: String, link: URL) {}
    static func open(_ link: URL, bundleID: String, name: String, hold: Awake, _ done: @escaping (Bool) -> Void) { done(true) }
}

enum InstallLog {
    static func reset(_ b: String) {}
    static func say(_ b: String, _ s: String) {}
}

enum Handoff {
    static func reset(_ b: String) {}
    static func served(_ b: String) {}
}

enum CloseForUpdate {
    struct Hosted {
        let link: URL, status: URL?, record: SignedRecord, server: String, at: Date, life: TimeInterval
        var age: TimeInterval { 0 }
    }
    static var hosted: Hosted?
    static let reuseSpare: TimeInterval = 30
    static func reusable(_ r: SignedRecord, server: String) -> Hosted? { nil }
    static func inFront(idle: (() -> Void)?, _ go: () -> Void) { go() }
    static func afterPrompt(_ h: Hosted, app: SignedApp?) {}
}

struct UIApplication {
    static let shared = UIApplication()
    func open(_ u: URL) {}
}

final class HostUpload {
    private let done: (Result<[String: Any], Error>) -> Void
    init(_ file: URL, server: String, app: SignedApp, _ done: @escaping (Result<[String: Any], Error>) -> Void) { self.done = done }
    func start() { done(.success(["itms": "itms-services://x", "expiresIn": 600.0])) }
    func cancel() {}
}
