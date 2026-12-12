// B502: a free Apple ID's explicit profile. iOS installs an app signed with it only when the app's bundle ID is the
// profile's App ID (0xe8008016 otherwise), so Keep Bundle IDs doesn't apply: an app signs as the ID of the profile it
// is signed with, and a second app under one ID would replace the first with its data, which is refused.
// B502a: each app has an App ID of its own (<bundle id>.<TEAMID>); its profile is kept here, one file per App ID (App
// Refresh's go in), and the signer picks it. With none for an app, it signs with the setup's (the held one).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum FreeAppID {
    // The App ID an app has under a free team, as core/freeroute.js freeAppId.
    static func appID(for bundleID: String, team: String) -> String {
        bundleID.uppercased().hasSuffix(".\(team.uppercased())") ? bundleID : "\(bundleID).\(team)"
    }

    // Keeps an app's profile in `dir`, in place of an earlier one for its App ID. Refused unless the
    // held profile pins the bundle ID and this one is a free explicit profile of the same team for this certificate.
    @discardableResult
    static func keep(_ data: Data, held: Profile, certificate: Data, in dir: URL, now: Date = Date()) throws -> Profile {
        let p = try Profile(data)
        guard held.pinsBundleID, p.pinsBundleID, p.team == held.team, SignOptions.validBundleID(p.appID), !p.appID.isEmpty else {
            throw SignError("bad_profile", "That isn't a free Apple ID's profile for one app of this team.")
        }
        if let why = p.problem(with: certificate, now: now) { throw why }
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try data.write(to: dir.appendingPathComponent("\(p.appID).mobileprovision"), options: .atomic)
        return p
    }

    static func kept(in dir: URL) -> [Profile] {
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "mobileprovision" }
            .compactMap { (try? Data(contentsOf: $0)).flatMap { try? Profile($0) } }
    }

    // The profile to sign an app with. `asked`: the bundle ID typed, else the app's own; `original`: the app's own.
    // An app already installed under the held profile's App ID stays there (an update keeps its data). Otherwise the
    // latest-lasting usable profile for the app's own App ID, else the held one. A profile that pins nothing is used as it is.
    static func profile(for asked: String, original: String, held: Profile, kept: [Profile], certificate: Data,
                        records: [SignedRecord], installed: (String) -> Bool?, now: Date = Date()) -> Profile {
        guard held.pinsBundleID else { return held }
        let want = signsAs(for: asked, original: original, held: held, records: records, installed: installed)
        return usable(want, among: [held] + kept, held: held, certificate: certificate, now: now) ?? held
    }

    // The App ID an app signs as once its own profile is handed in (`profile` above picks it).
    static func signsAs(for asked: String, original: String, held: Profile, records: [SignedRecord],
                        installed: (String) -> Bool?) -> String {
        let there = records.contains { $0.bundleID == held.appID && $0.originalBundleID == original }
            && installed(held.appID) != false
        return there ? held.appID : appID(for: asked, team: held.team)
    }

    // F463c: the extensions a free Apple ID can sign (.appex in PlugIns/ or Extensions/, with a bundle ID), each with
    // the App ID it signs as under `app`. `found`: each one's path in the app ("PlugIns/X.appex") and its own bundle
    // ID. The signer and signing.inspect both ask here, so the page makes exactly the IDs the signer looks for.
    static func extensionsToSign(app: String, original: String, _ found: [(path: String, bundleID: String)]) -> [(path: String, appID: String)] {
        let kept = found.filter { x in
            let rel = x.path.split(separator: "/")
            return rel.count == 2 && ["PlugIns", "Extensions"].contains(String(rel[0])) && rel[1].hasSuffix(".appex")
                && !x.bundleID.isEmpty
        }.sorted { $0.path < $1.path }
        let ids = extensionIDs(app: app, original: original, kept.map(\.bundleID))
        return Swift.zip(kept, ids).map { (path: $0.path, appID: $1) }
    }

    // F463c: an extension's keychain groups name only its own App ID, so it couldn't read what its app keeps in the
    // keychain. The app's group goes first (new items go there, so the app reads them too), when the profile allows it.
    static func sharingKeychain(_ entitlements: [String: Any], appGroup: String, allowed: Any?) -> [String: Any] {
        guard let own = entitlements["keychain-access-groups"] as? [Any],
              (allowed as? [Any] ?? []).compactMap({ $0 as? String })
                  .contains(where: { $0 == appGroup || ($0.hasSuffix("*") && appGroup.hasPrefix(String($0.dropLast()))) })
        else { return entitlements }
        var e = entitlements
        e["keychain-access-groups"] = [appGroup] + own.compactMap { $0 as? String }.filter { $0 != appGroup }
        return e
    }

    // B512: the signed copies iOS doesn't have yet. An app is recorded once it is installed, and the app queue signs the
    // next one before that, so each copy claims its App ID from its signing until it is installed or dropped.
    final class Claims {
        private let lock = NSLock()
        private var copies = [UUID: SignedRecord]()
        var all: [SignedRecord] { lock.lock(); defer { lock.unlock() }; return Array(copies.values) }
        // Refused when another app's copy has claimed the ID meanwhile: two signings at once (the app queue's beside a
        // signing.install) both pass the signer's check.
        func add(_ r: SignedRecord) throws -> UUID {
            lock.lock(); defer { lock.unlock() }
            if r.bundleID != r.originalBundleID,
               let other = copies.values.first(where: { $0.bundleID == r.bundleID && $0.originalBundleID != r.originalBundleID }) {
                throw FreeAppID.taken(by: other.shownName)
            }
            let id = UUID()
            copies[id] = r
            return id
        }
        func release(_ id: UUID?) {
            guard let id = id else { return }
            lock.lock(); defer { lock.unlock() }
            copies[id] = nil
        }
    }
    static let claims = Claims()

    // iFizBox's own App ID under a free team: its bundle ID and the 10-character team ID.
    static func isOwnAppID(_ appID: String) -> Bool {
        let head = SignOptions.selfBundleID.lowercased() + "."
        let id = appID.lowercased()
        guard id.hasPrefix(head) else { return false }
        let team = id.dropFirst(head.count)
        return team.count == 10 && team.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }

    // The name of the other app that has `bundleID`, or nil when signing `originalID` as it replaces nothing else.
    // `own`: the running app's bundle ID (a computer install on a free Apple ID has the profile's). `claimed`: the
    // signed copies not installed yet (`claims`). `installed`: what iOS says; nil (it can't be asked: iOS 27) counts as
    // installed.
    static func holder(of bundleID: String, for originalID: String, own: String?, records: [SignedRecord],
                       claimed: [SignedRecord] = [], installed: (String) -> Bool?) -> String? {
        if originalID == bundleID { return nil } // that app itself, signed again
        if own == bundleID { return originalID == SignOptions.selfBundleID ? nil : Brand.name }
        // B606: a guest inside another app (LiveContainer) has that host's bundle ID as `own`, but the setup's profile
        // is still iFizBox's App ID (<its bundle ID>.TEAMID): another app signed with it would replace iFizBox.
        if isOwnAppID(bundleID), originalID != SignOptions.selfBundleID { return Brand.name }
        if let c = claimed.first(where: { $0.bundleID == bundleID && $0.originalBundleID != originalID }) { return c.shownName }
        guard let r = records.first(where: { $0.bundleID == bundleID }), r.originalBundleID != originalID,
              installed(bundleID) != false else { return nil }
        return r.shownName
    }

    // F463: iOS wants an extension's ID to start with its app's, and a free profile pins it too, so each extension has
    // an App ID of its own: <the app's App ID>.<what the extension adds to the app's bundle ID>, two that would get one
    // ID numbered. `extensions`: their own bundle IDs, in Inspect's order; `original`: the app's own. The IDs in the
    // same order. The page makes the ones it is told (signing.inspect), never its own.
    static func extensionIDs(app: String, original: String, _ extensions: [String]) -> [String] {
        var taken = Set<String>()
        return extensions.map { ext in
            let under = [app, original].first { !$0.isEmpty && ext.lowercased().hasPrefix($0.lowercased() + ".") }
            let tail = under.map { String(ext.dropFirst($0.count + 1)) } ?? String(ext.split(separator: ".").last ?? "")
            let base = "\(app).\(tail)"
            var id = base, n = 2
            while taken.contains(id.lowercased()) { id = "\(base)\(n)"; n += 1 }
            taken.insert(id.lowercased())
            return id
        }
    }

    // The longest-lasting usable profile of the held one's team for exactly `appID`, or nil.
    static func usable(_ appID: String, among profiles: [Profile], held: Profile, certificate: Data, now: Date = Date()) -> Profile? {
        profiles.filter { $0.pinsBundleID && $0.team == held.team && $0.appID == appID && $0.problem(with: certificate, now: now) == nil }
            .max { ($0.expires ?? .distantPast) < ($1.expires ?? .distantPast) }
    }

    // Why Re-sign can't renew `r` under `profile` (the one it would be signed with), or nil: signed as the profile's
    // App ID, an app installed under another bundle ID would become a second copy.
    static func resignRefusal(_ r: SignedRecord, _ profile: Profile) -> SignError? {
        guard profile.pinsBundleID, r.bundleID != profile.appID else { return nil }
        return SignError("app_id_mismatch", "A free Apple ID can't re-sign \(r.shownName) under its bundle ID. Install it again instead.")
    }

    static func taken(by other: String) -> SignError {
        let why = "No App ID of its own was made for this app, and \(other) has the one it would be signed as, so this install would replace \(other)."
        if other == Brand.name { return SignError("app_id_taken", why) }
        return SignError("app_id_taken", why + " To install this app, delete \(other) and remove it from Signed Apps.")
    }
}
