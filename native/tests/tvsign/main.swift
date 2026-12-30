// F612a: TVSign on Linux (test_tvsign.py): the tvOS requests, the profile choice and a signed tvOS IPA.
//   tvsign <fixtures> <work>
import Foundation

var failed = 0
func check(_ ok: Bool, _ what: String) {
    if !ok { print("FAIL \(what)"); failed += 1 }
}

let fixtures = URL(fileURLWithPath: CommandLine.arguments[1]), work = URL(fileURLWithPath: CommandLine.arguments[2])
func fixture(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }
func profile(_ name: String) throws -> Profile { try Profile(try fixture(name + ".mobileprovision")) }

struct OpenSSLIdentity: SigningIdentity {
    let keyPath: String
    let certificate: Data
    let chain: [Data]
    var signatureAlgorithm: String { "1.2.840.113549.1.1.1" }
    func sign(_ message: Data) throws -> Data {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        p.arguments = ["openssl", "dgst", "-sha256", "-sign", keyPath]
        let i = Pipe(), o = Pipe()
        p.standardInput = i; p.standardOutput = o
        try p.run()
        i.fileHandleForWriting.write(message); i.fileHandleForWriting.closeFile()
        let out = o.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        guard p.terminationStatus == 0 else { throw SignError("openssl", "openssl dgst failed") }
        return out
    }
}

// ---- requests

func json(_ o: Any?) -> String {
    o.flatMap { try? JSONSerialization.data(withJSONObject: $0, options: [.sortedKeys]) }.map { String(decoding: $0, as: UTF8.self) } ?? "nil"
}
let find = TVSign.findDevice(udid: "U1")
check(find.method == "GET" && find.path == "/v1/devices" && find.query == ["filter[udid]": "U1", "limit": "200"] && find.body == nil, "find device")
let reg = TVSign.registerDevice(udid: "U1", name: String(repeating: "x", count: 80))
check(reg.method == "POST" && reg.path == "/v1/devices", "register: POST /v1/devices")
check(json(reg.body) == "{\"data\":{\"attributes\":{\"name\":\"\(String(repeating: "x", count: 50))\",\"platform\":\"IOS\",\"udid\":\"U1\"},\"type\":\"devices\"}}",
      "register: as IOS, the name cut at 50: \(json(reg.body))")
check(TVSign.enabledDevices().query["filter[status]"] == "ENABLED", "enabled devices")
let made = TVSign.createProfile(name: "N", bundleIdId: "B", certId: "C", deviceIds: ["D1", "D2"])
check(made.path == "/v1/profiles" && json(made.body) == "{\"data\":{\"attributes\":{\"name\":\"N\",\"profileType\":\"TVOS_APP_ADHOC\"},"
    + "\"relationships\":{\"bundleId\":{\"data\":{\"id\":\"B\",\"type\":\"bundleIds\"}},\"certificates\":{\"data\":[{\"id\":\"C\",\"type\":\"certificates\"}]},"
    + "\"devices\":{\"data\":[{\"id\":\"D1\",\"type\":\"devices\"},{\"id\":\"D2\",\"type\":\"devices\"}]}},\"type\":\"profiles\"}}",
      "tvOS Ad Hoc profile: \(json(made.body))")
check(!TVSign.profileName(brand: "iFizBox", identifier: "p.app").hasPrefix("iFizBox p.app"), "its own name")

func device(_ id: String, _ udid: String, _ cls: String) -> [String: Any] { ["id": id, "attributes": ["udid": udid, "deviceClass": cls]] }
let devices = [device("1", "PHONE", "IPHONE"), device("2", "tv-a", "APPLE_TV"), device("3", "TV-B", "APPLE_TV")]
check((try? TVSign.tvDeviceIDs(devices, udid: "TV-A")) == ["2", "3"], "the Apple TVs only")
check((try? TVSign.tvDeviceIDs(devices, udid: "TV-C")) == nil, "a TV Apple doesn't list stops it")
check(devices.filter { !TVSign.isAppleTV($0) }.count == 1, "the iPhone's profile leaves the TVs out")

// ---- the choice

let identity = OpenSSLIdentity(keyPath: fixtures.appendingPathComponent("key.pem").path, certificate: try fixture("cert.der"), chain: [try fixture("ca.der")])
let cert = identity.certificate, udid = "TVUDID"
let tv = try profile("tv"), wild = try profile("tv-wild"), free = try profile("tv-free")
let phone = try profile("phone")
check(TVSign.isTV(tv) && !TVSign.isTV(phone), "a tvOS profile by its Platform")
check(TVSign.lists(tv, udid: "tvudid") && !TVSign.lists(tv, udid: "OTHER"), "the TV in ProvisionedDevices")
check(TVSign.problem(tv, udid: udid, certificate: cert) == nil, "a good one")
check(TVSign.problem(try profile("phone"), udid: udid, certificate: cert)?.code == "not_tv_profile", "an iOS profile")
check(TVSign.problem(tv, udid: "OTHER", certificate: cert)?.code == "tv_not_in_profile", "another TV")
check(TVSign.problem(tv, udid: udid, certificate: try fixture("other.der"))?.code == "cert_not_in_profile", "another certificate")
check(TVSign.problem(try profile("tv-expired"), udid: udid, certificate: cert)?.code == "profile_expired", "expired")
check(TVSign.covers(tv, bundleID: "com.me.fixture") && !TVSign.covers(tv, bundleID: "com.me.other"), "an explicit App ID")
check(TVSign.covers(free, bundleID: "com.me.fixture"), "the free Apple ID's <bundle ID>.<team>")
check(TVSign.covers(wild, bundleID: "any.app"), "a wildcard")
check(TVSign.pick([wild, tv], udid: udid, certificate: cert, bundleID: "com.me.fixture")?.appID == "com.me.fixture", "its own App ID before a wildcard")
check(TVSign.pick([try profile("tv-long"), tv], udid: udid, certificate: cert, bundleID: "com.me.fixture")?.data == (try fixture("tv-long.mobileprovision")), "the one good longest")
check(TVSign.pick([try profile("phone"), try profile("tv-expired")], udid: udid, certificate: cert, bundleID: "com.me.fixture") == nil, "none usable")

let other = try profile("tv-other")
check(TVSign.held(kept: [other], imported: nil, udid: udid, certificate: cert, bundleID: "com.me.fixture") == nil, "another app's kept profile isn't taken")
check(TVSign.held(kept: [], imported: other, udid: udid, certificate: cert, bundleID: "com.me.fixture")?.data == other.data, "the imported one is, as on the iPhone")
check(TVSign.held(kept: [tv], imported: other, udid: udid, certificate: cert, bundleID: "com.me.fixture")?.data == tv.data, "the app's own before it")
check(TVSign.held(kept: [], imported: phone, udid: udid, certificate: cert, bundleID: "com.me.fixture") == nil, "the iPhone's profile isn't")

// B829a: an imported certificate whose profile has another app's explicit App ID (SideDrop's) is the last choice
let otherLong = try profile("tv-other-long")
func certificates(_ profiles: [Profile]) -> Int? {
    TVSign.pickCertificate(profiles.map { (cert, $0) }, udid: udid, bundleID: "com.me.fixture")
}
check(certificates([other]) == 0, "another app's explicit App ID, when nothing better is held")
check(certificates([tv, otherLong]) == 0 && certificates([otherLong, tv]) == 1, "never before an exact App ID")
check(certificates([wild, otherLong]) == 0 && certificates([otherLong, wild]) == 1, "never before a wildcard")
check(certificates([otherLong, free]) == 1, "never before the free Apple ID's <bundle ID>.<team>")
check(certificates([other, otherLong]) == 1, "of two other apps', the one good longest")
check(certificates([try profile("tv-wild-other")]) == nil, "a wildcard over other apps only isn't taken")
check(certificates([try profile("tv-free-shelf")]) == nil, "nor a free Apple ID's for another App ID: the app would take that ID")
check(TVSign.pickCertificate([(cert, other)], udid: "OTHER", bundleID: "com.me.fixture") == nil, "nor one without this TV")

// B829b: a tvOS profile alone (no .p12) goes with the certificate already on the iPhone
check(TVSign.aloneProblem(tv, certificate: cert) == nil, "a profile alone with the iPhone's certificate")
check(TVSign.aloneProblem(other, certificate: cert) == nil, "another app's explicit App ID too")
let mismatch = TVSign.aloneProblem(tv, certificate: try fixture("other.der"))
check(mismatch?.code == "cert_not_in_profile" && mismatch?.message.contains("iPhone's certificate") == true,
      "a profile alone without the iPhone's certificate")
check(TVSign.aloneProblem(tv, certificate: nil)?.code == "no_identity", "a profile alone, no certificate on the iPhone")
check(TVSign.aloneProblem(phone, certificate: cert)?.code == "not_tv_profile", "an iOS profile alone")
check(TVSign.aloneProblem(try profile("tv-expired"), certificate: cert)?.code == "profile_expired", "an expired profile alone")
check(TVSign.canSign(hasKey: false, certificate: cert, iPhone: cert), "kept alone: signs with the iPhone's certificate")
check(!TVSign.canSign(hasKey: false, certificate: cert, iPhone: try fixture("other.der")), "kept alone: not once another one is there")
check(!TVSign.canSign(hasKey: false, certificate: cert, iPhone: nil), "kept alone: not once it is removed")
check(TVSign.canSign(hasKey: true, certificate: cert, iPhone: nil), "with its own .p12: always")

// B775: asked before the download
var asked = 0
let wrong = { () throws -> Void in asked += 1; throw SignError("cert_not_in_account", "another team's key") }
check(TVSign.readiness(held: true, hasKey: true, checkKey: wrong) == "ok" && asked == 0, "a held profile: Apple isn't asked")
check(TVSign.readiness(held: false, hasKey: false, checkKey: wrong) == "no_key" && asked == 0, "no profile, no key")
check(TVSign.readiness(held: false, hasKey: true, checkKey: wrong) == "wrong_team", "the key's account lacks the certificate")
check(TVSign.readiness(held: false, hasKey: true, checkKey: {}) == "ok", "the key's account has it")
check(TVSign.readiness(held: false, hasKey: true, checkKey: { throw SignError("asc", "offline") }) == "ok", "left for signing to say")
// B783: a revoked or mistyped key: App Store Connect answers 401
let refused = { () throws -> Void in throw SignError("key_refused", "Apple didn't accept this key.") }
check(TVSign.readiness(held: false, hasKey: true, checkKey: refused) == "bad_key", "Apple refuses the key")
check(TVSign.readiness(held: true, hasKey: true, checkKey: refused) == "ok", "a held profile needs no key")

let dir = work.appendingPathComponent("kept")
check(TVSign.kept(in: dir).isEmpty, "none kept")
try TVSign.keep(tv, in: dir)
try TVSign.keep(wild, in: dir)
try TVSign.keep(try profile("tv-long"), in: dir)
check(TVSign.kept(in: dir).count == 2, "one kept per App ID")
check(TVSign.kept(in: dir).contains { $0.data == (try! fixture("tv-long.mobileprovision")) }, "the newer in place of the older")

// ---- signing

check(TVSign.isTVApp(["CFBundleSupportedPlatforms": ["AppleTVOS"]]), "a tvOS app")
check(TVSign.isTVApp(["UIDeviceFamily": [3]]), "a tvOS app by its device family")
check(!TVSign.isTVApp(["CFBundleSupportedPlatforms": ["iPhoneOS"], "UIDeviceFamily": [3]]) && !TVSign.isTVApp(["UIDeviceFamily": [1, 2]]), "an iPhone app")

// The iPhone's own steps stay out of a TV's signing
IPASigner.autoProfile = { _, _, _, _ in check(false, "the iPhone's per-app profile was asked for"); return nil }
IPASigner.appProfile = { _, _, p, _ in check(false, "a free Apple ID's iPhone profile was asked for"); return p }
IPASigner.idHolder = { _, _ in "Another App" }
IPASigner.signedLinks = { _, _ in check(false, "the TV app's links were kept on the iPhone") }

GroupFix.dylib = { check(false, "the iOS group fix was put in a TV app"); return nil }
TweakCheck.dylib = { check(false, "the iOS tweak check was put in a TV app"); return nil }

func entry(_ ipa: URL, _ name: String) throws -> Data? {
    let zip = try ZipReader(url: ipa)
    return try zip.entries.first { $0.name == name }.map { try zip.data($0, limit: 16 << 20) }
}
// ("other": another App ID over a kept bundle ID, two keychain groups, which on the iPhone brings the group fix)
for (name, p, expected) in [("tv", tv, "com.me.fixture"), ("other", other, "com.me.fixture"),("free", free, "com.me.fixture.\(free.team)")] {
    let out = work.appendingPathComponent("\(name).ipa")
    do {
        let app = try TVSign.sign(fixtures.appendingPathComponent("tvos.ipa"), to: out, profile: p, identity: identity, options: SignOptions())
        check(app.bundleID == expected, "\(name): signed as \(app.bundleID)")
        check(try entry(out, "Payload/Fixture.app/embedded.mobileprovision") == p.data, "\(name): the tvOS profile is embedded")
        check(try entry(out, "Payload/Fixture.app/_CodeSignature/CodeResources") != nil, "\(name): sealed")
    } catch { check(false, "\(name): signing threw \(error)") }
}

// F621: a free Apple ID's extensions, each with the profile of its own App ID
let shelf = try profile("tv-free-shelf")
let shelfID = "com.me.fixture.\(free.team).TopShelf"
check(TVSign.usable([shelf, phone, try profile("tv-expired")], udid: udid, certificate: cert).map(\.data) == [shelf.data], "usable for this TV")
check(TVSign.usable([shelf], udid: "OTHER", certificate: cert).isEmpty, "not for another TV")
IPASigner.extensionProfile = { _, _, _ in check(false, "the iPhone's extension profiles were asked for"); return nil }
do {
    let out = work.appendingPathComponent("shelf.ipa")
    let app = try TVSign.sign(fixtures.appendingPathComponent("shelf.ipa"), to: out, profile: free, extensions: [shelf],
                              identity: identity, options: SignOptions())
    let appex = "Payload/Fixture.app/PlugIns/TopShelf.appex/"
    check(try entry(out, appex + "embedded.mobileprovision") == shelf.data, "Top Shelf: its own profile")
    check(try entry(out, "Payload/Fixture.app/embedded.mobileprovision") == free.data, "Top Shelf: the app's profile")
    check(try entry(out, appex + "_CodeSignature/CodeResources") != nil, "Top Shelf: sealed")
    let info = try entry(out, appex + "Info.plist").flatMap { try PropertyListSerialization.propertyList(from: $0, format: nil) as? [String: Any] }
    check(info?["CFBundleIdentifier"] as? String == shelfID, "Top Shelf: signed as its App ID")
    check(app.extensionAppIDs == ["\(free.team).\(shelfID)"] && app.missingExtensionAppIDs.isEmpty && app.removed.isEmpty,
          "Top Shelf kept: \(app.extensionAppIDs) \(app.missingExtensionAppIDs) \(app.removed)")
    check(TVSign.expiry(app, profile: free, extensions: [shelf], certificate: cert)
          == min(free.signatureExpiry(certificate: cert)!, shelf.signatureExpiry(certificate: cert)!), "the first to run out")

    let without = try TVSign.sign(fixtures.appendingPathComponent("shelf.ipa"), to: out, profile: free, identity: identity, options: SignOptions())
    check(without.missingExtensionAppIDs == [shelfID] && without.removed == ["PlugIns/TopShelf.appex"], "no profile: left out and named")
    check(try entry(out, appex + "Info.plist") == nil, "no profile: not in the IPA")
} catch { check(false, "Top Shelf: signing threw \(error)") }

do {
    _ = try TVSign.sign(fixtures.appendingPathComponent("phone.ipa"), to: work.appendingPathComponent("no.ipa"), profile: tv,
                        identity: identity, options: SignOptions())
    check(false, "an iPhone app was signed for a TV")
} catch let e as SignError { check(e.code == "not_tv_app", "an iPhone app: \(e.code)") }

// B773: My IPAs says which of its IPAs is an Apple TV's, so the page never offers it to the iPhone
do {
    let lib = IPALibrary(root: work.appendingPathComponent("lib773/Documents"), store: work.appendingPathComponent("lib773/Store"))
    for d in [lib.root, lib.store] { try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
    let tvFile = try lib.add(fixtures.appendingPathComponent("tvos.ipa"), name: "tvos.ipa", move: false)
    let phoneFile = try lib.add(fixtures.appendingPathComponent("phone.ipa"), name: "phone.ipa", move: false)
    check(lib.json(tvFile, certificate: nil)["platform"] as? String == "tvos", "My IPAs: a tvOS IPA says so")
    check(lib.json(phoneFile, certificate: nil)["platform"] == nil, "My IPAs: an iPhone IPA says nothing")
    // a description read before the platform was asked for is read again
    let cache = lib.store.appendingPathComponent(tvFile + ".json")
    var old = try JSONSerialization.jsonObject(with: Data(contentsOf: cache)) as! [String: Any]
    old["platform"] = nil
    try JSONSerialization.data(withJSONObject: old).write(to: cache)
    check(lib.json(tvFile, certificate: nil)["platform"] as? String == "tvos", "My IPAs: an IPA kept before says so too")
} catch { check(false, "My IPAs platform threw \(error)") }
if failed > 0 { exit(1) }
print("all passed")
