// F601: the app's own log, the shell's half of Settings > Console Logs > Share All Logs (the page keeps its half,
// web/app/core/applog.js, and merges the two by time). One file in the app's container, Library/Application
// Support/ifizbox/applog.txt, kept across launches: each line "<ISO time> <text>". Past `cap` bytes the oldest half goes.
// What writes here: each launch (App.swift), bridge calls that fail or take longer than 5 s and the steps of the
// signing, install and helper calls (Bridge.swift), and every DeviceLog line (Sideload.swift: installs, the server).
//
//   app.log -> {text}                      the file, oldest first
//   app.shareLog {name, text} -> {shared}  `text` as a .txt named `name`, in the share sheet (both builds)
import UIKit

enum AppLog {
    static let cap = 1_000_000
    private static let queue = DispatchQueue(label: "ifizbox.applog")
    static let file: URL = {
        // a folder of its own: the jailbreak app may have no container, and then this is the shared ~/Library
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("ifizbox", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("applog.txt")
    }()
    private static let stamp: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    // From any queue. A line's own newlines become continuation lines (indented), as the page's are.
    static func write(_ text: String) {
        let at = Date()
        queue.async {
            let line = stamp.string(from: at) + " " + text.replacingOccurrences(of: "\n", with: "\n    ") + "\n"
            guard let data = line.data(using: .utf8) else { return }
            if let h = try? FileHandle(forWritingTo: file) {
                defer { try? h.close() }
                let end = (try? h.seekToEnd()) ?? 0
                try? h.write(contentsOf: data)
                if end + UInt64(data.count) > UInt64(cap) { trim() }
            } else {
                try? data.write(to: file, options: .atomic)
            }
        }
    }

    // The newest half, from a line's start.
    private static func trim() {
        guard let all = try? Data(contentsOf: file), all.count > cap / 2 else { return }
        var tail = all.suffix(cap / 2)
        if let nl = tail.firstIndex(of: UInt8(ascii: "\n")) { tail = tail[tail.index(after: nl)...] }
        try? Data(tail).write(to: file, options: .atomic)
    }

    static func read() -> String {
        queue.sync { (try? String(contentsOf: file, encoding: .utf8)) ?? "" }
    }

    static func launched() {
        let info = Bundle.main.infoDictionary ?? [:]
        write("launch \(Brand.name) \(info["CFBundleShortVersionString"] ?? "?") (\(info["CFBundleVersion"] ?? "?")), "
              + "\(AppMode.current.rawValue), iOS \(UIDevice.current.systemVersion), jailbreak \(Jailbreak.type)")
    }

    // The calls whose start and end are logged (signing, installs, apt through the helper); every other call only
    // when it fails or is slow.
    static func isStep(_ method: String) -> Bool {
        ["signing.", "library.install", "idevice.install", "helper.", "ipa.install", "share.ipaInstall"].contains { method.hasPrefix($0) }
    }
    static let slow: TimeInterval = 5

    // Bridge.swift's reply, wrapped: what this call's answer says in the log.
    static func watch(_ method: String, _ reply: @escaping (Any?, String?) -> Void) -> (Any?, String?) -> Void {
        guard method != "app.log", method != "app.shareLog" else { return reply }
        let t0 = Date()
        let step = isStep(method)
        if step { write("bridge \(method) started") }
        return { value, error in
            let ms = Int(Date().timeIntervalSince(t0) * 1000)
            if let error = error { write("bridge \(method) failed after \(ms) ms: \(error)") }
            else if step || (Double(ms) > slow * 1000 && !method.hasPrefix("ui.")) { write("bridge \(method) answered after \(ms) ms") }
            reply(value, error)
        }
    }

    static func register(_ b: Bridge) {
        b.on("app.log") { c in
            DispatchQueue.global(qos: .userInitiated).async { c.reply(["text": read()], nil) }
        }
        b.on("app.shareLog") { c in share(c) }
    }

    private static func share(_ c: Bridge.Call) {
        let text = c.params["text"] as? String ?? ""
        var name = (c.params["name"] as? String ?? "\(Brand.name) Logs.txt")
            .components(separatedBy: CharacterSet(charactersIn: "/:\\")).joined(separator: "-")
        if !name.hasSuffix(".txt") { name += ".txt" }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("applog-\(UUID().uuidString)", isDirectory: true)
        let out = dir.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try Data(text.utf8).write(to: out)
        } catch { return c.reply(nil, "internal: \(error.localizedDescription)") }
        DispatchQueue.main.async {
            guard let top = MyIPAs.topController() else { return c.reply(nil, "internal: no window to show the share sheet in") }
            let vc = UIActivityViewController(activityItems: [out], applicationActivities: nil)
            vc.completionWithItemsHandler = { _, done, _, _ in
                DispatchQueue.global().asyncAfter(deadline: .now() + 60) { try? FileManager.default.removeItem(at: dir) }
                c.reply(["shared": done], nil)
            }
            if let pop = vc.popoverPresentationController {
                pop.sourceView = top.view
                pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY, width: 1, height: 1)
            }
            top.present(vc, animated: true)
        }
    }
}
