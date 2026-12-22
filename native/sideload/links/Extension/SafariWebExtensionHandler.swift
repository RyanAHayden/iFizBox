// F600a: the Safari extension's native half. background.js asks it (browser.runtime.sendNativeMessage) for the map
// the app writes to the App Group (LinksBridge, native/sign/LinkMap.swift) and gets linkmap.json back as it is:
// {"apps": {"<bundle id>": {"domains": [...], "schemes": [...]}}}. Each request also notes the time in the App Group,
// so the app can tell the extension is on (links.status seen).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    // B693: the brand's App Group, or the first of this signature's when the user's signer gave others (the app's
    // LinksBridge.group picks the same: LinkMap.group)
    static let group: String = {
        let preferred = "group.com.ryha.ifizbox"
        let groups = entitlement("com.apple.security.application-groups") as? [String] ?? []
        return groups.contains(preferred) ? preferred : groups.first { !$0.isEmpty && !$0.contains("*") } ?? preferred
    }()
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

    // The running signature's entitlement (SecTask, looked up at run time: not in the iOS SDK's headers; OwnKeychain's)
    static func entitlement(_ key: String) -> Any? {
        typealias Create = @convention(c) (CFAllocator?) -> UnsafeMutableRawPointer?
        typealias Copy = @convention(c) (UnsafeMutableRawPointer, CFString, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFTypeRef>?
        guard let h = dlopen(nil, RTLD_NOW), let c = dlsym(h, "SecTaskCreateFromSelf"), let v = dlsym(h, "SecTaskCopyValueForEntitlement")
        else { return nil }
        let create = unsafeBitCast(c, to: Create.self), copy = unsafeBitCast(v, to: Copy.self)
        guard let task = create(nil) else { return nil }
        defer { Unmanaged<CFTypeRef>.fromOpaque(task).release() }
        return copy(task, key as CFString, nil)?.takeRetainedValue()
    }
}
