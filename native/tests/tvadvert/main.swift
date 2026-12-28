// F612: TVAdvert on Linux (test_appletv.py).
import Foundation

var failed = 0
func expect(_ ok: Bool, _ what: String) {
    if !ok { print("FAIL \(what)"); failed += 1 }
}

// idevice's own vector (peer_device.rs, validate_auth_tag_returns_true_for_correct_tag)
let irk = Array(Data(base64Encoded: "Mgp6ZGPzXM2ku9br46vsiw==")!)
let advert = ["identifier": "2BE6E510-0325-4365-923E-B14C6F57DB3A", "authTag": "kXjlTr2l"]
expect(TVAdvert.matches(altIRK: irk, txt: advert), "idevice's authTag vector")
expect(!TVAdvert.matches(altIRK: irk, txt: ["identifier": "another", "authTag": "kXjlTr2l"]), "another identifier")
expect(!TVAdvert.matches(altIRK: [UInt8](repeating: 0, count: 16), txt: advert), "another TV's key")
expect(!TVAdvert.matches(altIRK: [1, 2], txt: advert), "a short key")
expect(!TVAdvert.matches(altIRK: irk, txt: ["identifier": "x"]), "no authTag")

// SipHash-2-4's published vectors: key 00..0f, message 00..(n-1)
let key = (0..<16).map { UInt8($0) }
expect(TVAdvert.sipHash(key: key, []) == 0x726fdb47dd0e0e31, "siphash of nothing")
expect(TVAdvert.sipHash(key: key, (0..<15).map { UInt8($0) }) == 0xa129ca6149be45e5, "siphash of 15 bytes")

let record: [UInt8] = [UInt8("name=Living Room".utf8.count)] + Array("name=Living Room".utf8) + [5] + Array("flags".utf8)
    + [3] + Array("a=b".utf8) + [9, 1]
expect(TVAdvert.txt(record) == ["name": "Living Room", "a": "b"], "TXT: a bare key and a cut-off string are left out")

expect(TVAdvert.code("123 456") == "123456", "a code with a space")
expect(TVAdvert.code("1234") == nil, "4 digits")
expect(TVAdvert.code("12345a") == nil, "a letter")
expect(TVAdvert.code("١٢٣") == nil, "digits of another script")

if failed > 0 { exit(1) }
print("all passed")
