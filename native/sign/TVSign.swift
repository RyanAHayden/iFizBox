// F612a: what signing for a paired Apple TV needs that the iPhone's signing doesn't: the App Store Connect requests
// for a tvOS Ad Hoc profile (sent by ASC.tvProfile), and the choice of a profile for a tvOS app. Apple's API has no
// tvOS platform: an Apple TV is registered as IOS and told apart by its deviceClass, and only the profile's type says
// tvOS. The free Apple ID's tvOS profile comes from the page (web/app/core/appletv.js tvFreeProfile). No UIKit: tested
// on Linux (tests/tvsign/main.swift).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum TVSign {
    static let platform = "tvOS"               // a profile's Platform
    static let profileType = "TVOS_APP_ADHOC"
    static let deviceClass = "APPLE_TV"

    // ---- App Store Connect requests

    struct Request {
        let method: String, path: String
        var query: [String: String] = [:]
        var body: [String: Any]? = nil
    }

    static func findDevice(udid: String) -> Request {
        Request(method: "GET", path: "/v1/devices", query: ["filter[udid]": udid, "limit": "200"])
    }

    static func registerDevice(udid: String, name: String) -> Request {
        Request(method: "POST", path: "/v1/devices", body: ["data": ["type": "devices",
            "attributes": ["name": String(name.prefix(50)), "udid": udid, "platform": "IOS"]]])
    }

    static func enabledDevices() -> Request {
        Request(method: "GET", path: "/v1/devices", query: ["filter[platform]": "IOS", "filter[status]": "ENABLED", "limit": "200"])
    }

    static func isAppleTV(_ device: [String: Any]) -> Bool {
        (device["attributes"] as? [String: Any])?["deviceClass"] as? String == deviceClass
    }

    /// The Apple TVs among Apple's enabled devices, for a tvOS profile: `udid`, the TV signed for, must be one.
    static func tvDeviceIDs(_ devices: [[String: Any]], udid: String) throws -> [String] {
        func isThis(_ d: [String: Any]) -> Bool {
            ((d["attributes"] as? [String: Any])?["udid"] as? String)?.uppercased() == udid.uppercased()
        }
        guard devices.contains(where: isThis) else {
            throw SignError("tv_not_registered", "Apple doesn't list this Apple TV as an enabled device yet. Try again in a minute.")
        }
        return devices.filter { isAppleTV($0) || isThis($0) }.compactMap { $0["id"] as? String }
    }

    // Not the iPhone profile's name with more after it: ASC.profile deletes the profiles its name filter finds.
    static func profileName(brand: String, identifier: String) -> String { String("\(brand) TV \(identifier)".prefix(120)) }

    static func createProfile(name: String, bundleIdId: String, certId: String, deviceIds: [String]) -> Request {
        func rel(_ type: String, _ ids: [String]) -> [String: Any] { ["data": ids.map { ["type": type, "id": $0] }] }
        return Request(method: "POST", path: "/v1/profiles", body: ["data": ["type": "profiles",
            "attributes": ["name": name, "profileType": profileType],
            "relationships": ["bundleId": ["data": ["type": "bundleIds", "id": bundleIdId]],
                              "certificates": rel("certificates", [certId]), "devices": rel("devices", deviceIds)]]])
    }

    // ---- which profile signs for a TV

    private static func plist(_ data: Data) -> [String: Any] {
        guard let s = data.range(of: Data("<?xml".utf8)), let e = data.range(of: Data("</plist>".utf8), in: s.lowerBound..<data.endIndex),
              let p = try? PropertyListSerialization.propertyList(from: data.subdata(in: s.lowerBound..<e.upperBound), format: nil) as? [String: Any]
        else { return [:] }
        return p
    }

    static func isTV(_ p: Profile) -> Bool { (plist(p.data)["Platform"] as? [String] ?? []).contains(platform) }

    static func lists(_ p: Profile, udid: String) -> Bool {
        p.devices == -1 || (plist(p.data)["ProvisionedDevices"] as? [String] ?? []).contains { $0.uppercased() == udid.uppercased() }
    }

    /// Whether `p` is for this app: its App ID, the free Apple ID's `<bundle ID>.<team>`, or a wildcard over it.
    static func covers(_ p: Profile, bundleID: String) -> Bool {
        if p.appID == "*" { return true }
        if p.appID.hasSuffix(".*") { return bundleID.hasPrefix(String(p.appID.dropLast())) }
        let a = p.appID.lowercased()
        return a == bundleID.lowercased() || a == FreeAppID.appID(for: bundleID, team: p.team).lowercased()
    }

    /// Why `p` can't sign a tvOS app for this TV with this certificate, or nil.
    static func problem(_ p: Profile, udid: String, certificate: Data, now: Date = Date()) -> SignError? {
        if !isTV(p) { return SignError("not_tv_profile", "\"\(p.name)\" isn't a tvOS provisioning profile.") }
        if let e = p.problem(with: certificate, now: now) { return e }
        if !p.certificates.contains(certificate) {
            return SignError("cert_not_in_profile", "The profile \"\(p.name)\" doesn't include this certificate.")
        }
        if !lists(p, udid: udid) { return SignError("tv_not_in_profile", "The profile \"\(p.name)\" doesn't include this Apple TV.") }
        return nil
    }

    /// The profile for this app and TV among those held: its own App ID before a wildcard, then the one good longest.
    static func pick(_ profiles: [Profile], udid: String, certificate: Data, bundleID: String, now: Date = Date()) -> Profile? {
        profiles.filter { covers($0, bundleID: bundleID) && problem($0, udid: udid, certificate: certificate, now: now) == nil }
            .max(by: worse)
    }

    private static func worse(_ a: Profile, _ b: Profile) -> Bool {
        if a.isWildcard != b.isWildcard { return a.isWildcard }
        return (a.expires ?? .distantPast) < (b.expires ?? .distantPast)
    }

    // ---- F625: the imported Apple TV certificates, each with its own tvOS profile

    /// Why this profile and certificate aren't kept as an Apple TV certificate, or nil.
    static func importProblem(_ p: Profile, certificate: Data, now: Date = Date()) -> SignError? {
        if !isTV(p) {
            return SignError("not_tv_profile", "\"\(p.name)\" isn't an Apple TV (tvOS) profile. Ask the seller for the Apple TV one.")
        }
        return p.problem(with: certificate, now: now)
    }

    /// B829b: why this profile, imported without a .p12, can't go with the certificate on the iPhone, or nil.
    static func aloneProblem(_ p: Profile, certificate: Data?, now: Date = Date()) -> SignError? {
        guard isTV(p) else { return importProblem(p, certificate: Data(), now: now) }
        guard let certificate = certificate else {
            return SignError("no_identity", "No certificate is set up on this iPhone, so choose the .p12 with the profile.")
        }
        if !p.certificates.contains(certificate) {
            return SignError("cert_not_in_profile", "\"\(p.name)\" doesn't include this iPhone's certificate, so choose its .p12 too.")
        }
        return p.problem(with: certificate, now: now)
    }

    /// B829b: an entry kept without a key signs only while its certificate is the iPhone's.
    static func canSign(hasKey: Bool, certificate: Data, iPhone: Data?) -> Bool { hasKey || certificate == iPhone }

    /// One kept entry per certificate, App ID and set of Apple TVs: a renewed profile takes the old one's place.
    static func certificateID(_ certificate: Data, profile: Profile) -> String {
        let devices = (plist(profile.data)["ProvisionedDevices"] as? [String] ?? []).map { $0.uppercased() }.sorted()
        let text = ([profile.appID] + devices).joined(separator: "\n")
        return sha256(certificate + Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// The imported certificate for this app and TV (its place in `all`): the profile lists the TV and covers the
    /// app's bundle ID, its own App ID before a wildcard. B829a: else one with another app's explicit App ID
    /// (SideDrop's signs every app under its own bundle ID), unless a free Apple ID's, which would rename the app to
    /// it. Then the one good longest.
    static func pickCertificate(_ all: [(certificate: Data, profile: Profile)], udid: String, bundleID: String, now: Date = Date()) -> Int? {
        let usable = all.indices.filter { problem(all[$0].profile, udid: udid, certificate: all[$0].certificate, now: now) == nil }
        func best(_ indices: [Int]) -> Int? { indices.max { worse(all[$0].profile, all[$1].profile) } }
        return best(usable.filter { covers(all[$0].profile, bundleID: bundleID) })
            ?? best(usable.filter { !all[$0].profile.isWildcard && !all[$0].profile.pinsBundleID })
    }

    /// Without a key: a kept profile for this app, else the imported one, whatever its App ID, as the iPhone's signing
    /// takes it (the app's bundle ID stays under Keep Bundle IDs).
    static func held(kept: [Profile], imported: Profile?, udid: String, certificate: Data, bundleID: String) -> Profile? {
        pick(kept + (imported.map { [$0] } ?? []), udid: udid, certificate: certificate, bundleID: bundleID)
            ?? imported.flatMap { problem($0, udid: udid, certificate: certificate) == nil ? $0 : nil }
    }

    /// B775: whether a certificate can get a tvOS profile: "ok" (one held fits, or the key's account has the
    /// certificate), "no_key", "wrong_team", or "bad_key" (B783: revoked or mistyped). `checkKey` throws
    /// cert_not_in_account for another team's key and key_refused for one Apple doesn't accept; anything else it
    /// throws (Apple unreachable) is left for signing to say.
    static func readiness(held: Bool, hasKey: Bool, checkKey: () throws -> Void) -> String {
        if held { return "ok" }
        if !hasKey { return "no_key" }
        do { try checkKey() } catch let e as SignError {
            if e.code == "cert_not_in_account" { return "wrong_team" }
            if e.code == "key_refused" { return "bad_key" }
        } catch {}
        return "ok"
    }

    // ---- F621: a free Apple ID's extensions, each with the profile of its own App ID (F463)

    /// Those of `profiles` that can sign for this TV with this certificate; the signer takes each extension's by App ID.
    static func usable(_ profiles: [Profile], udid: String, certificate: Data, now: Date = Date()) -> [Profile] {
        profiles.filter { problem($0, udid: udid, certificate: certificate, now: now) == nil }
    }

    /// When the signed app stops opening: the first of its profile and its extensions' to run out (F463c).
    static func expiry(_ signed: SignedApp, profile: Profile, extensions: [Profile], certificate: Data) -> Date? {
        let used = signed.extensionAppIDs.compactMap { id -> Profile? in
            extensions.filter { "\($0.team).\($0.appID)" == id }.max { ($0.expires ?? .distantPast) < ($1.expires ?? .distantPast) }
        }
        return ([profile] + used).compactMap { $0.signatureExpiry(certificate: certificate) }.min()
    }

    // ---- the profiles kept for re-signing (the free Apple ID's last a week; no sign-in is needed to use one again)

    static func keep(_ p: Profile, in dir: URL) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = p.appID.map { $0.isLetter || $0.isNumber || $0 == "." || $0 == "-" ? $0 : "_" }
        try p.data.write(to: dir.appendingPathComponent("\(p.team).\(String(name)).mobileprovision"), options: .atomic)
    }

    static func kept(in dir: URL) -> [Profile] {
        ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
            .filter { $0.pathExtension == "mobileprovision" }
            .compactMap { (try? Data(contentsOf: $0)).flatMap { try? Profile($0) } }
    }

    // ---- the app

    /// The app's Info.plist in the IPA says tvOS (an iPhone app would install nowhere on a TV).
    static func isTVApp(_ info: [String: Any]) -> Bool {
        if let s = info["CFBundleSupportedPlatforms"] as? [String], !s.isEmpty { return s.contains("AppleTVOS") }
        return (info["UIDeviceFamily"] as? [Int]) == [3]
    }

    static func appInfo(_ ipa: URL) throws -> [String: Any] {
        let zip = try ZipReader(url: ipa)
        guard let e = zip.entries.first(where: {
            let p = $0.name.split(separator: "/", omittingEmptySubsequences: false)
            return p.count == 3 && p[0] == "Payload" && p[1].hasSuffix(".app") && p[2] == "Info.plist"
        }), let pl = try PropertyListSerialization.propertyList(from: try zip.data(e, limit: 16 << 20), format: nil) as? [String: Any]
        else { throw SignError("bad_ipa", "That isn't an IPA (no Payload/<App>.app/Info.plist).") }
        return pl
    }

    // ---- signing

    /// Signs a tvOS IPA with `profile`. The iPhone's own steps (the profiles made per app, the check for an app it would
    /// replace, the links and icons kept) stay out: the app goes to the TV.
    /// F621: `extensions`, under a free Apple ID's profile: each extension signs with the one for its own App ID, and
    /// those with none are left out and named in the answer's missingExtensionAppIDs.
    static func sign(_ ipa: URL, to output: URL, profile: Profile, extensions: [Profile] = [], identity: SigningIdentity,
                     options: SignOptions, progress: ((String, Double) -> Void)? = nil) throws -> SignedApp {
        guard isTVApp(try appInfo(ipa)) else { throw SignError("not_tv_app", "This app isn't built for Apple TV.") }
        let signer = IPASigner(profile: profile, identity: identity)
        signer.otherDevice = true
        signer.otherDeviceExtensionProfile = { appID, held, certificate in
            FreeAppID.usable(appID, among: extensions, held: held, certificate: certificate)
        }
        signer.options = options
        return try signer.sign(ipa, to: output, progress: progress)
    }
}
