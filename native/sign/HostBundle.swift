// F552: the host app of a guest. iFizBox run inside LiveContainer shares its process, so the executable the process
// started from is the host's, in the host's own .app, while Bundle.main is the guest's. When the host has no record
// of signing (it came from a computer or another app), signing.resign for its bundle ID adopts it: the record's url
// is `url` and Re-sign makes the IPA from that bundle on the phone (SelfIPA), as it does for iFizBox itself.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
#if canImport(MachO)
import MachO
#endif

enum HostBundle {
    static let url = "host:bundle"

    // LiveContainer's bundle ID, with a free profile's team suffix (the page's HOST_ID, web/app/renewlink.js).
    static func isHostID(_ id: String) -> Bool {
        let l = id.lowercased()
        return l == "com.kdt.livecontainer" || l.hasPrefix("com.kdt.livecontainer.")
    }

    // The running process's executable path, which in a guest is the host's.
    static func executablePath() -> String? {
        #if os(Linux)
        return nil // the unit tests pass the path in
        #else
        // F576: LiveContainer answers _NSGetExecutablePath with the guest's path, so ask the kernel for the process's own.
        var pid = [CChar](repeating: 0, count: 4096)
        typealias PidPath = @convention(c) (Int32, UnsafeMutableRawPointer?, UInt32) -> Int32
        if let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "proc_pidpath") { // RTLD_DEFAULT
            let f = unsafeBitCast(sym, to: PidPath.self)
            if f(getpid(), &pid, UInt32(pid.count)) > 0 { return String(cString: pid) }
        }
        var size: UInt32 = 0
        _ = _NSGetExecutablePath(nil, &size)
        var buf = [CChar](repeating: 0, count: Int(size))
        guard _NSGetExecutablePath(&buf, &size) == 0 else { return nil }
        return String(cString: buf)
        #endif
    }

    // The .app folder holding `executable`, or nil.
    static func appFolder(of executable: String) -> URL? {
        let dir = URL(fileURLWithPath: executable).resolvingSymlinksInPath().deletingLastPathComponent()
        return dir.pathExtension == "app" ? dir : nil
    }

    // The host's bundle when this process is a guest of a LiveContainer whose bundle ID is `bundleID`: the executable's
    // .app is not Bundle.main and its Info.plist names `bundleID`. nil otherwise (not a guest, or another app).
    static func bundle(for bundleID: String, main: URL = Bundle.main.bundleURL, executable: String? = executablePath()) -> URL? {
        guard isHostID(bundleID), let exe = executable, let app = appFolder(of: exe),
              app.standardizedFileURL.path != main.resolvingSymlinksInPath().standardizedFileURL.path,
              let info = NSDictionary(contentsOf: app.appendingPathComponent("Info.plist")),
              info["CFBundleIdentifier"] as? String == bundleID else { return nil }
        return app
    }

    // The record for the host as it is installed: nothing signed yet (no expiry), the bundle ID kept, no IPA kept.
    static func record(bundleID: String, app: URL, now: Date = Date()) -> SignedRecord? {
        guard let info = NSDictionary(contentsOf: app.appendingPathComponent("Info.plist")) else { return nil }
        let name = (info["CFBundleDisplayName"] as? String) ?? (info["CFBundleName"] as? String) ?? "LiveContainer"
        let version = (info["CFBundleShortVersionString"] as? String) ?? (info["CFBundleVersion"] as? String) ?? ""
        var o = SignOptions()
        o.keepBundleID = true
        return SignedRecord(bundleID: bundleID, originalBundleID: bundleID, name: name, version: version, url: url,
                            signed: now, expires: nil, options: o.stored)
    }
}
