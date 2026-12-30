// Swift unit tests for the on-device signer (I6), run on Linux by native/test_sign.py: signs a fixture IPA with a
// throwaway certificate (key held by openssl here, by the Keychain on the phone) and checks the signature verifies,
// plus the pieces under it (hashes, DER entitlements, zip, profile rules, the local install CA).
//   signtest <fixtures dir> <work dir>
// Fixtures come from native/test_sign.py (native/testkit.py's throwaway CA, certificate and profiles).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: signtest <fixtures> <work>"); exit(2) }
let fixtures = URL(fileURLWithPath: args[1])
let work = URL(fileURLWithPath: args[2])
try? FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)

var failures = 0
var current = ""
func check(_ ok: Bool, _ what: @autoclosure () -> String, line: Int = #line) {
    if !ok { failures += 1; print("FAIL \(current) (line \(line)): \(what())") }
}
func test(_ name: String, _ body: () throws -> Void) {
    current = name
    let before = failures
    do { try body() } catch { failures += 1; print("FAIL \(name): threw \(error)") }
    print(failures == before ? "ok   \(name)" : "FAIL \(name)")
}
func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
func fixture(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }

@discardableResult
func run(_ argv: [String], input: Data? = nil) throws -> (Int32, Data, String) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    p.arguments = argv
    let out = Pipe(), err = Pipe(), inp = Pipe()
    p.standardOutput = out; p.standardError = err; p.standardInput = inp
    try p.run()
    if let input = input { inp.fileHandleForWriting.write(input) }
    inp.fileHandleForWriting.closeFile()
    let o = out.fileHandleForReading.readDataToEndOfFile()
    let e = err.fileHandleForReading.readDataToEndOfFile()
    p.waitUntilExit()
    return (p.terminationStatus, o, String(decoding: e, as: UTF8.self))
}

// The phone's Keychain identity, played by openssl: the private key stays in its PEM file.
struct OpenSSLIdentity: SigningIdentity {
    let keyPath: String
    let certificate: Data
    let chain: [Data]
    var signatureAlgorithm: String { "1.2.840.113549.1.1.1" }
    func sign(_ message: Data) throws -> Data {
        let (rc, sig, err) = try run(["openssl", "dgst", "-sha256", "-sign", keyPath], input: message)
        guard rc == 0 else { throw SignError("openssl", err) }
        return sig
    }
}

// ---- reading a signature back (independently of how CodeSign.swift wrote it, as far as the format allows)

struct ReadSignature {
    var cd = Data(), cms = Data(), ents = Data(), entsDER = Data(), reqs = Data()
    var identifier = "", team = "", codeLimit = 0, nSpecial = 0, nCode = 0, hashOff = 0, execFlags: UInt64 = 0
    func special(_ slot: Int) -> Data { cd.subdata(in: hashOff - slot * 32..<hashOff - slot * 32 + 32) }
}

func readSignature(_ bin: Data) -> ReadSignature? {
    guard bin.le32(at: 0) == MachO.magic64 else { return nil }
    var off = 32
    var sig: (Int, Int)? = nil
    for _ in 0..<Int(bin.le32(at: 16)) {
        if bin.le32(at: off) == 0x1D { sig = (Int(bin.le32(at: off + 8)), Int(bin.le32(at: off + 12))) }
        off += Int(bin.le32(at: off + 4))
    }
    guard let (so, ss) = sig, so + ss <= bin.count else { return nil }
    let sb = bin.subdata(in: so..<so + ss)
    guard sb.be32(at: 0) == 0xFADE0CC0 else { return nil }
    var r = ReadSignature()
    for i in 0..<Int(sb.be32(at: 8)) {
        let t = sb.be32(at: 12 + 8 * i), o = Int(sb.be32(at: 16 + 8 * i))
        let len = Int(sb.be32(at: o + 4))
        let b = sb.subdata(in: o..<o + len)
        switch t {
        case 0: r.cd = b
        case 2: r.reqs = b
        case 5: r.ents = b
        case 7: r.entsDER = b
        case 0x10000: r.cms = b.subdata(in: 8..<b.count)
        default: break
        }
    }
    let cd = r.cd
    r.hashOff = Int(cd.be32(at: 16))
    let identOff = Int(cd.be32(at: 20))
    r.nSpecial = Int(cd.be32(at: 24)); r.nCode = Int(cd.be32(at: 28)); r.codeLimit = Int(cd.be32(at: 32))
    r.identifier = String(decoding: cd[identOff...].prefix { $0 != 0 }, as: UTF8.self)
    let teamOff = Int(cd.be32(at: 48))
    if teamOff > 0 { r.team = String(decoding: cd[teamOff...].prefix { $0 != 0 }, as: UTF8.self) }
    r.execFlags = UInt64(cd.be32(at: 80)) << 32 | UInt64(cd.be32(at: 84))
    return r
}

func verifySigned(_ bin: Data, name: String, expectIdent: String, team: String, info: Data?, resources: Data?, ents: Bool) throws {
    guard let s = readSignature(bin) else { check(false, "\(name): no signature"); return }
    check(s.identifier == expectIdent, "\(name): identifier \(s.identifier) != \(expectIdent)")
    check(s.team == team, "\(name): team \(s.team)")
    var pagesOK = true
    for i in 0..<s.nCode {
        let page = bin.subdata(in: i * 4096..<min((i + 1) * 4096, s.codeLimit))
        if sha256(page) != s.cd.subdata(in: s.hashOff + i * 32..<s.hashOff + i * 32 + 32) { pagesOK = false }
    }
    check(pagesOK && s.nCode > 0, "\(name): code page hashes")
    if let info = info { check(s.special(1) == sha256(info), "\(name): Info.plist slot") }
    if let res = resources { check(s.special(3) == sha256(res), "\(name): CodeResources slot") }
    check(s.special(2) == sha256(s.reqs), "\(name): requirements slot")
    if ents {
        check(s.nSpecial == 7, "\(name): 7 special slots, got \(s.nSpecial)")
        check(s.special(5) == sha256(s.ents), "\(name): entitlements slot")
        check(s.special(7) == sha256(s.entsDER), "\(name): DER entitlements slot")
    }
    // The CMS signature over the CodeDirectory, checked by openssl (not by our own code).
    let d = work.appendingPathComponent("verify-\(name.replacingOccurrences(of: "/", with: "_"))")
    try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    try s.cms.write(to: d.appendingPathComponent("cms.der"))
    try s.cd.write(to: d.appendingPathComponent("cd.bin"))
    let (rc, _, err) = try run(["openssl", "cms", "-verify", "-noverify", "-binary", "-inform", "DER", "-in", d.path + "/cms.der",
                                "-content", d.path + "/cd.bin", "-out", "/dev/null"])
    check(rc == 0, "\(name): openssl cms -verify: \(err)")
    let (rc2, _, err2) = try run(["openssl", "cms", "-verify", "-binary", "-inform", "DER", "-in", d.path + "/cms.der",
                                  "-content", d.path + "/cd.bin", "-CAfile", fixtures.path + "/ca.pem", "-purpose", "any",
                                  "-out", "/dev/null"])
    check(rc2 == 0, "\(name): chain to the test CA: \(err2)")
}

func entries(_ url: URL) throws -> [String: Data] {
    let z = try ZipReader(url: url)
    var out = [String: Data]()
    for e in z.entries where !e.isDirectory { out[e.name] = try z.data(e) }
    return out
}

let identity = OpenSSLIdentity(keyPath: fixtures.path + "/key.pem", certificate: try fixture("cert.der"),
                               chain: [try fixture("ca.der")])
let team = "TESTTEAM42"

test("sha1 and sha256 vectors") {
    check(hex(sha1(Data("abc".utf8))) == "a9993e364706816aba3e25717850c26c9cd0d89d", "sha1 abc")
    check(hex(sha256(Data("abc".utf8))) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256 abc")
    var h = Hasher2()
    var left = 1_000_000
    var size = 1
    while left > 0 { let n = min(size, left); h.update(Data(repeating: 0x61, count: n)); left -= n; size = size * 3 + 7 }
    let (a, b) = h.final()
    check(hex(a) == "34aa973cd4c4daa4f61eeb2bdbad27316534016f", "sha1 million a")
    check(hex(b) == "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0", "sha256 million a")
}

test("DER entitlements") {
    let d = try EntitlementsDER.encode(["c": 5, "a": true, "b": ["x"]])
    check(hex(d) == "701f020101b01a30060c01610101ff30080c016230030c017830060c0163020105", "got \(hex(d))")
}

test("zip round trip") {
    let url = work.appendingPathComponent("rt.zip")
    let w = try ZipWriter(url: url)
    let big = Data((0..<300_000).map { UInt8($0 % 7) })
    try w.add("d/", Data(), mode: 0o40755)
    try w.add("d/big.bin", big)
    try w.add("d/empty", Data())
    try w.add("d/run", Data("#!/bin/sh\n".utf8), mode: 0o100755)
    w.close()
    let r = try ZipReader(url: url)
    check(r.entries.map(\.name) == ["d/", "d/big.bin", "d/empty", "d/run"], "names \(r.entries.map(\.name))")
    check(try r.data(r.entries[1]) == big, "big file")
    check(r.entries[1].compressedSize < 10_000, "deflated")
    check(r.entries[3].unixMode == 0o100755, "mode")
    let (rc, out, err) = try run(["python3", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip())", url.path])
    check(rc == 0 && String(decoding: out, as: UTF8.self).hasPrefix("None"), "python reads it: \(err)")
}

test("profile rules") {
    let p = try Profile(try fixture("profile.mobileprovision"))
    check(p.team == team && p.appID == "*" && p.isWildcard && p.devices == 3, "fields \(p.team) \(p.appID) \(p.devices)")
    check(try p.bundleID(for: "dev.ifizbox.fixture") == "dev.ifizbox.fixture", "wildcard keeps the ID")
    check(p.problem(with: identity.certificate) == nil, "certificate is in the profile")
    check(p.problem(with: try fixture("other.der"))?.code == "cert_not_in_profile", "other certificate refused")
    let e = p.entitlements(for: "dev.ifizbox.fixture")
    check(e["application-identifier"] as? String == "\(team).dev.ifizbox.fixture", "application-identifier")
    check(e["keychain-access-groups"] as? [String] == ["\(team).dev.ifizbox.fixture"], "keychain group narrowed")
    check(e["get-task-allow"].flatMap(plistBool) == true, "get-task-allow as the Development profile has it")
    // a free Apple ID's profile (Xcode's team profile) keeps get-task-allow as it allows: iOS refuses false there
    func plistProfile(_ name: String, gta: Bool, local: Bool = false) throws -> Profile {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Name</key><string>\(name)</string>
        <key>TeamIdentifier</key><array><string>\(team)</string></array>\(local ? "<key>LocalProvision</key><true/>" : "")
        <key>Entitlements</key><dict><key>application-identifier</key><string>\(team).com.x.\(team)</string>
        <key>get-task-allow</key>\(gta ? "<true/>" : "<false/>")</dict></dict></plist>
        """
        return try Profile(Data(xml.utf8))
    }
    let free = try plistProfile("iOS Team Provisioning Profile: com.x.\(team)", gta: true)
    check(free.isTeamProfile && free.entitlements(for: "com.x.\(team)")["get-task-allow"].flatMap(plistBool) == true, "team profile: debuggable as allowed")
    check(try plistProfile("iOS Team Provisioning Profile: com.x", gta: false).entitlements(for: "com.x")["get-task-allow"].flatMap(plistBool) == false, "team profile that doesn't allow it")
    check(try plistProfile("Mine", gta: true, local: true).entitlements(for: "com.x")["get-task-allow"].flatMap(plistBool) == true, "LocalProvision counts as a team profile")
    check(try plistProfile("My Development Profile", gta: true).entitlements(for: "com.x")["get-task-allow"].flatMap(plistBool) == true, "other development profiles keep get-task-allow true (iOS refuses false, 0xe8008015)")
    check(try plistProfile("My Ad Hoc Profile", gta: false).entitlements(for: "com.x")["get-task-allow"].flatMap(plistBool) == false, "ad hoc profile stays not debuggable")
    // B475: a free Apple ID's profile is a 7-day team profile; a paid team's lasts a year, other profiles never count
    func datedProfile(_ name: String, days: Int) throws -> Profile {
        let xml = """
        <?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Name</key><string>\(name)</string>
        <key>TeamIdentifier</key><array><string>\(team)</string></array>
        <key>CreationDate</key><date>2026-11-26T10:00:00Z</date>
        <key>ExpirationDate</key><date>\(ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: 1795687200 + Double(days) * 86400)))</date>
        <key>Entitlements</key><dict><key>application-identifier</key><string>\(team).com.x.\(team)</string>
        <key>get-task-allow</key><true/></dict></dict></plist>
        """
        return try Profile(Data(xml.utf8))
    }
    check(try datedProfile("iOS Team Provisioning Profile: com.x.\(team)", days: 7).isFree, "7-day team profile is free")
    check(try !datedProfile("iOS Team Provisioning Profile: com.x", days: 365).isFree, "paid team profile isn't free")
    check(try !datedProfile("My Development Profile", days: 7).isFree, "other profiles aren't free")
    check(!free.isFree, "no dates: not free")
    let x = try Profile(try fixture("profile-explicit.mobileprovision"))
    let xid = try x.bundleID(for: "dev.ifizbox.fixture")
    check(!x.isWildcard && xid == "com.me.fixture", "explicit renames")
    let pre = try Profile(try fixture("profile-prefix.mobileprovision"))
    check(try pre.bundleID(for: "com.me.tool") == "com.me.tool", "prefix keeps a fitting ID")
    check(try pre.bundleID(for: "io.other.openmx") == "com.me.openmx", "prefix moves the last part")
    let old = try Profile(try fixture("profile-expired.mobileprovision"))
    check(old.problem(with: identity.certificate)?.code == "profile_expired", "expired profile")
    check((try? Profile(Data("not a profile".utf8))) == nil, "garbage refused")
}

test("B432: odd names and signature leftovers (native/test_sign.py checks the seal)") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let app = try IPASigner(profile: profile, identity: identity)
        .sign(fixtures.appendingPathComponent("odd-names.ipa"), to: work.appendingPathComponent("odd-names.ipa"))
    check(app.bundleID == "dev.ifizbox.odd" && app.skipped.isEmpty, "\(app)")
}

test("sign a fixture IPA, wildcard profile") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    let out = work.appendingPathComponent("signed.ipa")
    var phases = Set<String>()
    let app = try signer.sign(fixtures.appendingPathComponent("rich.ipa"), to: out) { phase, _ in phases.insert(phase) }
    check(app.bundleID == "dev.ifizbox.fixture" && app.name == "Fixture" && app.version == "1.0", "\(app)")
    check(app.removed.isEmpty, "nothing removed: \(app.removed)")
    check(phases == ["reading", "signing"], "progress phases \(phases)")
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    check(f[a + "embedded.mobileprovision"] == profile.data, "embedded profile")
    check(f[a + "PlugIns/Share.appex/embedded.mobileprovision"] == profile.data, "extension's profile")
    check(f[a + "Frameworks/Kit.framework/embedded.mobileprovision"] == nil, "no profile in a framework")
    check(f[a + "_CodeSignature/CodeResources"] != nil && f[a + "OldStuff/_CodeSignature/CodeResources"] == nil, "old seal gone")
    check(f[a + "hello.txt"] == (try entries(fixtures.appendingPathComponent("rich.ipa")))[a + "hello.txt"], "resources untouched")
    // inner bundles first: the framework, the extension, then the app
    try verifySigned(f[a + "Frameworks/Kit.framework/Kit"]!, name: "Kit", expectIdent: "dev.ifizbox.kit", team: team,
                     info: f[a + "Frameworks/Kit.framework/Info.plist"], resources: f[a + "Frameworks/Kit.framework/_CodeSignature/CodeResources"], ents: false)
    try verifySigned(f[a + "Frameworks/libloose.dylib"]!, name: "libloose", expectIdent: "libloose", team: team, info: nil, resources: nil, ents: false)
    try verifySigned(f[a + "PlugIns/Share.appex/Share"]!, name: "Share", expectIdent: "dev.ifizbox.fixture.share", team: team,
                     info: f[a + "PlugIns/Share.appex/Info.plist"], resources: f[a + "PlugIns/Share.appex/_CodeSignature/CodeResources"], ents: true)
    try verifySigned(f[a + "Fixture"]!, name: "Fixture", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    let main = readSignature(f[a + "Fixture"]!)!
    check(main.execFlags & 1 == 1, "main binary flag")
    let ents = try PropertyListSerialization.propertyList(from: main.ents.subdata(in: 8..<main.ents.count), format: nil) as? [String: Any]
    check(ents?["application-identifier"] as? String == "\(team).dev.ifizbox.fixture", "app entitlements")
    // CodeResources seals every file with its final hash, nested bundles' signed files included
    let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
    let files2 = cr["files2"] as! [String: Any]
    let kit = files2["Frameworks/Kit.framework/Kit"] as? [String: Any]
    check(kit?["hash2"] as? Data == sha256(f[a + "Frameworks/Kit.framework/Kit"]!), "nested binary sealed after signing")
    check(files2["Info.plist"] == nil && files2["Fixture"] == nil, "Info.plist and the executable aren't in files2")
    check((files2["en.lproj/Localizable.strings"] as? [String: Any])?["optional"].flatMap(plistBool) == true, "lproj optional")
    check((files2["link.txt"] as? [String: Any])?["symlink"] as? String == "hello.txt", "symlink sealed as a link")
    let r = try ZipReader(url: out)
    check(r.entries.first { $0.name == a + "link.txt" }?.isSymlink == true, "symlink kept")
    check(r.entries.first { $0.name == a + "Fixture" }?.unixMode == 0o100755, "executable stays executable")
}

test("re-sign a signed IPA (the old LC_CODE_SIGNATURE is replaced)") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let out = work.appendingPathComponent("resigned.ipa")
    _ = try IPASigner(profile: profile, identity: identity).sign(work.appendingPathComponent("signed.ipa"), to: out)
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    let before = try entries(work.appendingPathComponent("signed.ipa"))[a + "Fixture"]!
    check(f[a + "Fixture"]!.count == before.count, "same size: the signature is replaced, not added")
    try verifySigned(f[a + "Fixture"]!, name: "Fixture-resigned", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
}

test("sign with an explicit profile: renamed, extensions removed") {
    let profile = try Profile(try fixture("profile-explicit.mobileprovision"))
    let out = work.appendingPathComponent("signed-explicit.ipa")
    let old = IPASigner(profile: profile, identity: identity)
    old.options.keepBundleID = false // F237: the old way (Keep Bundle IDs off)
    let app = try old.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(app.bundleID == "com.me.fixture" && app.originalBundleID == "dev.ifizbox.fixture", "\(app.bundleID)")
    check(app.removed == ["PlugIns/Share.appex"], "removed \(app.removed)")
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    check(!f.keys.contains { $0.contains("PlugIns/") }, "no PlugIns left")
    let info = try PropertyListSerialization.propertyList(from: f[a + "Info.plist"]!, format: nil) as? [String: Any]
    check(info?["CFBundleIdentifier"] as? String == "com.me.fixture", "Info.plist renamed")
    try verifySigned(f[a + "Fixture"]!, name: "Fixture-explicit", expectIdent: "com.me.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
}

// B492: Keep Bundle IDs off, a typed bundle ID is the installed one; the profile's own (the sheet's pre-fill) signs the old way
test("B492: a typed bundle ID is kept under an explicit profile") {
    let profile = try Profile(try fixture("profile-explicit.mobileprovision"))
    let out = work.appendingPathComponent("signed-typed.ipa")
    let s = IPASigner(profile: profile, identity: identity)
    s.options.keepBundleID = false
    s.options.bundleID = "com.me.typed"
    let app = try s.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(app.bundleID == "com.me.typed", "typed ID kept: \(app.bundleID)")
    let f = try entries(out)
    let info = try PropertyListSerialization.propertyList(from: f["Payload/Fixture.app/Info.plist"]!, format: nil) as? [String: Any]
    check(info?["CFBundleIdentifier"] as? String == "com.me.typed", "Info.plist has the typed ID")
    let sig = readSignature(f["Payload/Fixture.app/Fixture"]!)!
    let e = try PropertyListSerialization.propertyList(from: sig.ents.subdata(in: 8..<sig.ents.count), format: nil) as? [String: Any]
    check(e?["application-identifier"] as? String == "\(team).com.me.fixture", "entitlements keep the profile's App ID")
    s.options.bundleID = "com.me.fixture"
    let same = try s.sign(fixtures.appendingPathComponent("rich.ipa"), to: work.appendingPathComponent("signed-prefilled.ipa"))
    check(same.bundleID == "com.me.fixture" && same.removed == ["PlugIns/Share.appex"], "pre-filled: the old way \(same.bundleID) \(same.removed)")
}

// F237 (R25): Keep Bundle IDs, the default. Info.plist and every code signature's identifier keep the app's own IDs;
// the app and its extension carry the profile's App ID as application-identifier and keychain group.
test("sign with an explicit profile, bundle ID kept") {
    let profile = try Profile(try fixture("profile-explicit.mobileprovision"))
    let out = work.appendingPathComponent("signed-kept.ipa")
    let app = try IPASigner(profile: profile, identity: identity).sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(app.bundleID == "dev.ifizbox.fixture" && app.originalBundleID == "dev.ifizbox.fixture", "\(app.bundleID)")
    check(app.removed.isEmpty, "extensions kept: \(app.removed)")
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    let info = try PropertyListSerialization.propertyList(from: f[a + "Info.plist"]!, format: nil) as? [String: Any]
    check(info?["CFBundleIdentifier"] as? String == "dev.ifizbox.fixture", "Info.plist keeps its ID")
    let share = try PropertyListSerialization.propertyList(from: f[a + "PlugIns/Share.appex/Info.plist"]!, format: nil) as? [String: Any]
    check(share?["CFBundleIdentifier"] as? String == "dev.ifizbox.fixture.share", "the extension keeps its ID")
    try verifySigned(f[a + "Fixture"]!, name: "Fixture-kept", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    try verifySigned(f[a + "PlugIns/Share.appex/Share"]!, name: "Share-kept", expectIdent: "dev.ifizbox.fixture.share", team: team,
                     info: f[a + "PlugIns/Share.appex/Info.plist"], resources: f[a + "PlugIns/Share.appex/_CodeSignature/CodeResources"], ents: true)
    for (bin, what) in [(a + "Fixture", "app"), (a + "PlugIns/Share.appex/Share", "extension")] {
        let s = readSignature(f[bin]!)!
        let e = try PropertyListSerialization.propertyList(from: s.ents.subdata(in: 8..<s.ents.count), format: nil) as? [String: Any]
        check(e?["application-identifier"] as? String == "\(team).com.me.fixture", "\(what): application-identifier \(String(describing: e?["application-identifier"]))")
        // B227: the app's own keychain group first (one App ID signs every app), the App ID's after
        check(e?["keychain-access-groups"] as? [String] == ["\(team).dev.ifizbox.fixture", "\(team).com.me.fixture"],
              "\(what): keychain group \(String(describing: e?["keychain-access-groups"]))")
        check(e?["get-task-allow"].flatMap(plistBool) == true, "\(what): get-task-allow as the Development profile has it")
    }
    // a prefix wildcard narrows the App ID in the entitlements, Info.plist still keeps the app's
    let pre = try Profile(try fixture("profile-prefix.mobileprovision"))
    let ids = try pre.signingIDs(for: "io.other.openmx", keep: true)
    check(ids.bundleID == "io.other.openmx" && ids.entitlementsID == "com.me.openmx", "prefix kept \(ids)")
    check(try pre.signingIDs(for: "io.other.openmx", keep: false).bundleID == "com.me.openmx", "prefix old way")
}

// B138: an update keeps the application-identifier the app was installed with (installd's error 15 otherwise).
test("B138: the profile is picked from the installed App ID (wildcard vs explicit)") {
    let wild = try Profile(try fixture("profile.mobileprovision"))          // TEAM.*
    let explicit = try Profile(try fixture("profile-explicit.mobileprovision")) // TEAM.com.me.fixture
    let pre = try Profile(try fixture("profile-prefix.mobileprovision"))    // TEAM.com.me.*
    // what each profile can give
    check(AppIDMatch.entitlementsID(explicit, installed: "\(team).com.me.fixture") == "com.me.fixture", "explicit, its own ID")
    check(AppIDMatch.entitlementsID(explicit, installed: "\(team).com.me.*") == nil, "explicit can't give a wildcard")
    check(AppIDMatch.entitlementsID(pre, installed: "\(team).com.me.*") == "com.me.*", "prefix wildcard as written")
    check(AppIDMatch.entitlementsID(pre, installed: "\(team).com.me.youtube") == "com.me.youtube", "prefix covers it")
    check(AppIDMatch.entitlementsID(pre, installed: "\(team).io.other.app") == nil, "prefix doesn't cover it")
    check(AppIDMatch.entitlementsID(wild, installed: "\(team).io.other.app") == "io.other.app", "* covers any")
    check(AppIDMatch.entitlementsID(wild, installed: "OTHERTEAM.io.other.app") == nil, "another team")
    // the order is the preference; the first that fits signs
    check(AppIDMatch.pick([explicit, pre], installed: "\(team).com.me.*")?.profile.appID == "com.me.*", "wildcard picked")
    check(AppIDMatch.pick([explicit, pre], installed: "\(team).com.me.fixture")?.profile.appID == "com.me.fixture", "explicit picked")
    check(AppIDMatch.pick([explicit], installed: "\(team).com.me.*") == nil, "none fits")

    // the user's case: installed under the wildcard as written, the profile now explicit: stops before signing
    let out = work.appendingPathComponent("b138-stop.ipa")
    try? FileManager.default.removeItem(at: out)
    let s = IPASigner(profile: explicit, identity: identity)
    var asked = [String]()
    s.installedAppID = { asked.append($0); return "\(team).com.me.*" }
    do {
        _ = try s.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
        check(false, "signed although no profile gives the installed App ID")
    } catch let e as SignError {
        check(e.code == "appid_mismatch", "code \(e.code)")
        check(e.message.contains("\(team).com.me.*") && e.message.contains("\(team).com.me.fixture"), "names both: \(e.message)")
        check(e.message.contains("delete") && e.message.contains("data is lost"), "offers delete and reinstall: \(e.message)")
        check(!e.message.contains("UnknownErrorType"), "plain words")
    }
    check(asked == ["dev.ifizbox.fixture"], "asked by the bundle ID it installs as: \(asked)")
    check(!FileManager.default.fileExists(atPath: out.path), "nothing written")

    // the same App ID as installed: signs as before
    let same = IPASigner(profile: explicit, identity: identity)
    same.installedAppID = { _ in "\(team).com.me.fixture" }
    let a1 = try same.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(a1.appID == "\(team).com.me.fixture", "appID \(String(describing: a1.appID))")

    // an own profile (autoProfile, explicit) would change it, the imported wildcard keeps it: the imported one signs,
    // with the wildcard App ID the app was installed with
    IPASigner.autoProfile = { _, _, _, _ in explicit }
    defer { IPASigner.autoProfile = nil }
    let back = IPASigner(profile: pre, identity: identity)
    back.installedAppID = { _ in "\(team).com.me.*" }
    let a2 = try back.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(a2.appID == "\(team).com.me.*" && a2.bundleID == "dev.ifizbox.fixture", "\(String(describing: a2.appID)) \(a2.bundleID)")
    let f = try entries(out)
    check(f["Payload/Fixture.app/embedded.mobileprovision"] == pre.data, "the imported profile is embedded")
    let sig = readSignature(f["Payload/Fixture.app/Fixture"]!)!
    let e = try PropertyListSerialization.propertyList(from: sig.ents.subdata(in: 8..<sig.ents.count), format: nil) as? [String: Any]
    check(e?["application-identifier"] as? String == "\(team).com.me.*", "entitlements \(String(describing: e?["application-identifier"]))")

    // installd's raw refusal is recognised; other installd errors aren't taken for it
    check(AppIDMatch.isMismatch("install_failed: unknown error `MismatchedApplicationIdentifierEntitlement (x)` returned from device (15)"), "error 15")
    check(!AppIDMatch.isMismatch("install_failed: unknown error `ApplicationVerificationFailed` returned from device (15)"), "another 15")
}

test("an unsigned binary gets LC_CODE_SIGNATURE") {
    let bin = try fixture("unsigned.macho")
    let signed = try MachO.sign(bin, CodeSignParams(identifier: "x.y", team: team), identity)
    try verifySigned(signed, name: "unsigned", expectIdent: "x.y", team: team, info: nil, resources: nil, ents: false)
    let fat = try fixture("fat.macho")
    let sf = try MachO.sign(fat, CodeSignParams(identifier: "fat", team: team), identity)
    check(sf.be32(at: 0) == MachO.fatMagic && sf.be32(at: 4) == 1, "fat keeps only the arm64 slice")
    let off = Int(sf.be32(at: 16)), size = Int(sf.be32(at: 20))
    try verifySigned(sf.subdata(in: off..<off + size), name: "fat", expectIdent: "fat", team: team, info: nil, resources: nil, ents: false)
}

if let real = ProcessInfo.processInfo.environment["IFIZBOX_REAL_IPA"], FileManager.default.fileExists(atPath: real) {
    test("sign a real IPA (native/build/iFizBox.ipa)") {
        let profile = try Profile(try fixture("profile.mobileprovision"))
        let out = work.appendingPathComponent("real-signed.ipa")
        let app = try IPASigner(profile: profile, identity: identity).sign(URL(fileURLWithPath: real), to: out)
        check(app.bundleID == "com.ryha.ifizbox", "bundle id \(app.bundleID)")
        let f = try entries(out)
        let a = "Payload/iFizBox.app/"
        try verifySigned(f[a + "iFizBox"]!, name: "iFizBox", expectIdent: "com.ryha.ifizbox", team: team,
                         info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    }
}

// R41: big binaries (over a megabyte) are signed on several threads, kept in files until the IPA is written and
// stored (level 0) or deflated in blocks; whatever the level or thread count, the IPA holds the same files.
test("R41: big binaries, every level and thread count give the same signed files") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let a = "Payload/Fixture.app/"
    var first: [String: Data]? = nil
    for (level, readers) in [(Int32(1), 4), (0, 1), (6, 2), (0, 4)] {
        let signer = IPASigner(profile: profile, identity: identity)
        signer.time = Date(timeIntervalSince1970: 1_795_000_000) // the same CMS bytes every run
        signer.level = level
        signer.readers = readers
        let out = work.appendingPathComponent("big-\(level)-\(readers).ipa")
        var last = [String: Double]()
        var backwards = false
        _ = try signer.sign(fixtures.appendingPathComponent("rich-big.ipa"), to: out) { phase, f in
            if f < last[phase, default: 0] { backwards = true }
            last[phase] = f
        }
        check(!backwards, "level \(level), \(readers) readers: a phase's progress went backwards")
        check(last["reading"] == 1 && last["signing"] == 1, "level \(level): phases end at 1: \(last)")
        let parts = work.appendingPathComponent(".big-\(level)-\(readers).ipa.parts")
        check(!FileManager.default.fileExists(atPath: parts.path), "level \(level): the signed binaries' files are gone")
        let r = try ZipReader(url: out)
        for name in [a + "Fixture", a + "Frameworks/Kit.framework/Kit", a + "Frameworks/libloose.dylib"] {
            let e = r.entries.first { $0.name == name }
            check(e?.method == (level == 0 ? 0 : 8), "level \(level): \(name) method \(String(describing: e?.method))")
            check(e.map { $0.size > 1 << 20 } == true, "\(name) is a big one")
        }
        let f = try entries(out) // every entry read back with its CRC checked
        try verifySigned(f[a + "Fixture"]!, name: "big-\(level)", expectIdent: "dev.ifizbox.fixture", team: team,
                         info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
        try verifySigned(f[a + "Frameworks/libloose.dylib"]!, name: "big-loose-\(level)", expectIdent: "libloose", team: team,
                         info: nil, resources: nil, ents: false)
        let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
        let files2 = cr["files2"] as! [String: Any]
        for rel in ["Frameworks/Kit.framework/Kit", "Frameworks/libloose.dylib"] {
            let sealed = files2[rel] as? [String: Any]
            check(sealed?["hash2"] as? Data == sha256(f[a + rel]!) && sealed?["hash"] as? Data == sha1(f[a + rel]!),
                  "level \(level): \(rel) sealed with its signed hashes")
        }
        if let first = first {
            // The rewritten Info.plist's key order isn't the same each time it's serialized (a Dictionary's), so it's
            // compared as a plist, and the app's binary and seal (which hold its hash) were verified above.
            let plist = { (d: Data?) in d.flatMap { try? PropertyListSerialization.propertyList(from: $0, format: nil) as? NSDictionary } }
            check(plist(f[a + "Info.plist"]) == plist(first[a + "Info.plist"]), "level \(level): Info.plist")
            let skip: Set<String> = [a + "Info.plist", a + "Fixture", a + "_CodeSignature/CodeResources"]
            let differ = Set(f.keys).union(first.keys).subtracting(skip).filter { f[$0] != first[$0] }.sorted()
            check(differ.isEmpty, "level \(level), \(readers) readers: not as the first run: \(differ)")
        }
        else { first = f }
    }
}

test("R41: deflateBlocks joins into one stream; Deflater pieces; ZipWriter adds files stored or packed") {
    var d = Data(count: 9 << 20 + 12345)
    d.withUnsafeMutableBytes { p in for i in 0..<p.count { p[i] = UInt8(truncatingIfNeeded: (i * 7) ^ (i >> 9)) } }
    for block in [1 << 20, 4 << 20, 16 << 20] {
        let z = try deflateBlocks(d, level: 1, block: block)
        let inf = try Inflater()
        var back = Data()
        try inf.feed(z) { back.append($0) }
        check(inf.done && back == d, "block \(block): inflates to the input")
    }
    let z = try Deflater(level: 6)
    var stream = Data()
    for k in stride(from: 0, to: d.count, by: 3 << 20) {
        try z.feed(d[k..<min(k + (3 << 20), d.count)], finish: false) { stream.append($0) }
    }
    try z.feed(Data(), finish: true) { stream.append($0) }
    let inf = try Inflater()
    var back = Data()
    try inf.feed(stream) { back.append($0) }
    check(back == d, "Deflater fed in pieces")
    let emptyStream = try deflateData(Data(), level: 1)
    check(emptyStream.count > 0, "an empty input still makes a stream")

    let raw = work.appendingPathComponent("r41-raw.bin"), packed = work.appendingPathComponent("r41-packed.bin")
    try d.write(to: raw)
    try deflateBlocks(d, level: 1).write(to: packed)
    let packedSize = UInt64(try Data(contentsOf: packed).count)
    let zipURL = work.appendingPathComponent("r41-files.zip")
    let w = try ZipWriter(url: zipURL)
    try w.add("stored.bin", file: raw, size: UInt64(d.count), crc: crc32Of(d))
    try w.add("packed.bin", file: packed, size: UInt64(d.count), crc: crc32Of(d), packed: packedSize)
    let empty = work.appendingPathComponent("r41-empty.bin")
    try Data().write(to: empty)
    try w.add("empty.bin", file: empty, size: 0, crc: 0)
    try w.add("small.txt", Data("hi".utf8), level: 0)
    w.close()
    let r = try ZipReader(url: zipURL)
    for e in r.entries {
        let got = try r.data(e)
        check(got == (e.name == "small.txt" ? Data("hi".utf8) : e.name == "empty.bin" ? Data() : d), e.name)
    }
    check(r.entries.map(\.method) == [0, 8, 0, 0], "methods \(r.entries.map(\.method))")
    let c = try r.clone()
    let cloned = try c.data(c.entries[1])
    check(cloned == d, "a clone reads on its own handle")
    let (rc, _, err) = try run(["unzip", "-tq", zipURL.path])
    check(rc == 0, "unzip -t: \(err)")
}

test("refusals") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    for (name, code) in [("notanipa.ipa", "bad_ipa"), ("escape.ipa", "bad_ipa"), ("encrypted.ipa", "encrypted")] {
        do {
            _ = try signer.sign(fixtures.appendingPathComponent(name), to: work.appendingPathComponent("x.ipa"))
            check(false, "\(name) signed")
        } catch let e as SignError { check(e.code == code, "\(name): \(e)") }
    }
}

test("F509: an app decrypted but for its extension installs without the extension, and says so") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    var logged = [String]()
    signer.log = { logged.append($0) }
    let out = work.appendingPathComponent("half-decrypted-signed.ipa")
    let app = try signer.sign(fixtures.appendingPathComponent("half-decrypted.ipa"), to: out)
    check(app.removed == ["PlugIns/Share.appex"], "removed \(app.removed)")
    check(app.encryptedExtensions == ["PlugIns/Share.appex|com.apple.widgetkit-extension"], "\(app.encryptedExtensions)")
    check(logged.contains("Left out PlugIns/Share.appex: encrypted"), "log \(logged)")
    let f = try entries(out)
    check(!f.keys.contains { $0.contains("PlugIns/") }, "no PlugIns left")
    check(f["Payload/Fixture.app/Fixture"] != nil, "the app is there")
    // the app's own executable still encrypted: the old error, even with the extension encrypted too
    do {
        _ = try signer.sign(fixtures.appendingPathComponent("encrypted.ipa"), to: work.appendingPathComponent("x2.ipa"))
        check(false, "an encrypted app signed")
    } catch let e as SignError { check(e.code == "encrypted", "\(e)") }
}

test("B21: a nested bundle or framework without its executable is sealed as resources, not an error") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    var logged = [String]()
    signer.log = { logged.append($0) }
    let out = work.appendingPathComponent("missing-exe-signed.ipa")
    let app = try signer.sign(fixtures.appendingPathComponent("missing-exe.ipa"), to: out)
    check(app.skipped == ["Frameworks/Kit.framework", "YTUHD.bundle"], "skipped \(app.skipped)")
    check(logged.contains("Skipped YTUHD.bundle: no executable"), "log \(logged)")
    check(logged.contains { $0.hasPrefix("Signed Tiny.app (") } && logged.contains { $0.hasPrefix("Read ") }, "console log \(logged)")
    let f = try entries(out)
    let a = "Payload/Tiny.app/"
    check(f[a + "YTUHD.bundle/_CodeSignature/CodeResources"] == nil && f[a + "YTUHD.bundle/YTUHD"] == nil, "nothing made in the bundle")
    check(f[a + "Frameworks/Kit.framework/_CodeSignature/CodeResources"] == nil, "no seal of its own in the framework")
    try verifySigned(f[a + "Tiny"]!, name: "Tiny-missing-exe", expectIdent: "com.ryha.ifizbox", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
    let files2 = cr["files2"] as! [String: Any]
    for rel in ["YTUHD.bundle/Info.plist", "Frameworks/Kit.framework/Info.plist", "Frameworks/Kit.framework/kit.txt",
                "DontEatMyContent.bundle/Info.plist"] { // an empty CFBundleExecutable: a resource bundle (YouMod)
        check((files2[rel] as? [String: Any])?["hash2"] as? Data == sha256(f[a + rel]!), "\(rel) sealed by the app")
    }
    check((files2["YTUHD.bundle/en.lproj/Localizable.strings"] as? [String: Any])?["optional"].flatMap(plistBool) == true, "lproj in the bundle")
    // The app's own executable missing is still an error.
    do {
        _ = try signer.sign(fixtures.appendingPathComponent("noexe.ipa"), to: work.appendingPathComponent("x.ipa"))
        check(false, "an app without its executable signed")
    } catch let e as SignError { check(e.code == "bad_ipa" && "\(e)".contains("X is missing"), "\(e)") }
}

test("B162: a loose 32-bit-only Mach-O is sealed as a resource, not an error") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    var logged = [String]()
    signer.log = { logged.append($0) }
    let input = fixtures.appendingPathComponent("thin32.ipa")
    let out = work.appendingPathComponent("thin32-signed.ipa")
    let app = try signer.sign(input, to: out)
    check(app.skipped == ["modules/fat32_libretro_ios.dylib", "modules/old_libretro_ios.dylib"], "skipped \(app.skipped)")
    check(logged.contains("Kept 2 32-bit files as they are") && !logged.contains { $0.contains("32-bit only") }, "log \(logged)")
    let f = try entries(out), orig = try entries(input)
    let a = "Payload/Fixture.app/"
    for rel in ["modules/old_libretro_ios.dylib", "modules/fat32_libretro_ios.dylib"] {
        check(f[a + rel] != nil && f[a + rel] == orig[a + rel], "\(rel) kept as it was")
    }
    try verifySigned(f[a + "modules/new_libretro_ios.dylib"]!, name: "new-core", expectIdent: "new_libretro_ios", team: team,
                     info: nil, resources: nil, ents: false)
    try verifySigned(f[a + "Fixture"]!, name: "Fixture-thin32", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
    let files2 = cr["files2"] as! [String: Any]
    for rel in ["modules/old_libretro_ios.dylib", "modules/fat32_libretro_ios.dylib", "modules/new_libretro_ios.dylib"] {
        check((files2[rel] as? [String: Any])?["hash2"] as? Data == sha256(f[a + rel]!), "\(rel) sealed by the app")
    }
    let fat = try fixture("fat.macho"), thin = try fixture("unsigned.macho")
    check(MachO.has64BitCode(fat) && MachO.has64BitCode(thin), "64-bit code found")
    check(!MachO.has64BitCode(Data([0xCE, 0xFA, 0xED, 0xFE, 12, 0, 0, 0])), "thin armv7 has none")
}

test("B585: a nested bundle's 32-bit-only executable is sealed as a resource; the app's own is refused") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let a = "Payload/Fixture.app/"
    for name in ["kit32", "kitfat32"] {
        let signer = IPASigner(profile: profile, identity: identity)
        var logged = [String]()
        signer.log = { logged.append($0) }
        let input = fixtures.appendingPathComponent("\(name).ipa")
        let out = work.appendingPathComponent("\(name)-signed.ipa")
        let app = try signer.sign(input, to: out)
        check(app.skipped == ["Frameworks/Kit.framework/Kit"], "\(name) skipped \(app.skipped)")
        let f = try entries(out), orig = try entries(input)
        check(f[a + "Frameworks/Kit.framework/Kit"] == orig[a + "Frameworks/Kit.framework/Kit"], "\(name): kept as it was")
        check(f[a + "Frameworks/Kit.framework/_CodeSignature/CodeResources"] == nil, "\(name): the framework is not sealed itself")
        try verifySigned(f[a + "Fixture"]!, name: "Fixture-\(name)", expectIdent: "dev.ifizbox.fixture", team: team,
                         info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
        let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
        let files2 = cr["files2"] as! [String: Any]
        check((files2["Frameworks/Kit.framework/Kit"] as? [String: Any])?["hash2"] as? Data == sha256(f[a + "Frameworks/Kit.framework/Kit"]!),
              "\(name): sealed by the app")
    }
    let signer = IPASigner(profile: profile, identity: identity)
    do {
        _ = try signer.sign(fixtures.appendingPathComponent("main32.ipa"), to: work.appendingPathComponent("main32-signed.ipa"))
        check(false, "a 32-bit-only main executable must fail")
    } catch let e as SignError { check(e.code == "bad_macho", "a 32-bit-only main executable still fails: \(e)") }
}

test("B769: a symlink that leaves the app is left out; the ones inside it stay") {
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    var logged = [String]()
    signer.log = { logged.append($0) }
    let input = fixtures.appendingPathComponent("links.ipa")
    let out = work.appendingPathComponent("links-signed.ipa")
    let app = try signer.sign(input, to: out)
    let f = try entries(out), orig = try entries(input)
    let a = "Payload/Fixture.app/"
    let files2 = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
    let sealed = files2["files2"] as! [String: Any]
    for rel in ["RootFS/private/var/db/timezone/localtime", "RootFS/private/var/escape", "hop"] {
        check(f[a + rel] == nil, "\(rel) left out of the IPA")
        check(sealed[rel] == nil, "\(rel) left out of the seal")
        check(logged.filter { $0.contains(rel) }.count == 1, "\(rel) named in the log once: \(logged)")
    }
    for rel in ["link.txt", "RootFS/up", "RootFS/tmp", "RootFS/private/var/logs/ramrod", "PlugIns/Share.appex/hello"] {
        check(f[a + rel] != nil && f[a + rel] == orig[a + rel], "\(rel) kept")
        check((sealed[rel] as? [String: Any])?["symlink"] != nil, "\(rel) sealed as a link")
    }
    check(app.skipped == ["RootFS/usr/lib/fat32.dylib", "RootFS/usr/lib/old.dylib"], "skipped \(app.skipped)")
    for rel in app.skipped { check(f[a + rel] != nil && f[a + rel] == orig[a + rel], "\(rel) byte-identical") }
}

test("HTTP requests and ranges") {
    check(try HTTPRequest.parse(Data("GET /a HTTP/1.1\r\nHost: x".utf8)) == nil, "incomplete header waits")
    let r = try HTTPRequest.parse(Data("GET /t/app.ipa?x=1 HTTP/1.1\r\nHost: 127.0.0.1\r\nRange: bytes=10-19\r\n\r\n".utf8))!
    check(r.method == "GET" && r.path == "/t/app.ipa", "\(r.method) \(r.path)")
    check(r.range(size: 100) == .some(10...19), "range a-b")
    let h = { (v: String) in HTTPRequest(method: "GET", path: "/", headers: ["range": v]) }
    check(h("bytes=90-").range(size: 100) == .some(90...99), "range a-")
    check(h("bytes=-5").range(size: 100) == .some(95...99), "suffix range")
    check(h("bytes=50-500").range(size: 100) == .some(50...99), "clamped")
    check(h("bytes=100-").range(size: 100) == nil, "past the end is unsatisfiable")
    check(HTTPRequest(method: "GET", path: "/", headers: [:]).range(size: 100) == .some(nil), "no range: everything")
    check((try? HTTPRequest.parse(Data("NONSENSE\r\n\r\n".utf8))) == nil, "bad request line refused")
    let head = String(decoding: HTTPResponse.head(206, [("Content-Length", "10")]), as: UTF8.self)
    check(head.hasPrefix("HTTP/1.1 206 Partial Content\r\n") && head.hasSuffix("\r\n\r\n"), head)
}

test("B29: the IPA counts as served only once every byte went out, over all requests") {
    // A 42.7 MB IPA as iOS's installer may fetch it: the zip's end first, then the whole file cut short and resumed.
    let size: UInt64 = 43_709_494
    var c = ByteCoverage()
    check(!c.covers(size: size) && c.count == 0, "nothing sent")
    c.add(size - 65_536...size - 1)
    check(!c.covers(size: size), "the end alone (it reaches the last byte) isn't the whole IPA")
    c.add(0...20_000_000)
    check(!c.covers(size: size) && c.ranges.count == 2, "a gap left: \(c.ranges)")
    c.add(20_000_001...size - 65_537)
    check(c.covers(size: size) && c.ranges == [0...size - 1], "touching ranges joined: \(c.ranges)")
    check(c.count == size, "each byte counted once: \(c.count)")
    var d = ByteCoverage()
    d.add(0...size - 1); d.add(100...200)
    check(d.covers(size: size) && d.count == size, "a repeat adds nothing")
    var e = ByteCoverage()
    e.add(10...19); e.add(0...4); e.add(5...9)
    check(e.ranges == [0...19] && e.covers(size: 20) && !e.covers(size: 21), "\(e.ranges)")
    check(ByteCoverage().covers(size: 0), "an empty file")
}

test("install server listener reuse (B128)") {
    let g: TimeInterval = 5
    // The user's iOS 27 log: the first app served, iFizBox suspended for minutes, the next queued app reused a
    // listener that still said ready while iOS had shut its socket: ECONNREFUSED. Idle means a fresh listener.
    check(ListenerStart.decide(has: true, ready: true, serving: false, sinceBeat: 0, gap: g) == .fresh, "idle ready listener")
    check(ListenerStart.decide(has: true, ready: false, serving: false, sinceBeat: 0, gap: g) == .fresh, "idle broken listener")
    check(ListenerStart.decide(has: false, ready: false, serving: true, sinceBeat: 0, gap: g) == .fresh, "no listener")
    check(ListenerStart.decide(has: true, ready: true, serving: true, sinceBeat: 1, gap: g) == .reuse, "serving, beating")
    check(ListenerStart.decide(has: true, ready: true, serving: true, sinceBeat: 300, gap: g) == .revive, "serving, frozen since")
    check(ListenerStart.decide(has: true, ready: false, serving: true, sinceBeat: 1, gap: g) == .revive, "serving, not ready")
}

test("manifest and itms link") {
    let m = try InstallManifest.manifest(ipaURL: "http://127.0.0.1:4242/t/app.ipa", bundleID: "dev.ifizbox.fixture", version: "1.0", title: "Fixture")
    let pl = try PropertyListSerialization.propertyList(from: m, format: nil) as? [String: Any]
    let item = (pl?["items"] as? [[String: Any]])?.first
    check(((item?["assets"] as? [[String: Any]])?.first?["url"] as? String) == "http://127.0.0.1:4242/t/app.ipa", "asset url")
    check((item?["metadata"] as? [String: Any])?["bundle-identifier"] as? String == "dev.ifizbox.fixture", "bundle id")
    check(InstallManifest.itmsURL(manifest: "https://ifizbox.com/sign/manifest?bundleid=a.b&port=4242")
          == "itms-services://?action=download-manifest&url=https%3A%2F%2Fifizbox.com%2Fsign%2Fmanifest%3Fbundleid%3Da.b%26port%3D4242", "itms link")
}

test("F77: My IPAs signs a local IPA file") {
    let A = "Payload/Fixture.app/"
    let lib = IPALibrary(root: work.appendingPathComponent("lib/Documents"), store: work.appendingPathComponent("lib/Store"))
    check(IPALibrary.safeName("https://x.test/dl/My%20App.IPA") == "My App.ipa", "safe name \(IPALibrary.safeName("https://x.test/dl/My%20App.IPA"))")
    check(IPALibrary.safeName("../../.hidden") == "hidden.ipa", "no folders, no dots: \(IPALibrary.safeName("../../.hidden"))")
    check(IPALibrary.safeName("") == "App.ipa", "empty")
    check(!IPALibrary.validName("../x.ipa") && !IPALibrary.validName(".x.ipa") && !IPALibrary.validName("x.zip") && IPALibrary.validName("A b.ipa"), "valid names")
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let b = try lib.add(fixtures.appendingPathComponent("notanipa.ipa"), name: "Rich.ipa", move: false)
    check(a == "Rich.ipa" && b == "Rich 2.ipa", "unique names \(a) \(b)")
    check(lib.files() == ["Rich.ipa", "Rich 2.ipa"], "files \(lib.files())")
    let d = try lib.details(a)
    check(d.name == "Fixture" && d.bundleID == "dev.ifizbox.fixture" && d.error == nil, "details \(d.name) \(d.bundleID) \(d.error ?? "")")
    check(!d.extensions.isEmpty, "extensions read")
    check(try lib.details(b).error != nil, "a zip that isn't an IPA is listed with an error")
    let cert = identity.certificate
    // F665b: Add to App refuses an App Store copy as soon as it is added
    let c = try lib.add(fixtures.appendingPathComponent("encrypted.ipa"), name: "Locked.ipa", move: false)
    check(lib.json(a, certificate: nil)["encrypted"] as? Bool == false, "json: not encrypted")
    check(lib.json(c, certificate: nil)["encrypted"] as? Bool == true, "json: encrypted")
    try FileManager.default.removeItem(at: lib.url(c))
    check(lib.signed(a, certificate: cert) == nil, "not signed yet")
    check(lib.json(a, certificate: cert)["signed"] is NSNull, "json: not signed")
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let s = try lib.sign(a, signer: IPASigner(profile: profile, identity: identity), certificate: cert, expires: nil, work: work)
    check(s.bundleID == "dev.ifizbox.fixture", "signed as \(s.bundleID)")
    check(lib.signed(a, certificate: cert) != nil, "signed, ready to install")
    check(lib.signed(a, certificate: try fixture("other.der")) == nil, "another certificate: not signed")
    check(lib.signed(a, certificate: nil) == nil, "no certificate: not signed")
    let f = try entries(lib.signedURL(a))
    try verifySigned(f[A + "Fixture"]!, name: "Fixture", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[A + "Info.plist"], resources: f[A + "_CodeSignature/CodeResources"], ents: true)
    check(try entries(lib.root.appendingPathComponent(a))[A + "_CodeSignature/CodeResources"] == Data("old seal".utf8), "the IPA itself stays as added")
    // New Sign Options: the signed copy no longer fits and goes.
    var o = SignOptions()
    o.name = "Renamed"
    try lib.setOptions(a, o)
    check(lib.signed(a, certificate: cert) == nil && !FileManager.default.fileExists(atPath: lib.signedURL(a).path), "options changed: re-sign")
    let s2 = try lib.sign(a, signer: IPASigner(profile: profile, identity: identity), certificate: cert,
                          expires: Date(timeIntervalSinceNow: 3600), work: work)
    check(s2.name == "Renamed" && lib.options(a).name == "Renamed", "signed with the options")
    check(lib.signed(a, certificate: cert, now: Date(timeIntervalSinceNow: 7200)) == nil, "expired: not signed")
    // The IPA replaced in Files: the copy doesn't fit.
    try FileManager.default.removeItem(at: lib.root.appendingPathComponent(a))
    try FileManager.default.copyItem(at: fixtures.appendingPathComponent("rich.ipa"), to: lib.root.appendingPathComponent(a))
    try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: 60)], ofItemAtPath: lib.root.appendingPathComponent(a).path)
    check(lib.signed(a, certificate: cert) == nil, "replaced IPA: not signed")
    try lib.delete(a)
    check(lib.files() == ["Rich 2.ipa"] && !FileManager.default.fileExists(atPath: lib.signedURL(a).path), "deleted with its copy")
    try FileManager.default.removeItem(at: lib.root.appendingPathComponent(b))
    lib.sweep()
    check(((try? FileManager.default.contentsOfDirectory(atPath: lib.store.path)) ?? ["x"]).isEmpty, "sweep clears leftovers")
}

// F243: an IPA without Sign Options follows the global Keep Bundle IDs (`keep`); one with them, its own switch.
test("F243: My IPAs' Sign follows Keep Bundle IDs") {
    let lib = IPALibrary(root: work.appendingPathComponent("lib243/Documents"), store: work.appendingPathComponent("lib243/Store"))
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let cert = identity.certificate
    check(!lib.hasOptions(a) && (lib.json(a, certificate: cert)["options"] as? [String: Any])?["keepBundleId"] is NSNull,
          "no Sign Options: keepBundleId null")
    check(lib.options(a, keep: nil).keepBundleID && !lib.options(a, keep: false).keepBundleID && lib.options(a, keep: true).keepBundleID,
          "no Sign Options: the global setting (absent: on)")
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let s = try lib.sign(a, signer: IPASigner(profile: profile, identity: identity), certificate: cert, expires: nil, work: work, keep: false)
    check(s.options.keepBundleID == false, "signed the old way with the setting off")
    check(lib.signed(a, certificate: cert, keep: false) != nil, "counts while the setting stays off")
    check(lib.signed(a, certificate: cert) == nil && lib.signed(a, certificate: cert, keep: true) == nil, "setting on: not signed")
    check(lib.json(a, certificate: cert, keep: false)["signed"] is [String: Any], "json: signed with the setting off")
    // Saved Sign Options with the switch on: the setting no longer decides.
    var o = SignOptions()
    o.keepBundleID = true
    try lib.setOptions(a, o)
    check(lib.hasOptions(a) && lib.options(a, keep: false).keepBundleID, "Sign Options win over the setting")
    check(lib.signed(a, certificate: cert, keep: false) == nil, "the old-way copy no longer fits")
    check((lib.json(a, certificate: cert)["options"] as? [String: Any])?["keepBundleId"] as? Bool == true, "json: the saved switch")
    o.keepBundleID = false
    try lib.setOptions(a, o)
    check(!lib.options(a, keep: true).keepBundleID, "saved off stays off with the setting on")
    try lib.delete(a)
}

// B509: Sign Options saved without keepBundleId (a free Apple ID's profile has no switch) hold no choice; the nil of
// options saved before Keep Bundle IDs still means the old way.
test("B509: Sign Options saved without a Keep Bundle ID choice follow the setting") {
    let lib = IPALibrary(root: work.appendingPathComponent("lib509/Documents"), store: work.appendingPathComponent("lib509/Store"))
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let cert = identity.certificate
    let saved = { (lib.json(a, certificate: cert)["options"] as? [String: Any])?["keepBundleId"] }
    try lib.setOptions(a, try SignOptions(json: ["name": "Mine"]))
    check(lib.hasOptions(a) && saved() is NSNull, "json: keepBundleId null")
    check(lib.options(a, keep: nil).keepBundleID && !lib.options(a, keep: false).keepBundleID && lib.options(a, keep: true).keepBundleID,
          "the global setting decides (absent: on)")
    check(lib.options(a, keep: false).name == "Mine", "the other options stay")
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let s = try lib.sign(a, signer: IPASigner(profile: profile, identity: identity), certificate: cert, expires: nil, work: work, keep: false)
    check(s.options.keepBundleID == false && s.options.keepUnchosen == nil, "the copy records how it was signed")
    try lib.setOptions(a, try SignOptions(json: ["name": "Mine"]))
    check(lib.signed(a, certificate: cert, keep: false) != nil, "saved again unchanged: the copy stays")
    check(lib.signed(a, certificate: cert) == nil, "setting on: not signed")
    try lib.setOptions(a, try SignOptions(json: ["name": "Other"]))
    check(lib.signed(a, certificate: cert, keep: false) == nil, "other options: the copy goes")
    try lib.setOptions(a, try SignOptions(json: ["keepBundleId": true]))
    check(saved() as? Bool == true && lib.options(a, keep: false).keepBundleID, "a choice is still saved")
    // saved before Keep Bundle IDs: no keepBundleId key at all
    try Data(#"{"fixArm64e":true,"removeExtensions":[]}"#.utf8).write(to: lib.store.appendingPathComponent(a + ".options.json"))
    check(saved() as? Bool == false && !lib.options(a, keep: true).keepBundleID, "pre-F237 options: the old way")
    try lib.delete(a)
}

// B229: the IPA queue signs a My IPAs file into a copy of its own (SignAhead.swift); keepSigned makes it the file's
// signed copy when it was signed the way a sign here would, so the row reads Signed after that install.
test("B229: My IPAs keeps the queue's signed copy") {
    let lib = IPALibrary(root: work.appendingPathComponent("lib229/Documents"), store: work.appendingPathComponent("lib229/Store"))
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let cert = identity.certificate
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let out = work.appendingPathComponent("b229-ahead.ipa")
    let signer = IPASigner(profile: profile, identity: identity)
    signer.options = lib.options(a, keep: nil)
    let app = try signer.sign(lib.root.appendingPathComponent(a), to: out)
    var other = SignOptions()
    other.name = "Elsewhere"
    check(try !lib.keepSigned(a, from: out, app: app, options: other, certificate: cert, signed: Date(), expires: nil),
          "other options: not kept")
    check(lib.signed(a, certificate: cert) == nil, "still not signed")
    check(try lib.keepSigned(a, from: out, app: app, options: signer.options, certificate: cert, signed: Date(), expires: nil),
          "its own options: kept")
    check(FileManager.default.fileExists(atPath: out.path), "the queue's copy stays where it is")
    let s = lib.signed(a, certificate: cert)
    check(s?.bundleID == app.bundleID, "signed as \(s?.bundleID ?? "nil")")
    check(lib.json(a, certificate: cert)["signed"] is [String: Any], "json: signed")
    check(try entries(lib.signedURL(a)) == entries(out), "the same IPA")
    check(lib.signed(a, certificate: cert, keep: false) == nil, "Keep Bundle IDs off: that copy doesn't count")
    check(try !lib.keepSigned(a, from: out, app: app, options: signer.options, certificate: cert, signed: Date(), expires: nil, keep: false),
          "signed with the setting on, kept with it off: not kept")
    try FileManager.default.removeItem(at: out)
    try lib.delete(a)
    lib.sweep()
    check(((try? FileManager.default.contentsOfDirectory(atPath: lib.store.path)) ?? ["x"]).isEmpty, "nothing left behind")
}

// F380: signing.prepare {url, keepInLibrary} (SignAhead.swift) holds its one download before the signer deletes it, and
// signing.open moves that into My IPAs: a library entry from the same bytes, with no second download (library.add).
test("F380: a custom install's download lands in My IPAs without a second download") {
    let lib = IPALibrary(root: work.appendingPathComponent("lib380/Documents"), store: work.appendingPathComponent("lib380/Store"))
    let tmp = work.appendingPathComponent("lib380/work")
    try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    // the one download (Sideload.download's file in SignBridge.work)
    let download = tmp.appendingPathComponent("t1-in.ipa")
    try FileManager.default.copyItem(at: fixtures.appendingPathComponent("rich.ipa"), to: download)
    let held = IPALibrary.hold(download, in: tmp, token: "t1")
    check(held != nil && held!.lastPathComponent == "t1-mine.ipa", "held \(held?.path ?? "nil")")
    check(((try? FileManager.default.attributesOfItem(atPath: download.path))?[.referenceCount] as? Int) == 2,
          "a hard link, not a copy")
    // SignAhead.sign: the signer reads the download and deletes it after
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let out = tmp.appendingPathComponent("t1-ahead.ipa")
    _ = try IPASigner(profile: profile, identity: identity).sign(download, to: out)
    try FileManager.default.removeItem(at: download)
    check(lib.files().isEmpty, "nothing in My IPAs before the install went through")
    // signing.open went through: MyIPAs.keepDownload
    let file = try lib.keep(held!, url: URL(string: "https://example.com/dl/Fixture-1.0.ipa")!)
    check(file == "Fixture-1.0.ipa" && lib.files() == [file], "one library entry \(lib.files())")
    check(!FileManager.default.fileExists(atPath: held!.path), "moved, not copied")
    check(try entries(lib.root.appendingPathComponent(file)) == entries(fixtures.appendingPathComponent("rich.ipa")), "the downloaded IPA as it came")
    let d = try lib.details(file)
    check(d.bundleID == "dev.ifizbox.fixture" && d.error == nil, "listed as the app \(d.bundleID)")
    // a link without .ipa is named after the app inside, as library.add names it
    let again = tmp.appendingPathComponent("t2-in.ipa")
    try FileManager.default.copyItem(at: fixtures.appendingPathComponent("rich.ipa"), to: again)
    let named = try lib.keep(IPALibrary.hold(again, in: tmp, token: "t2")!, url: URL(string: "https://example.com/get?id=7")!)
    check(named.hasPrefix(d.name) && named.hasSuffix(".ipa"), "named after the app: \(named)")
    // a held file that isn't an IPA isn't kept, and stays for the caller to delete
    let bad = IPALibrary.hold(fixtures.appendingPathComponent("notanipa.ipa"), in: tmp, token: "t3")!
    check((try? lib.keep(bad, url: URL(string: "https://example.com/x.ipa")!)) == nil, "not an IPA: refused")
    check(lib.files().count == 2 && FileManager.default.fileExists(atPath: bad.path), "nothing added for it")
    try FileManager.default.removeItem(at: bad)
    try FileManager.default.removeItem(at: out)
    try FileManager.default.removeItem(at: again)
    for f in lib.files() { try lib.delete(f) }
}

// F236: this iPhone in the profile (DeviceCheck.swift; core/signing.js deviceCheck is the same check).
test("device check") {
    func prof(_ extra: String) -> Data {
        Data(("junk<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict><key>Name</key><string>T</string>"
            + extra + "</dict></plist>junk").utf8)
    }
    func devs(_ u: String...) -> String { "<key>ProvisionedDevices</key><array>" + u.map { "<string>\($0)</string>" }.joined() + "</array>" }
    let seven = "cb21a7f0caffd4807d41e713456f134cc958b076", other = "00008030-0011223344556677", new = "00008110-000A1B2C3D4E5F60"
    let two = prof(devs(seven, new))
    check(DeviceCheck.devices(profile: two).udids == [seven.uppercased(), new], "two devices read")
    check(DeviceCheck.check(profile: two, phone: .udid(seven)).state == .inProfile, "UDID in the profile")
    let out = DeviceCheck.check(profile: two, phone: .udid(other))
    check(out.state == .out && out.udid == other && out.count == 2, "UDID not in the profile")
    check(DeviceCheck.problem(out)?.code == "device_not_in_profile", "out is a problem")
    check(DeviceCheck.problem(out)?.message == DeviceCheck.notInText(other), "with the sentence")
    check(DeviceCheck.check(profile: two, phone: .candidates([seven, new])).state == .inProfile, "every candidate listed")
    check(DeviceCheck.check(profile: two, phone: .candidates([other])).state == .out, "no candidate listed")
    check(DeviceCheck.check(profile: two, phone: .candidates([seven, other])).state == .unknown, "some candidates listed")
    check(DeviceCheck.check(profile: two, phone: nil).state == .unknown, "no UDID")
    check(DeviceCheck.problem(DeviceCheck.check(profile: two, phone: nil)) == nil, "unknown isn't a problem")
    check(DeviceCheck.check(profile: prof("<key>ProvisionsAllDevices</key><true/>"), phone: .udid(other)).state == .skip, "all devices")
    check(DeviceCheck.check(profile: prof(""), phone: .udid(other)).state == .skip, "no device list")
    check(DeviceCheck.phone(fromEmbedded: prof(devs(seven))) == .udid(seven.uppercased()), "embedded: one device")
    check(DeviceCheck.phone(fromEmbedded: prof(devs(seven, new))) == .candidates([seven.uppercased(), new]), "embedded: a set")
    check(DeviceCheck.phone(fromEmbedded: prof("")) == nil, "embedded: no list")
}

// F288: tweaks prepared by the page (core/tweaks.js) go into the app and its executable loads them weakly. The signed
// IPA stays in work/tweaked.ipa for native/test_sign.py's own otool-style reading.
test("F288: tweak injection") {
    var dylib = try fixture("unsigned.macho")
    dylib.putLE32(6, at: 12) // MH_DYLIB
    let plist = try PropertyListSerialization.data(fromPropertyList: ["CFBundleExecutable": "TweakKit", "CFBundleIdentifier": "dev.tweak.kit",
                                                                      "CFBundlePackageType": "FMWK"], format: .xml, options: 0)
    let json: [String: Any] = [
        "files": [["path": "Frameworks/Fixture.dylib", "data": dylib.base64EncodedString()],
                  ["path": "Frameworks/TweakKit.framework/TweakKit", "data": dylib.base64EncodedString()],
                  ["path": "Frameworks/TweakKit.framework/Info.plist", "data": plist.base64EncodedString()],
                  ["path": "Fixture.bundle/Info.plist", "data": plist.base64EncodedString()]],
        "inject": ["@rpath/Fixture.dylib", "@rpath/TweakKit.framework/TweakKit"],
        "names": ["fixture.deb", "TweakKit.framework.zip"],
    ]
    let opts = try SignOptions(json: ["tweaks": json])
    check(opts.tweaks?.files.count == 4 && opts.tweaks?.names == ["fixture.deb", "TweakKit.framework.zip"], "parsed")
    check((try SignOptions(json: [:])).tweaks == nil, "none")
    for bad: [String: Any] in [["files": [["path": "../evil.dylib", "data": "AA=="]], "inject": []],
                               ["files": [["path": "Payload.dylib", "data": "AA=="]], "inject": []],
                               ["files": [["path": "Frameworks/A.dylib", "data": "AA=="]], "inject": ["@rpath/B.dylib"]],
                               ["files": [["path": "Frameworks/A.dylib", "data": "AA=="]], "inject": ["/usr/lib/A.dylib"]]] {
        do { _ = try SignOptions(json: ["tweaks": bad]); check(false, "accepted \(bad)") } catch let e as SignError { check(e.code == "bad_options", "\(e)") }
    }
    // the stored options (Re-sign, My IPAs) keep them
    let stored = try JSONDecoder().decode(SignedRecord.StoredOptions.self, from: try JSONEncoder().encode(opts.stored))
    check(SignOptions(stored).tweaks == opts.tweaks, "stored and read back")
    check(SignOptions().stored != opts.stored, "tweaks count in equality")

    // MachOEdit on its own: once, then not twice; the rpath once
    let exe = try fixture("unsigned.macho")
    let (once, added) = try MachOEdit.inject(exe, ["@rpath/A.dylib"])
    check(added == ["@rpath/A.dylib"] && once.count == exe.count, "added in place")
    check(MachOEdit.dylibs(once).last == "@rpath/A.dylib" && MachOEdit.rpaths(once) == [TweakSet.rpath], "\(MachOEdit.dylibs(once))")
    let (twice, again) = try MachOEdit.inject(once, ["@rpath/A.dylib"])
    check(again.isEmpty && twice == once, "nothing twice")
    let fat = try fixture("fat.macho")
    let (fatOut, _) = try MachOEdit.inject(fat, ["@rpath/A.dylib"])
    for (off, _) in MachOEdit.slices(fatOut) where fatOut.le32(at: off) == MachO.magic64 {
        check(try MachOEdit.commands(fatOut, at: off).contains { $0.cmd == MachOEdit.loadWeakDylib && $0.name == "@rpath/A.dylib" }, "every slice")
    }

    let profile = try Profile(try fixture("profile.mobileprovision"))
    let signer = IPASigner(profile: profile, identity: identity)
    signer.options = opts
    var logged = [String]()
    signer.log = { logged.append($0) }
    let out = work.appendingPathComponent("tweaked.ipa")
    // F620: the tweak check goes in after them, told their load paths; nothing to report adds none
    TweakCheck.dylib = { dylib }
    defer { TweakCheck.dylib = { nil } }
    let others = TweakSet(files: [TweakFile(path: "Frameworks/ours.dylib", data: dylib)], inject: ["@rpath/ours.dylib"])
    check(try TweakCheck.adding(to: others, user: nil, dylib: dylib) == others, "none of the user's: no check")
    let app = try signer.sign(fixtures.appendingPathComponent("rich.ipa"), to: out)
    check(app.injected == ["@rpath/Fixture.dylib", "@rpath/TweakKit.framework/TweakKit"], "\(app.injected)")
    check(logged.contains("Added Fixture.dylib: loads when the app opens") && !logged.contains { $0.contains("tweakcheck") }
          && logged.contains { $0.hasPrefix("Tweaks: fixture.deb, TweakKit.framework.zip") }, "\(logged)")
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    let main = f[a + "Fixture"]!
    check(MachOEdit.dylibs(main).suffix(3) == ["@rpath/Fixture.dylib", "@rpath/TweakKit.framework/TweakKit", TweakCheck.inject], "\(MachOEdit.dylibs(main))")
    let told = try PropertyListSerialization.propertyList(from: f[a + TweakCheck.configPath]!, format: nil) as! [String: Any]
    check(told["inject"] as? [String] == opts.tweaks?.inject && !(told["id"] as? String ?? "").isEmpty, "\(told)")
    try verifySigned(f[a + TweakCheck.dylibPath]!, name: "tweakcheck", expectIdent: "ifizbox-tweakcheck", team: team, info: nil, resources: nil, ents: false)
    check(MachOEdit.rpaths(main).contains(TweakSet.rpath), "rpath")
    try verifySigned(main, name: "Fixture-tweaked", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    try verifySigned(f[a + "Frameworks/Fixture.dylib"]!, name: "tweak", expectIdent: "Fixture", team: team, info: nil, resources: nil, ents: false)
    try verifySigned(f[a + "Frameworks/TweakKit.framework/TweakKit"]!, name: "TweakKit", expectIdent: "dev.tweak.kit", team: team,
                     info: f[a + "Frameworks/TweakKit.framework/Info.plist"],
                     resources: f[a + "Frameworks/TweakKit.framework/_CodeSignature/CodeResources"], ents: false)
    let cr = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as! [String: Any]
    let files2 = cr["files2"] as! [String: Any]
    for rel in ["Frameworks/Fixture.dylib", "Frameworks/TweakKit.framework/TweakKit", "Fixture.bundle/Info.plist"] {
        check((files2[rel] as? [String: Any])?["hash2"] as? Data == sha256(f[a + rel]!), "\(rel) sealed by the app")
    }
    let r = try ZipReader(url: out)
    check(r.entries.first { $0.name == a + "Frameworks/Fixture.dylib" }?.unixMode == 0o100755, "a tweak binary is executable")
}

// B211: an app whose original signature asks for app groups and keychain groups the profile can't give gets the group
// fix (the committed web/app/vendor/groupfix dylib) and its config; iFizBox's own IPA never.
test("B211: group fix") {
    let insta: [String: Any] = ["application-identifier": "OLDTEAM.com.burbn.instagram",
                                "com.apple.security.application-groups": ["group.com.burbn.instagram"],
                                "keychain-access-groups": ["OLDTEAM.com.burbn.instagram"]]
    let mine = ["com.apple.security.application-groups": ["group.com.me.box"]]
    // B227: to the app's own folder whatever the profile has; the older rule's group (the profile's first) as legacy
    check(GroupFix.plan(original: insta, profile: mine) == GroupFix.Plan(groups: ["group.com.burbn.instagram"], target: "", keychain: true,
                                                                         legacy: "group.com.me.box", shared: "group.com.me.box"), "to the app's own folder, legacy copied")
    let was = try PropertyListSerialization.data(fromPropertyList: ["groups": ["group.com.burbn.instagram"], "target": "group.com.me.box", "keychain": true],
                                                 format: .xml, options: 0)
    check(GroupFix.plan(original: insta, profile: mine, previous: was)?.target == "group.com.me.box", "an earlier sign's profile group stays")
    check(GroupFix.plan(original: insta, profile: ["com.apple.security.application-groups": ["group.other"]], previous: was)?.lost == "group.com.me.box",
          "a profile without it: reported lost")
    check(Profile.keychainGroups(["T.*", "com.apple.token"], team: "T", bundleID: "com.me.sideload", keptID: "com.burbn.instagram")
          == ["T.com.burbn.instagram", "T.com.me.sideload"], "keychain group named after the kept ID")
    check(Profile.keychainGroups(["T.com.me.*"], team: "T", bundleID: "com.me.sideload", keptID: "com.burbn.instagram") == ["T.com.me.sideload"],
          "a kept ID the profile's groups don't allow: as before")
    // F515: an app's own keychain groups move under the profile's team and stay when the profile covers them
    let lcOwn = ["OLD.com.kdt.livecontainer.shared", "OLD.com.kdt.livecontainer.shared.1", "OLD.com.kdt.livecontainer.shared.127"]
    check(Profile.keychainGroups(["T.*"], team: "T", bundleID: "com.kdt.livecontainer", keptID: "com.kdt.livecontainer", ownGroups: lcOwn)
          == ["T.com.kdt.livecontainer", "T.com.kdt.livecontainer.shared", "T.com.kdt.livecontainer.shared.1", "T.com.kdt.livecontainer.shared.127"],
          "own keychain groups kept under the new team")
    check(Profile.keychainGroups(["T.com.me.*"], team: "T", bundleID: "com.me.x", keptID: "com.me.x", ownGroups: lcOwn) == ["T.com.me.x"],
          "own keychain groups the profile doesn't cover are dropped")
    check(GroupFix.plan(original: insta, profile: [:]) == GroupFix.Plan(groups: ["group.com.burbn.instagram"], target: "", keychain: true), "to the app's own folder")
    check(GroupFix.plan(original: insta, profile: ["com.apple.security.application-groups": ["group.com.burbn.instagram"]])?.groups == [], "a group the profile has stays")
    check(GroupFix.plan(original: ["application-identifier": "OLD.x"], profile: mine) == nil, "nothing to fix")
    check(GroupFix.plan(original: nil, profile: mine) == nil, "unsigned")
    check(GroupFix.plan(original: insta, profile: ["com.apple.security.application-groups": ["group.com.SideStore.SideStore.AB12CD34EF"]])
          == GroupFix.Plan(groups: ["group.com.burbn.instagram"], target: "", keychain: true), "B778: a store's team group is never copied from")
    // B327: an app with its own keychain group besides TEAM.<App ID> (shared by every app under that App ID) is
    // isolated, even when its original names no groups, and the config tells the dylib
    let two = ["T.com.google.ios.youtube", "T.com.me.sideload"]
    check(GroupFix.plan(original: ["application-identifier": "OLD.x"], profile: [:], keychainGroups: two)
          == GroupFix.Plan(groups: [], target: "", keychain: false, isolate: "T.com.google.ios.youtube"), "B327: isolated with no original groups")
    check(GroupFix.plan(original: insta, profile: [:], keychainGroups: two)?.isolate == "T.com.google.ios.youtube", "B327: isolated beside the group fix")
    check(GroupFix.plan(original: nil, profile: [:], keychainGroups: ["T.com.me.sideload"]) == nil, "B327: one keychain group: nothing to isolate from")
    if let p = GroupFix.plan(original: nil, profile: [:], keychainGroups: two),
       let c = try GroupFix.adding(p, dylib: Data([1]), to: nil).files.first(where: { $0.path == GroupFix.configPath }),
       let d = try PropertyListSerialization.propertyList(from: c.data, format: nil) as? [String: Any] {
        check(d["isolate"] as? String == "T.com.google.ios.youtube", "B327: the config carries isolate")
    } else { check(false, "B327: a plan and config for isolate") }
    check(GroupFix.logLine(GroupFix.Plan(groups: [], target: "", keychain: false, isolate: "T.a")).hasSuffix(
        "; passwords kept in T.a, the shared groups' copied in once if the app ran before"), "B327: the log line names isolate")
    // B327: the sign log names the whole config, or why there is none
    check(GroupFix.logLine(GroupFix.plan(original: insta, profile: mine))
          == "Group fix: group.com.burbn.instagram -> the app's own folder; keychain groups stripped; group.com.me.box copied in once if the app ran before; shared with its notification extensions through group.com.me.box",
          "\(GroupFix.logLine(GroupFix.plan(original: insta, profile: mine)))")
    check(GroupFix.logLine(nil) == "Group fix: none (the original signature names no app groups or keychain groups)", "no fix")
    check(Profile.keychainLine(["application-identifier": "T.com.me.sideload", "keychain-access-groups": ["T.com.burbn.instagram", "T.com.me.sideload"]])
          == "Keychain: T.com.burbn.instagram, T.com.me.sideload (application-identifier T.com.me.sideload)", "keychain line")
    check(Profile.keychainLine([:]) == "Keychain: no keychain groups (application-identifier none)", "empty keychain line")
    let prev = try GroupFix.adding(GroupFix.plan(original: insta, profile: [:])!, dylib: Data(), to: nil).files[1].data
    check(GroupFix.plan(original: ["keychain-access-groups": ["T.x"]], profile: mine, previous: prev)?.groups == ["group.com.burbn.instagram"],
          "signed again: the earlier config's groups still count")
    let p = try Profile(try fixture("profile.mobileprovision"))
    let narrowed = p.entitlements(for: "com.burbn.instagram")
    check(p.entitlements.keys.allSatisfy { narrowed[$0] != nil }, "every profile entitlement (its app groups too) stays")

    let dylib = try Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appendingPathComponent("../../../web/app/vendor/groupfix/ifizbox-groupfix.dylib"))
    GroupFix.dylib = { dylib }
    defer { GroupFix.dylib = { nil } }
    // rich.ipa with its executable signed by "the App Store" with Instagram's groups (and, for the second, iFizBox's ID)
    func ipa(_ name: String, id: String?) throws -> URL {
        let src = try ZipReader(url: fixtures.appendingPathComponent("rich.ipa"))
        let url = work.appendingPathComponent(name)
        let w = try ZipWriter(url: url)
        for e in src.entries {
            var d = try src.data(e)
            if e.name == "Payload/Fixture.app/Fixture" {
                d = try MachO.sign(d, CodeSignParams(identifier: "com.burbn.instagram", team: "OLDTEAM", entitlements: insta), identity)
            } else if e.name == "Payload/Fixture.app/Info.plist", let id = id {
                var pl = try PropertyListSerialization.propertyList(from: d, format: nil) as! [String: Any]
                pl["CFBundleIdentifier"] = id
                d = try PropertyListSerialization.data(fromPropertyList: pl, format: .xml, options: 0)
            }
            try w.add(e.name, d, mode: e.unixMode)
        }
        w.close()
        return url
    }
    let signer = IPASigner(profile: p, identity: identity)
    var logged = [String]()
    signer.log = { logged.append($0) }
    let out = work.appendingPathComponent("groupfix.ipa")
    let app = try signer.sign(try ipa("insta.ipa", id: nil), to: out)
    check(app.injected == [GroupFix.inject], "\(app.injected)")
    check(logged.contains("Group fix: group.com.burbn.instagram -> the app's own folder; keychain groups stripped"), "\(logged)")
    // B327: every sign logs the keychain groups (in order) and the application-identifier it signed with
    check(logged.contains("Keychain: \(team).\(app.bundleID) (application-identifier \(app.appID ?? ""))"), "\(logged)")
    let f = try entries(out)
    let a = "Payload/Fixture.app/"
    check(MachOEdit.dylibs(f[a + "Fixture"]!).last == GroupFix.inject, "\(MachOEdit.dylibs(f[a + "Fixture"]!))")
    try verifySigned(f[a + GroupFix.dylibPath]!, name: "groupfix", expectIdent: "ifizbox-groupfix", team: team, info: nil, resources: nil, ents: false)
    let config = try PropertyListSerialization.propertyList(from: f[a + GroupFix.configPath]!, format: nil) as? [String: Any]
    check(config?["groups"] as? [String] == ["group.com.burbn.instagram"] && config?["target"] as? String == "" && config?["keychain"] as? Bool == true, "\(String(describing: config))")
    check(signer.options.tweaks == nil, "the user's options stay without it")

    // B425: a notification extension gets the fix from the app's Frameworks/, and no other extension does
    let wild = ["com.apple.security.application-groups": ["group.*", "group.x.1", "group.x.2"]]
    let sp = GroupFix.plan(original: insta, profile: wild)
    check(sp?.shared == "group.x.1" && sp?.target == "", "\(String(describing: sp))")
    check(GroupFix.plan(original: insta, profile: [:])?.shared == nil, "a profile with no groups")
    check(GroupFix.plan(original: insta, profile: mine, previous: was)?.shared == "group.com.me.box", "an earlier sign's group")
    let sc = try PropertyListSerialization.propertyList(from: GroupFix.adding(sp!, dylib: Data([1]), to: nil).files[1].data, format: nil) as? [String: Any]
    check(sc?["shared"] as? String == "group.x.1", "the config carries shared")
    check(GroupFix.isNotificationExtension(["NSExtension": ["NSExtensionPointIdentifier": "com.apple.usernotifications.service"]]), "service")
    check(!GroupFix.isNotificationExtension(["NSExtension": ["NSExtensionPointIdentifier": "com.apple.share-services"]]), "share")

    // signed with a profile that has a group: the executables of the app and of its notification extension load the fix
    var grouped = try fixture("profile.mobileprovision")
    let at = grouped.range(of: Data("<key>application-identifier</key>".utf8))!.lowerBound
    grouped.insert(contentsOf: Data("<key>com.apple.security.application-groups</key><array><string>group.x.1</string></array>".utf8), at: at)
    let gp = try Profile(grouped)
    for (point, gets) in [("com.apple.usernotifications.service", true), ("com.apple.share-services", false)] {
        let src = try ZipReader(url: try ipa("ext-\(gets).ipa", id: nil))
        let url = work.appendingPathComponent("ext-in-\(gets).ipa"), signedURL = work.appendingPathComponent("ext-out-\(gets).ipa")
        let w = try ZipWriter(url: url)
        for e in src.entries {
            var d = try src.data(e)
            if e.name == "Payload/Fixture.app/PlugIns/Share.appex/Info.plist" {
                var pl = try PropertyListSerialization.propertyList(from: d, format: nil) as! [String: Any]
                pl["NSExtension"] = ["NSExtensionPointIdentifier": point]
                d = try PropertyListSerialization.data(fromPropertyList: pl, format: .xml, options: 0)
            }
            try w.add(e.name, d, mode: e.unixMode)
        }
        w.close()
        let s = IPASigner(profile: gp, identity: identity)
        var lines = [String]()
        s.log = { lines.append($0) }
        _ = try s.sign(url, to: signedURL)
        // signed again, the extension still loads it once
        let again = work.appendingPathComponent("ext-again-\(gets).ipa")
        _ = try IPASigner(profile: gp, identity: identity).sign(signedURL, to: again)
        for u in [signedURL, again] {
            let g = try entries(u)
            let exe = g["Payload/Fixture.app/PlugIns/Share.appex/Share"]!
            check(MachOEdit.dylibs(exe).filter { $0 == GroupFix.inject }.count == (gets ? 1 : 0), "\(point): \(MachOEdit.dylibs(exe))")
            check(MachOEdit.rpaths(exe).contains(GroupFix.extensionRpath) == gets, "\(point): \(MachOEdit.rpaths(exe))")
            let c = try PropertyListSerialization.propertyList(from: g[a + GroupFix.configPath]!, format: nil) as? [String: Any]
            check(c?["shared"] as? String == "group.x.1" && c?["target"] as? String == "", "\(String(describing: c))")
            let b = "Payload/Fixture.app/PlugIns/Share.appex/"
            try verifySigned(exe, name: "ext-fix", expectIdent: "dev.ifizbox.fixture.share", team: team,
                             info: g[b + "Info.plist"], resources: g[b + "_CodeSignature/CodeResources"], ents: true)
        }
        check(lines.contains("Group fix in PlugIns/Share.appex") == gets, "\(lines)")
    }

    let ownSigner = IPASigner(profile: p, identity: identity)
    var ownLogged = [String]()
    ownSigner.log = { ownLogged.append($0) }
    let own = try ownSigner.sign(try ipa("own.ipa", id: SignOptions.selfBundleID), to: work.appendingPathComponent("own-signed.ipa"))
    check(own.injected.isEmpty, "iFizBox's own IPA: \(own.injected)")
    check(ownLogged.contains("Group fix: none (\(Brand.name)'s own IPA)"), "B327: why no fix: \(ownLogged)")
    // B259: the stamp names the dylib the app got; another dylib build makes only such apps stale
    check(app.groupFix == SignerStamp.hash(dylib) && app.stamp == SignerStamp.now && !app.stamp.isStale(), "stamp \(app.stamp)")
    check(own.groupFix == nil && own.stamp.groupFix == nil, "no fix, no hash")
    check(app.stamp.groupFixRevision == SignerStamp.groupFixRevision && own.stamp.groupFixRevision == nil, "B458: the revision of the dylib the app got")
    let other = SignerStamp(version: SignerStamp.version, groupFix: SignerStamp.hash(Data([1])))
    check(app.stamp.isStale(against: other) && !own.stamp.isStale(against: other), "a new dylib: only apps with the fix")
}

// B784: Multitask runs a LiveContainer guest inside LiveProcess.appex, which reads the certificate from the host's
// shared keychain groups: an extension keeps its own original groups, and LiveProcess gets the host's shared ones back
// when an earlier signature left them out (a renewal signs the installed bundle).
test("B784: LiveProcess keeps LiveContainer's shared keychain groups") {
    let p = try Profile(try fixture("profile.mobileprovision"))
    let shared = ["com.kdt.livecontainer.shared", "com.kdt.livecontainer.shared.1", "com.kdt.livecontainer.shared.127"]
    let host: [String: Any] = ["application-identifier": "OLD.com.kdt.livecontainer",
                               "keychain-access-groups": shared.map { "OLD." + $0 }]
    let a = "Payload/Fixture.app/"
    // rich.ipa with its extension under `name`, the app and the extension signed with these entitlements
    func ipa(_ name: String, _ ext: [String: Any]) throws -> URL {
        let src = try ZipReader(url: fixtures.appendingPathComponent("rich.ipa"))
        let url = work.appendingPathComponent("b784-\(name).ipa")
        let w = try ZipWriter(url: url)
        for e in src.entries {
            var d = try src.data(e)
            if e.name == a + "Fixture" {
                d = try MachO.sign(d, CodeSignParams(identifier: "com.kdt.livecontainer", team: "OLD", entitlements: host), identity)
            } else if e.name == a + "PlugIns/Share.appex/Share" {
                d = try MachO.sign(d, CodeSignParams(identifier: "com.kdt.livecontainer.x", team: "OLD", entitlements: ext), identity)
            }
            try w.add(e.name.replacingOccurrences(of: "Share.appex", with: "\(name).appex"), d, mode: e.unixMode)
        }
        w.close()
        return url
    }
    func groups(_ signed: URL, _ path: String) throws -> [String] {
        Inspect.entitlements(try entries(signed)[a + path]!)?["keychain-access-groups"] as? [String] ?? []
    }
    let moved = shared.map { "\(team)." + $0 }
    let own = "\(team).dev.ifizbox.fixture"
    let bare: [String: Any] = ["application-identifier": "OLD.com.kdt.livecontainer.x",
                               "keychain-access-groups": ["OLD.com.kdt.livecontainer.x"]]
    // the release IPA: LiveProcess asks for the shared groups itself; then as an earlier signature left it
    for (name, ext, gets) in [("LiveProcess", host, true), ("LiveProcess", bare, true), ("ShareExtension", bare, false)] {
        let out = work.appendingPathComponent("b784-out.ipa"), again = work.appendingPathComponent("b784-again.ipa")
        _ = try IPASigner(profile: p, identity: identity).sign(try ipa(name, ext), to: out)
        _ = try IPASigner(profile: p, identity: identity).sign(out, to: again)
        for u in [out, again] {
            let h = try groups(u, "Fixture")
            check(h.filter(moved.contains) == moved, "the app: \(h)")
            let g = try groups(u, "PlugIns/\(name).appex/Share")
            check(g.filter(moved.contains) == (gets ? moved : []), "\(name): \(g)")
            check(g.first == own, "\(name): the App ID's group stays first, where new items go: \(g)")
        }
    }
}

// B413: the profile's default data protection only for an app (or extension) whose original signature asked for it
test("B413: data protection") {
    let key = Profile.dataProtectionKey, complete = "NSFileProtectionComplete"
    let until = "NSFileProtectionCompleteUntilFirstUserAuthentication"
    let p = try Profile(try fixture("profile-dataprotection.mobileprovision"))
    check(p.entitlements[key] as? String == complete, "the fixture profile has it")
    check(p.originalDataProtection([key: complete, "application-identifier": "\(team).a.b"], signedBefore: false) == nil, "the profile's own team")
    check(p.originalDataProtection([key: until], signedBefore: false) == until && p.originalDataProtection([key: until], signedBefore: true) == nil, "signed before")
    check(p.entitlements(for: "a.b", dataProtection: complete)[key] as? String == complete && p.entitlements(for: "a.b")[key] == nil, "kept or left out")
    // Signs rich.ipa, its executables signed first with their own value (nil: none); returns each one's signed value.
    func signed(app: String?, ext: String?, before: Bool = false) throws -> [String?] {
        let src = try ZipReader(url: fixtures.appendingPathComponent("rich.ipa"))
        let url = work.appendingPathComponent("dataprotection-in.ipa"), out = work.appendingPathComponent("dataprotection-out.ipa")
        try? FileManager.default.removeItem(at: url)
        try? FileManager.default.removeItem(at: out)
        let exes = src.entries.map { $0.name }.filter { $0 == "Payload/Fixture.app/Fixture" || $0.hasSuffix(".appex/Share") }
        check(exes.count == 2, "an app and an extension: \(src.entries.map { $0.name })")
        let w = try ZipWriter(url: url)
        for e in src.entries {
            var d = try src.data(e)
            if exes.contains(e.name) {
                var ents: [String: Any] = ["application-identifier": "OLDTEAM.dev.ifizbox.fixture"]
                if let v = e.name.hasSuffix(".app/Fixture") ? app : ext { ents[key] = v }
                d = try MachO.sign(d, CodeSignParams(identifier: "x", team: "OLDTEAM", entitlements: ents), identity)
            }
            try w.add(e.name, d, mode: e.unixMode)
        }
        if before { try w.add("Payload/Fixture.app/" + GroupFix.configPath, Data("{}".utf8), mode: 0o100644) }
        w.close()
        _ = try IPASigner(profile: p, identity: identity).sign(url, to: out)
        let f = try entries(out)
        func value(_ n: String?) -> String? { n.flatMap { f[$0] }.flatMap { Inspect.entitlements($0) }?[key] as? String }
        return [value(exes.first { $0.hasSuffix(".app/Fixture") }), value(exes.first { !$0.hasSuffix(".app/Fixture") })]
    }
    check(try signed(app: nil, ext: nil) == [nil, nil], "no original value")
    check(try signed(app: until, ext: until) == [nil, nil], "UntilFirstUserAuthentication, which the profile doesn't allow")
    check(try signed(app: complete, ext: nil) == [complete, nil], "Complete, the app only")
    check(try signed(app: nil, ext: complete) == [nil, complete], "Complete, the extension only")
    check(try signed(app: complete, ext: complete, before: true) == [nil, nil], "signed here before")
}

// B259: Needs Re-sign's signer stamp on records and My IPAs' signed copies
test("B259: signer stamp") {
    let cur = SignerStamp.now
    check(cur.version == SignerStamp.version && cur.groupFix == nil, "no bundled dylib here: \(cur)")
    check(SignerStamp(version: SignerStamp.version - 1, groupFix: nil).isStale(), "an earlier version")
    check(!SignerStamp(version: SignerStamp.version, groupFix: "abc").isStale(against: cur), "no current dylib: the hash can't tell")
    check(SignerStamp.hash(Data("x".utf8)).count == 16, "16 hex digits")
    var o = SignOptions()
    o.name = "D"
    var r = SignedRecord(bundleID: "a", originalBundleID: "a", name: "A", version: "1", url: "https://x/a.ipa",
                         signed: Date(timeIntervalSince1970: 0), expires: nil, options: o.stored, signer: cur)
    let back = SignedRecords.decode(try SignedRecords.encode([r]))
    check(back.first?.signer == cur, "kept in the record")
    let j = r.json["signer"] as? [String: Any]
    check(j?["version"] as? Int == SignerStamp.version && j?["groupFix"] is NSNull && JSONSerialization.isValidJSONObject(r.json), "json \(String(describing: j))")
    r.signer = nil
    check(r.json["signer"] == nil, "no stamp: left out (needsResign lists it)")
    // 0.18.0's record shape decodes with no stamp
    let old = SignedRecords.decode(Data(#"[{"bundleID":"a","originalBundleID":"a","name":"A","version":"1","url":"u","signed":"2026-11-17T00:00:00Z","options":{"removeExtensions":[],"fixArm64e":true}}]"#.utf8))
    check(old.count == 1 && old[0].signer == nil, "old record: no stamp")

    // My IPAs: a signed copy from before stamps (or an older stamp) is signed again, not installed as it is
    let lib = IPALibrary(root: work.appendingPathComponent("lib259/Documents"), store: work.appendingPathComponent("lib259/Store"))
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let profile = try Profile(try fixture("profile.mobileprovision"))
    let s = try lib.sign(a, signer: IPASigner(profile: profile, identity: identity), certificate: identity.certificate, expires: nil, work: work)
    check(s.signer == cur && lib.signed(a, certificate: identity.certificate)?.signer == cur, "the copy keeps its stamp")
    let sidePath = lib.store.appendingPathComponent(a + ".signed.json")
    if var dict = (try? JSONSerialization.jsonObject(with: Data(contentsOf: sidePath))) as? [String: Any] {
        dict["signer"] = nil
        try JSONSerialization.data(withJSONObject: dict).write(to: sidePath)
        check(lib.signed(a, certificate: identity.certificate) == nil, "a copy with no stamp: sign it again")
    } else { check(false, "signed side file not found at \(sidePath.path)") }
    try lib.delete(a)
}

// B458: the group fix's hand-set revision in the stamp, and each version's reach beside the current one
test("B458: group fix revision, reach") {
    let dylib = GroupFix.dylib
    defer { GroupFix.dylib = dylib }
    GroupFix.dylib = { Data("fix".utf8) }
    let cur = SignerStamp.now, hash = SignerStamp.hash(Data("fix".utf8))
    let j = cur.json
    check(j["version"] as? Int == SignerStamp.version && j["groupFix"] as? String == hash
        && j["groupFixRevision"] as? Int == SignerStamp.groupFixRevision && j["reach"] == nil, "a record's: \(j)")
    check(SignerStamp.signed(groupFix: nil).json["groupFixRevision"] is NSNull, "no fix, no revision")
    let c = SignerStamp.currentJSON
    check(c["version"] as? Int == SignerStamp.version && c["groupFix"] as? String == hash
        && c["groupFixRevision"] as? Int == SignerStamp.groupFixRevision && JSONSerialization.isValidJSONObject(c), "current: \(c)")
    let reach = c["reach"] as? [String: [Int]] ?? [:]
    let all = reach["all"] ?? [], fix = reach["groupFix"] ?? []
    check(reach.count == 2 && all == all.sorted() && fix == fix.sorted()
        && (all + fix).sorted() == Array(1...SignerStamp.version), "every version once: \(reach)")
    check([1, 2, 3].allSatisfy(all.contains), "1 to 3 reach every app: \(reach)")

    // a record keeps it; an older one (version and hash only) decodes without
    let r = SignedRecord(bundleID: "a", originalBundleID: "a", name: "A", version: "1", url: "u",
                         signed: Date(timeIntervalSince1970: 0), expires: nil, options: SignOptions().stored, signer: cur)
    check(SignedRecords.decode(try SignedRecords.encode([r])).first?.signer == cur, "kept in the record")
    let old = SignedRecords.decode(Data(#"[{"bundleID":"a","originalBundleID":"a","name":"A","version":"1","url":"u","signed":"2026-11-24T00:00:00Z","options":{"removeExtensions":[],"fixArm64e":true},"signer":{"version":3,"groupFix":"496d0525dc08812d"}}]"#.utf8))
    check(old.count == 1 && old[0].signer == SignerStamp(version: 3, groupFix: "496d0525dc08812d", groupFixRevision: nil), "old record: \(old)")

    // My IPAs: a signed copy with another dylib is signed again, though the revision is the same
    let lib = IPALibrary(root: work.appendingPathComponent("lib458/Documents"), store: work.appendingPathComponent("lib458/Store"))
    let a = try lib.add(fixtures.appendingPathComponent("rich.ipa"), name: "Rich.ipa", move: false)
    let cert = identity.certificate
    try lib.sign(a, signer: IPASigner(profile: try Profile(try fixture("profile.mobileprovision")), identity: identity),
                 certificate: cert, expires: nil, work: work)
    let sidePath = lib.store.appendingPathComponent(a + ".signed.json")
    func stamp(_ s: [String: Any]) throws {
        var dict = try JSONSerialization.jsonObject(with: Data(contentsOf: sidePath)) as? [String: Any] ?? [:]
        dict["signer"] = s
        try JSONSerialization.data(withJSONObject: dict).write(to: sidePath)
    }
    try stamp(["version": cur.version, "groupFix": hash, "groupFixRevision": SignerStamp.groupFixRevision])
    check(lib.signed(a, certificate: cert) != nil, "the same dylib: kept")
    try stamp(["version": cur.version, "groupFix": hash])
    check(lib.signed(a, certificate: cert) != nil, "the same dylib, stamped before revisions: kept")
    try stamp(["version": cur.version, "groupFix": "0000000000000000", "groupFixRevision": SignerStamp.groupFixRevision])
    check(lib.signed(a, certificate: cert) == nil, "another dylib, the same revision: sign it again")
    let again = try lib.sign(a, signer: IPASigner(profile: try Profile(try fixture("profile.mobileprovision")), identity: identity),
                             certificate: cert, expires: nil, work: work)
    check(lib.signed(a, certificate: cert)?.signer == again.signer && again.signer == .signed(groupFix: nil), "signed again (this app needs no fix): \(String(describing: again.signer))")
    try lib.delete(a)
}

// F329a: the Lite app re-signs itself with your own icon: an IPA made from the installed bundle (SelfIPA), the own-icon
// sets' files replaced (SignOptions.ownIconFiles), Info.plist and its CFBundleAlternateIcons as they were.
test("F329a: an IPA of the running bundle, own-icon files replaced, alternate icons kept") {
    let app = work.appendingPathComponent("selfapp/Fixture.app")
    try? FileManager.default.removeItem(at: app.deletingLastPathComponent())
    let z = try ZipReader(url: fixtures.appendingPathComponent("rich.ipa"))
    let a = "Payload/Fixture.app/"
    for e in z.entries where e.name.hasPrefix(a) && !e.isDirectory {
        let u = app.appendingPathComponent(String(e.name.dropFirst(a.count)))
        try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try z.data(e).write(to: u)
        try FileManager.default.setAttributes([.posixPermissions: NSNumber(value: Int(e.unixMode & 0o777))], ofItemAtPath: u.path)
    }
    // Info.plist's own-icon set, as icon/alternates.py writes it, and its placeholder PNG
    let infoURL = app.appendingPathComponent("Info.plist")
    var info = try PropertyListSerialization.propertyList(from: try Data(contentsOf: infoURL), format: nil) as! [String: Any]
    let alternates: [String: Any] = ["Icon-owna": ["CFBundleIconFiles": ["IconOwnA60x60"]],
                                     "Icon-classic": ["CFBundleIconName": "Icon-classic"]]
    info["CFBundleIcons"] = ["CFBundlePrimaryIcon": ["CFBundleIconName": "AppIcon"], "CFBundleAlternateIcons": alternates]
    try PropertyListSerialization.data(fromPropertyList: info, format: .binary, options: 0).write(to: infoURL)
    let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    try (png + Data("placeholder".utf8)).write(to: app.appendingPathComponent("IconOwnA60x60@2x.png"))
    try FileManager.default.createSymbolicLink(atPath: app.appendingPathComponent("Link.png").path, withDestinationPath: "IconOwnA60x60@2x.png")

    let src = work.appendingPathComponent("self-src.ipa")
    try SelfIPA.make(app: app, to: src)
    let made = try ZipReader(url: src)
    check(made.entries.contains { $0.name == a + "Info.plist" }, "Info.plist in Payload/Fixture.app/")
    check(made.entries.first { $0.name == a + "Fixture" }.map { $0.unixMode & 0o111 != 0 } == true, "the executable keeps its x bit")
    check(made.entries.first { $0.name == a + "Link.png" }?.isSymlink == true, "a symlink stays one")
    do { try SelfIPA.make(app: app.deletingLastPathComponent(), to: work.appendingPathComponent("x.ipa")); check(false, "a folder that isn't an app") }
    catch let e as SignError { check(e.code == "bad_app", "\(e)") }

    let picture = png + Data("your own icon".utf8)
    let signer = IPASigner(profile: try Profile(try fixture("profile.mobileprovision")), identity: identity)
    signer.options.ownIconFiles = ["IconOwnA60x60@2x.png": picture, "IconOwnA60x60@3x.png": picture,
                                   "Info.plist": picture, "IconOwnB20x20@2x.png": Data("not a png".utf8)]
    check(signer.options.ownIconFiles.keys.sorted() == ["IconOwnA60x60@2x.png", "IconOwnA60x60@3x.png"],
          "only own-set PNGs: \(signer.options.ownIconFiles.keys.sorted())")
    let out = work.appendingPathComponent("self-signed.ipa")
    _ = try signer.sign(src, to: out)
    let f = try entries(out)
    check(f[a + "IconOwnA60x60@2x.png"] == picture && f[a + "IconOwnA60x60@3x.png"] == picture, "the picture replaced the placeholder")
    let signedInfo = try PropertyListSerialization.propertyList(from: f[a + "Info.plist"]!, format: nil) as? [String: Any]
    let icons = signedInfo?["CFBundleIcons"] as? [String: Any]
    check((icons?["CFBundleAlternateIcons"] as? NSDictionary)?.isEqual(to: alternates) == true, "alternate icons kept: \(String(describing: icons))")
    let res = try PropertyListSerialization.propertyList(from: f[a + "_CodeSignature/CodeResources"]!, format: nil) as? [String: Any]
    let sealed = (res?["files2"] as? [String: Any])?["IconOwnA60x60@3x.png"] as? [String: Any]
    check(sealed?["hash2"] as? Data == sha256(picture), "CodeResources seals the new picture")
    try verifySigned(f[a + "Fixture"]!, name: "Fixture-self", expectIdent: "dev.ifizbox.fixture", team: team,
                     info: f[a + "Info.plist"], resources: f[a + "_CodeSignature/CodeResources"], ents: true)
    check(SignOptions(SignOptions().stored).ownIconFiles.isEmpty, "not stored")
}

// F552: the host of a guest: found from the process's executable, adopted with a record that keeps no IPA.
test("F552: HostBundle finds the host's .app and writes its record") {
    let host = work.appendingPathComponent("hostapp/LiveContainer.app")
    try? FileManager.default.removeItem(at: host.deletingLastPathComponent())
    try FileManager.default.createDirectory(at: host, withIntermediateDirectories: true)
    let plist: [String: Any] = ["CFBundleIdentifier": "com.kdt.livecontainer.ABCDE12345", "CFBundleName": "LiveContainer",
                                "CFBundleShortVersionString": "3.8.0"]
    try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0).write(to: host.appendingPathComponent("Info.plist"))
    let guest = work.appendingPathComponent("hostapp/Guest.app")
    let exe = host.appendingPathComponent("LiveContainer").path
    let id = "com.kdt.livecontainer.ABCDE12345"
    check(HostBundle.isHostID("com.kdt.livecontainer") && HostBundle.isHostID(id) && !HostBundle.isHostID("com.kdt.livecontainerx"), "ids")
    check(HostBundle.bundle(for: id, main: guest, executable: exe)?.lastPathComponent == "LiveContainer.app", "found")
    check(HostBundle.bundle(for: id, main: host, executable: exe) == nil, "not a guest: the executable is the main bundle's")
    check(HostBundle.bundle(for: "com.kdt.livecontainer.OTHER", main: guest, executable: exe) == nil, "another ID")
    check(HostBundle.bundle(for: "dev.ifizbox.fixture", main: guest, executable: exe) == nil, "not a host ID")
    // B797: the mark the page reads
    check(HostBundle.inGuest(main: guest, executable: exe), "a guest")
    check(HostBundle.inGuest(main: guest, executable: host.appendingPathComponent("PlugIns/LiveProcess.appex/LiveProcess").path), "a Multitask guest")
    check(!HostBundle.inGuest(main: host, executable: exe), "the app itself")
    check(!HostBundle.inGuest(main: guest, executable: nil), "no path")
    check(!HostBundle.inGuest(main: guest, executable: work.appendingPathComponent("hostapp/Other.app/Other").path), "not a host")
    let r = HostBundle.record(bundleID: id, app: host)
    check(r?.url == HostBundle.url && r?.version == "3.8.0" && r?.name == "LiveContainer" && r?.expires == nil, "record: \(String(describing: r))")
    check(r?.options.keepBundleID == true && r?.originalBundleID == id, "keeps its ID")
    check(!OriginalIPA.keeps(source: HostBundle.url, bundleID: id, originalBundleID: id, own: nil), "no IPA kept")
}

// B764: an adopted host's extensions are listed with its record, so their profiles are asked for before a re-sign.
test("B764: an adopted host lists the App IDs its extensions sign as") {
    let app = work.appendingPathComponent("hostext/LiveContainer.app")
    try? FileManager.default.removeItem(at: app.deletingLastPathComponent())
    let id = "com.kdt.livecontainer.ABCDE12345"
    func plist(_ dir: URL, _ bundleID: String) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try PropertyListSerialization.data(fromPropertyList: ["CFBundleIdentifier": bundleID], format: .xml, options: 0)
            .write(to: dir.appendingPathComponent("Info.plist"))
    }
    try plist(app, id)
    try plist(app.appendingPathComponent("PlugIns/ShareExtension.appex"), id + ".ShareExtension")
    try plist(app.appendingPathComponent("PlugIns/LiveProcess.appex"), id + ".LiveProcess")
    try plist(app.appendingPathComponent("Extensions/Launch.appex"), id + ".LaunchAppExtension")
    var r = HostBundle.record(bundleID: id, app: app)!
    let j = HostBundle.listing(r, app: app, team: "ABCDE12345")
    check(j["appId"] as? String == "ABCDE12345.\(id)", "the host's own: \(j)")
    let want = ["LaunchAppExtension", "LiveProcess", "ShareExtension"].map { "ABCDE12345.\(id).\($0)" }
    check(j["extensionAppIds"] as? [String] == want, "all three: \(String(describing: j["extensionAppIds"]))")
    r.options.removeExtensions = ["PlugIns/LiveProcess.appex"]
    r.appID = "ABCDE12345.kept"
    let k = HostBundle.listing(r, app: app, team: "ABCDE12345")
    check(k["appId"] as? String == "ABCDE12345.kept" && (k["extensionAppIds"] as? [String])?.count == 2, "left out by choice: \(k)")
}

// F600a: the Safari extension's map: applinks: domains and URL schemes from the original app, installed apps only.
test("F600a: LinkMap reads an app's links and maps the installed ones") {
    let ents: [String: Any] = ["com.apple.developer.associated-domains": ["applinks:www.youtube.com", "webcredentials:youtube.com",
                                                                       "applinks:youtu.be?mode=developer", "applinks:WWW.youtube.com"]]
    let info: [String: Any] = ["CFBundleURLTypes": [["CFBundleURLSchemes": ["YouTube", "vnd.youtube"]],
                                                    ["CFBundleURLSchemes": ["ifizbox-com.google.ios.youtube", "https"]]]]
    let l = LinkMap.links(entitlements: ents, info: info)
    check(l.domains == ["www.youtube.com", "youtu.be"], "domains: \(l.domains)")
    check(l.schemes == ["youtube", "vnd.youtube"], "schemes: \(l.schemes)")
    check(!LinkMap.links(entitlements: nil, info: info).usable, "no domains: not usable")
    let m = LinkMap.map(installed: [("com.google.ios.youtube", "com.google.ios.youtube"), ("com.ryha.ifizbox", "com.ryha.ifizbox"), ("gone", "gone")],
                        kept: ["com.google.ios.youtube": l, "com.ryha.ifizbox": l], own: ["com.ryha.ifizbox"])
    check(Array(m.keys) == ["com.google.ios.youtube"], "map: \(m.keys)")
    check(LinkMap.status(m) == ["com.google.ios.youtube": ["www.youtube.com", "youtu.be", "youtube.com", "m.youtube.com"]], "status: \(LinkMap.status(m))") // B693: + known
    let j = try JSONSerialization.jsonObject(with: LinkMap.json(m)) as? [String: Any]
    check(((j?["apps"] as? [String: Any])?["com.google.ios.youtube"] as? [String: Any])?["schemes"] as? [String] == ["youtube", "vnd.youtube"], "json")
}

// B693: a YouTube whose IPA had no applinks: domains (or kept nothing) still maps, under its installed or original ID;
// the App Group is the signature's own when the brand's isn't in it.
test("B693: LinkMap fills known apps' links and picks the signature's App Group") {
    let m = LinkMap.map(installed: [("com.google.ios.youtube", "com.google.ios.youtube"), ("x.y.yt", "com.google.ios.youtube"),
                                    ("org.example.none", "org.example.none")],
                        kept: ["com.google.ios.youtube": AppLinks(domains: [], schemes: ["youtube", "vnd.youtube"])], own: [])
    check(m.keys.sorted() == ["com.google.ios.youtube", "x.y.yt"], "map: \(m.keys.sorted())")
    check(m["com.google.ios.youtube"]?.schemes == ["youtube", "vnd.youtube"], "kept schemes stay")
    check(m["x.y.yt"]?.domains.contains("m.youtube.com") == true, "known domains: \(m["x.y.yt"]?.domains ?? [])")
    let own = LinkMap.filled(AppLinks(domains: ["www.youtube.com", "music.youtube.com"], schemes: []), ids: ["com.google.ios.youtube"])
    check(own.domains == ["www.youtube.com", "music.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"], "kept first: \(own.domains)")
    check(LinkMap.filled(nil, ids: ["org.example"]) == AppLinks(), "unknown app: nothing")
    check(LinkMap.group(["group.a", "group.com.ryha.ifizbox"], preferred: "group.com.ryha.ifizbox") == "group.com.ryha.ifizbox", "brand's group")
    check(LinkMap.group(["group.a", "group.b"], preferred: "group.com.ryha.ifizbox") == "group.a", "first group")
    check(LinkMap.group([], preferred: "group.com.ryha.ifizbox") == "group.com.ryha.ifizbox", "none")
}

// F670: Facebook with nothing kept (its IPA lost the applinks: domains) still maps.
test("F670: LinkMap maps Facebook with nothing kept") {
    let id = "com.facebook.Facebook"
    let m = LinkMap.map(installed: [(id, id)], kept: [:], own: [])
    check(m[id] == AppLinks(domains: ["facebook.com", "www.facebook.com", "m.facebook.com"], schemes: ["fb"]), "facebook: \(String(describing: m[id]))")
}

// B777: a tvOS app's icon is only in its asset catalog. A catalog as actool lays one out, as far as the icon needs:
// a BOM store with the KEYFORMAT block and the FACETKEYS and RENDITIONS trees, and for each image a CSI rendition
// holding premultiplied BGRA rows in LZFSE chunks ("bvx-" is LZFSE's own stored block, so no compressor is needed).
func tvCatalog(_ images: [(facet: String, rendition: String, width: Int, height: Int, pixel: (Int, Int) -> [UInt8])]) -> Data {
    func be(_ v: Int, _ n: Int = 4) -> Data { Data((0..<n).map { UInt8((v >> (8 * (n - 1 - $0))) & 0xFF) }) }
    func le(_ v: Int, _ n: Int = 4) -> Data { Data((0..<n).map { UInt8((v >> (8 * $0)) & 0xFF) }) }
    var blocks = [Data()] // block 0 is empty
    func block(_ d: Data) -> Int { blocks.append(d); return blocks.count - 1 }
    func tree(_ pairs: [(Data, Data)]) -> Int {
        var node = be(1, 2) + be(pairs.count, 2) + be(0) + be(0)
        for (key, value) in pairs { let v = block(value), k = block(key); node += be(v) + be(k) }
        let leaf = block(node)
        return block(Data("tree".utf8) + be(1) + be(leaf) + be(4096) + be(pairs.count))
    }
    var ids = [String: Int]()
    for i in images where ids[i.facet] == nil { ids[i.facet] = 100 + ids.count }
    let format = block(Data("tmfk".utf8) + le(0) + le(2) + le(17) + le(12)) // identifier, scale
    let facets = tree(ids.sorted { $0.value < $1.value }.map { (Data($0.key.utf8), le(0, 2) + le(0, 2) + le(1, 2) + le(17, 2) + le($0.value, 2)) })
    let renditions = tree(images.map { i in
        let row = i.width * 4
        var chunks = Data()
        let half = i.height / 2
        for rows in [0..<half, half..<i.height] {
            var raw = Data()
            for y in rows { for x in 0..<i.width { raw += Data(i.pixel(x, y)) } }
            let packed = Data("bvx-".utf8) + le(raw.count) + raw + Data("bvx$".utf8)
            chunks += Data("KCBC".utf8) + le(0) + le(0) + le(rows.count) + le(packed.count) + packed
        }
        let body = Data("MLEC".utf8) + le(3) + le(4) + le(2) + chunks
        let tlv = le(1007) + le(4) + le(row)
        var name = Data(i.rendition.utf8); name.count = 128
        var csi = Data("ISTC".utf8) + le(1) + le(0) + le(i.width) + le(i.height) + le(100)
        csi += Data("BGRA".utf8) + le(1) + le(0) + le(0, 2) + le(0, 2) + name
        csi += le(tlv.count) + le(1) + le(0) + le(body.count) + tlv + body
        return (le(ids[i.facet]!, 2) + le(1, 2), csi)
    })
    let vars: [(String, Int)] = [("KEYFORMAT", format), ("FACETKEYS", facets), ("RENDITIONS", renditions)]
    var varsData = be(vars.count)
    for (name, i) in vars { varsData += be(i) + be(name.utf8.count, 1) + Data(name.utf8) }
    var body = Data(), index = be(blocks.count)
    for b in blocks { index += be(32 + body.count) + be(b.count); body += b }
    let head = Data("BOMStore".utf8) + be(1) + be(blocks.count)
        + be(32 + body.count) + be(index.count) + be(32 + body.count + index.count) + be(varsData.count)
    return head + body + index + varsData
}

// An 8-bit RGBA PNG with unfiltered rows, as CarIcon writes it: its size and one pixel.
func pngPixel(_ png: Data, _ x: Int, _ y: Int) -> (width: Int, height: Int, rgba: [UInt8])? {
    let b = [UInt8](png)
    guard b.count > 33, Array(b[0..<4]) == [0x89, 0x50, 0x4E, 0x47] else { return nil }
    func be(_ at: Int) -> Int { b[at..<at + 4].reduce(0) { $0 << 8 | Int($1) } }
    let width = be(16), height = be(20)
    var at = 8, packed = [UInt8]()
    while at + 12 <= b.count {
        let n = be(at)
        if Array(b[at + 4..<at + 8]) == Array("IDAT".utf8) { packed += b[at + 8..<at + 8 + n] }
        at += 12 + n
    }
    var out = [UInt8](repeating: 0, count: (width * 4 + 1) * height)
    var length = uLongf(out.count)
    guard uncompress(&out, &length, packed, uLong(packed.count)) == Z_OK else { return nil }
    let p = y * (width * 4 + 1) + 1 + x * 4
    return (width, height, Array(out[p..<p + 4]))
}

test("B777: a tvOS IPA in My IPAs has its asset catalog's app icon") {
    let green: (Int, Int) -> [UInt8] = { x, y in (16..<24).contains(x) && (8..<16).contains(y) ? [255, 0, 0, 255] : [0, 200, 40, 255] } // BGRA
    let wordmark: (Int, Int) -> [UInt8] = { x, y in (4..<36).contains(x) && (8..<16).contains(y) ? [255, 0, 0, 255] : [0, 200, 40, 255] }
    let half: (Int, Int) -> [UInt8] = { _, _ in [0, 0, 100, 128] } // premultiplied half-clear red
    let red: (Int, Int) -> [UInt8] = { _, _ in [0, 0, 255, 255] }
    let app = "Payload/TV.app/"
    func ipa(_ name: String, _ car: Data) throws -> URL {
        let url = work.appendingPathComponent(name)
        let w = try ZipWriter(url: url)
        let plist: [String: Any] = ["CFBundleIdentifier": "com.me.tv", "CFBundleName": "TV", "CFBundleShortVersionString": "1.0",
                                    "CFBundleSupportedPlatforms": ["AppleTVOS"], "CFBundleIcons": ["CFBundlePrimaryIcon": "App Icon"]]
        try w.add(app + "Info.plist", PropertyListSerialization.data(fromPropertyList: plist, format: .binary, options: 0))
        try w.add(app + "Assets.car", car)
        w.close()
        return url
    }
    let lib = IPALibrary(root: work.appendingPathComponent("lib777/Documents"), store: work.appendingPathComponent("lib777/Store"))
    let car = tvCatalog([("Top Shelf Image", "ZZZZFlattenedImage-1.0.0", 40, 24, red),
                         ("App Icon/Front/Content", "front.png", 40, 24, red),
                         ("App Icon", "ZZZZFlattenedImage-1.1.0-gamut0", 40, 24, green)])
    let a = try lib.add(ipa("tv777.ipa", car), name: "TV.ipa", move: false)
    let d = try lib.details(a)
    check(d.platform == "tvos", "platform \(d.platform ?? "nil")")
    let icon = d.icon ?? Data()
    check(!icon.isEmpty, "a tvOS app has an icon")
    let middle = pngPixel(icon, 12, 12), left = pngPixel(icon, 0, 0)
    check(middle?.width == 24 && middle?.height == 24, "square from the middle: \(middle?.width ?? 0)x\(middle?.height ?? 0)")
    check(middle?.rgba == [0, 0, 255, 255] && left?.rgba == [40, 200, 0, 255], "the flattened app icon, sides cut: \(middle?.rgba ?? []) \(left?.rgba ?? [])")
    let w = try lib.add(ipa("tvwide777.ipa", tvCatalog([("App Icon", "ZZZZFlattenedImage-1.0.0", 40, 24, wordmark)])), name: "Wide.ipa", move: false)
    let wide = try lib.details(w).icon ?? Data()
    let end = pngPixel(wide, 2, 17), above = pngPixel(wide, 2, 0)
    check(end?.width == 35 && end?.rgba == [0, 0, 255, 255] && above?.rgba == [40, 200, 0, 255],
          "a wide mark stays whole, filled above and below: \(end?.width ?? 0) \(end?.rgba ?? []) \(above?.rgba ?? [])")
    let bleed: (Int, Int) -> [UInt8] = { x, _ in [UInt8(x * 6), 0, 0, 255] } // a gradient from edge to edge
    let g = try lib.add(ipa("tvbleed777.ipa", tvCatalog([("App Icon", "ZZZZFlattenedImage-1.0.0", 40, 24, bleed)])), name: "Bleed.ipa", move: false)
    let full = pngPixel(try lib.details(g).icon ?? Data(), 0, 0)
    check(full?.width == 24, "art out to the edges is cut, not filled: \(full?.width ?? 0)")
    let b = try lib.add(ipa("tvhalf777.ipa", tvCatalog([("App Icon", "ZZZZFlattenedImage-1.0.0", 8, 8, half)])), name: "Half.ipa", move: false)
    let clear = pngPixel(try lib.details(b).icon ?? Data(), 1, 1)
    check(clear?.rgba == [199, 0, 0, 128], "straight alpha in the PNG: \(clear?.rgba ?? [])")
    let c = try lib.add(ipa("tvbad777.ipa", Data("BOMStore".utf8) + Data(repeating: 0xFF, count: 40)), name: "Bad.ipa", move: false)
    let bad = try lib.details(c)
    check(bad.error == nil && bad.icon == nil, "a catalog that doesn't read: listed, no icon")

    // a description cached before the icon was read from the catalog (platform set, no icon) is read again
    let cache = work.appendingPathComponent("lib777/Store/TV.ipa.json")
    var old = try JSONSerialization.jsonObject(with: Data(contentsOf: cache)) as? [String: Any] ?? [:]
    old["icon"] = nil
    old["catalogIcon"] = nil
    try JSONSerialization.data(withJSONObject: old).write(to: cache)
    check(try lib.details(a).icon != nil, "cached before: read again")
}

print(failures == 0 ? "all passed" : "\(failures) failure(s)")
exit(failures == 0 ? 0 : 1)
