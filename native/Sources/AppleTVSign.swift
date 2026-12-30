// F612a: signs a tvOS IPA on this iPhone for a paired Apple TV, for appletv.install to send. Sideload build only.
//   appletv.sign {id, file | path, profile?, ...sign options} emits [{step: "sign", done: 0...1}];
//                  answers {path, bundleId, originalBundleId, name, version, expires, missingExtensionAppIds}
//     id       the paired TV; file a My IPAs file name, or path a file of the app's own
//     profile  (base64) a tvOS profile: the free Apple ID's, fetched by the page (web/app/core/appletv.js)
//     extensionProfiles  ([base64]) F621: the free Apple ID's profiles for the extensions' own App IDs; an extension
//              with none (given or kept) is left out, its App ID in missingExtensionAppIds
// F625: the separate Apple TV certificates (SignStore.TVCertificate), beside the iPhone's:
//   appletv.cert.import {p12?, password?, profile}   (both files base64) -> appletv.cert.list
//                        B829b: without p12 the profile goes with the iPhone's certificate; refused with no_identity
//                        (none set up) or cert_not_in_profile
//   appletv.cert.list    {certs: [{id, name, team, expires, profile, appId, pinned, expired, iPhone, unusable,
//                        tvs: [{id, name}]}]}: tvs the paired ones its profile lists. iPhone: kept without a .p12;
//                        unusable: one of those whose certificate is no longer the iPhone's (tvs is then empty).
//                        pinned: signs only its own App ID (a free Apple ID's)
//   appletv.cert.remove  {id} -> appletv.cert.list
// appletv.sign and appletv.profile first take one whose profile lists the TV and fits the app's bundle ID, with that
// profile. Else the iPhone's certificate:
// The profile, the first there is: the one given; with an App Store Connect key, the one made for this app
// (ASC.tvProfile, which registers the TV); else one kept from earlier or the imported one, if it is a tvOS profile
// with this TV and certificate (sign/TVSign.swift).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum AppleTVSign {
    private static var profilesDir: URL { SignStore.dir.appendingPathComponent("tv-profiles", isDirectory: true) }
    private static var outDir: URL { SignBridge.work.appendingPathComponent("tv", isDirectory: true) }

    static func register(_ b: Bridge) {
        b.on("appletv.sign") { c in
            SignBridge.run(c) {
                KeepAlive.shared.begin() // signing goes on when the app is left
                defer { KeepAlive.shared.end() }
                return try sign(c)
            }
        }
        // B775: asked before the download: can this certificate get a tvOS profile for this app and TV?
        b.on("appletv.profile") { c in SignBridge.run(c) { try readiness(c) } }
        b.on("appletv.cert.list") { c in SignBridge.run(c) { list() } }
        b.on("appletv.cert.import") { c in
            SignBridge.run(c) {
                guard let profile = (c.params["profile"] as? String).flatMap({ Data(base64Encoded: $0) }) else {
                    throw SignError("bad_profile", "A .mobileprovision is needed.")
                }
                let text = c.params["p12"] as? String ?? ""
                let p12 = text.isEmpty ? nil : Data(base64Encoded: text)
                if !text.isEmpty && p12 == nil { throw SignError("bad_p12", "That .p12 can't be read.") }
                try SignStore.importTVCertificate(p12: p12, password: c.params["password"] as? String ?? "", profile: profile)
                return list()
            }
        }
        b.on("appletv.cert.remove") { c in
            SignBridge.run(c) {
                try SignStore.removeTVCertificate(c.params["id"] as? String ?? "")
                return list()
            }
        }
    }

    private static func list() -> [String: Any] {
        let tvs = AppleTV.paired(), iso = ISO8601DateFormatter(), phone = SignStore.phoneCertificate()
        return ["certs": SignStore.tvCertificates().map { held -> [String: Any] in
            let cert = try? Certificate(der: held.certificate)
            let expires = [cert?.notAfter, held.profile.expires].compactMap { $0 }.min()
            let usable = TVSign.canSign(hasKey: held.p12 != nil, certificate: held.certificate, iPhone: phone)
            return ["id": held.id, "iPhone": held.p12 == nil, "unusable": !usable,"name": cert?.commonName ?? "", "team": cert?.team ?? "", "profile": held.profile.name,
                    "appId": held.profile.appID, "pinned": held.profile.pinsBundleID,
                    "expires": expires.map { iso.string(from: $0) as Any } ?? NSNull(),
                    "expired": expires.map { $0 < Date() } ?? false,
                    "tvs": tvs.filter { usable && TVSign.lists(held.profile, udid: $0.udid) }.map { ["id": $0.id, "name": $0.name] }]
        }]
    }

    private static func ownCertificate(udid: String, bundleID: String) -> SignStore.TVCertificate? {
        let phone = SignStore.phoneCertificate()
        let all = SignStore.tvCertificates().filter { TVSign.canSign(hasKey: $0.p12 != nil, certificate: $0.certificate, iPhone: phone) }
        return TVSign.pickCertificate(all.map { ($0.certificate, $0.profile) }, udid: udid, bundleID: bundleID).map { all[$0] }
    }

    private static func readiness(_ c: Bridge.Call) throws -> [String: Any] {
        guard let id = c.params["id"] as? String, let tv = AppleTV.paired().first(where: { $0.id == id }) else {
            throw SignError("not_paired", "Pair this Apple TV first.")
        }
        let bundleID = c.params["bundleId"] as? String ?? ""
        // F626: own: the page then asks for no iPhone certificate or Apple ID sign-in
        if ownCertificate(udid: tv.udid, bundleID: bundleID) != nil { return ["state": "ok", "own": true] }
        guard let keychain = SignStore.identity() else { throw SignError("no_identity", "No signing certificate is set up.") }
        let certificate = try KeychainIdentity(keychain).certificate
        let held = TVSign.held(kept: TVSign.kept(in: profilesDir), imported: SignStore.profile(), udid: tv.udid,
                               certificate: certificate, bundleID: bundleID)
        let key = ASC.key()
        return ["state": TVSign.readiness(held: held != nil, hasKey: key != nil) {
            guard let k = key, let serial = ASC.serialHex(certificate) else { return }
            do { _ = try ASC.certificateID(serial, k) } catch let f as ASC.Failure where f.status == 401 {
                throw SignError("key_refused", f.message) // B783: revoked, or a mistyped Key ID or Issuer ID
            }
        }]
    }

    private static func sign(_ c: Bridge.Call) throws -> [String: Any] {
        guard let id = c.params["id"] as? String, let tv = AppleTV.paired().first(where: { $0.id == id }) else {
            throw SignError("not_paired", "Pair this Apple TV first.")
        }
        let ipa = try input(c)
        let info = try TVSign.appInfo(ipa)
        guard TVSign.isTVApp(info) else { throw SignError("not_tv_app", "This app isn't built for Apple TV.") }
        guard let bundleID = info["CFBundleIdentifier"] as? String else { throw SignError("bad_ipa", "The app has no bundle ID.") }
        let options = try SignOptions(json: c.params)
        let asked = options.bundleID ?? bundleID
        let identity: KeychainIdentity, profile: Profile
        if let own = ownCertificate(udid: tv.udid, bundleID: asked) { // F625
            if let p12 = own.p12 {
                identity = try KeychainIdentity(SignStore.openP12(p12, password: own.password).identity)
            } else { // B829b: ownCertificate took it only with the iPhone's certificate
                guard let keychain = SignStore.identity() else { throw SignError("no_identity", "No signing certificate is set up.") }
                identity = try KeychainIdentity(keychain)
            }
            profile = own.profile
        } else {
            guard let keychain = SignStore.identity() else { throw SignError("no_identity", "No signing certificate is set up.") }
            identity = try KeychainIdentity(keychain)
            profile = try self.profile(c, tv: tv, asked: asked, identity: identity)
        }

        try? FileManager.default.removeItem(at: outDir) // one signed copy at a time: the last one has been sent
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let out = outDir.appendingPathComponent("\(SignBridge.token()).ipa")
        var last = -1
        let extensions = try extensionProfiles(c, tv: tv, certificate: identity.certificate)
        let app = try TVSign.sign(ipa, to: out, profile: profile, extensions: extensions, identity: identity, options: options) { _, done in
            let now = Int(done * 100)
            guard now != last else { return }
            last = now
            c.emitOnMain([["step": "sign", "done": done]])
        }
        let expires: Any = TVSign.expiry(app, profile: profile, extensions: extensions, certificate: identity.certificate)
            .map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
        return ["path": out.path, "bundleId": app.bundleID, "originalBundleId": app.originalBundleID, "name": app.name,
                "version": app.version, "expires": expires, "missingExtensionAppIds": app.missingExtensionAppIDs]
    }

    // F621: the free Apple ID's extensions' profiles: those given (kept for the next re-sign) and those kept earlier.
    private static func extensionProfiles(_ c: Bridge.Call, tv: AppleTV.TV, certificate: Data) throws -> [Profile] {
        let given = try (c.params["extensionProfiles"] as? [String] ?? []).map { text -> Profile in
            guard let data = Data(base64Encoded: text) else { throw SignError("bad_profile", "That file isn't a provisioning profile.") }
            return try Profile(data)
        }
        for p in TVSign.usable(given, udid: tv.udid, certificate: certificate) { try? TVSign.keep(p, in: profilesDir) }
        return TVSign.usable(given + TVSign.kept(in: profilesDir), udid: tv.udid, certificate: certificate)
    }

    private static func input(_ c: Bridge.Call) throws -> URL {
        if let file = c.params["file"] as? String, !file.isEmpty { return try MyIPAs.library.url(file) }
        // only a file of the app's own: the page names it
        guard let path = c.params["path"] as? String, !path.isEmpty else { throw SignError("bad_ipa", "No IPA was named.") }
        let url = URL(fileURLWithPath: path).standardizedFileURL
        let home = URL(fileURLWithPath: NSHomeDirectory()).standardizedFileURL.path
        guard url.path.hasPrefix(home + "/") else { throw SignError("bad_ipa", "That isn't one of this app's files.") }
        return url
    }

    private static func profile(_ c: Bridge.Call, tv: AppleTV.TV, asked bundleID: String, identity: SigningIdentity) throws -> Profile {
        let certificate = identity.certificate
        if let text = c.params["profile"] as? String {
            guard let data = Data(base64Encoded: text) else { throw SignError("bad_profile", "That file isn't a provisioning profile.") }
            let p = try Profile(data)
            if let why = TVSign.problem(p, udid: tv.udid, certificate: certificate) { throw why }
            try? TVSign.keep(p, in: profilesDir)
            return p
        }
        let base = SignStore.profile()
        let held = TVSign.held(kept: TVSign.kept(in: profilesDir), imported: base, udid: tv.udid, certificate: certificate,
                               bundleID: bundleID)
        if ASC.key() != nil {
            do {
                if let p = try ASC.tvProfile(for: bundleID, base: base, certDER: certificate, udid: tv.udid, tvName: tv.name,
                                             log: { IDevice.ilog($0) }) {
                    if let why = TVSign.problem(p, udid: tv.udid, certificate: certificate) { throw why }
                    return p
                }
            } catch {
                // B775: a key Apple refuses (another team's) doesn't stop a profile already held that fits
                if let p = held { return p }
                if let f = error as? ASC.Failure { throw SignError("asc", f.message) }
                throw error
            }
        }
        if let p = held { return p }
        throw SignError("no_tv_profile", "No tvOS profile for \(tv.name): sign in with a free Apple ID, or add an App Store Connect API key.")
    }
}
