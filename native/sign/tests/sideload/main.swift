// Swift tests for F14's parts of the on-device signer, run on Linux by native/test_sideload.py: profile kinds, the
// user's edits while signing (name, bundle ID across extensions, icon, extensions left out), the arm64e fix-up,
// the IPA inspector, OCSP, the re-sign reminder and the record of signed apps.
//   sideloadtest <fixtures dir> <work dir>
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: sideloadtest <fixtures> <work>"); exit(2) }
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
func fixture(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }
func throwsCode(_ code: String, _ f: () throws -> Void) -> Bool {
    do { try f(); return false } catch let e as SignError { return e.code == code } catch { return false }
}

// openssl holds the key, as in native/sign/tests/main.swift.
struct OpenSSLIdentity: SigningIdentity {
    let keyPath: String
    let certificate: Data
    let chain: [Data]
    var signatureAlgorithm: String { "1.2.840.113549.1.1.1" }
    func sign(_ message: Data) throws -> Data {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        p.arguments = ["openssl", "dgst", "-sha256", "-sign", keyPath]
        let out = Pipe(), inp = Pipe()
        p.standardOutput = out; p.standardInput = inp
        try p.run()
        inp.fileHandleForWriting.write(message)
        inp.fileHandleForWriting.closeFile()
        let sig = out.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        guard p.terminationStatus == 0 else { throw SignError("openssl", "dgst failed") }
        return sig
    }
}

let cert = try fixture("cert.der")
let identity = OpenSSLIdentity(keyPath: fixtures.path + "/key.pem", certificate: cert, chain: [try fixture("ca.der")])
let utc: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "UTC")!; return c }()
func day(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

test("profile kinds") {
    check(try Profile(fixture("profile.mobileprovision")).kind == .development, "get-task-allow: Development")
    check(try Profile(fixture("kind-adhoc.mobileprovision")).kind == .adHoc, "devices: Ad Hoc")
    check(try Profile(fixture("kind-enterprise.mobileprovision")).kind == .enterprise, "all devices: Enterprise")
    check(try Profile(fixture("kind-distribution.mobileprovision")).kind == .distribution, "none: Distribution")
}

test("signature expiry is the earlier of profile and certificate") {
    let p = try Profile(fixture("profile.mobileprovision")) // 7 days; the certificate a year
    check(p.signatureExpiry(certificate: cert) == p.expires, "profile first")
    let far = try Profile(fixture("kind-adhoc.mobileprovision")) // 2030
    check(far.signatureExpiry(certificate: cert) == (try Certificate(der: cert)).notAfter, "certificate first")
}

test("options from the bridge") {
    let png = try fixture("icon.png")
    let o = try SignOptions(json: ["name": "  New  ", "bundleId": "com.me.x-1", "icon": png.base64EncodedString(),
                                   "removeExtensions": ["PlugIns/W.appex/"], "fixArm64e": false])
    check(o.name == "New" && o.bundleID == "com.me.x-1" && o.icon == png, "fields")
    check(o.removeExtensions == ["PlugIns/W.appex"] && !o.fixArm64e, "extensions, fix-up")
    check(try SignOptions(json: ["name": "", "bundleId": ""]).name == nil, "empty is none")
    for bad in ["com..x", ".com.x", "com.x.", "com x", "com.é"] {
        check(throwsCode("bad_options") { _ = try SignOptions(json: ["bundleId": bad]) }, "refuses \(bad)")
    }
    check(throwsCode("bad_options") { _ = try SignOptions(json: ["icon": Data("GIF89a".utf8).base64EncodedString()]) }, "icon not PNG")
}

test("F237: Keep Bundle IDs option, stored and the profile's IDs") {
    check(try SignOptions(json: [:]).keepBundleID, "absent: kept (the default)")
    check(!(try SignOptions(json: ["keepBundleId": false])).keepBundleID, "false: the old way")
    // a record written before F237 has no key: it signed the old way, so Re-sign does too
    let old = try JSONDecoder().decode(SignedRecord.StoredOptions.self, from: Data(#"{"removeExtensions":[],"fixArm64e":true}"#.utf8))
    check(old.keepBundleID == nil && !SignOptions(old).keepBundleID, "old record: old way")
    check(old == SignOptions(old).stored, "an old record equals its options written again")
    var o = SignOptions()
    check(SignOptions(o.stored).keepBundleID, "round trip keeps it")
    // F280: iFizBox's own IPA keeps its ID whatever the running copy's (push goes by the Info.plist ID)
    check(o.keeps("com.ryha.ifizbox", running: "com.ryha.ifizbox") && o.keeps("com.ryha.ifizbox", running: "com.you.ifizbox"), "self")
    check(o.keeps("com.ryha.ifizbox", running: nil) && o.keeps("com.google.ios.youtube", running: "com.you.ifizbox"), "others")
    o.keepBundleID = false
    check(!o.keeps("com.google.ios.youtube", running: nil), "off")
    let x = try Profile(fixture("profile-explicit.mobileprovision"))
    let kept = try x.signingIDs(for: "com.google.ios.youtube", keep: true)
    check(kept.bundleID == "com.google.ios.youtube" && kept.entitlementsID == "com.me.only", "explicit kept \(kept)")
    let moved = try x.signingIDs(for: "com.google.ios.youtube", keep: false)
    check(moved.bundleID == "com.me.only" && moved.entitlementsID == "com.me.only", "explicit old way \(moved)")
    check(x.pushEnvironment == nil, "the test profiles have no Push")
}

test("strings files") {
    let d = SignOptions.parseStrings("/* c */ \"a\" = \"x \\\"y\\\"\\n\";\n// line\nb = c;\n\"u\" = \"\\U00e9\";")
    check(d?["a"] as? String == "x \"y\"\n" && d?["b"] as? String == "c" && d?["u"] as? String == "é", "\(String(describing: d))")
    check(SignOptions.parseStrings("\"a\" = \"b\"") == nil, "missing ; is not a strings file")
    var o = SignOptions()
    o.name = "N"
    let utf16 = "\"CFBundleName\" = \"Alt\";".data(using: .utf16)!
    let r = o.renamedStrings(utf16).flatMap { try? PropertyListSerialization.propertyList(from: $0, format: nil) as? [String: String] }
    check(r == ["CFBundleName": "N"], "utf-16 renamed: \(String(describing: r))")
    check(o.renamedStrings(Data("\"Other\" = \"x\";".utf8)) == nil, "untouched without a name key")
}

test("arm64e fix-up") {
    let old = try fixture("arm64e-old.macho")
    let (fixed, changed) = Arm64e.fixup(old)
    check(changed, "old ABI fixed")
    let off = Int(fixed.be32(at: 8 + 20 + 8))
    check(fixed.be32(at: 8 + 20 + 4) == 0x8000_0002 && fixed.le32(at: off + 8) == 0x8000_0002, "both headers")
    check(fixed.be32(at: 8 + 4) == 0, "arm64 slice untouched")
    check(fixed.count == old.count, "same size")
    check(!Arm64e.fixup(try fixture("arm64e-new.macho")).1, "versioned slice left alone")
    let thin = old.subdata(in: 0x4000..<0x4000 + 64)
    check(!Arm64e.fixup(thin).1, "thin left alone")
}

test("inspect an IPA") {
    let d = try Inspect.ipa(fixtures.appendingPathComponent("edit.ipa"))
    check(d.name == "Fixture" && d.bundleID == "dev.ifizbox.fixture" && d.version == "1.0" && d.minimumOS == "15.0", "basics")
    check(d.permissions.map(\.label) == ["Camera", "Local Network"], "permissions \(d.permissions.map(\.label))")
    check(d.permissions.first?.text == "To scan codes.", "the app's reason")
    check(d.extensions.map(\.path) == ["PlugIns/Share.appex", "PlugIns/Widget.appex"], "extensions \(d.extensions.map(\.path))")
    check(d.extensions.first?.point == "com.apple.share-services" && d.extensions.first?.bundleID == "dev.ifizbox.fixture.share", "share")
    check(d.iconPath == "Payload/Fixture.app/AppIcon60x60@2x.png", "icon \(String(describing: d.iconPath))")
    check(d.entitlements.isEmpty, "unsigned: no entitlements")
    check(JSONSerialization.isValidJSONObject(d.json), "json")
    check((try? Inspect.ipa(fixtures.appendingPathComponent("icon.png"))) == nil, "not a zip")
}

test("sign with the user's edits") {
    let profile = try Profile(fixture("profile.mobileprovision"))
    let s = IPASigner(profile: profile, identity: identity)
    s.options = try SignOptions(json: ["name": "Renamed", "bundleId": "com.me.renamed", "icon": try fixture("icon.png").base64EncodedString(),
                                       "removeExtensions": ["PlugIns/Widget.appex"]])
    let out = work.appendingPathComponent("edited.ipa")
    let app = try s.sign(fixtures.appendingPathComponent("edit.ipa"), to: out)
    check(app.bundleID == "com.me.renamed" && app.originalBundleID == "dev.ifizbox.fixture", "ids \(app.bundleID)")
    check(app.name == "Renamed", "name \(app.name)")
    check(app.removed == ["PlugIns/Widget.appex"], "removed \(app.removed)")
    check(app.fixedArm64e == ["Frameworks/Sub.framework/Sub"], "fixed \(app.fixedArm64e)")
    // read back: the signed app's own entitlements, now the profile's narrowed to the new ID
    let d = try Inspect.ipa(out)
    check(d.entitlements["application-identifier"] as? String == "TESTTEAM42.com.me.renamed", "entitlements \(d.entitlements)")
    check(d.extensions.map(\.bundleID) == ["com.me.renamed.share"], "extension moved")
    check(d.iconPath == "Payload/Fixture.app/iFizBoxIcon60x60@3x.png", "icon \(String(describing: d.iconPath))")
    check(d.missing(from: profile).isEmpty, "the profile covers what it signed")
    // B662b: the marker of apps that refuse another app's App ID
    check(!d.checksAppID && d.json["checksAppId"] as? Bool == false, "the fixture doesn't check its App ID")
    check(Inspect.checksAppID(Data("\0x\0com.apple.siri.VoiceShortcuts.xpc\0".utf8)), "marker found")
    check(!Inspect.checksAppID(Data("com.apple.siri.VoiceShortcuts".utf8)), "no marker")
    // B667: AirBeep 3.0.7's alert sentence; a bare key or iFizBox's own "(application-identifier " strings don't mark
    check(Inspect.checksAppID(Data("The certificate's application-identifier does not match the app's bundle identifier".utf8)), "AirBeep sentence")
    check(!Inspect.checksAppID(Data("\0application-identifier\0 (application-identifier \0: application-identifier \0SecTaskCopyValueForEntitlement".utf8)), "bare key")
    check(Inspect.checksAppID(Data(), bundleID: "com.linkpass888.AirBeep") && !Inspect.checksAppID(Data(), bundleID: "com.me.app"), "known bundle IDs")
    let wants = AppDetails(name: "", bundleID: "", version: "", minimumOS: "", executable: "",
                           entitlements: ["com.apple.developer.healthkit": true, "get-task-allow": true,
                                          "keychain-access-groups": ["x"]],
                           permissions: [], extensions: [], iconPath: nil, size: 0)
    check(wants.missing(from: profile) == ["com.apple.developer.healthkit"], "missing \(wants.missing(from: profile))")
    // an unknown extension is refused; B492: Keep Bundle IDs off, an explicit profile keeps a typed ID other than its
    // own (signed as kept), and its own ID (the sheet's pre-fill) signs the old way
    s.options = try SignOptions(json: ["removeExtensions": ["PlugIns/Nope.appex"]])
    check(throwsCode("bad_options") { _ = try s.sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("x.ipa")) },
          "unknown extension")
    let explicit = IPASigner(profile: try Profile(fixture("profile-explicit.mobileprovision")), identity: identity)
    explicit.options = try SignOptions(json: ["bundleId": "com.me.asked", "keepBundleId": false])
    let typed = try explicit.sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("explicit-typed.ipa"))
    check(typed.bundleID == "com.me.asked" && typed.removed.isEmpty, "typed \(typed.bundleID) \(typed.removed)")
    explicit.options = try SignOptions(json: ["bundleId": "com.me.only", "keepBundleId": false])
    let e = try explicit.sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("explicit.ipa"))
    check(e.bundleID == "com.me.only" && e.removed.sorted() == ["PlugIns/Share.appex", "PlugIns/Widget.appex"], "explicit \(e.bundleID) \(e.removed)")
    // F613: an app that checks its own App ID starts Keep Bundle ID off under a profile for another App ID (AirBeep);
    // an ordinary app, or the profile's own ID, keeps it
    var airbeep = AppDetails(name: "AirBeep", bundleID: "com.linkpass888.AirBeep", version: "3", minimumOS: "15", executable: "AirBeep",
                             entitlements: [:], permissions: [], extensions: [], iconPath: nil, size: 0)
    airbeep.checksAppID = true
    var ordinary = airbeep; ordinary.checksAppID = false
    var ownID = AppDetails(name: "A", bundleID: explicit.profile.appID, version: "3", minimumOS: "15", executable: "A",
                           entitlements: [:], permissions: [], extensions: [], iconPath: nil, size: 0)
    ownID.checksAppID = true
    check(airbeep.refusesKept(by: explicit.profile), "F613: AirBeep under another App ID starts off")
    check(!ordinary.refusesKept(by: explicit.profile), "F613: an ordinary app keeps")
    check(!ownID.refusesKept(by: explicit.profile), "F613: the profile's own ID keeps")
    // B766: the options a plain Install and Sign Ahead sign with: no Keep choice made starts AirBeep's off
    let beep = fixtures.appendingPathComponent("airbeep.ipa")
    let unchosen = try SignOptions(json: [:])
    var said = [String]()
    let start = unchosen.startingKeep(for: beep, profile: explicit.profile) { said.append($0) }
    check(!start.options.keepBundleID && start.keptOff == "com.me.only" && said.count == 1, "B766: off \(start) \(said)")
    explicit.options = start.options
    let beeped = try explicit.sign(beep, to: work.appendingPathComponent("airbeep-signed.ipa"))
    let bd = try Inspect.ipa(work.appendingPathComponent("airbeep-signed.ipa"))
    check(beeped.bundleID == "com.me.only" && bd.entitlements["application-identifier"] as? String == "TESTTEAM42.com.me.only",
          "B766: signed \(beeped.bundleID) \(bd.entitlements)")
    let chosen = try SignOptions(json: ["keepBundleId": true]).startingKeep(for: beep, profile: explicit.profile) { _ in }
    check(chosen.options.keepBundleID && chosen.keptOff == nil, "B766: a Keep choice stays")
    let other = unchosen.startingKeep(for: fixtures.appendingPathComponent("edit.ipa"), profile: explicit.profile) { _ in }
    check(other.options.keepBundleID && other.keptOff == nil, "B766: an ordinary app keeps")
    let wild = unchosen.startingKeep(for: beep, profile: profile) { _ in }
    check(wild.options.keepBundleID && wild.keptOff == nil, "B766: a wildcard profile keeps")
    // F237: kept (the default), the typed ID stays in Info.plist, the profile's App ID goes in the entitlements,
    // and the extensions stay, signed under the app's application-identifier
    explicit.options = try SignOptions(json: ["bundleId": "com.me.asked"])
    let k = try explicit.sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("explicit-kept.ipa"))
    check(k.bundleID == "com.me.asked" && k.removed.isEmpty, "kept \(k.bundleID) \(k.removed)")
    let kd = try Inspect.ipa(work.appendingPathComponent("explicit-kept.ipa"))
    check(kd.bundleID == "com.me.asked" && kd.entitlements["application-identifier"] as? String == "TESTTEAM42.com.me.only",
          "kept entitlements \(kd.bundleID) \(kd.entitlements)")
    check(kd.extensions.map(\.bundleID).sorted() == ["com.me.asked.share", "com.me.asked.widget"], "kept extensions \(kd.extensions.map(\.bundleID))")
    // no options: the plain I6 behaviour, no fix-up when turned off
    let plain = IPASigner(profile: profile, identity: identity)
    plain.options.fixArm64e = false
    let p = try plain.sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("plain.ipa"))
    check(p.bundleID == "dev.ifizbox.fixture" && p.name == "Fixture" && p.fixedArm64e.isEmpty && p.removed.isEmpty, "plain")
}

test("F196: Cancel stops the signing job") {
    let j = SignJob.begin()
    check(SignJob.current === j, "the running job")
    var ran = 0
    j.onCancel { ran += 1 }
    check(!j.cancelled && (try? j.check()) != nil, "not cancelled yet")
    check(SignJob.cancelCurrent(), "cancelled")
    check(ran == 1 && j.cancelled && SignJob.current == nil, "stops ran once, no current job")
    check(throwsCode("cancelled") { try j.check() }, "check throws cancelled")
    j.onCancel { ran += 1 }
    check(ran == 2, "a stop added after Cancel runs at once")
    check(!SignJob.cancelCurrent() && !j.cancel(), "nothing more to cancel")
    let a = SignJob.begin(), b = SignJob.begin()
    a.end()
    check(SignJob.current === b, "an older job ending leaves the newer one")
    b.end()
    check(SignJob.current == nil && !SignJob.cancelCurrent(), "ended")
    // the signer stops at its next step with code "cancelled" and writes nothing
    let s = IPASigner(profile: try Profile(fixture("profile.mobileprovision")), identity: identity)
    var steps = 0
    s.stop = { steps += 1; return steps > 1 }
    let out = work.appendingPathComponent("cancelled.ipa")
    check(throwsCode("cancelled") { _ = try s.sign(fixtures.appendingPathComponent("edit.ipa"), to: out) }, "signer cancelled")
    check(!FileManager.default.fileExists(atPath: out.path), "no output")
}

test("F235: a tagged job stops alone") {
    let plain = SignJob.begin()
    let a = SignJob.begin(tag: "a"), b = SignJob.begin(tag: "b")
    check(SignJob.current === plain, "a tagged job isn't the untagged Cancel's")
    var stopped = [String]()
    a.onCancel { stopped.append("a") }
    b.onCancel { stopped.append("b") }
    check(SignJob.cancel(tag: "a"), "a cancelled")
    check(a.cancelled && !b.cancelled && !plain.cancelled && stopped == ["a"], "only a: \(stopped)")
    check(SignJob.wasCancelled(tag: "a") && !SignJob.wasCancelled(tag: "b"), "a's tag remembered")
    let again = SignJob.begin(tag: "a")
    check(again.cancelled, "a job begun under a cancelled tag starts cancelled")
    check(!SignJob.cancel(tag: "early") && SignJob.begin(tag: "early").cancelled, "Stop before the job began")
    let k = SignJob.begin(tag: "k")
    check(SignJob.cancel(tag: "k", keep: true) && k.cancelled && k.keeps && !a.keeps, "F417: cancelled, its signed copy kept")
    b.end()
    check(!SignJob.cancel(tag: "b") && !b.cancelled, "an ended job isn't cancelled")
    check(SignJob.cancelCurrent() && plain.cancelled, "the untagged job still stops")
}

test("OCSP") {
    let ca = try fixture("ca.der")
    let req = try OCSP.request(certificate: cert, issuer: ca)
    try req.write(to: work.appendingPathComponent("ocsp-request.der")) // Python reads it with cryptography
    check(OCSP.responder(try fixture("aia.der"))?.absoluteString == "http://ocsp.apple.com/ocsp03-wwdrg305", "AIA")
    check(OCSP.responder(cert) == nil, "no AIA")
    check(try OCSP.status(fixture("ocsp-good.der"), certificate: cert) == .good, "good")
    check(try OCSP.status(fixture("ocsp-revoked.der"), certificate: cert) == .revoked(day("2026-11-01T12:00:00Z")), "revoked with its time")
    check(try OCSP.status(fixture("ocsp-unknown.der"), certificate: cert) == .unknown, "unknown")
    check(try OCSP.status(fixture("ocsp-good.der"), certificate: fixture("other.der")) == .unknown, "another certificate's answer")
    check(throwsCode("ocsp") { _ = try OCSP.status(fixture("ocsp-trylater.der"), certificate: cert) }, "tryLater")
    check(throwsCode("ocsp") { _ = try OCSP.status(Data([0x30, 0x03, 0x02, 0x01, 0x00]), certificate: cert) }, "garbage")
}

test("re-sign reminder") {
    let expiry = day("2026-11-24T08:00:00Z")
    let now = day("2026-11-17T12:00:00Z")
    check(Reminder.date(expiry: expiry, daysBefore: 2, now: now, calendar: utc) == day("2026-11-22T10:00:00Z"), "two days before, 10:00")
    check(Reminder.date(expiry: expiry, daysBefore: 0, now: now, calendar: utc) == nil, "off")
    check(Reminder.date(expiry: expiry, daysBefore: 7, now: now, calendar: utc) == nil, "already past")
    check(Reminder.text(apps: ["Delta"], expiry: expiry, now: now, calendar: utc).body
          == "Delta stops opening in 7 days. Open \(Brand.name) and tap Re-sign All.", "one app")
    check(Reminder.text(apps: ["A", "B", "C"], expiry: day("2026-11-18T08:00:00Z"), now: now, calendar: utc).body
          == "A and 2 other apps stop opening tomorrow. Open \(Brand.name) and tap Re-sign All.", "three apps")
    check(Reminder.text(apps: [], expiry: now, now: now, calendar: utc).body.hasPrefix("Your signing certificate stops opening today"), "none")
}

test("signed records") {
    var o = SignOptions()
    o.name = "D"; o.icon = Data([1, 2]); o.removeExtensions = ["PlugIns/X.appex"]
    let a = SignedRecord(bundleID: "a", originalBundleID: "a0", name: "A", version: "1", url: "https://x/a.ipa",
                         signed: day("2026-11-17T00:00:00Z"), expires: day("2026-11-24T00:00:00Z"), options: o.stored)
    var b = a
    b.bundleID = "b"; b.name = "B"; b.expires = day("2026-11-24T05:00:00Z")
    var c = a
    c.bundleID = "c"; c.name = "C"; c.expires = day("2027-01-01T00:00:00Z")
    var list = SignedRecords.adding(a, to: [])
    list = SignedRecords.adding(b, to: list)
    list = SignedRecords.adding(c, to: list)
    var a2 = a
    a2.version = "2"
    list = SignedRecords.adding(a2, to: list)
    check(list.map(\.bundleID) == ["b", "c", "a"] && list.last?.version == "2", "replaced \(list.map(\.bundleID))")
    let back = SignedRecords.decode(try SignedRecords.encode(list))
    check(back == list, "round trip")
    check(SignOptions(back[2].options).removeExtensions == ["PlugIns/X.appex"] && SignOptions(back[2].options).icon == Data([1, 2]), "options back")
    let next = SignedRecords.nextExpiry(list)
    check(next?.0 == day("2026-11-24T00:00:00Z") && next?.1.sorted() == ["A", "B"], "next \(String(describing: next))")
    check(SignedRecords.decode(Data("nope".utf8)).isEmpty, "bad file: empty")
    check(JSONSerialization.isValidJSONObject(a.json), "json")
    // F91: signing.resign {bundleId} signs only that app's record: by its installed ID, else its original one
    check(SignedRecords.only(list, bundleID: "b").map(\.bundleID) == ["b"], "one by id")
    check(SignedRecords.only(list, bundleID: "a0").map(\.bundleID) == ["b"], "first by original id")
    check(SignedRecords.only(list, bundleID: "a").first?.version == "2", "the newest record of a")
    check(SignedRecords.only(list, bundleID: "nope").isEmpty && SignedRecords.only(list, bundleID: "").isEmpty, "none")
}

// B247: the source's app an IPA was signed from goes on the record (Re-sign keeps it) and names it in iFizBox
test("B247: source credit on the signed record") {
    let o = try SignOptions(json: ["credit": ["name": " RyukGram ", "source": "https://ryuk.example/apps.json",
                                              "sourceName": "RyukGram Repo", "key": "ryuk|com.burbn.instagram", "extra": 1]])
    check(o.credit?.name == "RyukGram" && o.credit?.sourceName == "RyukGram Repo" && o.credit?.key == "ryuk|com.burbn.instagram", "parsed")
    check(o.shownName("Instagram") == "RyukGram", "the log names the source's app")
    check(try SignOptions(json: ["credit": ["source": "https://x"]]).credit == nil, "no name: no credit")
    check(try SignOptions(json: ["credit": "RyukGram"]).credit == nil && (try SignOptions(json: [:])).credit == nil, "not an object")
    var renamed = o
    renamed.name = "Mine"
    check(renamed.shownName("Mine") == "Mine", "the user's rename wins")
    let r = SignedRecord(bundleID: "com.burbn.instagram", originalBundleID: "com.burbn.instagram", name: "Instagram", version: "454.0.0",
                         url: "https://ryuk.example/r.ipa", signed: day("2026-11-20T00:00:00Z"), expires: nil, options: o.stored)
    let back = SignedRecords.decode(try SignedRecords.encode([r]))
    check(back.first?.options.credit == o.credit && SignOptions(back[0].options).credit == o.credit, "kept for Re-sign")
    check((r.json["credit"] as? [String: Any])?["name"] as? String == "RyukGram" && r.shownName == "RyukGram", "json and shown name")
    check(JSONSerialization.isValidJSONObject(r.json), "valid json")
    check(r.options == SignOptions().stored, "left out of the options' ==")
    var mine = r
    mine.options.name = "Mine"; mine.name = "Mine"
    check((mine.json["credit"] as? [String: Any])?["name"] as? String == "Mine", "the rename is the credit's name on signing.installed")
    let old = SignedRecords.decode(Data(#"[{"bundleID":"a","originalBundleID":"a","name":"A","version":"1","url":"u","signed":"2026-11-17T00:00:00Z","options":{"removeExtensions":[],"fixArm64e":true}}]"#.utf8))
    check(old.first?.options.credit == nil && old.first?.json["credit"] == nil && old.first?.shownName == "A", "older record: no credit")
}

// F75: iFizBox's own IPA with the user's certificate inside (BundledIdentity), the ifizbox:// links the shell takes,
// and gunzip for ifizbox://import on an iOS without DecompressionStream.
test("bundled identity: first launch imports, once") {
    let plist = try PropertyListSerialization.data(fromPropertyList: ["p12": Data([0x30, 1, 2]), "password": "pw",
                                                                      "profile": Data([0x30, 9])], format: .xml, options: 0)
    let c = BundledIdentity.parse(plist)
    check(c?.p12 == Data([0x30, 1, 2]) && c?.password == "pw" && c?.profile == Data([0x30, 9]), "parsed")
    check(BundledIdentity.parse(Data("nope".utf8)) == nil, "not a plist")
    let noProfile = try PropertyListSerialization.data(fromPropertyList: ["p12": Data([1])], format: .xml, options: 0)
    check(BundledIdentity.parse(noProfile) == nil, "no profile")
    let d = BundledIdentity.digest(plist)
    check(d.count == 64, "sha-256 hex")
    check(BundledIdentity.shouldImport(digest: d, seen: nil, hasIdentity: false), "first launch, empty Keychain: import")
    check(!BundledIdentity.shouldImport(digest: d, seen: nil, hasIdentity: true), "Keychain holds one: keep it")
    check(!BundledIdentity.shouldImport(digest: d, seen: d, hasIdentity: false), "same file again (removed since): ignored")
    check(BundledIdentity.shouldImport(digest: "other", seen: d, hasIdentity: false), "an update's new file, empty Keychain: import")
}

// B420: an update's file brings a newer profile while the Keychain holds its certificate.
test("bundled identity: a newer profile for the held certificate") {
    let now = Date(), hour: TimeInterval = 3600, here = "00008110-000000000000000A"
    func profile(_ name: String = "p", made: TimeInterval?, expires: TimeInterval = 100, team: String = "TEAM123456", app: String = "*",
                 certs: [Data] = [cert], devices: [String]? = [here], all: Bool = false) throws -> Profile {
        var d: [String: Any] = ["Name": name, "TeamIdentifier": [team], "ExpirationDate": now.addingTimeInterval(expires * hour),
                                "Entitlements": ["application-identifier": "\(team).\(app)"], "DeveloperCertificates": certs]
        if let m = made { d["CreationDate"] = now.addingTimeInterval(m * hour) }
        if let u = devices { d["ProvisionedDevices"] = u }
        if all { d["ProvisionsAllDevices"] = true }
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    let held = try profile("held", made: -48)
    func takes(_ p: Profile, held h: Profile? = nil, file: Data? = cert, phone: DeviceCheck.Phone? = .udid(here)) -> Bool {
        BundledIdentity.replacesProfile(p, held: h ?? held, certificate: cert, fileCertificate: file, phone: phone, now: now)
    }
    let new = try profile("new", made: -24)
    check(takes(new), "newer, same certificate, team and App ID, lists this iPhone: taken")
    check(takes(new, held: try profile(made: -48, expires: -1)), "the held one expired: taken")
    check(try !takes(profile(made: -24, expires: -1)), "expired: kept")
    check(try !takes(profile(made: -72)), "older: kept")
    check(!takes(held), "the same one: kept")
    check(try !takes(new, held: profile(made: -1)), "a newer one imported by hand: kept")
    check(try !takes(profile(made: nil)) && !takes(new, held: profile(made: nil)), "a date missing: kept")
    check(try !takes(profile(made: -24, team: "OTHER12345")), "another team: kept")
    check(try !takes(profile(made: -24, app: "com.you.app")) && !takes(profile(made: -24, app: "com.you.*")), "another App ID: kept")
    check(!takes(new, file: Data([1])) && !takes(new, file: nil), "the file's certificate is another, or can't be read: kept")
    check(try !takes(profile(made: -24, certs: [Data([1])])), "the profile doesn't list the certificate: kept")
    let gone = try profile(made: -24, devices: ["00008110-000000000000000B"])
    check(!takes(gone), "leaves this iPhone out: kept")
    check(takes(gone, phone: nil), "this iPhone unknown: taken")
    check(try takes(profile(made: -24, devices: [here, "B"]), phone: .candidates([here, "B", "C"])), "one of several, some listed: taken")
    check(!takes(gone, phone: .candidates([here, "C"])), "one of several, none listed: kept")
    check(try takes(profile(made: -24, devices: nil, all: true)), "every device: taken")
    check(try !takes(profile(made: -24, devices: nil)), "no device at all (App Store): kept")

    check(BundledIdentity.shouldCompareProfile(digest: "d", seen: nil, hasIdentity: true), "marked by the old rule only: one look")
    check(!BundledIdentity.shouldCompareProfile(digest: "d", seen: "d", hasIdentity: true), "looked at: not again")
    check(BundledIdentity.shouldCompareProfile(digest: "e", seen: "d", hasIdentity: true), "an update's new file: a look")
    check(!BundledIdentity.shouldCompareProfile(digest: "d", seen: nil, hasIdentity: false), "removed identity: nothing to compare")
    check(BundledIdentity.profileSeenKey != BundledIdentity.seenKey, "a key of its own")

    let iso = ISO8601DateFormatter()
    check(BundledIdentity.replacedLine(new, held: held) == "the profile inside the app \"new\" (made \(iso.string(from: new.created!)), expires "
          + "\(iso.string(from: new.expires!))) replaced \"held\" (made \(iso.string(from: held.created!)), expires \(iso.string(from: held.expires!)))",
          "the log line: \(BundledIdentity.replacedLine(new, held: held))")
}

// B479: a second computer install brings a new Free Apple ID certificate; the held one was revoked by it.
test("bundled identity: another certificate replaces one a file brought, or a Free Apple ID's") {
    let now = Date(), day: TimeInterval = 86400, other = try fixture("ca.der")
    func profile(_ name: String = "iOS Team Provisioning Profile: *", made: TimeInterval = -1, days: TimeInterval = 7,
                 certs: [Data], devices: [String]? = ["00008110-000000000000000A"]) throws -> Profile {
        var d: [String: Any] = ["Name": name, "TeamIdentifier": ["TEAM123456"], "CreationDate": now.addingTimeInterval(made * day),
                                "ExpirationDate": now.addingTimeInterval((made + days) * day),
                                "Entitlements": ["application-identifier": "TEAM123456.*"], "DeveloperCertificates": certs]
        if let u = devices { d["ProvisionedDevices"] = u }
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    let file = try profile(certs: [cert]), freeHeld = try profile(made: -3, certs: [other])
    let paidHeld = try profile("Paid", made: -3, days: 365, certs: [other])
    func takes(_ fp: Profile? = nil, fileCert: Data? = cert, held: Data = other, heldProfile: Profile?, fromFile: Bool = false) -> Bool {
        BundledIdentity.replacesIdentity(fileProfile: fp ?? file, fileCertificate: fileCert, heldCertificate: held,
                                         heldProfile: heldProfile, heldFromFile: fromFile, now: now)
    }
    check(takes(heldProfile: freeHeld), "held: a Free Apple ID's; the file's is another: replaced")
    check(takes(heldProfile: paidHeld, fromFile: true), "held: a paid one a file brought: replaced")
    check(takes(heldProfile: nil, fromFile: true), "held: a file's, its profile unreadable: replaced")
    check(!takes(heldProfile: paidHeld), "held: a paid one imported by hand: kept")
    check(!takes(heldProfile: nil), "held: by hand, no profile to tell: kept")
    check(!takes(held: cert, heldProfile: freeHeld, fromFile: true), "the same certificate: kept (B420 looks at the profile)")
    check(!takes(fileCert: nil, heldProfile: freeHeld), "the file's .p12 doesn't open: kept")
    check(try !takes(profile(certs: [other]), fileCert: other, held: cert, heldProfile: try profile(made: -3, certs: [cert]), fromFile: true),
          "the file's certificate is older than the held one: kept")
    check(!takes(held: Data([1]), heldProfile: freeHeld, fromFile: true), "the held certificate can't be read: kept")
    check(!BundledIdentity.replacesIdentity(fileProfile: nil, fileCertificate: cert, heldCertificate: other, heldProfile: freeHeld,
                                            heldFromFile: true, now: now), "the file's profile can't be read: kept")
    check(try !takes(profile(certs: [other]), heldProfile: freeHeld), "the file's profile doesn't list its certificate: kept")
    check(try !takes(profile(made: -8, certs: [cert]), heldProfile: freeHeld), "the file's profile expired: kept")
    check(try !takes(profile(certs: [cert], devices: nil), heldProfile: freeHeld), "the file's profile lists no device: kept")
    check(BundledIdentity.importedCertKey != BundledIdentity.seenKey && BundledIdentity.importedCertKey != BundledIdentity.profileSeenKey,
          "a key of its own")
}

test("incoming ifizbox:// links") {
    check(IncomingLink.accepts(URL(string: "ifizbox://import?d=H4sI")!), "import")
    check(IncomingLink.accepts(URL(string: "ifizbox://install?url=https%3A%2F%2Fe.example%2Fa.ipa")!), "install (F89)")
    check(!IncomingLink.accepts(URL(string: "ifizbox://signing-import#abc")!), "signing-import is gone (F89)")
    check(!IncomingLink.accepts(URL(string: "ifizbox://other")!), "other host")
    check(IncomingLink.accepts(URL(string: "ifizbox://myipas?file=A.ipa")!), "myipas (F77)")
    check(IncomingLink.accepts(URL(string: "ifizbox://package?id=com.example.app")!), "package (F96)")
    check(IncomingLink.accepts(URL(string: "ifizbox://account?k=0123456789ABCDEFGHJKMNPQRS")!), "account (F97)")
    check(IncomingLink.accepts(URL(string: "ifizbox://sources")!), "a tab (B14)")
    check(IncomingLink.accepts(URL(string: "ifizbox://free-id#0123456789abcdefghijklmnopqrstuvwxyzABCDE_-")!), "free-id (F460b)")
    check(IncomingLink.accepts(URL(string: "ifizbox://Changes")!), "a tab, any case (B14)")
    check(IncomingLink.accepts(URL(string: "ifizbox://renew-host")!) && IncomingLink.accepts(URL(string: "ifizbox://renew")!), "renew and renew-host (F517, F520)")
    check(!IncomingLink.accepts(URL(string: "https://import/x")!), "other scheme")
    check(!IncomingLink.accepts(URL(string: "ifizbox://import?d=" + String(repeating: "A", count: 600_000))!), "too long")
}

test("gunzip") {
    let a = try gunzip(Data(base64Encoded: "H4sIAAAAAAAC/6tWKlOyMtRRKs4vLUpOLVayilbKKCkpKLbS1y9KLcjXS61IzC3ISdVXiq0FAGw/tQcrAAAA")!)
    check(String(decoding: a, as: UTF8.self) == #"{"v":1,"sources":["https://repo.example/"]}"#, "plain member")
    let b = try gunzip(Data(base64Encoded: "H4sICAAAAAAC/2EuanNvbgDLS8xNTQEAh8zgcQUAAAA=")!)
    check(String(decoding: b, as: UTF8.self) == "named", "with a file name")
    var bad = [UInt8](Data(base64Encoded: "H4sICAAAAAAC/2EuanNvbgDLS8xNTQEAh8zgcQUAAAA=")!)
    bad[bad.count - 6] ^= 1
    check((try? gunzip(Data(bad))) == nil, "crc checked")
    check((try? gunzip(Data("not gzip at all, long enough".utf8))) == nil, "not gzip")
}

test("manifest check before iOS gets the link (B30)") {
    let good = try InstallManifest.manifest(ipaURL: "http://127.0.0.1:8080/t/app.ipa", bundleID: "com.me.app", version: "1", title: "App")
    check(ManifestCheck.problem(status: 200, body: good, error: nil) == nil, "a manifest passes")
    // What sign.ifizbox.com/sign/manifest answered the iPhone 7 (worker/src/index.js manifest()), 2026-11-18.
    let worker = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0"><dict><key>items</key><array><dict>
        <key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>http://127.0.0.1:8080/abc/app.ipa</string></dict></array>
        <key>metadata</key><dict><key>bundle-identifier</key><string>com.ryha.test</string><key>bundle-version</key><string>1</string><key>kind</key><string>software</string><key>title</key><string>T</string></dict>
        </dict></array></dict></plist>
        """
    check(ManifestCheck.problem(status: 200, body: Data(worker.utf8), error: nil) == nil, "the Worker's manifest passes")
    check(ManifestCheck.problem(status: 404, body: Data("Not found".utf8), error: nil) == "it answered HTTP 404", "404")
    let workerError = Data(#"{"code":"bad_url","error":"Only an IPA on this iPhone (127.0.0.1) can be installed this way."}"#.utf8)
    check(ManifestCheck.problem(status: 400, body: workerError, error: nil)
          == "it answered HTTP 400 (Only an IPA on this iPhone (127.0.0.1) can be installed this way.)", "the Worker's words")
    check(ManifestCheck.problem(status: 200, body: Data("<html>captive portal</html>".utf8), error: nil)
          == "its answer isn't an install manifest", "200 with HTML")
    let empty = try PropertyListSerialization.data(fromPropertyList: ["items": [Any]()], format: .xml, options: 0)
    check(ManifestCheck.problem(status: 200, body: empty, error: nil) != nil, "a plist with no items")
    check(ManifestCheck.problem(status: nil, body: nil, error: nil) == "no answer", "nothing at all")
    let offline = NSError(domain: NSURLErrorDomain, code: -1003,
                          userInfo: [NSLocalizedDescriptionKey: "A server with the specified hostname could not be found."])
    let why = ManifestCheck.problem(status: nil, body: nil, error: offline)
    check(why == "A server with the specified hostname could not be found", "transport error, no full stop: \(why ?? "nil")")
    check(ManifestCheck.errorText(host: "sign.ifizbox.com", reason: why!, reached: false)
          == "no_manifest: Couldn't reach sign.ifizbox.com: A server with the specified hostname could not be found. iOS can't show Install without it.",
          "unreachable text")
    check(ManifestCheck.errorText(host: "old.example", reason: "it answered HTTP 404", reached: true)
          == "no_manifest: old.example didn't give the install manifest: it answered HTTP 404. iOS can't show Install without it.",
          "wrong answer text")
    check(ManifestCheck.host(of: URL(string: "https://sign.ifizbox.com/sign/manifest?x=1")!) == "sign.ifizbox.com", "host")
}

test("This iPhone self-update: close once installd accepted the install (B159, B173)") {
    let t0 = Date(timeIntervalSince1970: 1_000_000)
    var c = SelfCloseClock()
    check(c.closeAt == nil && !c.due(t0.addingTimeInterval(3600)), "never due while the IPA is still being copied")
    c.copied(at: t0)
    check(c.closeAt == t0.addingTimeInterval(SelfCloseClock.firstQuiet), "copied: firstQuiet later")
    check(!c.due(t0.addingTimeInterval(SelfCloseClock.firstQuiet - 1)), "not before firstQuiet")
    check(c.due(t0.addingTimeInterval(SelfCloseClock.firstQuiet)), "installd said nothing: due (stuck on 'iOS is installing it')")
    check(c.reason.contains("no status"), "the reason says installd was silent")
    c.copied(at: t0.addingTimeInterval(5))
    check(c.copiedAt == t0, "a second copied() doesn't restart the clock")
    check(c.installd(5, at: t0.addingTimeInterval(1)), "the first status is installd accepting the install")
    check(c.closeAt == t0.addingTimeInterval(1 + SelfCloseClock.accepted), "close `accepted` after it")
    check(SelfCloseClock.accepted <= 2, "within a couple of seconds")
    check(!c.installd(40, at: t0.addingTimeInterval(1.5)), "later statuses change nothing")
    check(!c.installd(40, at: t0.addingTimeInterval(1.8)), "nor repeats")
    check(c.closeAt == t0.addingTimeInterval(1 + SelfCloseClock.accepted), "moving percentages never push the close back (B173)")
    check(!c.due(t0.addingTimeInterval(1.9)) && c.due(t0.addingTimeInterval(2)), "due `accepted` after the first status")
    check(c.reason == "installd accepted the install (5%)", "the reason names the first status")
    var d = SelfCloseClock()
    d.installd(0, at: t0)
    check(d.copiedAt == t0 && d.closeAt == t0.addingTimeInterval(SelfCloseClock.accepted), "a 0% status without copied() counts too")
}

test("This iPhone: installs as a Developer package, once more plainly when iOS refuses (B433)") {
    check(HerePackage.developer(bundleID: "com.x.app", own: "com.ryha.ifizbox"), "another app: Developer")
    check(!HerePackage.developer(bundleID: "com.ryha.ifizbox", own: "com.ryha.ifizbox"), "its own update stays plain")
    let refused = "unknown error `PackageTypeRefused (x)` returned from device"
    for c: Int32 in [15, 24, 107, 203] { check(HerePackage.retryPlain(code: "install_failed", lib: c, text: refused), "refused (\(c)): retry") }
    for c: Int32 in [1, 17, 19, 101, 103, 109] { check(!HerePackage.retryPlain(code: "install_failed", lib: c, text: refused), "a drop (\(c)) reconnects") }
    check(!HerePackage.retryPlain(code: "timeout", lib: nil, text: "x"), "a timeout never retries plainly")
    check(!HerePackage.retryPlain(code: "install_failed", lib: 27, text: "canceled by user"), "a cancel never")
    check(!HerePackage.retryPlain(code: "install_failed", lib: 15, text: "unknown error `MismatchedApplicationIdentifierEntitlement (x)`"), "another App ID never")
    check(!HerePackage.retryPlain(code: "install_failed", lib: 15, text: "UnknownErrorType(\"DeviceOSVersionTooLow (x)\")"), "an iOS too old never")
    check(!HerePackage.retryPlain(code: "upload_failed", lib: 15, text: refused), "a failed copy never")
}

test("This iPhone: a dropped connection is not a failed install (B246)") {
    // the user's error: idevice's Socket(Kind(UnexpectedEof)) is code 1
    check(HereRecheck.isDropped(code: "install_failed", lib: 1), "UnexpectedEof (Socket, 1) is a drop")
    check(HereRecheck.isDropped(code: "timeout", lib: nil), "the watchdog's timeout is a drop")
    for c: Int32 in [17, 19, 101, 103, 109] { check(HereRecheck.isDropped(code: "upload_failed", lib: c), "code \(c) is a drop") }
    for c: Int32 in [13, 15, 107, 203] { check(!HereRecheck.isDropped(code: "install_failed", lib: c), "installd's code \(c) is a real failure") }
    check(!HereRecheck.isDropped(code: "install_failed", lib: nil), "a failure of our own isn't a drop")
    // seen on the 15 Pro: the VPN off for 12 s mid-copy; the drop was Socket TimedOut, then the first
    // reconnect's connect failed with InternalError("connect: Operation Timeout") (16)
    check(HereRecheck.shouldReconnect(code: "upload_failed", lib: 1, reconnecting: false), "the drop itself reconnects")
    check(!HereRecheck.shouldReconnect(code: "connect_failed", lib: 16, reconnecting: false), "a first connect that fails is the route being off")
    check(HereRecheck.shouldReconnect(code: "connect_failed", lib: 16, reconnecting: true), "a reconnect's failed connect tries again")
    check(HereRecheck.shouldReconnect(code: "connect_failed", lib: nil, reconnecting: true), "so does 'the VPN isn't back on yet'")
    check(!HereRecheck.shouldReconnect(code: "refused", lib: nil, reconnecting: true), "a refused pairing never")
    check(!HereRecheck.shouldReconnect(code: "install_failed", lib: 203, reconnecting: true), "installd's refusal never")

    let old = HereRecheck.AppState(path: "/private/var/containers/Bundle/Application/A/X.app", version: "383", shortVersion: "383.0")
    let new = HereRecheck.AppState(path: "/private/var/containers/Bundle/Application/B/X.app", version: "384", shortVersion: "384.0")
    check(HereRecheck.verdict(version: "384.0", before: .absent, now: nil) == .notYet, "not listed: not yet")
    check(HereRecheck.verdict(version: "384.0", before: .absent, now: new) == .installed, "new app listed with its version: installed")
    check(HereRecheck.verdict(version: "384", before: .absent, now: new) == .notYet, "the build number isn't the version")
    var noShort = new; noShort.shortVersion = nil
    check(HereRecheck.verdict(version: "384", before: .absent, now: noShort) == .installed, "no short version: CFBundleVersion is the version")
    // the old copy's build number equal to the new short version must not read as the update
    let oldBuild = HereRecheck.AppState(path: old.path, version: "384.0", shortVersion: "383.0")
    check(HereRecheck.verdict(version: "384.0", before: .present(oldBuild), now: oldBuild) == .notYet, "an old build number never matches the new version")
    check(HereRecheck.verdict(version: "384.0", before: .present(old), now: old) == .notYet, "still the old version: not yet")
    check(HereRecheck.verdict(version: "384.0", before: .present(old), now: new) == .installed, "an update listed: installed")
    var same = old; same.path = old.path
    check(HereRecheck.verdict(version: "383.0", before: .present(old), now: same) == .sameAsBefore, "same version, same folder: the old copy")
    var moved = old; moved.path = new.path
    check(HereRecheck.verdict(version: "383.0", before: .present(old), now: moved) == .installed, "same version, new folder: a reinstall landed")
    var noPath = old; noPath.path = nil
    check(HereRecheck.verdict(version: "383.0", before: .present(noPath), now: noPath) == .cannotTell, "no folder to compare: can't tell")
    check(HereRecheck.verdict(version: "384.0", before: .unknown, now: new) == .cannotTell, "before unknown: can't tell")
    check(HereRecheck.verdict(version: "384.0", before: .unknown, now: old) == .notYet, "before unknown, other version: not yet")

    let mb = 1 << 20
    check(HereRecheck.resumeAt(remoteSize: 150 * mb + 1234, sent: 151 * mb, chunk: mb) == 150 * mb, "a cut-off chunk is sent again")
    check(HereRecheck.resumeAt(remoteSize: 200 * mb, sent: 120 * mb, chunk: mb) == 120 * mb, "never past what was sent")
    check(HereRecheck.resumeAt(remoteSize: 0, sent: 50 * mb, chunk: mb) == 0, "an empty file starts over")
    check(HereRecheck.pause(1) < HereRecheck.pause(HereRecheck.reconnects), "the pause grows")

    var sp = HereRecheck.CopySpeed()
    sp.add(100 * mb, 10, front: true)
    sp.add(10 * mb, 20, front: false)
    check(sp.summary == "10.0 MB/s in front, 0.5 MB/s in the background", "speed summary: \(sp.summary)")
    var fr = HereRecheck.CopySpeed()
    fr.add(10 * mb, 2, front: true)
    check(fr.summary == "5.0 MB/s in front", "front only: \(fr.summary)")
}

test("Copy speed counts stalls as waiting (B293)") {
    let mb = 1 << 20
    // R53 run 8: 0.1 s chunks, then one chunk lands 15 s later with the VPN back on
    var v = HereRecheck.CopySpeed()
    for _ in 0..<10 { v.add(mb, 0.1, front: true) }
    for _ in 0..<5 { v.add(mb, 0.1, front: false) }
    v.add(mb, 15, front: false)
    check(v.stallAfter == 1, "stall limit at the 1 s floor: \(String(describing: v.stallAfter))")
    check(v.summary == "10.0 MB/s in front, 10.0 MB/s in the background, 15 s waiting for the connection", "VPN off: \(v.summary)")
    // R53 run 2: stalled as the app went to the background, 40 s until the first chunk after the reconnect
    var s = HereRecheck.CopySpeed()
    for _ in 0..<20 { s.add(mb, 0.5, front: true) }
    s.add(mb, 40, front: false)
    for _ in 0..<9 { s.add(mb, 0.5, front: false) }
    check(abs(s.waitSecs - 39.5) < 0.001, "all but a normal chunk's 0.5 s waits: \(s.waitSecs)")
    check(s.summary == "2.0 MB/s in front, 2.0 MB/s in the background, 40 s waiting for the connection", "stall: \(s.summary)")
    // a slow route's own pace is not a stall
    var slow = HereRecheck.CopySpeed()
    for g in [2.0, 3.0, 2.5, 2.0, 3.5, 2.5] { slow.add(mb, g, front: true) }
    check(slow.waitSecs == 0, "slow but steady: no waiting (\(slow.waitSecs))")
    // before the pace is known, a gap counts whole
    var early = HereRecheck.CopySpeed()
    early.add(mb, 5, front: true)
    check(early.waitSecs == 0 && early.summary == "0.2 MB/s in front", "no pace yet: \(early.summary)")
    // a stall doesn't raise the pace it is measured against
    check(s.stallAfter == 2, "stall limit after the stall: \(String(describing: s.stallAfter))")
}

test("Download progress once a second (B262)") {
    let mb = Int64(1 << 20)
    let t0 = Date(timeIntervalSince1970: 1_000_000)
    var m = DownloadMeter()
    check(m.add(0, of: 300 * mb, at: t0) == nil, "the first call only starts the clock")
    check(m.add(10 * mb, of: 300 * mb, at: t0.addingTimeInterval(0.5)) == nil, "nothing before a second")
    let a = m.add(30 * mb, of: 300 * mb, at: t0.addingTimeInterval(1))
    check(a?.line == "Downloaded 30.0 of 300.0 MB (10%), 30.0 MB/s", "line: \(a?.line ?? "nil")")
    check(a?.event["bytes"] as? Int64 == 30 * mb && a?.event["total"] as? Int64 == 300 * mb, "event's bytes and total")
    check(a?.event["phase"] as? String == "downloading", "event's phase")
    let b = m.add(40 * mb, of: 300 * mb, at: t0.addingTimeInterval(3))
    check(b?.line == "Downloaded 40.0 of 300.0 MB (13%), 5.0 MB/s", "the last interval's rate: \(b?.line ?? "nil")")
    check(m.add(1 * mb, of: 300 * mb, at: t0.addingTimeInterval(5)) == nil, "started again: the count starts again")
    var u = DownloadMeter()
    _ = u.add(0, of: -1, at: t0)
    let c = u.add(5 * mb, of: -1, at: t0.addingTimeInterval(2))
    check(c?.line == "Downloaded 5.0 MB, 2.5 MB/s", "no length: \(c?.line ?? "nil")")
    check(c?.total == 0 && c?.fraction == 0, "no length: total 0")
}

test("This iPhone: a second look while installd is quiet (B251)") {
    let after = HereRecheck.lookAfter, every = HereRecheck.lookEvery
    check(after < 180 && every < 180, "looks come well before installd's 180 s limit")
    var l = HereRecheck.SecondLook()
    check(!l.due(quiet: after - 1), "not before \(after) s of quiet")
    check(l.due(quiet: after), "a look at \(after) s of quiet")
    check(!l.due(quiet: after + 1), "one look at a time")
    check(!l.due(quiet: after + every - 1), "not again before \(every) s more")
    check(l.due(quiet: after + every), "again \(every) s later")
    // installd's next percentage starts the clock again: the looks start over
    check(!l.due(quiet: 2), "the step moved: no look")
    check(l.lastAt == nil, "and the looks start over")
    check(l.due(quiet: after), "the first look comes again after \(after) s")

    check(!HereRecheck.SecondLook.ends(nil), "couldn't ask iOS: nothing changes, keep waiting on installd")
    check(!HereRecheck.SecondLook.ends(.notYet), "not listed yet: keep waiting")
    check(!HereRecheck.SecondLook.ends(.sameAsBefore), "still the earlier copy: keep waiting")
    // a reinstall of the same version reads cannotTell from the first look while installd may still be verifying
    check(!HereRecheck.SecondLook.ends(.cannotTell), "can't tell: the long limit decides, never a look")
    check(HereRecheck.SecondLook.ends(.installed), "the new copy listed: installed")
}

test("This iPhone: the copy's quiet limit follows how fast chunks land (B292)") {
    typealias Q = HereRecheck.CopyQuiet
    var q = Q()
    check(q.limit == Q.ceiling, "nothing landed yet: the full \(Q.ceiling) s")
    for _ in 1..<Q.warmup { q.add(0.5) }
    check(q.limit == Q.ceiling, "still warming up: the full limit")
    q.add(0.5)
    check(q.limit == Q.floor, "chunks every 0.5 s: a stall is a drop after \(Q.floor) s, got \(q.limit)")
    // a slow route keeps a limit that fits its pace
    var slow = Q()
    for _ in 0..<Q.warmup { slow.add(4) }
    check(slow.limit == 16, "chunks every 4 s: 16 s, got \(slow.limit)")
    for _ in 0..<Q.warmup { slow.add(12) }
    check(slow.limit == Q.ceiling, "never over \(Q.ceiling) s, got \(slow.limit)")
    // one slow chunk in the window holds the limit up until it leaves the window
    var dip = Q()
    for _ in 0..<Q.warmup { dip.add(0.1) }
    dip.add(3)
    check(dip.limit == 12, "a 3 s chunk: 12 s, got \(dip.limit)")
    for _ in 0..<Q.window - 1 { dip.add(0.1) }
    check(dip.limit == 12, "still in the window")
    dip.add(0.1)
    check(dip.limit == Q.floor, "out of the window: back to \(Q.floor) s, got \(dip.limit)")
    // a gap that spans the app being suspended would hold the limit up: the copy starts a new pace instead
    var sus = Q()
    for _ in 0..<Q.warmup { sus.add(0.5) }
    sus.add(60)
    check(sus.limit == Q.ceiling, "a 60 s gap in the pace: the full limit, got \(sus.limit)")
    sus = Q()
    for _ in 0..<Q.warmup { sus.add(0.5) }
    check(sus.limit == Q.floor, "the new pace is short again after \(Q.warmup) chunks, got \(sus.limit)")
    // a negative gap (the clock moved back) is counted but isn't a pace
    var back = Q()
    for _ in 0..<Q.warmup { back.add(-1) }
    check(back.limit == Q.ceiling, "no gaps to go on: the full limit, got \(back.limit)")
    check(HereRecheck.CopyQuiet.ceiling < 180, "installd's long limit (180 s) is not the copy's")
}

test("the IPA kept for Re-sign (F343)") {
    let dir = work.appendingPathComponent("kept-ipas", isDirectory: true)
    try? FileManager.default.removeItem(at: dir)
    // which apps keep one
    check(OriginalIPA.keeps(source: "https://x.example/a.ipa", bundleID: "com.a", originalBundleID: "com.a", own: "com.me"), "a download keeps it")
    check(OriginalIPA.keeps(source: "HTTP://x.example/a.ipa", bundleID: "com.a", originalBundleID: "com.a", own: nil), "plain http too")
    check(!OriginalIPA.keeps(source: "library:a.ipa", bundleID: "com.a", originalBundleID: "com.a", own: "com.me"), "My IPAs has its own copy")
    check(!OriginalIPA.keeps(source: SelfIPA.url, bundleID: "com.me", originalBundleID: "com.me", own: "com.me"), "iFizBox from its bundle")
    check(!OriginalIPA.keeps(source: "https://x.example/me.ipa", bundleID: "com.me", originalBundleID: "com.me", own: "com.me"), "iFizBox itself")
    check(!OriginalIPA.keeps(source: "https://x.example/me.ipa", bundleID: "T.com.me", originalBundleID: "com.me", own: "com.me"), "iFizBox under another ID")
    check(OriginalIPA.url("../etc", in: dir) == nil && OriginalIPA.url("a/b", in: dir) == nil && OriginalIPA.url("", in: dir) == nil, "no path tricks")
    check(OriginalIPA.url("com.a", in: dir)?.lastPathComponent == "com.a.ipa", "Caches/<bundle ID>.ipa")

    // kept, taken back only when it matches the record
    let hashOf = { (u: URL) -> String? in (try? Data(contentsOf: u)).map { IPALibrary.hex(sha256($0)) } }
    let input = work.appendingPathComponent("kept-in.ipa")
    try Data("original".utf8).write(to: input)
    let sha = hashOf(input)!
    check(OriginalIPA.stage(input, bundleID: "com.a", sha256: sha, in: dir), "staged")
    check(!FileManager.default.fileExists(atPath: input.path), "moved, not copied")
    check(!OriginalIPA.stage(input, bundleID: "com.a", sha256: "nothex", in: dir), "a hash that isn't one")
    check(OriginalIPA.take("com.a", sha256: sha, to: work.appendingPathComponent("x.ipa"), in: dir, hash: hashOf) == .missing,
          "not kept until the install is recorded")
    OriginalIPA.commit("com.a", sha256: sha, in: dir)
    let out = work.appendingPathComponent("kept-out.ipa")
    check(OriginalIPA.take("com.a", sha256: sha.uppercased(), to: out, in: dir, hash: hashOf) == .file(out), "matching: taken")
    check((try? Data(contentsOf: out)) == Data("original".utf8), "the same bytes")
    try FileManager.default.removeItem(at: out)
    check(FileManager.default.fileExists(atPath: OriginalIPA.url("com.a", in: dir)!.path), "the kept one stays after the signer deletes its copy")
    check(OriginalIPA.take("com.a", sha256: nil, to: out, in: dir, hash: hashOf) == .unknown, "a record from before: no hash to check")
    check(OriginalIPA.take("com.b", sha256: sha, to: out, in: dir, hash: hashOf) == .missing, "never kept (or purged)")
    check(OriginalIPA.take("com.a", sha256: String(repeating: "0", count: 64), to: out, in: dir, hash: hashOf) == .mismatch, "another IPA")
    check(!FileManager.default.fileExists(atPath: OriginalIPA.url("com.a", in: dir)!.path), "a mismatch goes")

    // replaced on upgrade, once it is recorded; a failed upgrade leaves the one kept before
    let kept = OriginalIPA.url("com.a", in: dir)!
    try Data("v1".utf8).write(to: input)
    let v1 = hashOf(input)!
    OriginalIPA.stage(input, bundleID: "com.a", sha256: v1, in: dir)
    OriginalIPA.commit("com.a", sha256: v1, in: dir)
    try Data("v2".utf8).write(to: input)
    let v2 = hashOf(input)!
    OriginalIPA.stage(input, bundleID: "com.a", sha256: v2, in: dir)
    check((try? Data(contentsOf: kept)) == Data("v1".utf8), "staged: the installed version's stays")
    OriginalIPA.discard("com.a", sha256: v2, in: dir)
    check((try? Data(contentsOf: kept)) == Data("v1".utf8), "the upgrade failed: still v1")
    check(!FileManager.default.fileExists(atPath: OriginalIPA.pending("com.a", sha256: v2, in: dir)!.path), "and the staged one is gone")
    try Data("v2".utf8).write(to: input)
    OriginalIPA.stage(input, bundleID: "com.a", sha256: v2, in: dir)
    OriginalIPA.commit("com.a", sha256: v2, in: dir)
    check((try? Data(contentsOf: kept)) == Data("v2".utf8), "the upgrade recorded: v2 replaces it")
    OriginalIPA.commit("com.a", sha256: v1, in: dir)
    check((try? Data(contentsOf: kept)) == Data("v2".utf8), "nothing staged: commit changes nothing")

    // removed with the record
    func rec(_ bid: String, _ sha: String?) -> SignedRecord {
        SignedRecord(bundleID: bid, originalBundleID: bid, name: bid, version: "1", url: "https://x.example/\(bid).ipa", signed: Date(),
                     expires: nil, options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false), sha256: sha)
    }
    let old = [rec("com.a", "aa"), rec("com.b", "bb"), rec("com.c", "cc"), rec("com.d", nil)]
    let new = [rec("com.b", "b2"), rec("com.c", nil)]
    check(OriginalIPA.dropped(old: old, new: new) == ["com.a", "com.c"], "forgotten, or now from My IPAs: \(OriginalIPA.dropped(old: old, new: new))")
    check(OriginalIPA.dropped(old: old, new: old).isEmpty, "nothing changed")
    // the hash survives the record file
    let back = SignedRecords.decode(try SignedRecords.encode([rec("com.a", "aa")]))
    check(back.first?.sha256 == "aa", "sha256 stored")
    check(SignedRecords.decode(Data(#"[{"bundleID":"x","originalBundleID":"x","name":"x","version":"1","url":"u","signed":"2026-01-01T00:00:00Z","options":{"removeExtensions":[],"fixArm64e":false}}]"#.utf8)).first?.sha256 == nil, "an older record reads with none")
}

test("a downloaded IPA waits for the retry (F400)") {
    typealias W = WaitingIPA
    let dir = work.appendingPathComponent("waiting", isDirectory: true)
    let spool = work.appendingPathComponent("waiting-in", isDirectory: true)
    try? FileManager.default.removeItem(at: dir)
    try? FileManager.default.removeItem(at: spool)
    try FileManager.default.createDirectory(at: spool, withIntermediateDirectories: true)
    let hashOf = { (u: URL) -> String? in (try? Data(contentsOf: u)).map { IPALibrary.hex(sha256($0)) } }
    let exists = { (u: URL) in FileManager.default.fileExists(atPath: u.path) }
    let names = { () -> [String] in ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted() }
    let ipa = fixtures.appendingPathComponent("edit.ipa")
    let u = "https://x.example/a.ipa", u2 = "https://x.example/b.ipa"
    let v1 = W.Listed(version: "1.0", size: 100)
    let answer = W.Answer(headers: ["etag": "\"abc\"", "last-modified": "Mon, 01 Jan 2026 00:00:00 GMT"])
    let out = spool.appendingPathComponent("out.ipa")
    var n = 0
    func put(_ url: String = u, _ l: W.Listed = v1, _ a: W.Answer = answer, link: Bool = true, now: Date = Date()) -> W? {
        n += 1
        let src = spool.appendingPathComponent("in\(n).ipa")
        try? FileManager.default.copyItem(at: ipa, to: src)
        return W.keep(src, url: url, listed: l, answer: a, link: link, in: dir, now: now, hash: hashOf)
    }

    // kept and taken back, the download staying the caller's
    let w = put()!
    check(w.app == (try Inspect.ipa(ipa)).bundleID && w.sha256 == hashOf(ipa) && w.etag == "\"abc\"" && !w.plain, "kept \(w)")
    let first = spool.appendingPathComponent("in1.ipa")
    check(exists(first), "the download stays for the signer")
    try FileManager.default.removeItem(at: first) // the signer's end, failed or not: any failure after the download
    check(W.find(u, listed: v1, plain: false, in: dir) == w, "found again")
    check(W.find(u, listed: W.Listed(), plain: false, in: dir) == w, "a re-sign lists nothing")
    check(W.find(u2, listed: v1, plain: false, in: dir) == nil, "another URL")
    check(w.take(to: out, in: dir, hash: hashOf) == out && hashOf(out) == w.sha256, "taken")
    try FileManager.default.removeItem(at: out)
    check(W.find(u, listed: v1, plain: false, in: dir) == w && exists(W.file(u, in: dir)), "and again on the next retry")
    // the jailbreak app's copy has one name only (ifizbox-helper wants that)
    let copied = put(link: false)!
    check(try copied.take(to: out, link: false, in: dir, hash: hashOf) == out
          && (try FileManager.default.attributesOfItem(atPath: out.path))[.referenceCount] as? Int == 1, "a copy, not a link")
    try FileManager.default.removeItem(at: out)

    // the source lists another version or size
    check(W.find(u, listed: W.Listed(version: "1.1", size: 100), plain: false, in: dir) == nil && names().isEmpty, "another version: it goes")
    _ = put()
    check(W.find(u, listed: W.Listed(version: "1.0", size: 101), plain: false, in: dir) == nil && names().isEmpty, "another size: it goes")
    let own = put(u, W.Listed())!
    check(W.find(u, listed: W.Listed(version: own.appVersion), plain: false, in: dir) != nil, "nothing listed then: the IPA's own version")
    check(W.find(u, listed: W.Listed(version: own.appVersion + ".9"), plain: false, in: dir) == nil, "and not another")

    // corrupt: cut short, or other bytes of the same length
    _ = put()
    try Data("short".utf8).write(to: W.file(u, in: dir))
    check(W.find(u, listed: v1, plain: false, in: dir) == nil && names().isEmpty, "another length: it goes")
    let bad = put()!
    var bytes = try Data(contentsOf: W.file(u, in: dir))
    bytes[bytes.count / 2] ^= 0xFF
    try FileManager.default.removeItem(at: W.file(u, in: dir))
    try bytes.write(to: W.file(u, in: dir))
    check(bad.take(to: out, in: dir, hash: hashOf) == nil && names().isEmpty && !exists(out), "another SHA-256: it goes")
    _ = put()
    try FileManager.default.removeItem(at: W.file(u, in: dir))
    check(W.find(u, listed: v1, plain: false, in: dir) == nil && names().isEmpty, "purged by iOS")
    // not an IPA, or a partial one: never kept, and what waited for that URL goes
    _ = put()
    let junk = spool.appendingPathComponent("junk.ipa")
    try (try Data(contentsOf: ipa)).prefix(500).write(to: junk)
    check(W.keep(junk, url: u, listed: v1, answer: answer, in: dir, hash: hashOf) == nil && names().isEmpty, "a partial file isn't kept")

    // what the signer says: the IPA is damaged, or something else
    for e in [SignError("bad_ipa", "x"), SignError("bad_macho", "x")] { check(W.damaged(e), "damaged: \(e)") }
    check(W.damaged(ZipError("x is damaged (CRC)")), "a zip that doesn't read")
    for c in ["cert_expired", "cert_not_in_profile", "bad_options", "cancelled", "appid_mismatch", "keychain", "encrypted"] {
        check(!W.damaged(SignError(c, "x")), "\(c) isn't the IPA's fault")
    }
    check(!W.damaged(ZipError("can't write /x")), "nor a full disk")
    check(!W.damaged(SignError("bad_macho", "x"), tweaks: true), "a tweak may be the bad Mach-O")
    check(W.sound(ipa), "a whole IPA")
    check(!W.sound(junk), "half of one")
    let crcBad = spool.appendingPathComponent("crc.ipa")
    var raw = try Data(contentsOf: ipa)
    let z = try ZipReader(url: ipa)
    let e0 = z.entries.max { $0.compressedSize < $1.compressedSize }!
    raw[Int(e0.localOffset) + 30 + e0.name.utf8.count + Int(e0.compressedSize) / 2] ^= 0xFF
    try raw.write(to: crcBad)
    check(!W.sound(crcBad), "a file in it with other bytes")

    // the server's answer
    check(!w.changed(status: 200, headers: ["etag": "W/\"abc\"", "last-modified": "other"]), "the same ETag")
    check(w.changed(status: 200, headers: ["etag": "\"abd\""]), "another ETag")
    check(w.changed(status: 200, headers: ["last-modified": "Tue, 02 Jan 2026 00:00:00 GMT"]), "another date")
    check(!w.changed(status: 200, headers: ["last-modified": w.lastModified!]), "the same date")
    check(w.changed(status: 200, headers: ["content-length": "\(w.size + 1)"]), "another length")
    check(!w.changed(status: 200, headers: ["content-length": "\(w.size)"]) && !w.changed(status: 200, headers: [:]), "nothing against it")
    check(!w.changed(status: 200, headers: ["content-length": "5", "content-encoding": "gzip"]), "a compressed length says nothing")
    check(!w.changed(status: 0, headers: [:]) && !w.changed(status: 403, headers: ["etag": "\"z\""]), "offline or refused: used")

    // plain http only after Install Anyway; it stays meanwhile
    _ = put(u, v1, W.Answer(headers: [:], plain: true))
    check(W.find(u, listed: v1, plain: false, in: dir) == nil && W.find(u, listed: v1, plain: true, in: dir) != nil, "asked first")

    // one per app; expiry; cleanup
    _ = put(u2)
    check(names().count == 2 && W.find(u, listed: v1, plain: true, in: dir) == nil, "one per app: \(names())")
    let old = Date(timeIntervalSinceNow: -W.life - 60)
    _ = put(u, v1, now: old)
    check(W.find(u, listed: v1, plain: false, in: dir) == nil && names().isEmpty, "a week old: not used")
    _ = put(u, v1, now: old)
    W.sweep(in: dir)
    check(names().isEmpty, "a week old: swept")
    _ = put()
    try Data("x".utf8).write(to: dir.appendingPathComponent("orphan.ipa"))
    W.sweep(in: dir)
    check(names().count == 2, "a file without its note is swept, the good one stays (the app was killed): \(names())")
    W.sweep(own: (id: w.app, version: w.appVersion + "x"), in: dir)
    check(names().count == 2, "this app's update, not running yet")
    W.sweep(own: (id: w.app, version: w.appVersion), in: dir)
    check(names().isEmpty, "this app's update, now running")
    _ = put()
    W.remove(app: "com.other", in: dir); W.remove(app: "", in: dir)
    check(names().count == 2, "another app's removal")
    W.remove(app: w.app, in: dir)
    check(names().isEmpty, "removed with the app")
    _ = put()
    W.remove(sha256: w.sha256.uppercased(), in: dir)
    check(names().isEmpty, "known malware")
    _ = put()
    W.installed(u, sha256: String(repeating: "0", count: 64), in: dir)
    check(names().count == 2, "another IPA of that URL was installed")
    W.installed(u, sha256: w.sha256, in: dir)
    check(names().isEmpty, "installed")

    // the call's `listed`
    check(W.Listed(["listed": ["version": "2", "size": 5]]) == W.Listed(version: "2", size: 5), "listed read")
    check(W.Listed(["listed": ["version": "", "size": 0]]) == W.Listed() && W.Listed([:]) == W.Listed(), "nothing listed")

    // Re-sign's kept IPA is apart: a failed upgrade's staged one goes, the waiting one and the installed one's stay
    let kept = work.appendingPathComponent("waiting-kept", isDirectory: true)
    try? FileManager.default.removeItem(at: kept)
    try FileManager.default.createDirectory(at: kept, withIntermediateDirectories: true)
    try Data("v1".utf8).write(to: OriginalIPA.url("com.a", in: kept)!)
    let up = put()!
    let input = up.take(to: out, in: dir, hash: hashOf)!
    OriginalIPA.stage(input, bundleID: "com.a", sha256: up.sha256, in: kept)
    OriginalIPA.discard("com.a", sha256: up.sha256, in: kept)
    check(try W.find(u, listed: v1, plain: false, in: dir) == up && (try Data(contentsOf: OriginalIPA.url("com.a", in: kept)!)) == Data("v1".utf8), "both stay")
    OriginalIPA.stage(up.take(to: out, in: dir, hash: hashOf)!, bundleID: "com.a", sha256: up.sha256, in: kept)
    try Data("x".utf8).write(to: kept.appendingPathComponent("not.ours.pending"))
    OriginalIPA.sweepPending(in: kept) // the app was killed before its install was recorded
    check((try FileManager.default.contentsOfDirectory(atPath: kept.path)).sorted() == ["com.a.ipa", "not.ours.pending"], "staged leftovers go")
}

// F458: a free Apple ID's refresh: new profiles through misagent; only what must be is signed again.
final class StubMisagent: Misagent {
    var installed: [Data] = []
    var refuses = false
    func install(_ profile: Data) throws {
        if refuses { throw SignError("profile_failed", "no") }
        installed.append(profile)
    }
}

test("free refresh: current certificate gets a profile install, an old one is re-signed (F458)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456"
    func profile(_ app: String, uuid: String, certs: [Data] = [cert], made: TimeInterval = 0, days: TimeInterval = 7) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "UUID": uuid, "TeamIdentifier": [team],
                                "CreationDate": now.addingTimeInterval(made * day), "ExpirationDate": now.addingTimeInterval((made + days) * day),
                                "Entitlements": ["application-identifier": "\(team).\(app)"], "DeveloperCertificates": certs,
                                "ProvisionedDevices": ["00008110-000000000000000A"]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    let current = ProfileRefresh.serial(cert), old = ProfileRefresh.serial(try fixture("ca.der"))
    check(current != nil && old != nil && current != old, "two certificates: \(current ?? "nil") \(old ?? "nil")")
    func rec(_ bid: String, _ serial: String?, app: String = "com.x", left: TimeInterval = 2) -> SignedRecord {
        SignedRecord(bundleID: bid, originalBundleID: bid, name: bid, version: "1", url: "https://x.example/\(bid).ipa", signed: now,
                     expires: now.addingTimeInterval(left * day), options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false),
                     appID: "\(team).\(app)", certSerial: serial)
    }
    let records = [rec("com.a", current), rec("com.b", old), rec("com.shared", current), rec("com.lapsed", current, app: "com.gone"),
                   rec("com.deleted", current), rec("com.unknown", nil), rec("com.paid", old, app: "com.paid", left: 300)]
    let fresh = try profile("com.x", uuid: "NEW"), stale = try profile("com.x", uuid: "STALE", made: -3)
    // a profile for the lapsed App ID that doesn't list this certificate renews nothing
    let foreign = try profile("com.gone", uuid: "OTHER", certs: [try fixture("ca.der")])
    let plan = ProfileRefresh.plan(records, certificate: cert, profiles: [stale, fresh, foreign],
                                   installed: ["com.a", "com.b", "com.shared", "com.lapsed", "com.unknown", "com.paid"], now: now)
    check(plan.gone.map(\.bundleID) == ["com.deleted"], "gone: \(plan.gone.map(\.bundleID))")
    let misagent = StubMisagent()
    var uploads: [String] = [] // what goes to installation_proxy: only through resign
    let out = ProfileRefresh.run(plan, misagent: misagent) { uploads += $0.map(\.bundleID) }
    check(misagent.installed == [fresh.data], "the newest profile, once for both apps: \(misagent.installed.count)")
    check(out.renewed.map(\.record.bundleID) == ["com.a", "com.shared"], "renewed: \(out.renewed.map(\.record.bundleID))")
    check(uploads == ["com.b", "com.lapsed", "com.unknown"], "signed again: \(uploads)")
    check(out.failed.isEmpty, "none failed")

    let after = ProfileRefresh.updated(records, plan: plan, result: out)
    check(!after.contains { $0.bundleID == "com.deleted" }, "the deleted app is forgotten")
    check(after.first { $0.bundleID == "com.a" }?.expires == fresh.expires, "com.a lasts as long as the new profile")
    check(after.first { $0.bundleID == "com.b" }?.expires == records[1].expires, "com.b: its own signing sets it")
    check(SignedRecords.decode(try SignedRecords.encode(after)).first?.certSerial == current, "the serial is stored")
    check(rec("com.a", current).json["appId"] as? String == "\(team).com.x", "signing.installed names the App ID")

    let refusing = StubMisagent()
    refusing.refuses = true
    var again: [String] = []
    let bad = ProfileRefresh.run(plan, misagent: refusing) { again += $0.map(\.bundleID) }
    check(bad.renewed.isEmpty && bad.failed.map(\.record.bundleID) == ["com.a", "com.shared"], "iOS refused the profile")
    check(again == uploads, "a refused one isn't signed again")
    check(ProfileRefresh.plan(records, certificate: cert, profiles: [fresh], installed: [], now: now).gone.isEmpty, "an empty app list forgets nothing")
    // F459: while a task runs, an app iOS doesn't list yet may still be installing
    let running = ProfileRefresh.plan(records, certificate: cert, profiles: [fresh], installed: ["com.a"], busy: true, now: now)
    check(running.gone.isEmpty, "a running task forgets nothing: \(running.gone.map(\.bundleID))")
    check(running.renew.map(\.record.bundleID) == ["com.a"] && running.resign.isEmpty, "and installs nothing iOS doesn't list")
}

// F462: the running app with no record (a Computer Install) gets its own profile from the refresh.
test("free refresh: the app renews its own profile when it has no record (F462)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456", me = "com.you.box.TEAM123456"
    func profile(_ app: String, uuid: String, certs: [Data] = [cert], made: TimeInterval = 0, days: TimeInterval = 7) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "UUID": uuid, "TeamIdentifier": [team],
                                "CreationDate": now.addingTimeInterval(made * day), "ExpirationDate": now.addingTimeInterval((made + days) * day),
                                "Entitlements": ["application-identifier": "\(team).\(app)"], "DeveloperCertificates": certs,
                                "ProvisionedDevices": ["00008110-000000000000000A"]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    func rec(_ bid: String, app: String) -> SignedRecord {
        SignedRecord(bundleID: bid, originalBundleID: bid, name: bid, version: "1", url: "https://x.example/a.ipa", signed: now,
                     expires: now.addingTimeInterval(day), options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false),
                     appID: "\(team).\(app)", certSerial: ProfileRefresh.serial(cert))
    }
    // the embedded profile may have run out; the fresh one is for the same App ID
    let embedded = try profile(me, uuid: "OLD", made: -8), fresh = try profile(me, uuid: "NEW")
    func plan(_ records: [SignedRecord], _ embedded: Profile?, profiles: [Profile]? = nil, installed: Set<String>? = nil, busy: Bool = false) -> ProfileRefresh.Plan {
        ProfileRefresh.plan(records, certificate: cert, profiles: profiles ?? [fresh], installed: installed, busy: busy,
                            ownID: me, embedded: embedded, now: now)
    }
    let other = rec("com.other", app: "com.other")
    let both = try profile("com.other", uuid: "OTHER-APP")
    let misagent = StubMisagent()
    var uploads: [String] = []
    let out = ProfileRefresh.run(plan([other], embedded, profiles: [fresh, both]), misagent: misagent) { uploads += $0.map(\.bundleID) }
    check(misagent.installed == [both.data, fresh.data], "the other app's, then its own: \(misagent.installed.count)")
    check(out.ownRenewed == me && out.ownError == nil && uploads.isEmpty, "renewed, nothing signed: \(uploads)")
    check(ProfileRefresh.ownAppID([], bundleID: me, embedded: embedded, certificate: cert) == "\(team).\(me)", "no record at all")

    check(plan([rec(me, app: me)], embedded).own == nil, "it has a record")
    check(plan([rec("com.shares", app: me)], embedded).own == nil, "another recorded app has the App ID")
    check(plan([rec("com.shares", app: me)], embedded, installed: ["com.else"]).own != nil, "a deleted one doesn't")
    check(plan([rec("com.shares", app: me)], embedded, installed: ["com.else"], busy: true).own == nil, "it may still be installing")
    check(plan([], try profile(me, uuid: "C", certs: [try fixture("ca.der")])).own == nil, "signed with another certificate")
    check(plan([], try profile(me, uuid: "P", days: 365)).own == nil, "a paid team's is left alone")
    check(plan([], nil).own == nil, "no embedded profile")

    let none = StubMisagent()
    var said: [String] = []
    let lapsed = ProfileRefresh.run(plan([], embedded, profiles: [both]), misagent: none, log: { said.append($0) }) { _ in }
    check(none.installed.isEmpty && lapsed.ownRenewed == nil && said.contains { $0.hasPrefix("No new profile") }, "no fresh one: \(said)")
    let refusing = StubMisagent()
    refusing.refuses = true
    let bad = ProfileRefresh.run(plan([], embedded), misagent: refusing) { _ in }
    check(bad.ownRenewed == nil && bad.ownError != nil, "iOS refused it")
}

// B502: a free Apple ID's explicit profile: iOS installs an app only as the profile's App ID.
test("free Apple ID: signed as the App ID, replacing no other app (B502)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456", appID = "com.you.box.TEAM123456"
    func profile(_ app: String, days: TimeInterval = 7) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "TeamIdentifier": [team],
                                "CreationDate": now, "ExpirationDate": now.addingTimeInterval(days * day),
                                "Entitlements": ["application-identifier": "\(team).\(app)", "get-task-allow": true,
                                                 "keychain-access-groups": ["\(team).*"]]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    let free = try profile(appID)
    check(free.pinsBundleID, "free and explicit")
    check(try !profile("*").pinsBundleID && !profile(appID, days: 365).pinsBundleID, "a wildcard, or a paid team's: not pinned")
    check(try free.signingIDs(for: "com.other.app", keep: true).bundleID == appID, "keep is off")
    for (n, json) in [[:], ["bundleId": "com.me.asked"]].enumerated() as EnumeratedSequence<[[String: Any]]> {
        let s = IPASigner(profile: free, identity: identity)
        s.options = try SignOptions(json: json)
        let out = work.appendingPathComponent("free\(n).ipa")
        let app = try s.sign(fixtures.appendingPathComponent("edit.ipa"), to: out)
        let d = try Inspect.ipa(out)
        check(app.bundleID == appID && d.bundleID == appID, "default settings: \(app.bundleID) \(d.bundleID)")
        check(d.entitlements["application-identifier"] as? String == "\(team).\(appID)", "entitlements \(d.entitlements)")
        check(d.entitlements["keychain-access-groups"] as? [String] == ["\(team).\(appID)"], "groups \(d.entitlements)")
        check(d.extensions.isEmpty, "extensions left out: \(d.extensions.map(\.bundleID))")
    }

    IPASigner.idHolder = { bid, original in bid == appID && original != appID ? "Other App" : nil }
    defer { IPASigner.idHolder = nil }
    check(throwsCode("app_id_taken") {
        _ = try IPASigner(profile: free, identity: identity).sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("taken.ipa"))
    }, "another app has the ID")

    func rec(_ original: String) -> SignedRecord {
        SignedRecord(bundleID: appID, originalBundleID: original, name: "Other App", version: "1", url: "https://x.example/a.ipa", signed: now,
                     expires: now.addingTimeInterval(day), options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false))
    }
    func holder(_ original: String, own: String? = "com.you.else", _ records: [SignedRecord], installed: Bool?) -> String? {
        FreeAppID.holder(of: appID, for: original, own: own, records: records) { _ in installed }
    }
    check(holder("com.b", [], installed: nil) == nil, "nothing has it")
    check(holder("com.b", [rec("com.a")], installed: true) == "Other App", "an installed app")
    check(holder("com.b", [rec("com.a")], installed: nil) == "Other App", "iOS can't be asked: counted as installed")
    check(holder("com.b", [rec("com.a")], installed: false) == nil, "deleted")
    check(holder("com.a", [rec("com.a")], installed: true) == nil, "its own update")
    check(holder("com.b", own: appID, [], installed: nil) == Brand.name, "the running app has it")
    // B606: a guest inside another app (LiveContainer) isn't `own`, but the held profile is still iFizBox's App ID
    check(FreeAppID.holder(of: "\(SignOptions.selfBundleID).TEAM123456", for: "com.a", own: "com.host.app", records: [], installed: { _ in nil }) == Brand.name,
          "B606: iFizBox's App ID under a free team, asked by another app")
    check(FreeAppID.holder(of: "\(SignOptions.selfBundleID).TEAM123456", for: SignOptions.selfBundleID, own: "com.host.app", records: [], installed: { _ in nil }) == nil,
          "B606: iFizBox itself may have it")
    check(holder(SignOptions.selfBundleID, own: appID, [], installed: nil) == nil, "\(Brand.name) updating itself")
    check(holder(appID, own: appID, [], installed: nil) == nil, "an IPA with that ID already")
    check(FreeAppID.taken(by: Brand.name).code == "app_id_taken", "the running app: no delete advice")
    // B512: a signed copy iOS doesn't have yet (no record) has its App ID too, until it is installed or dropped
    let claims = FreeAppID.Claims()
    func claimed(_ original: String) -> String? {
        FreeAppID.holder(of: appID, for: original, own: "com.you.else", records: [], claimed: claims.all) { _ in false }
    }
    let claim = try claims.add(rec("com.a"))
    check(claimed("com.b") == "Other App", "signed, not installed yet")
    check(claimed("com.a") == nil, "the same app signed again")
    check(throwsCode("app_id_taken") { _ = try claims.add(rec("com.b")) }, "two signings at once: the second claim is refused")
    let again = try claims.add(rec("com.a"))
    claims.release(claim)
    check(claimed("com.b") == "Other App", "its other copy still has it")
    claims.release(again)
    claims.release(nil)
    check(claimed("com.b") == nil, "released")
    // two new apps one after the other, as the app queue signs them: the second is refused
    IPASigner.idHolder = { bid, original in
        FreeAppID.holder(of: bid, for: original, own: "com.you.else", records: [], claimed: claims.all) { _ in false }
    }
    let first = try claims.add(rec("com.a"))
    check(throwsCode("app_id_taken") {
        _ = try IPASigner(profile: free, identity: identity).sign(fixtures.appendingPathComponent("edit.ipa"), to: work.appendingPathComponent("second.ipa"))
    }, "a copy not installed yet has the ID")
    claims.release(first)
    var own = rec("com.a")
    check(try FreeAppID.resignRefusal(own, free) == nil && FreeAppID.resignRefusal(own, profile(appID, days: 365)) == nil, "renews")
    own.bundleID = "com.a"
    check(try FreeAppID.resignRefusal(own, free)?.code == "app_id_mismatch" && FreeAppID.resignRefusal(own, profile("*")) == nil,
          "installed under its own ID: not re-signed as a second copy")
}

// B502a: each app has an App ID of its own, and the signer picks that app's profile.
test("free Apple ID: each app signs with its own App ID's profile (B502a)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456", setup = "com.you.box.TEAM123456"
    func profile(_ app: String, days: TimeInterval = 7, made: TimeInterval = 0, team t: String = "TEAM123456",
                 certs: [Data]? = nil) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "TeamIdentifier": [t],
                                "CreationDate": now.addingTimeInterval(made * day), "ExpirationDate": now.addingTimeInterval((made + days) * day),
                                "DeveloperCertificates": certs ?? [identity.certificate],
                                "Entitlements": ["application-identifier": "\(t).\(app)", "get-task-allow": true,
                                                 "keychain-access-groups": ["\(t).*"]]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    check(FreeAppID.appID(for: "com.a", team: team) == "com.a.\(team)", "suffixed")
    check(FreeAppID.appID(for: "com.a.team123456", team: team) == "com.a.team123456", "not twice")

    let held = try profile(setup)
    let dir = work.appendingPathComponent("AppProfiles")
    func keep(_ p: Profile, held h: Profile? = nil) throws { try FreeAppID.keep(p.data, held: h ?? held, certificate: identity.certificate, in: dir) }
    let a = try profile("com.a.\(team)"), b = try profile("com.b.\(team)")
    check(FreeAppID.kept(in: dir).isEmpty, "none yet")
    try keep(profile("com.a.\(team)", made: -1))
    try keep(a)
    try keep(b)
    check(FreeAppID.kept(in: dir).map(\.appID).sorted() == ["com.a.\(team)", "com.b.\(team)"], "one per App ID")
    check(FreeAppID.kept(in: dir).first { $0.appID == a.appID }?.data == a.data, "the newer in place of the older")
    check(throwsCode("bad_profile") { try keep(profile("*")) }, "a wildcard")
    check(throwsCode("bad_profile") { try keep(profile("com.c", days: 365)) }, "a paid team's")
    check(throwsCode("bad_profile") { try keep(profile("com.c", team: "OTHER12345")) }, "another team's")
    check(throwsCode("bad_profile") { try keep(a, held: profile("*")) }, "the held one pins nothing")
    check(throwsCode("cert_not_in_profile") { try keep(profile("com.c", certs: [try fixture("ca.der")])) }, "another certificate's")
    check(throwsCode("profile_expired") { try keep(profile("com.c", made: -8)) }, "lapsed")

    func rec(_ bundle: String, _ original: String) -> SignedRecord {
        SignedRecord(bundleID: bundle, originalBundleID: original, name: "A", version: "1", url: "https://x.example/a.ipa", signed: now,
                     expires: now.addingTimeInterval(day), options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false))
    }
    func pick(_ original: String, asked: String? = nil, held h: Profile? = nil, _ records: [SignedRecord] = [], installed: Bool? = nil) -> String {
        FreeAppID.profile(for: asked ?? original, original: original, held: h ?? held, kept: FreeAppID.kept(in: dir),
                          certificate: identity.certificate, records: records) { _ in installed }.appID
    }
    check(pick("com.a") == a.appID && pick("com.b") == b.appID, "each its own: \(pick("com.a")) \(pick("com.b"))")
    check(pick("com.c") == setup, "none for it: the setup's")
    check(pick("com.c", asked: "com.b") == b.appID, "a typed bundle ID's")
    check(pick("com.you.box") == setup, "the setup's own app")
    check(pick("com.a", [rec(setup, "com.a")], installed: nil) == setup, "installed under the setup's App ID: stays there")
    check(pick("com.a", [rec(setup, "com.a")], installed: false) == a.appID, "deleted: its own")
    check(pick("com.a", held: try profile("*")) == "*", "a wildcard is used as it is")

    // two apps side by side: two bundle IDs, each under its own App ID
    let original = try Inspect.ipa(fixtures.appendingPathComponent("edit.ipa")).bundleID
    IPASigner.appProfile = { asked, original, held, certificate in
        FreeAppID.profile(for: asked, original: original, held: held, kept: FreeAppID.kept(in: dir), certificate: certificate, records: []) { _ in nil }
    }
    IPASigner.idHolder = { bid, _ in bid == setup ? "Other App" : nil }
    defer { IPASigner.appProfile = nil; IPASigner.idHolder = nil }
    var ids: [String] = []
    for (n, asked) in [nil, "com.second"].enumerated() as EnumeratedSequence<[String?]> {
        let want = "\(asked ?? original).\(team)"
        try keep(profile(want))
        let s = IPASigner(profile: held, identity: identity)
        s.options = try SignOptions(json: asked.map { ["bundleId": $0] } ?? [:])
        let out = work.appendingPathComponent("own\(n).ipa")
        let app = try s.sign(fixtures.appendingPathComponent("edit.ipa"), to: out)
        let d = try Inspect.ipa(out)
        check(app.bundleID == want && d.bundleID == want && s.profile.appID == want, "\(app.bundleID) \(d.bundleID) \(s.profile.appID)")
        check(d.entitlements["application-identifier"] as? String == "\(team).\(want)", "entitlements \(d.entitlements)")
        ids.append(app.bundleID)
    }
    check(Set(ids).count == 2, "side by side: \(ids)")
}

// F463: each extension has an App ID and profile of its own.
test("free Apple ID: an extension signs under its own App ID with its own profile (F463)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456"
    func profile(_ app: String, made: TimeInterval = 0) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "TeamIdentifier": [team],
                                "CreationDate": now.addingTimeInterval(made * day), "ExpirationDate": now.addingTimeInterval((made + 7) * day),
                                "DeveloperCertificates": [identity.certificate],
                                "Entitlements": ["application-identifier": "\(team).\(app)", "get-task-allow": true,
                                                 "keychain-access-groups": ["\(team).*"]]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    check(FreeAppID.extensionIDs(app: "com.x.T", original: "com.x", ["com.x.share", "com.x.a.b", "COM.X.Up", "other.kit"])
          == ["com.x.T.share", "com.x.T.a.b", "com.x.T.Up", "com.x.T.kit"], "what each adds to the app's ID")
    check(FreeAppID.extensionIDs(app: "com.x.T", original: "com.x", ["a.share", "b.share"]) == ["com.x.T.share", "com.x.T.share2"],
          "one each")

    let ipa = fixtures.appendingPathComponent("edit.ipa")
    let app = "\(try Inspect.ipa(ipa).bundleID).\(team)", share = "\(app).share"
    let dir = work.appendingPathComponent("extension-profiles")
    let appProfile = try profile(app), shareProfile = try profile(share)
    try FreeAppID.keep(shareProfile.data, held: appProfile, certificate: identity.certificate, in: dir)
    // lapsed since it was kept (written as `keep` names it: the test certificate is too new to keep it back then)
    try profile("\(app).widget", made: -8).data.write(to: dir.appendingPathComponent("\(app).widget.mobileprovision"))
    var asked: [String] = []
    IPASigner.extensionProfile = { id, held, certificate in
        asked.append(id)
        return FreeAppID.usable(id, among: FreeAppID.kept(in: dir), held: held, certificate: certificate)
    }
    defer { IPASigner.extensionProfile = nil }
    let out = work.appendingPathComponent("extensions.ipa")
    let signed = try IPASigner(profile: appProfile, identity: identity).sign(ipa, to: out)
    check(asked == [share, "\(app).widget"], "asked \(asked)")
    let d = try Inspect.ipa(out)
    check(d.extensions.map(\.bundleID) == [share], "only the one with a usable profile: \(d.extensions.map(\.bundleID))")
    check(signed.removed.contains("PlugIns/Widget.appex"), "the other left out: \(signed.removed)")
    let zip = try ZipReader(url: out)
    func file(_ path: String) throws -> Data {
        guard let e = zip.entries.first(where: { $0.name.hasSuffix(".app/" + path) }) else { throw SignError("missing", path) }
        return try zip.data(e)
    }
    check(try file("PlugIns/Share.appex/embedded.mobileprovision") == shareProfile.data, "its own profile")
    check(try file("embedded.mobileprovision") == appProfile.data, "the app keeps its own")
    let ents = Inspect.entitlements(try file("PlugIns/Share.appex/Share")) ?? [:]
    check(ents["application-identifier"] as? String == "\(team).\(share)", "its App ID: \(ents)")
    // F463c: the app's keychain group first, so what either one keeps the other reads
    check(ents["keychain-access-groups"] as? [String] == ["\(team).\(app)", "\(team).\(share)"], "its groups: \(ents)")
    check(d.entitlements["application-identifier"] as? String == "\(team).\(app)", "the app's: \(d.entitlements)")
    check(d.entitlements["keychain-access-groups"] as? [String] == ["\(team).\(app)"], "the app's group: \(d.entitlements)")
    check(signed.extensionAppIDs == ["\(team).\(share)"], "recorded: \(signed.extensionAppIDs)")
    check(signed.missingExtensionAppIDs == ["\(app).widget"], "asked of the page: \(signed.missingExtensionAppIDs)")
    check(FreeAppID.sharingKeychain(["keychain-access-groups": ["T.x"]], appGroup: "T.app", allowed: ["T.x"])["keychain-access-groups"]
          as? [String] == ["T.x"], "a group the profile doesn't allow isn't added")

    // F463c: signing.inspect asks the same function: what the page is told is what the signer looks for
    let looked = FreeAppID.extensionsToSign(app: app, original: try Inspect.ipa(ipa).bundleID,
                                            try Inspect.ipa(ipa).extensions.map { (path: $0.path, bundleID: $0.bundleID) })
    check(looked.map(\.appID) == asked.prefix(2).map { $0 }, "the same IDs: \(looked.map(\.appID))")
    let more = FreeAppID.extensionsToSign(app: "com.x.T", original: "com.x", [("Watch/W.app", "com.x.watch"),
        ("PlugIns/B.appex", "b.share"), ("Extensions/A.appex", "a.share"), ("PlugIns/None.appex", "")])
    check(more.map(\.path) == ["Extensions/A.appex", "PlugIns/B.appex"] && more.map(\.appID) == ["com.x.T.share", "com.x.T.share2"],
          "no Watch app, numbered in path order: \(more)")
    check(FreeAppID.signsAs(for: "com.b", original: "com.x", held: appProfile, records: []) { _ in nil } == "com.b.\(team)", "a typed ID's")

    let left = IPASigner(profile: appProfile, identity: identity)
    left.options = try SignOptions(json: ["removeExtensions": ["PlugIns/Share.appex"]])
    let without = work.appendingPathComponent("extensions-removed.ipa")
    _ = try left.sign(ipa, to: without)
    check(try Inspect.ipa(without).extensions.isEmpty, "one the user left out stays out")
}

// F463c: App Refresh renews the extensions' profiles along with the app's.
test("free refresh: an app's extensions get their new profiles too (F463c)") {
    let now = Date(), day: TimeInterval = 86400, team = "TEAM123456"
    func profile(_ app: String, made: TimeInterval = 0) throws -> Profile {
        let d: [String: Any] = ["Name": "iOS Team Provisioning Profile: \(app)", "UUID": "\(app) \(made)", "TeamIdentifier": [team],
                                "CreationDate": now.addingTimeInterval(made * day), "ExpirationDate": now.addingTimeInterval((made + 7) * day),
                                "Entitlements": ["application-identifier": "\(team).\(app)"], "DeveloperCertificates": [cert],
                                "ProvisionedDevices": ["00008110-000000000000000A"]]
        return try Profile(PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0))
    }
    var r = SignedRecord(bundleID: "com.a", originalBundleID: "com.a", name: "A", version: "1", url: "https://x.example/a.ipa", signed: now,
                         expires: now.addingTimeInterval(day), options: .init(name: nil, bundleID: nil, icon: nil, removeExtensions: [], fixArm64e: false),
                         appID: "\(team).com.a", certSerial: ProfileRefresh.serial(cert))
    r.extensionAppIDs = ["\(team).com.a.share", "\(team).com.a.widget"]
    check(r.json["extensionAppIds"] as? [String] == r.extensionAppIDs, "signing.installed names them")
    check(SignedRecords.decode(try SignedRecords.encode([r])).first?.extensionAppIDs == r.extensionAppIDs, "stored")

    // the widget's is a day older: the record lasts as long as the first to run out
    let app = try profile("com.a"), share = try profile("com.a.share"), widget = try profile("com.a.widget", made: -1)
    let plan = ProfileRefresh.plan([r], certificate: cert, profiles: [app, share, widget], installed: ["com.a"], now: now)
    let misagent = StubMisagent()
    var uploads: [String] = []
    let out = ProfileRefresh.run(plan, misagent: misagent) { uploads += $0.map(\.bundleID) }
    check(misagent.installed == [app.data, share.data, widget.data], "all three: \(misagent.installed.count)")
    check(out.renewed.map(\.record.bundleID) == ["com.a"] && out.failed.isEmpty && uploads.isEmpty, "renewed, nothing signed")
    check(ProfileRefresh.updated([r], plan: plan, result: out).first?.expires == widget.expires, "the widget's expiry")

    let short = ProfileRefresh.plan([r], certificate: cert, profiles: [app, share], installed: ["com.a"], now: now)
    let some = StubMisagent()
    var said: [String] = []
    let bad = ProfileRefresh.run(short, misagent: some, log: { said.append($0) }) { uploads += $0.map(\.bundleID) }
    check(some.installed == [app.data, share.data], "the ones there are")
    check(bad.renewed.isEmpty && bad.failed.map(\.record.bundleID) == ["com.a"] && uploads.isEmpty, "named as failed, not signed again")
    check(said.contains { $0.hasPrefix("No new profile for \(team).com.a.widget") }, "said: \(said)")
    check(ProfileRefresh.updated([r], plan: short, result: bad).first?.expires == r.expires, "its expiry stays")
}

if failures == 0 { print("all passed") } else { print("\(failures) failed"); exit(1) }
