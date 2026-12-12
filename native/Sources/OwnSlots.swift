import Foundation

// F532: which of the app's own-icon sets (icon/alternates.py OWN_SLOTS, a to h) each kept own icon goes in. Foundation
// only, so native/test_own_slots.py builds it alone with native/tests/ownslots/main.swift. AppIcon.swift's OwnIcons
// draws the pictures and compares the bundle's files; this only decides.
enum OwnSlots {
    static let all = ["a", "b", "c", "d", "e", "f", "g", "h"]

    // The icons that get a set when only `n` fit: `wanted` first, then the kept ones newest first (`kept` is
    // index.json's order, oldest first). Each once.
    static func chosen(kept: [String], wanted: String?, n: Int) -> [String] {
        var out = [String]()
        for name in (wanted.map { [$0] } ?? []) + kept.reversed() where !out.contains(name) { out.append(name) }
        return Array(out.prefix(max(n, 0)))
    }

    // name -> slot for every one of `names` (chosen's order, `wanted` first). An icon the bundle holds already
    // (`held`: name -> the slot whose files are its picture) keeps that slot, so nothing is written for it and a
    // switch to it needs no re-sign. The others take the free slots, the one on screen (`shown`) last: a new
    // picture goes in a set that isn't on screen, so the switch is a real change of name. When the only free slot is
    // the one on screen and `wanted` needs a new one, the oldest held icon (last in `names`) gives up its slot to
    // `wanted` and takes the free one.
    static func assign(names: [String], held: [String: String], wanted: String?, shown: String?,
                       slots: [String] = all) -> [String: String] {
        var out = [String: String]()
        var used = Set<String>()
        for n in names {
            if let s = held[n], slots.contains(s), !used.contains(s) { out[n] = s; used.insert(s) }
        }
        func free() -> [String] {
            let f = slots.filter { !used.contains($0) }
            return f.filter { $0 != shown } + f.filter { $0 == shown }
        }
        if let w = wanted, out[w] == nil, names.contains(w), free().first == shown, free().count == 1,
           let give = names.reversed().first(where: { $0 != w && out[$0] != nil && out[$0] != shown }) {
            let s = out.removeValue(forKey: give)!
            out[w] = s
            out[give] = free().first   // the slot on screen, now the only free one
            used = Set(out.values)
        }
        for n in names where out[n] == nil {
            guard let s = free().first else { continue }
            out[n] = s
            used.insert(s)
        }
        return out
    }
}
