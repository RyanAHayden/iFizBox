// Stand-ins for what RestoreBack.swift uses of the app, so ../../test_restoreback.py runs it on Linux.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum UIApplication {
    static let didEnterBackgroundNotification = Notification.Name("background")
    static let willEnterForegroundNotification = Notification.Name("foreground")
    static let didBecomeActiveNotification = Notification.Name("active")
}

/// The phone, as the harness sets it.
enum Phone {
    static var front = true
    static var active = true      // takes touches: false for a moment on the way back in front
    static var installing = false // an install, download or signing goes on
    static var tunnelUp = false   // ours
    static var otherVPN = true
    static var runs = 0           // back runs
    static var midLook: (() -> Void)? // once, while a look reads the phone, after it read where the app is
    static let waits = DispatchSemaphore(value: 0) // signalled by a look that is about to wait, the app in front
}

enum LocalVPN {
    enum Path {
        static func online() -> Bool { true }
        static func described() -> String { Phone.waits.signal(); return "wifi" } // only a waiting look asks
    }
    static var restore: Bool { true }
    static func log(_ s: String) {}
    static func otherVPNUp() -> Bool { Phone.otherVPN }
    static func waiting() -> Bool {
        if let f = Phone.midLook { Phone.midLook = nil; f() }
        return Phone.installing
    }
    static func busy() -> Bool { Phone.installing }
    static func state() -> (down: Bool, replaced: Bool)? { (!Phone.tunnelUp && !Phone.installing, false) }
    static func withNoStart<T>(_ f: () -> T) -> T { f() }
    static func withNoStart(before t: Date, _ f: () -> Void) { f() }
    static func tunnelAddresses() -> [String] { [] }
    static func tunnelList(_ t: [String]) -> String { "none" }
}

enum IDevice { enum AppFront { static var now: Bool { Phone.front } } }
enum RestoreShortcut { static let shortcutName = "restore" }
enum CellularShortcut { static var running: Bool { false } }
enum CellularShortcutBridge { static func active() -> Bool { Phone.front && Phone.active } }
enum RestoreShortcutBridge {
    static func back() -> (error: String?, text: String?) { Phone.runs += 1; return (nil, nil) }
}
