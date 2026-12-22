// Open Links in Apps: linkmap.json written into the App Group, which the Safari extension reads.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum LinksMapFile {
    static func write(_ map: [String: AppLinks]) {
        guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: LinksBridge.group) else { return }
        // B697a: each app's display name (its record's) and a small icon, for the extension's Open banner
        let names = Dictionary(Sideload.records().map { ($0.bundleID, $0.name) }, uniquingKeysWith: { a, _ in a })
        var icons = [String: Data]()
        for id in map.keys { icons[id] = LinkBadge.icon(id) } // on LinksBridge's queue, never the main thread
        try? LinkBadge.json(map, names: names, icons: icons).write(to: dir.appendingPathComponent(LinkMap.file), options: .atomic)
    }
}
