// F612: what an Apple TV's Bonjour adverts say, and telling which advert is a paired TV. Pure (Foundation only), so it
// runs on Linux (test_appletv.py). The calls that browse and connect are in Sources/AppleTV.swift.
import Foundation

enum TVAdvert {
    /// A resolved service's TXT record (length-prefixed "key=value" strings) as a dictionary.
    static func txt(_ record: [UInt8]) -> [String: String] {
        var out: [String: String] = [:]
        var i = 0
        while i < record.count {
            let end = i + 1 + Int(record[i])
            if end > record.count { break }
            let pair = String(decoding: record[(i + 1)..<end], as: UTF8.self)
            if let eq = pair.firstIndex(of: "=") { out[String(pair[..<eq])] = String(pair[pair.index(after: eq)...]) }
            i = end
        }
        return out
    }

    /// True when a _remotepairing._tcp advert (its TXT "identifier" and "authTag") is the TV that gave us `altIRK` when
    /// it paired. The identifier changes over time; only the holder of the TV's altIRK can tell its adverts.
    static func matches(altIRK: [UInt8], txt: [String: String]) -> Bool {
        guard altIRK.count == 16, let id = txt["identifier"], let tag = txt["authTag"],
              let want = Data(base64Encoded: tag) else { return false }
        return Array(want) == authTag(altIRK: altIRK, identifier: id)
    }

    /// idevice's compute_auth_tag: SipHash-2-4 of the identifier keyed by altIRK; its first 6 bytes, reversed.
    static func authTag(altIRK: [UInt8], identifier: String) -> [UInt8] {
        let h = sipHash(key: altIRK, Array(identifier.utf8))
        return (0..<6).map { UInt8(truncatingIfNeeded: h >> (8 * (5 - $0))) }
    }

    /// SipHash-2-4 with a 16-byte key. (Swift's own Hasher is seeded per process and can't take a key.)
    /// idevice hashes through Rust's Hasher::write, which adds no length or end marker: plain SipHash of the bytes.
    static func sipHash(key: [UInt8], _ data: [UInt8]) -> UInt64 {
        func word(_ b: ArraySlice<UInt8>) -> UInt64 { b.reversed().reduce(0) { $0 << 8 | UInt64($1) } }
        func rotl(_ x: UInt64, _ n: UInt64) -> UInt64 { x << n | x >> (64 - n) }
        let k0 = word(key[0..<8]), k1 = word(key[8..<16])
        var v0 = k0 ^ 0x736f6d6570736575, v1 = k1 ^ 0x646f72616e646f6d
        var v2 = k0 ^ 0x6c7967656e657261, v3 = k1 ^ 0x7465646279746573
        func round() {
            v0 &+= v1; v1 = rotl(v1, 13) ^ v0; v0 = rotl(v0, 32)
            v2 &+= v3; v3 = rotl(v3, 16) ^ v2
            v0 &+= v3; v3 = rotl(v3, 21) ^ v0
            v2 &+= v1; v1 = rotl(v1, 17) ^ v2; v2 = rotl(v2, 32)
        }
        func block(_ m: UInt64) { v3 ^= m; round(); round(); v0 ^= m }
        let whole = data.count / 8 * 8
        for i in stride(from: 0, to: whole, by: 8) { block(word(data[i..<i + 8])) }
        block(word(data[whole...]) | UInt64(data.count & 0xff) << 56)
        v2 ^= 0xff
        for _ in 0..<4 { round() }
        return v0 ^ v1 ^ v2 ^ v3
    }

    /// The code an Apple TV shows, as typed ("123 456"): its 6 digits, else nil. idevice reads exactly the first 6
    /// bytes and stops the app on fewer, so nothing else may reach it.
    static func code(_ typed: String) -> String? {
        let s = typed.filter { $0 != " " && $0 != "-" }
        return s.utf8.count == 6 && s.utf8.allSatisfy { $0 >= 48 && $0 <= 57 } ? s : nil
    }
}
