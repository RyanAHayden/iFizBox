// F614: the free Apple ID stays signed in across launches. The developer portal's token, its adsid, the team and the
// expiry, as the page's JSON (web/app/signing/freekeep.js). Never the password.
//   freeid.keepSession {value}  keeps it (replacing the one kept)
//   freeid.session              -> the kept JSON, or null
//   freeid.dropSession          forgets it (signing.remove does too)
// Keychain, this device only (never in a backup), readable after the first unlock. Sideload build only (SignBridge.run).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import Security

enum FreeSession {
    static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "com.ryha.ifizbox.freeid",
         kSecAttrAccount as String: "session"]
    }

    static func read() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func write(_ value: String) throws {
        drop() // added again, so it lands in our own group with this accessibility
        var add = OwnKeychain.scoped(query)
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let st = SecItemAdd(add as CFDictionary, nil)
        guard st == errSecSuccess else { throw SignError("keychain", "The sign-in couldn't be kept (\(st)).") }
    }

    static func drop() { SecItemDelete(query as CFDictionary) }

    static func register(_ b: Bridge) {
        b.on("freeid.keepSession") { c in
            SignBridge.run(c) {
                guard let v = c.params["value"] as? String, !v.isEmpty else { throw SignError("keychain", "Nothing to keep.") }
                try write(v)
                return true
            }
        }
        b.on("freeid.session") { c in SignBridge.run(c) { read() ?? NSNull() } }
        b.on("freeid.dropSession") { c in SignBridge.run(c) { drop(); return true } }
    }
}
