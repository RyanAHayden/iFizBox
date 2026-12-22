// F600a: the app's half of Open Links in Apps (the Safari extension in ../Extension and ../Resources). The signer hands
// each app's original links over (IPASigner.signedLinks); they are kept per bundle ID in Signing/links.json, and the
// installed apps' go to the App Group's linkmap.json, which the extension reads. Written at launch and each time the
// record of signed apps changes (Sideload.saveRecords). Apps signed before this kept nothing: their IPA kept for
// Re-sign (OriginalIPA) is read once instead.
//   links.status        {available, apps: {"<bundle id>": ["domain", ...]}, seen?}: available false in the jailbreak
//                       build or a build without the extension; seen: when Safari last asked (ISO 8601)
//   links.openSettings  Settings: Safari's extensions page where iOS opens it, else this app's page: {opened: "safari"|"app"}
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import UIKit

enum LinksBridge {
    // B693: the brand's App Group, or the one the user's signer gave instead (LinkMap.group; the extension picks the same)
    static let group = LinkMap.group(OwnKeychain.entitlement("com.apple.security.application-groups") as? [String] ?? [],
                                     preferred: "group.com.ryha.ifizbox")
    static let seenKey = "ifizbox.links.seen"   // the extension's last request (seconds since 1970), App Group defaults
    static var keptURL: URL { SignStore.dir.appendingPathComponent("links.json") }
    private static let queue = DispatchQueue(label: "ifizbox.links")

    static var available: Bool {
        AppMode.current != .jailbreak
            && FileManager.default.fileExists(atPath: Bundle.main.bundleURL.appendingPathComponent("PlugIns/\(Brand.name)Links.appex").path)
    }

    static func register(_ b: Bridge) {
        guard AppMode.current != .jailbreak else {
            b.on("links.status") { c in Apt.reply(c, ["available": false, "apps": [String: Any]()], nil) }
            b.on("links.openSettings") { c in Apt.reply(c, nil, "unavailable: link opening is for the sideload app") }
            return
        }
        IPASigner.signedLinks = { id, links in queue.async { var k = kept(); k[id] = links; save(k) } }
        refresh()
        b.on("links.status") { c in
            queue.async {
                var out: [String: Any] = ["available": available, "apps": available ? LinkMap.status(current()) : [:]]
                if let t = UserDefaults(suiteName: group)?.object(forKey: seenKey) as? Double {
                    out["seen"] = ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: t))
                }
                Apt.reply(c, out, nil)
            }
        }
        b.on("links.openSettings") { c in DispatchQueue.main.async { openSettings(c) } }
    }

    // linkmap.json written again, off the main thread (Sideload.saveRecords calls it)
    static func refresh() {
        guard AppMode.current != .jailbreak else { return }
        queue.async { write(current()) }
    }

    private static func kept() -> [String: AppLinks] {
        (try? Data(contentsOf: keptURL)).flatMap { try? JSONDecoder().decode([String: AppLinks].self, from: $0) } ?? [:]
    }

    private static func save(_ k: [String: AppLinks]) {
        try? JSONEncoder().encode(k).write(to: keptURL, options: .atomic)
        write(current(k))
    }

    // The installed apps' map; an app with nothing kept is read from its kept IPA once (an empty entry when there is none).
    // B693: known apps (LinkMap.known) map without anything kept.
    private static func current(_ given: [String: AppLinks]? = nil) -> [String: AppLinks] {
        var k = given ?? kept()
        let installed = Sideload.records().filter { Workspace.isInstalled($0.bundleID) != false }.map { (id: $0.bundleID, original: $0.originalBundleID) }
        var added = false
        for id in installed.map(\.id) where k[id] == nil {
            k[id] = OriginalIPA.url(id).flatMap { FileManager.default.fileExists(atPath: $0.path) ? try? Inspect.ipa($0).links : nil } ?? AppLinks()
            added = true
        }
        if added { try? JSONEncoder().encode(k).write(to: keptURL, options: .atomic) }
        return LinkMap.map(installed: installed, kept: k, own: [Bundle.main.bundleIdentifier ?? "", SignOptions.selfBundleID])
    }

    private static func write(_ map: [String: AppLinks]) {
        guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return }
        // B697a: each app's display name (its record's) and a small icon, for the extension's Open banner
        let names = Dictionary(Sideload.records().map { ($0.bundleID, $0.name) }, uniquingKeysWith: { a, _ in a })
        var icons = [String: Data]()
        for id in map.keys { icons[id] = DispatchQueue.main.sync { LinkBadge.icon(id) } }
        try? LinkBadge.json(map, names: names, icons: icons).write(to: dir.appendingPathComponent(LinkMap.file), options: .atomic)
    }

    // B702: iOS 18+ moved Safari under Settings > Apps, where "SAFARI" only reaches the Apps list; its bundle ID reaches Safari's page.
    // iOS 15-17 keep the old root pane.
    static func safariSettingsURL(major: Int = ProcessInfo.processInfo.operatingSystemVersion.majorVersion) -> String {
        major >= 18 ? "App-prefs:com.apple.mobilesafari&path=WEB_EXTENSIONS" : "App-prefs:SAFARI&path=WEB_EXTENSIONS"
    }

    private static func openSettings(_ c: Bridge.Call) {
        // Safari > Extensions; iOS may refuse a third-party app's prefs: link, then the app's own page
        guard let safari = URL(string: safariSettingsURL()) else { return }
        UIApplication.shared.open(safari, options: [:]) { ok in
            if ok { return c.reply(["opened": "safari"], nil) }
            guard let app = URL(string: UIApplication.openSettingsURLString) else { return c.reply(nil, "no settings link") }
            UIApplication.shared.open(app, options: [:]) { ok in c.reply(ok ? ["opened": "app"] : nil, ok ? nil : "Settings didn't open") }
        }
    }
}
