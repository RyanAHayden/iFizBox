// F600a: the Safari extension's native half. background.js asks it (browser.runtime.sendNativeMessage) for the map
// the app writes to the App Group (LinksBridge, native/sign/LinkMap.swift) and gets linkmap.json back as it is:
// {"apps": {"<bundle id>": {"domains": [...], "schemes": [...]}}}. Each request also notes the time in the App Group,
// so the app can tell the extension is on (links.status seen).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    static let group = "group.com.ryha.ifizbox"
    static let messageKey = "message" // SafariServices' SFExtensionMessageKey

    func beginRequest(with context: NSExtensionContext) {
        let defaults = UserDefaults(suiteName: Self.group)
        defaults?.set(Date().timeIntervalSince1970, forKey: "ifizbox.links.seen")
        var map: Any = ["apps": [String: Any]()]
        if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.group),
           let d = try? Data(contentsOf: dir.appendingPathComponent("linkmap.json")),
           let j = try? JSONSerialization.jsonObject(with: d) {
            map = j
        }
        let reply = NSExtensionItem()
        reply.userInfo = [Self.messageKey: map]
        context.completeRequest(returningItems: [reply], completionHandler: nil)
    }
}
