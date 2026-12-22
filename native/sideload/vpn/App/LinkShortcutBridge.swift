// Link Shortcuts (web/app/core/linkshortcuts.js): a re-signed app's site links open in Safari, so a share-sheet Shortcut
// rewrites them to the app's own URL scheme. Nothing of ours runs in it: the app only hands the signed file over.
//   linkshortcut.add {key}  that Shortcut (web/shortcuts, tools/shortcuts/sign.sh) in a share sheet, where Shortcuts
//                           opens it on Add Shortcut: {opened} when the sheet closes
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import UIKit

enum LinkShortcutBridge {
    /// key -> the signed file's name (and the name Shortcuts gives it); the same keys as core/linkshortcuts.js
    static let files: [String: String] = [
        "open-in-youtube": "Open in YouTube",
    ]

    static func register(_ b: Bridge) {
        b.on("linkshortcut.add") { c in
            if AppMode.current == .jailbreak { return Apt.reply(c, nil, "unavailable: link Shortcuts are for the sideload app") }
            guard let key = c.params["key"] as? String, let name = files[key] else { return Apt.reply(c, nil, "bad_params: key") }
            DispatchQueue.main.async { add(c, name) }
        }
    }

    private static func add(_ c: Bridge.Call, _ name: String) {
        guard let file = Bundle.main.url(forResource: name, withExtension: "shortcut", subdirectory: "web/shortcuts") else {
            return c.reply(nil, "missing: \(name) isn't in this build")
        }
        guard let top = MyIPAs.topController() else { return c.reply(nil, "no screen to show the share sheet on") }
        let vc = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        vc.completionWithItemsHandler = { type, done, _, _ in
            LocalVPN.log("\(name) Shortcut: share sheet \(done ? "sent to \(type?.rawValue ?? "?")" : "closed")")
            c.reply(["opened": done], nil)
        }
        if let pop = vc.popoverPresentationController {
            pop.sourceView = top.view
            pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY, width: 1, height: 1)
        }
        top.present(vc, animated: true)
    }
}
