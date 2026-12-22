// F600a: what the Safari extension (native/sideload/links/) needs to open a re-signed app's site links in the app. A
// re-signed app loses its universal links (the site's apple-app-site-association names only the vendor's team ID),
// but its own URL schemes still open it. The signer reads both from the original app (its applinks: domains and its
// CFBundleURLTypes), the app keeps them per bundle ID, and writes linkmap.json to the App Group for the extension.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

struct AppLinks: Codable, Equatable {
    var domains: [String] = [] // "www.youtube.com", "*.example.com" (applinks: without the prefix or ?mode=)
    var schemes: [String] = [] // lowercased, the app's own (no ifizbox- callback)
    var usable: Bool { !domains.isEmpty && !schemes.isEmpty }
}

enum LinkMap {
    static let file = "linkmap.json"

    // The original app's links: its signature's associated domains (applinks: only) and its Info.plist's URL schemes.
    static func links(entitlements: [String: Any]?, info: [String: Any]) -> AppLinks {
        var domains = [String]()
        for d in (entitlements?["com.apple.developer.associated-domains"] as? [Any] ?? []).compactMap({ $0 as? String })
        where d.lowercased().hasPrefix("applinks:") {
            let host = String(d.dropFirst("applinks:".count).split(separator: "?", maxSplits: 1).first ?? "").lowercased()
            if !host.isEmpty, !domains.contains(host) { domains.append(host) }
        }
        var schemes = [String]()
        for s in (info["CFBundleURLTypes"] as? [[String: Any]] ?? []).flatMap({ $0["CFBundleURLSchemes"] as? [Any] ?? [] })
            .compactMap({ ($0 as? String)?.lowercased() })
        where !s.isEmpty && !s.hasPrefix("ifizbox") && !["http", "https"].contains(s) && !schemes.contains(s) {
            schemes.append(s)
        }
        return AppLinks(domains: domains, schemes: schemes)
    }

    // The map for the installed apps (bundle ID as installed), from what was kept for each; never `own` (iFizBox's IDs).
    static func map(installed: [String], kept: [String: AppLinks], own: [String]) -> [String: AppLinks] {
        var out = [String: AppLinks]()
        for id in installed where !own.contains(id) {
            if let l = kept[id], l.usable { out[id] = l }
        }
        return out
    }

    // linkmap.json: {"apps": {"<bundle id>": {"domains": [...], "schemes": [...]}}}
    static func json(_ map: [String: AppLinks]) -> Data {
        let apps = map.mapValues { ["domains": $0.domains, "schemes": $0.schemes] }
        return (try? JSONSerialization.data(withJSONObject: ["apps": apps], options: [.sortedKeys])) ?? Data("{\"apps\":{}}".utf8)
    }

    // links.status's apps: bundle ID -> its domains
    static func status(_ map: [String: AppLinks]) -> [String: [String]] { map.mapValues(\.domains) }
}
