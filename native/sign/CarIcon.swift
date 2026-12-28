// B777: a tvOS app's icon. Apple TV apps ship no loose icon PNG: the icon is a stack of layers in Assets.car, and
// actool keeps a flattened picture of the stack beside them ("ZZZZFlattenedImage-…", premultiplied BGRA rows in
// LZFSE chunks). This reads that picture out of the catalog (a BOM store, as native/carfile.py reads) and gives it
// back as a square PNG (the wide tvOS shape cut or filled to fit). The IPA is anyone's file: every read is bounded,
// and a catalog that doesn't read gives no icon.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
#if canImport(Compression)
import Compression
#endif

struct CarIcon {
    private let car: [UInt8]
    private var blocks = [(at: Int, size: Int)]()
    private var vars = [String: Int]()

    // `name`: the asset Info.plist names (CFBundleIcons' CFBundlePrimaryIcon, a string on tvOS: "App Icon").
    static func png(_ car: Data, name: String) -> Data? {
        CarIcon(car)?.icon(name)
    }

    private init?(_ data: Data) {
        car = [UInt8](data)
        guard car.count >= 32, tag(0, "BOMStore"), let index = be(16), let variables = be(24), let n = be(index),
              n <= (car.count - index) / 8 else { return nil }
        for i in 0..<n {
            guard let at = be(index + 4 + 8 * i), let size = be(index + 8 + 8 * i) else { return nil }
            blocks.append((at, size))
        }
        guard let count = be(variables), count <= 64 else { return nil }
        var p = variables + 4
        for _ in 0..<count {
            guard let block = be(p), p + 5 <= car.count, p + 5 + Int(car[p + 4]) <= car.count else { return nil }
            let end = p + 5 + Int(car[p + 4])
            vars[String(decoding: car[p + 5..<end], as: UTF8.self)] = block
            p = end
        }
    }

    // ---- bytes

    private func tag(_ at: Int, _ text: String) -> Bool {
        at >= 0 && at + text.utf8.count <= car.count && car[at..<at + text.utf8.count].elementsEqual(text.utf8)
    }

    private func number(_ at: Int, _ bytes: Int, big: Bool) -> Int? {
        guard at >= 0, at + bytes <= car.count else { return nil }
        return (0..<bytes).reduce(0) { $0 << 8 | Int(car[at + (big ? $1 : bytes - 1 - $1)]) }
    }
    private func be(_ at: Int, _ bytes: Int = 4) -> Int? { number(at, bytes, big: true) }
    private func le(_ at: Int, _ bytes: Int = 4) -> Int? { number(at, bytes, big: false) }

    private func block(_ i: Int) -> (at: Int, size: Int)? {
        guard i >= 0, i < blocks.count, blocks[i].at + blocks[i].size <= car.count else { return nil }
        return blocks[i]
    }

    // The (key block, value block) pairs of the named B-tree, leaf by leaf.
    private func tree(_ name: String) -> [(key: (at: Int, size: Int), value: (at: Int, size: Int))] {
        guard let v = vars[name], let head = block(v), tag(head.at, "tree"), var i = be(head.at + 8) else { return [] }
        var seen = Set<Int>()
        while let node = block(i), be(node.at, 2) == 0, seen.insert(i).inserted, let child = be(node.at + 12) { i = child }
        var out = [(key: (at: Int, size: Int), value: (at: Int, size: Int))]()
        seen = []
        while i != 0, seen.insert(i).inserted, let node = block(i), let count = be(node.at + 2, 2), let next = be(node.at + 4) {
            for j in 0..<count {
                guard let v = be(node.at + 12 + 8 * j), let k = be(node.at + 16 + 8 * j),
                      let value = block(v), let key = block(k) else { return out }
                out.append((key, value))
            }
            i = next
        }
        return out
    }

    // ---- the icon

    private static let identifier = 17 // CoreUI's rendition key attribute naming the asset

    private func icon(_ name: String) -> Data? {
        var id: Int?
        for (key, value) in tree("FACETKEYS") where String(decoding: car[key.at..<key.at + key.size], as: UTF8.self) == name {
            for i in 0..<(le(value.at + 4, 2) ?? 0) where le(value.at + 6 + 4 * i, 2) == CarIcon.identifier {
                id = le(value.at + 8 + 4 * i, 2)
            }
        }
        guard let id, let v = vars["KEYFORMAT"], let format = block(v), tag(format.at, "tmfk"), let n = le(format.at + 8),
              n <= 32, let slot = (0..<n).first(where: { le(format.at + 12 + 4 * $0) == CarIcon.identifier }) else { return nil }
        var found = [(value: (at: Int, size: Int), width: Int, height: Int)]()
        for (key, value) in tree("RENDITIONS") where le(key.at + 2 * slot, 2) == id {
            guard value.size > 184, tag(value.at, "ISTC"), tag(value.at + 24, "BGRA"), tag(value.at + 40, "ZZZZFlattenedImage"),
                  let w = le(value.at + 12), let h = le(value.at + 16), (1...4096).contains(w), (1...4096).contains(h) else { continue }
            found.append((value, w, h))
        }
        // The smallest one that still fills the lists' icons; else the biggest there is.
        found.sort { $0.height < $1.height }
        guard let best = found.first(where: { $0.height >= 120 }) ?? found.last,
              let (pixels, row) = rows(best.value, width: best.width, height: best.height) else { return nil }
        return CarIcon.square(pixels, row: row, width: best.width, height: best.height)
    }

    // A rendition's pixel rows and the bytes each takes. After the 184-byte header come `tvlen` bytes of tagged values
    // (1007: bytes per row), then "MLEC", flags (3: in chunks), the compression (4: LZFSE), a count, and either the
    // data or "KCBC" chunks of (0, 0, rows, length, data).
    private func rows(_ value: (at: Int, size: Int), width: Int, height: Int) -> ([UInt8], Int)? {
        guard let tvlen = le(value.at + 168), tvlen <= value.size - 184 else { return nil }
        var row = width * 4
        var p = value.at + 184
        let body = p + tvlen, end = value.at + value.size
        while p + 8 <= body, let type = le(p), let length = le(p + 4), length <= body - p - 8 {
            if type == 1007, let r = le(p + 8) { row = r }
            p += 8 + length
        }
        guard row >= width * 4, row <= width * 4 + 256, tag(body, "MLEC"), let flags = le(body + 4),
              le(body + 8) == 4, let count = le(body + 12) else { return nil }
        let total = row * height
        var out = [UInt8]()
        if flags == 3 {
            var at = body + 16
            for _ in 0..<count {
                guard tag(at, "KCBC"), let lines = le(at + 12), let length = le(at + 16), lines <= height, length <= end - at - 20,
                      out.count + lines * row <= total, let part = CarIcon.unpack(car[at + 20..<at + 20 + length], lines * row)
                else { return nil }
                out += part
                at += 20 + length
            }
        } else {
            guard count <= end - body - 16, let all = CarIcon.unpack(car[body + 16..<body + 16 + count], total) else { return nil }
            out = all
        }
        return out.count == total ? (out, row) : nil
    }

    // LZFSE: Apple's own decoder on the phone. Linux (the tests) has none, and reads only its stored blocks
    // ("bvx-", length, bytes, then "bvx$").
    private static func unpack(_ data: ArraySlice<UInt8>, _ size: Int) -> [UInt8]? {
        guard size > 0, !data.isEmpty else { return nil }
        #if canImport(Compression)
        var out = [UInt8](repeating: 0, count: size)
        let n = data.withUnsafeBufferPointer { source in
            compression_decode_buffer(&out, size, source.baseAddress!, source.count, nil, COMPRESSION_LZFSE)
        }
        return n == size ? out : nil
        #else
        let b = Array(data)
        guard b.count == size + 12, b.starts(with: Array("bvx-".utf8)), b.suffix(4).elementsEqual("bvx$".utf8),
              (0..<4).reduce(0, { $0 | Int(b[4 + $1]) << (8 * $1) }) == size else { return nil }
        return Array(b[8..<8 + size])
        #endif
    }

    // How wide, around the middle, the art is: the columns that differ from their row's left or right edge.
    private static func artWidth(_ pixels: [UInt8], row: Int, width: Int, height: Int) -> Int {
        func differs(_ a: Int, _ b: Int) -> Bool { (0..<4).reduce(0) { $0 + abs(Int(pixels[a + $1]) - Int(pixels[b + $1])) } > 48 }
        var reach = 0 // from the middle, in half pixels
        for y in 0..<height {
            let first = y * row, last = first + (width - 1) * 4
            for x in 0..<width where abs(2 * x + 1 - width) + 1 > reach {
                if differs(first + x * 4, first) && differs(first + x * 4, last) { reach = abs(2 * x + 1 - width) + 1 }
            }
        }
        return reach
    }

    // Premultiplied BGRA rows as a square RGBA PNG: the middle, as tall as the picture, or wider where the art is (a
    // wordmark stays whole); the rows above and below are then the picture's first and last ones again.
    private static func square(_ pixels: [UInt8], row: Int, width: Int, height: Int) -> Data? {
        let art = artWidth(pixels, row: row, width: width, height: height)
        // Art out to the edges is a picture, not a mark: cut it, as filled rows would streak it.
        let want = art * 10 > width * 9 ? height : max(height, art + art / 10)
        let side = min(width, want), left = (width - side) / 2, top = (height - side) / 2
        var raw = [UInt8]()
        raw.reserveCapacity((side * 4 + 1) * side)
        for y in top..<top + side {
            raw.append(0) // the row's filter: none
            for x in left..<left + side {
                let p = min(height - 1, max(0, y)) * row + x * 4
                let a = Int(pixels[p + 3])
                for c in [2, 1, 0] { raw.append(a == 0 ? 0 : UInt8(min(255, Int(pixels[p + c]) * 255 / a))) }
                raw.append(pixels[p + 3])
            }
        }
        guard let packed = try? deflateData(Data(raw)) else { return nil }
        var a: UInt32 = 1, b: UInt32 = 0 // the zlib stream's Adler-32
        for byte in raw {
            a = (a + UInt32(byte)) % 65521
            b = (b + a) % 65521
        }
        func be(_ v: UInt32) -> Data { Data([24, 16, 8, 0].map { UInt8(truncatingIfNeeded: v >> $0) }) }
        func chunk(_ type: String, _ data: Data) -> Data {
            let body = Data(type.utf8) + data
            return be(UInt32(data.count)) + body + be(crc32Of(body))
        }
        return Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
            + chunk("IHDR", be(UInt32(side)) + be(UInt32(side)) + Data([8, 6, 0, 0, 0]))
            + chunk("IDAT", Data([0x78, 0x9C]) + packed + be(b << 16 | a))
            + chunk("IEND", Data())
    }
}
