// SPDX-License-Identifier: GPL-3.0-or-later
// F583: icons kept on the phone. Every icon the shell fetches (net.icon, icon.file) is written to disk under a key made
// from its URL, and AppScheme serves it as ifizbox://app/icon/<key>: the page draws it at once, offline, with no
// pop-in. The web side (web/app/core/appindex.js iconKey) computes the same key and asks here first; on a 404 it
// fetches the network URL, which stores it. Both builds. Only PNG or JPEG bytes the fetch already checked are stored.
import Foundation

enum IconCache {
    // Application Support, not Caches: iOS may empty Caches when space is short, and the icons should survive offline.
    static let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = base.appendingPathComponent("IconCache", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    // Two FNV-1a 32-bit hashes of the URL's UTF-8 bytes (seeds 0x811c9dc5 and 0x9f37782a), 16 hex digits.
    // The same as appindex.js iconKey; the vectors in appindex.test.js pin both.
    static func key(_ url: String) -> String {
        func fnv(_ seed: UInt32) -> String {
            var h = seed
            for b in url.utf8 { h ^= UInt32(b); h = h &* 0x01000193 }
            let s = String(h, radix: 16)
            return String(repeating: "0", count: 8 - s.count) + s
        }
        return fnv(0x811c9dc5) + fnv(0x9f37782a)
    }

    static func isKey(_ s: String) -> Bool {
        s.utf8.count == 16 && s.utf8.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 97 && $0 <= 102) }
    }

    static func store(url: String, data: Data) {
        try? data.write(to: dir.appendingPathComponent(key(url)), options: .atomic)
    }

    // The kept bytes for a key from the page (checked to be one), or nil.
    static func read(key: String) -> Data? {
        guard isKey(key) else { return nil }
        return try? Data(contentsOf: dir.appendingPathComponent(key))
    }
}
