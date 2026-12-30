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

    // B693: the links of apps rules.js knows, by their store bundle ID. An IPA's signature often lost its applinks:
    // domains before it got here (a tweaked build such as YTLite is signed again by its maker), and an app signed before
    // the links were kept has none: these fill in what the kept links lack.
    static let known: [String: AppLinks] = [
        "com.google.ios.youtube": AppLinks(domains: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"], schemes: ["youtube"]),
        "com.atebits.Tweetie2": AppLinks(domains: ["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"], schemes: ["twitter"]),
        "com.burbn.instagram": AppLinks(domains: ["instagram.com", "www.instagram.com"], schemes: ["instagram"]),
        "com.reddit.Reddit": AppLinks(domains: ["reddit.com", "www.reddit.com"], schemes: ["reddit"]),
        "com.spotify.client": AppLinks(domains: ["open.spotify.com"], schemes: ["spotify"]),
        "com.zhiliaoapp.musically": AppLinks(domains: ["tiktok.com", "www.tiktok.com"], schemes: ["snssdk1233"]),
        "com.facebook.Facebook": AppLinks(domains: ["facebook.com", "www.facebook.com", "m.facebook.com"], schemes: ["fb"]),
    ]

    // An app's links: what was kept, plus the `known` ones (under its installed or original bundle ID) it lacks.
    static func filled(_ kept: AppLinks?, ids: [String]) -> AppLinks {
        var l = kept ?? AppLinks()
        guard let k = ids.lazy.compactMap({ known[$0] }).first else { return l }
        l.domains += k.domains.filter { !l.domains.contains($0) }
        l.schemes += k.schemes.filter { !l.schemes.contains($0) }
        return l
    }

    // The map for the installed apps (bundle ID as installed, and the original's), from what was kept for each; never
    // `own` (iFizBox's IDs).
    static func map(installed: [(id: String, original: String)], kept: [String: AppLinks], own: [String]) -> [String: AppLinks] {
        var out = [String: AppLinks]()
        for app in installed where !own.contains(app.id) {
            let l = filled(kept[app.id], ids: [app.id, app.original])
            if l.usable { out[app.id] = l }
        }
        return out
    }

    // B693: the App Group the app and its Safari extension share: the brand's when this signature has it, else the
    // first of the signature's own (a signer whose profile lists other groups gives both the same list, so both pick the
    // same one). `groups`: the running signature's com.apple.security.application-groups.
    static func group(_ groups: [String], preferred: String) -> String {
        groups.contains(preferred) ? preferred : groups.first { !$0.isEmpty && !$0.contains("*") } ?? preferred
    }

    // linkmap.json: {"apps": {"<bundle id>": {"domains": [...], "schemes": [...]}}}
    static func json(_ map: [String: AppLinks]) -> Data {
        let apps = map.mapValues { ["domains": $0.domains, "schemes": $0.schemes] }
        return (try? JSONSerialization.data(withJSONObject: ["apps": apps], options: [.sortedKeys])) ?? Data("{\"apps\":{}}".utf8)
    }

    // links.status's apps: bundle ID -> its domains
    static func status(_ map: [String: AppLinks]) -> [String: [String]] { map.mapValues(\.domains) }
}
