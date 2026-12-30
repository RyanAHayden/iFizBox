// F14: the sideload build's install flow around I6's signer. Look before signing (entitlements, permissions,
// extensions), sign with the user's edits (name, bundle ID, icon, extensions left out, arm64e fix-up), keep iFizBox
// alive with silent audio while iOS downloads the IPA from it, watch iOS install it (private LSApplicationWorkspace,
// as Feather does), remember what was signed so Re-sign All can do it again, check the certificate with Apple's
// OCSP responder, and remind before signatures expire. docs/signing.md, "On the phone (I6)" and "F14".
//
//   signing.inspect {url} (stream: {phase: "downloading", progress})
//        -> {token, app: {name, bundleId, version, minimumOS, size, entitlements, permissions, extensions},
//            icon (base64 PNG, may be Apple's CgBI form) | null, missing: [entitlement], signsAs, profileKind,
//            appIdAs, keepBundleId, push, wildcard, profileAppId, profileGroups}   (params keepBundleId?: Keep Bundle IDs, absent on)
//        + pinned, freeAppId (B502a: a free Apple ID's explicit profile, and the App ID the app needs, <id>.TEAMID)
//        + extensionAppIds: [{path, appId, name}] (F463c: the App IDs a free Apple ID's extensions sign as; params
//        bundleId?, removeExtensions?). {token} instead of {url} -> {token, extensionAppIds} of that look, no download
//        (signing.prepare answers missingExtensionAppIds: [appId], the ones left out for want of a profile)
//   signing.addProfile {profile: base64} -> {appId, expires}: B502a1, keeps a free Apple ID's profile for one app
//   signing.install {url | token, name?, bundleId?, icon?, removeExtensions?, fixArm64e?, keepBundleId?} (stream as I6)
//        -> I6's reply + {fixedArm64e, expires}
//   signing.progress {bundleId} (stream: {phase: "installing", progress}, {served: true} once iOS has the whole IPA)
//                    -> {installed: true | false | null}
//        + handedOff (B76): true when a false became null because iFizBox lost sight of the install (Handoff below)
//        + dismissed (B85): true when the false is iOS's prompt closed without iOS asking for the IPA (Cancel, or a
//        frozen server; B91: it stays served for Try Again); the itms-services link opens through InstallPrompt.swift,
//        one prompt at a time
//   signing.reprompt {bundleId} -> {reopened}: B85, opens that app's install link again (its IPA still served; B91:
//        the Signing Server's link once iOS froze iFizBox). Only the user's tap: iFizBox never re-opens by itself
//   signing.selfUpdate (stream: {state}) -> {state}: B83, iFizBox's own update after iOS's prompt (CloseForUpdate):
//        prompt | waiting | asked (iOS asked for the IPA), then finished (iOS began the download: it exits) |
//        notStarted | guessed; null: none running
//   signing.installed            -> {apps: [record], next: {expires, apps} | null,
//        signer: {version, groupFix, groupFixRevision, reach: {all: [version], groupFix: [version]}}}
//        (B259: each record's `signer` is the stamp it was signed with, the top one this build's, with the apps each
//        version reaches: SignerStamp.swift)
//        own: "TEAM.identifier" | null (F462: iFizBox has no record, and a free Apple ID's refresh renews its profile)
//   signing.openApp {bundleId}   -> {opened: true | false}: F155, launches an installed app (the progress page's Open)
//   signing.forget {bundleId}    -> {apps}
//   signing.phoneApps            -> {apps: [bundleId] | null}: F463d, the user apps installation_proxy lists; null:
//        not paired, not answered, or a signing or install runs
//   signing.isInstalled {bundleIds} -> {installed: {bundleId: true | false | null}}: B46, what iOS has now
//   apps.isInstalled {bundleIds} -> the same, in every build (F219: the jailbreak build refuses signing.*)
//   signing.resignAll (stream: {index, count, name, phase, progress}) -> {done: [bundleId], failed: [{bundleId, name, error}]}
//   signing.refresh {profiles, route: "idevice"} (stream as resignAll) -> {renewed, done, failed}: F458, a free Apple
//        ID's apps get the new profile through misagent; only the rest are signed again (refresh below). F462: iFizBox
//        with no record is in `renewed` too when its own profile went in
//   signing.resign {bundleId} (stream and reply as resignAll, one app) -> F91's queue job "resign"; not_signed: when
//        iFizBox has no record of that app (by installed or original bundle ID)
//   signing.checkCertificate     -> {status: "good" | "revoked" | "unknown", checked, revokedAt?}
//   signing.remind {days}        -> {at | null}: the re-sign reminder, 0 = off
//   signing.cancel               -> {cancelled}: F196, stops the running install job (cancel below, SignJob)
//   F235: signing.cancel {tag} stops one app of the IPA queue's run; signing.progress {bundleId, wait?, tag?} waits up
//        to `wait` s for iOS to start (Install tapped) and ends on that tag's cancel. signing.prepare/open: SignAhead.swift
// F77: My IPAs' library.* calls are MyIPAs.swift; they install through serveAndOpen, and Re-sign All signs an app
// recorded from there (url "library:<file>") from the library's file.
// SPDX-License-Identifier: GPL-3.0-or-later
import AVFoundation
import Foundation
import ObjectiveC
import os
import UIKit
import UserNotifications

enum Sideload {
    // ---- IPAs looked at, waiting for the user's choices (15 minutes)

    private struct Prepared { let url: String; let file: URL; let details: AppDetails }
    private static var prepared = [String: Prepared]() // on SignBridge.queue

    static func register(_ b: Bridge) {
        IPASigner.idHolder = { bid, original in // B502
            FreeAppID.holder(of: bid, for: original, own: Bundle.main.bundleIdentifier, records: records(),
                             claimed: FreeAppID.claims.all, installed: { Workspace.isInstalled($0) }) // B512
        }
        IPASigner.appProfile = { asked, original, held, certificate in // B502a
            appProfile(asked, original: original, held: held, certificate: certificate)
        }
        IPASigner.extensionProfile = { appID, held, certificate in // F463
            FreeAppID.usable(appID, among: FreeAppID.kept(in: appProfilesDir), held: held, certificate: certificate)
        }
        b.on("signing.inspect") { c in inspect(c) }
        b.on("signing.addProfile") { c in // B502a1
            SignBridge.run(c) { try addProfile(c.params["profile"] as? String ?? "") }
        }
        b.on("signing.progress") { c in progress(c) }
        // B83: iFizBox's own update after the prompt (CloseForUpdate): streams {state} and answers the last one
        b.on("signing.selfUpdate") { c in
            DispatchQueue.main.async {
                CloseForUpdate.watch { s in
                    if let s = s { c.emit([["state": s.rawValue]]) }
                    guard s?.ends ?? true else { return true }
                    c.reply(["state": s.map { $0.rawValue as Any } ?? NSNull()], nil)
                    return false
                }
            }
        }
        b.on("signing.installed") { c in SignBridge.run(c) { installedJSON() } }
        b.on("signing.openApp") { c in openApp(c) }
        // B85: the IPA run's "Tap Install on the iOS prompt" row: open that app's install link again (InstallPrompt)
        b.on("signing.reprompt") { c in
            guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: not in the jailbreak app") }
            let bid = c.params["bundleId"] as? String ?? ""
            DispatchQueue.main.async { Apt.reply(c, ["reopened": InstallPrompt.reprompt(bid)], nil) }
        }
        b.on("signing.forget") { c in
            SignBridge.run(c) {
                let id = c.params["bundleId"] as? String ?? ""
                // F400: the app removed: no IPA waits for it either
                for r in records() where r.bundleID == id { WaitingIPA.remove(app: r.originalBundleID) }
                saveRecords(records().filter { $0.bundleID != id })
                reschedule()
                return installedJSON()
            }
        }
        // F463d: the user apps iOS lists through the pairing (installation_proxy), for the page to forget the deleted
        // ones. null (nothing is forgotten): not paired, it couldn't be asked, or a signing or install runs.
        b.on("signing.phoneApps") { c in
            guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: not in the jailbreak app") }
            let none: [String: Any] = ["apps": NSNull()]
            guard IDevice.pairing() != nil, SignJob.current == nil else { return Apt.reply(c, none, nil) }
            IDevice.queue.async {
                let apps = try? IDevice.phoneApps()
                guard let a = apps, SignJob.current == nil else { return Apt.reply(c, none, nil) }
                Apt.reply(c, ["apps": a.sorted()], nil)
            }
        }
        // B46: whether iOS has each app now (LSApplicationWorkspace applicationIsInstalled:), so Installed's Remove
        // from List never hides a row for an app that is still on the phone. null where iOS can't be asked.
        b.on("signing.isInstalled") { c in
            SignBridge.run(c) {
                let ids = (c.params["bundleIds"] as? [String] ?? []).prefix(512)
                var out = [String: Any]()
                for id in ids { out[id] = Workspace.isInstalled(id).map { $0 as Any } ?? NSNull() }
                return ["installed": out]
            }
        }
        // F219: the same question in every build. signing.* calls are refused in the jailbreak build (SignBridge.run),
        // and its package page's Share asks which package managers (Cydia, Sileo, Zebra, Irisin) the phone has.
        b.on("apps.isInstalled") { c in
            DispatchQueue.global(qos: .userInitiated).async {
                let ids = (c.params["bundleIds"] as? [String] ?? []).prefix(64)
                var out = [String: Any]()
                for id in ids { out[id] = Workspace.isInstalled(id).map { $0 as Any } ?? NSNull() }
                Apt.reply(c, ["installed": out], nil)
            }
        }
        // B726: which of these apps' installed copies came from the App Store ({ bundleId: true | false | null }): iOS
        // refuses ours over one. null where iOS can't be asked (no pairing, no answer within 20 s).
        b.on("apps.storeCopy") { c in
            DispatchQueue.global(qos: .userInitiated).async {
                let ids = (c.params["bundleIds"] as? [String] ?? []).prefix(16)
                var out = [String: Any]()
                for id in ids { out[id] = storeCopy(id).map { $0 as Any } ?? NSNull() }
                Apt.reply(c, ["store": out], nil)
            }
        }
        PhoneID.register(b) // F236: device.udid, every build
        b.on("signing.resignAll") { c in resignAll(c) }
        b.on("signing.resign") { c in resignOne(c) }
        b.on("signing.refresh") { c in refresh(c) } // F458: a free Apple ID's profiles through misagent
        b.on("signing.checkCertificate") { c in checkCertificate(c) }
        b.on("signing.remind") { c in
            SignBridge.run(c) {
                UserDefaults.standard.set(c.params["days"] as? Int ?? 0, forKey: remindKey)
                let at = reschedule(ask: true)
                let when: Any = at.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
                return ["at": when]
            }
        }
    }

    static func ready(_ c: Bridge.Call) -> (SecIdentity, Profile)? {
        guard AppMode.current != .jailbreak else { Apt.reply(c, nil, "jailbreak: the jailbreak app installs IPAs through its helper"); return nil }
        guard let id = SignStore.identity(), let profile = SignStore.profile() else {
            Apt.reply(c, nil, "no_identity: import a certificate in Settings > Signing first"); return nil
        }
        return (id, profile)
    }

    // ---- B502a: a free Apple ID's profiles, one per app (sign/FreeAppID.swift)

    static var appProfilesDir: URL { SignStore.dir.appendingPathComponent("AppProfiles", isDirectory: true) }

    static func appProfile(_ asked: String, original: String, held: Profile, certificate: Data) -> Profile {
        FreeAppID.profile(for: asked, original: original, held: held, kept: FreeAppID.kept(in: appProfilesDir),
                          certificate: certificate, records: records(), installed: { Workspace.isInstalled($0) })
    }

    static func addProfile(_ base64: String) throws -> [String: Any] {
        guard let data = Data(base64Encoded: base64) else { throw SignError("bad_profile", "That isn't a provisioning profile.") }
        guard let id = SignStore.identity(), let held = SignStore.profile() else {
            throw SignError("no_identity", "Import a certificate in Settings > Signing first.")
        }
        let p = try FreeAppID.keep(data, held: held, certificate: KeychainIdentity(id).certificate, in: appProfilesDir)
        let expires: Any = p.expires.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull()
        return ["appId": p.appID, "expires": expires]
    }

    // F463c: the App IDs a free Apple ID's extensions sign as (FreeAppID.extensionsToSign, as the signer asks), for the
    // page to make: [{path, appId, name}]. `params.bundleId`: the one typed; the extensions left out aren't listed.
    private static func extensionAppIDs(_ d: AppDetails, held: Profile, params: [String: Any]) -> [[String: Any]] {
        guard held.pinsBundleID else { return [] }
        let typed = (params["bundleId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let app = FreeAppID.signsAs(for: typed ?? d.bundleID, original: d.bundleID, held: held, records: records(),
                                    installed: { Workspace.isInstalled($0) })
        let out = Set((params["removeExtensions"] as? [String] ?? []).map { $0.hasSuffix("/") ? String($0.dropLast()) : $0 })
        return FreeAppID.extensionsToSign(app: app, original: d.bundleID, d.extensions.map { (path: $0.path, bundleID: $0.bundleID) })
            .filter { !out.contains($0.path) }
            .map { x in ["path": x.path, "appId": x.appID, "name": d.extensions.first { $0.path == x.path }?.name ?? ""] }
    }

    static func inspect(_ c: Bridge.Call) {
        guard let (id, held) = ready(c) else { return }
        if let tok = c.params["token"] as? String { // F463c: an IPA already looked at: nothing downloads
            return SignBridge.queue.async {
                guard let p = prepared[tok] else { return Apt.reply(c, nil, "gone: that IPA was looked at more than 15 minutes ago; start again") }
                Apt.reply(c, ["token": tok, "extensionAppIds": extensionAppIDs(p.details, held: held, params: c.params)], nil)
            }
        }
        guard let url = Apt.httpURL(c.params["url"]) else { return Apt.reply(c, nil, "bad_url: not an http(s) URL") }
        let throttle = Throttle()
        let tok = SignBridge.token()
        // B104: download's http rules (the https twin, or "insecure" for the page to ask; insecure: true is plain http)
        IPAFetch.run(url, listed: .init(c.params), http: httpPolicy(c), emit: { phase, p in // F400
            if throttle.pass(phase, p) { c.emitOnMain([["phase": phase, "progress": p]]) }
        }) { res in
            let file: URL
            switch res {
            case .failure(let e): return Apt.reply(c, nil, (e as? Failed)?.text ?? SignBridge.text(e))
            case .success(let f): file = f
            }
            SignBridge.queue.async {
                do {
                    let d = try Inspect.ipa(file)
                    let icon: Any = Inspect.iconData(d, ipa: file)?.base64EncodedString() ?? NSNull()
                    prepared[tok] = Prepared(url: url.absoluteString, file: file, details: d)
                    SignBridge.queue.asyncAfter(deadline: .now() + 15 * 60) { forgetPrepared(tok) }
                    // F237: signsAs follows Keep Bundle IDs (params keepBundleId, absent: on); appIdAs is the
                    // profile's App ID the entitlements get either way, and the sheet's warnings read push.
                    var o = SignOptions(); if let k = c.params["keepBundleId"] as? Bool { o.keepBundleID = k }
                    // B502a: the answers below are the app's own free profile's, when one is held
                    let certificate = held.pinsBundleID ? (try? KeychainIdentity(id).certificate) : nil
                    let profile = certificate.map { appProfile(d.bundleID, original: d.bundleID, held: held, certificate: $0) } ?? held
                    let freeAppID: Any = held.pinsBundleID ? FreeAppID.appID(for: d.bundleID, team: held.team) : NSNull()
                    let ids = (try? profile.signingIDs(for: d.bundleID, keep: o.keeps(d.bundleID))) ?? (bundleID: d.bundleID, entitlementsID: d.bundleID)
                    Apt.reply(c, ["token": tok, "app": d.json, "icon": icon, "missing": d.missing(from: profile),
                                  "extensionAppIds": extensionAppIDs(d, held: held, params: c.params), // F463c
                                  "signsAs": ids.bundleID, "appIdAs": ids.entitlementsID, "keepBundleId": o.keepBundleID && !profile.pinsBundleID, // B502
                                  "push": profile.pushEnvironment ?? NSNull(), "wildcard": profile.isWildcard, "profileAppId": profile.appID,
                                  "pinned": held.pinsBundleID, "freeAppId": freeAppID, // B502a
                                  "profileGroups": profile.groups, "profileKind": profile.kind.rawValue], nil) // profileGroups: F413
                } catch {
                    try? FileManager.default.removeItem(at: file)
                    IPAFetch.damaged(error, source: url.absoluteString) // F400
                    Apt.reply(c, nil, SignBridge.text(error))
                }
            }
        }
    }

    private static func forgetPrepared(_ tok: String) {
        if let p = prepared.removeValue(forKey: tok) { try? FileManager.default.removeItem(at: p.file) }
    }

    // ---- install

    // The signing server whose GET /sign/manifest hands iOS the manifest for an IPA iFizBox serves over plain HTTP
    // at 127.0.0.1 (Feather's "Semi Local", on our own server): no certificate to trust on the phone, the key never
    // leaves it, the server sees only the app's ID, version and name. Set by each signing.install (and resignAll)
    // call's `manifestServer`; F75: there is no install without one (iOS's installer ignores a hand-trusted CA, so
    // the old fully local HTTPS mode never worked), and without one the call answers no_server.
    // `host` is set (to the same Signing Server) only when the call says `host: true`, i.e. the IPA is iFizBox itself:
    // iOS closes iFizBox, and its install server with it, as it installs over it, so the signed IPA goes up to the
    // server's POST /sign/host and installs from there. Signing still happens here; the key never leaves the phone.
    // B64: both belong to one call and travel with it (signAndOpen's, serveAndOpen's `servers`). They were once shared
    // statics, and iFizBox's own job, started while another app still signed, made that app upload to /sign/host.
    // `local` (the call's `route: "idevice"`, Settings > Installation > This iPhone): no server at all; the signed IPA
    // goes to this phone's installd through the built-in VPN (installHere, native/sideload/idevice). It wins over `host`:
    // installd updates iFizBox itself in place.
    struct Servers {
        let manifest: String
        let host: String?
        var local = false
    }

    static let noServer = "no_server: installing needs a Signing Server: set one in Settings > Signing"

    // A call's servers: `manifestServer` (an https:// address, else nil: no_server) and, with `host: true`, the same as
    // the host; `allowHost: false` (My IPAs) never hosts.
    static func servers(_ c: Bridge.Call, allowHost: Bool = true) -> Servers? {
        let ms = (c.params["manifestServer"] as? String)?.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        if c.params["route"] as? String == "idevice" { return Servers(manifest: ms ?? "", host: nil, local: true) }
        guard let m = ms, m.hasPrefix("https://") else { return nil }
        return Servers(manifest: m, host: allowHost && (c.params["host"] as? Bool ?? false) ? m : nil)
    }

    // B475: iOS refuses an app signed with a free Apple ID's profile from a website (itms-services,
    // MIInstallerErrorDomain 111) without a word, so the Signing Server route says so before anything downloads or
    // uploads, rather than ending "Completed" with nothing installed (core/signing.js deviceError words it).
    static func refusesFree(_ c: Bridge.Call, _ profile: Profile, _ servers: Servers) -> Bool {
        guard profile.isFree, !servers.local else { return false }
        Apt.reply(c, nil, "free_profile: iOS doesn't install an app signed with a free Apple ID from the Signing Server")
        return true
    }

    static func install(_ c: Bridge.Call) {
        guard let (id, profile) = ready(c) else { return }
        guard let servers = servers(c) else { return Apt.reply(c, nil, noServer) }
        if refusesFree(c, profile, servers) { return }
        let options: SignOptions
        do { options = try SignOptions(json: c.params) } catch { return Apt.reply(c, nil, SignBridge.text(error)) }
        let job = SignJob.begin() // F196: what signing.cancel stops
        // B252: KeepAlive from the call to its answer, so leaving the app right after Confirm doesn't stop the run
        // while the IPA is signed (download, serving and This iPhone's copy add holds of their own). B437: given back once
        // the IPA is served, as its Awake holds from there: the answer waits for the app in front
        let released = holdUntilAnswer()
        let throttle = Throttle()
        let emit = { (phase: String, p: Double) in
            if throttle.pass(phase, p) { c.emitOnMain([["phase": phase, "progress": p]]) }
        }
        // B111: This iPhone's steps on their own: {here: "airplane" | "airplaneOff" | "copying" | "installing", progress} (signing-client.js hereLabel)
        let stepThrottle = Throttle()
        let step = { (phase: String, p: Double) in
            if stepThrottle.pass(phase, p) { c.emitOnMain([["here": phase, "progress": p]]) }
        }
        // The progress page's console (signing-client.js): what each step did, a line each.
        let log = { (s: String) in c.emitOnMain([["log": s]]) }
        let refuse = IPAHash.refuse(c.params) // F292
        // F613: KeepStart.swift; the page says so from the answer's keptOff (the profile's App ID)
        var keptOff: String? = nil
        let plain = { (file: URL, o: SignOptions) -> SignOptions in
            let start = o.startingKeep(for: file, profile: profile, log: log)
            keptOff = start.keptOff
            return start.options
        }
        var ipaSha: String? = nil // F292: set (IPAHash.check) before signAndOpen, read once it answers
        let finish = { (r: Result<(SignedApp, SignedRecord), Error>) in
            released()
            switch r {
            case .failure(let e):
                job.end()
                // Failed carries its own code ("offline: …", This iPhone's "timeout: …"), as MyIPAs replies it
                Apt.reply(c, nil, job.cancelled ? SignBridge.text(SignJob.cancelledError) : (e as? Failed)?.text ?? SignBridge.text(e))
            case .success(let (app, rec)):
                var j: [String: Any] = ["bundleId": app.bundleID, "originalBundleId": app.originalBundleID, "name": options.shownName(app.name), // B247
                                        "version": app.version, "removed": app.removed, "fixedArm64e": app.fixedArm64e,
                                        "encryptedExtensions": app.encryptedExtensions]
                if let x = rec.expires { j["expires"] = ISO8601DateFormatter().string(from: x) }
                j["device"] = PhoneID.check(profile).json // F236: "unknown" makes a missing app name the likely cause
                if let s = ipaSha { j["sha256"] = s }
                if let k = keptOff { j["keptOff"] = k } // F613
                Apt.reply(c, j, nil)
            }
        }
        // F292: the IPA's hash before signing; a known-malware one stops here (the file goes, as signAndOpen's would)
        let hashed = { (file: URL) -> Bool in
            do { ipaSha = try IPAHash.check(file, refuse: refuse, log: log); return true } catch {
                try? FileManager.default.removeItem(at: file)
                finish(.failure(error))
                return false
            }
        }
        // F329a: {selfIcon: <own icon>}: iFizBox re-signs its own bundle with that picture in an own-icon set
        // (AppIcon.swift OwnIcons.selfSource) and installs it as its own update (host: true or This iPhone)
        if let own = c.params["selfIcon"] as? String {
            guard OwnIcons.isOwn(own) else { job.end(); released(); return Apt.reply(c, nil, "bad_params: selfIcon is an own icon") }
            DispatchQueue.main.async {
                let current = AppIcon.onScreen
                SignBridge.queue.async {
                    log("Making an IPA of this app (\(Brand.name) \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?")) with your icon")
                    do {
                        let src = try OwnIcons.selfSource(own, current: current) { job.cancelled }
                        var o = options
                        o.ownIconFiles = src.files
                        signAndOpen(src.ipa, url: SelfIPA.url, id: id, profile: profile, options: o, servers: servers, emit: emit, log: log, job: job, opened: finish, serving: released, step: step)
                    } catch { finish(.failure(error)) }
                }
            }
            return
        }
        let ownIcon = ownIconPick(c) // B469
        if let tok = c.params["token"] as? String {
            SignBridge.queue.async {
                guard let p = prepared[tok] else {
                    job.end(); released()
                    return Apt.reply(c, nil, "gone: that IPA was looked at more than 15 minutes ago; start again")
                }
                log("Using the IPA downloaded for the look-first sheet (\(p.url))")
                // B664: the look stays for a retry (This iPhone fails, then the Signing Server): signAndOpen deletes
                // its input, so it gets a hard link (a copy where that fails); forgetPrepared drops the look at 15 minutes
                let mine = SignBridge.work.appendingPathComponent("\(SignBridge.token())-look.ipa")
                do { try FileManager.default.linkItem(at: p.file, to: mine) }
                catch {
                    do { try FileManager.default.copyItem(at: p.file, to: mine) }
                    catch { job.end(); released(); return Apt.reply(c, nil, SignBridge.text(error)) }
                }
                guard hashed(mine) else { return }
                signAndOpen(mine, url: p.url, id: id, profile: profile, options: withOwnIcon(plain(mine, options), ownIcon, log: log), servers: servers, emit: emit, log: log, job: job, opened: finish, serving: released, step: step,
                            sha256: ipaSha) // F343
            }
            return
        }
        guard let url = Apt.httpURL(c.params["url"]) else { job.end(); released(); return Apt.reply(c, nil, "bad_url: not an http(s) URL") }
        // F400: the one already downloaded when an install of it failed, else a download (its Log lines are IPAFetch's)
        let d = IPAFetch.run(url, listed: .init(c.params), http: httpPolicy(c), emit: emit, log: log,
                             bytes: downloadTicks(log: log, event: { c.emitOnMain([$0]) })) { res in // B262
            switch res {
            case .failure(let e): finish(.failure(e))
            case .success(let file):
                guard hashed(file) else { return }
                signAndOpen(file, url: url.absoluteString, id: id, profile: profile, options: withOwnIcon(plain(file, options), ownIcon, log: log), servers: servers, emit: emit, log: log, job: job, opened: finish, serving: released, step: step,
                            sha256: ipaSha) // F343
            }
        }
        job.onCancel { d.cancel() }
    }

    // ---- B469: an update of iFizBox itself keeps the picked own icon

    // {ownIcon: <own icon>, ownIconOther?} on signing.install's url/token or signing.prepare, sent by the page only for
    // an IPA of iFizBox itself (Changes' row, the queue's row for its own ID: screens/appicon.js withOwnIcon): the
    // picture (the other tone's too when it differs) and the set on screen, read on the main queue (where bridge calls
    // arrive). nil in the jailbreak build or without it.
    struct OwnIconPick { let name: String; let other: String?; let current: String? }
    static func ownIconPick(_ c: Bridge.Call) -> OwnIconPick? {
        guard AppMode.current == .sideload, let n = c.params["ownIcon"] as? String, OwnIcons.isOwn(n) else { return nil }
        let other = (c.params["ownIconOther"] as? String).flatMap { OwnIcons.isOwn($0) ? $0 : nil }
        return OwnIconPick(name: n, other: other, current: Thread.isMainThread ? AppIcon.onScreen : nil)
    }

    // `o` with that picture's own-icon set (OwnIcons.selfFiles), as F329a's selfIcon re-sign puts it in, so the update
    // lands with the icon and the reopened app's app.icon only switches to it. A picture that can't go in (deleted,
    // a build without own sets) is a Log line: the update goes on without it, and the page offers the re-sign as
    // before. Off the main queue.
    static func withOwnIcon(_ o: SignOptions, _ pick: OwnIconPick?, log: (String) -> Void) -> SignOptions {
        guard let p = pick else { return o }
        do {
            var out = o
            out.ownIconFiles = try OwnIcons.selfFiles(p.name, other: p.other, current: p.current)
            log("Keeping your own app icon in this update")
            return out
        } catch {
            log("Your own app icon can't go in this update (\(SignBridge.text(error))); it goes on without it")
            return o
        }
    }

    // ---- B252: kept running from Confirm on

    // One KeepAlive hold, taken now; the function returned gives it back, once however often it is called.
    static func holdUntilAnswer() -> () -> Void {
        KeepAlive.shared.begin()
        let once = Once()
        return { if once.first() { KeepAlive.shared.end() } }
    }

    // signing.hold {on}: the page's own hold, from Confirm until its signing.install has answered, so the route check
    // before the call (idevice.status) and the call's start run with the app in the background. One hold at most;
    // it lets go by itself after `pageHoldLimit`, so a page that never says off can't keep the app awake.
    static let pageHoldLimit: TimeInterval = 10 * 60
    private static var pageHold: (release: () -> Void, serial: Int)? // main queue only
    private static var pageHolds = 0

    static func hold(_ c: Bridge.Call) {
        guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: the jailbreak app installs IPAs through its helper") }
        let on = c.params["on"] as? Bool ?? true
        DispatchQueue.main.async {
            if on {
                if pageHold == nil { pageHold = (holdUntilAnswer(), 0) }
                pageHolds += 1
                let serial = pageHolds
                pageHold?.serial = serial
                DispatchQueue.main.asyncAfter(deadline: .now() + pageHoldLimit) {
                    guard let h = pageHold, h.serial == serial else { return }
                    DeviceLog.say("\(Brand.name) KeepAlive: the page's hold let go after \(Int(pageHoldLimit / 60)) min")
                    h.release(); pageHold = nil
                }
            } else {
                pageHold?.release(); pageHold = nil
            }
            c.reply(["held": pageHold != nil], nil)
        }
    }

    // B437: an install's prompt waits for the app in front and its own hold was given back (InstallPrompt.Awake): the
    // page's hold, whose signing.install or signing.open can't answer until then, goes too once it is the only one left;
    // B438: so it does while an opened prompt is unanswered, which the queue's install lane awaits (signing.progress)
    // (PageYield: an app being signed holds on its own). `waiting`: the prompt still does. The page's next
    // {on: true} takes it again. Main queue.
    static func yieldPageHold(_ yield: PageYield = PageYield(), waiting: @escaping () -> Bool) {
        guard waiting() else { return }
        var y = yield
        let alone = pageHold != nil && KeepAlive.shared.holds == 1 && UIApplication.shared.applicationState == .background
        if y.step(alone: alone, at: Date()) {
            DeviceLog.say("\(Brand.name) KeepAlive: the page's hold let go, an Install prompt waits")
            pageHold?.release(); pageHold = nil
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + PageYield.poll) { yieldPageHold(y, waiting: waiting) }
    }

    // ---- F196: the progress page's Cancel (web/app/signing-client.js stopNative)

    // Bumped by signing.cancel; a signing.progress watch started before it ends (main queue only).
    static var watchCancels = 0

    // Stops the running job: its download, its signing (at the signer's next step), the IPA's serving to iOS (the
    // install server's route and listener, KeepAlive), and any signing.progress watch. The job's own call answers
    // "cancelled: Cancelled" if it hasn't answered yet. iOS's own install, once it has the whole IPA, goes on.
    static func cancel(_ c: Bridge.Call) {
        guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: the jailbreak app installs IPAs through its helper") }
        // F417: keep: the signed copy stays, for the Signing Server instead
        // F235: {tag} stops one app of the IPA queue's run (its download, signing, serving and watch), nothing else
        if let tag = c.params["tag"] as? String, !tag.isEmpty {
            return DispatchQueue.main.async { c.reply(["cancelled": SignJob.cancel(tag: tag, keep: c.params["keep"] as? Bool ?? false)], nil) }
        }
        DispatchQueue.main.async {
            watchCancels += 1
            c.reply(["cancelled": SignJob.cancelCurrent()], nil)
        }
    }

    // "12.3 MB" for a file, for the console.
    static func size(_ file: URL) -> String {
        let n = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int64
        return n.map { ByteCountFormatter.string(fromByteCount: $0, countStyle: .file) } ?? "? bytes"
    }

    // B223: the Log's "Downloaded" line with the time and rate ("Downloaded 43 MB in 1.1 s, 38.9 MB/s"), so a slow
    // download shows whether the network or iFizBox is to blame (the 15 Pro gets Safari's and a desktop curl's speed).
    static func downloaded(_ file: URL, since start: Date) -> String {
        let secs = max(Date().timeIntervalSince(start), 0.001)
        let n = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int64 ?? 0
        let rate = ByteCountFormatter.string(fromByteCount: Int64(Double(n) / secs), countStyle: .file)
        return "Downloaded \(size(file)) in \(String(format: secs < 10 ? "%.1f" : "%.0f", secs)) s, \(rate)/s"
    }

    struct Failed: LocalizedError { let text: String; var errorDescription: String? { text } } // the text, not "Sideload.Failed error 1"

    // B104: what an http:// IPA link may do (ATS keeps URLSession, and so Download, off plain http):
    //   ask       the https twin only; when it has none, the call answers "insecure: …" and the page asks
    //             (web/app/signing-client.js askInsecure, the "This Download Is Not Secure" alert)
    //   allow     the page's Install Anyway (params insecure: true): plain http over F238's PlainDownload
    //   fallback  the https twin, else plain http without asking: Re-sign of a recorded app, whose http link the user
    //             already let through when it was installed
    // https links are downloaded as before whatever the policy.
    enum HTTPPolicy { case ask, allow, fallback }
    static func httpPolicy(_ c: Bridge.Call) -> HTTPPolicy { c.params["insecure"] as? Bool == true ? .allow : .ask }

    // The same link over https (port 80 dropped), or nil when it isn't http. web/app/core/insecureipa.js httpsTwin.
    static func httpsTwin(_ url: URL) -> URL? {
        guard url.scheme?.lowercased() == "http", var c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        c.scheme = "https"
        if c.port == 80 { c.port = nil }
        return c.url
    }

    // A twin's failure that means "no https copy here" (try http, or ask), not one the http link would share.
    static func twinMissing(_ err: String) -> Bool {
        !(err.hasPrefix("cancelled:") || err.hasPrefix("too_large:") || err.hasPrefix("offline:"))
    }
    static let twinTimeout: TimeInterval = 20 // a host whose port 443 hangs (BigBoss, B58) asks sooner than Download's 60 s

    // The running part of an http link's download (the twin, then maybe PlainDownload), for the job's Cancel.
    final class HTTPChain: DebFetch {
        private let lock = NSLock()
        private var current: DebFetch?
        private(set) var cancelled = false
        func set(_ d: DebFetch) { lock.lock(); current = d; let stop = cancelled; lock.unlock(); if stop { d.cancel() } }
        func cancel() { lock.lock(); cancelled = true; let d = current; lock.unlock(); d?.cancel() }
    }

    // B262: the download's bytes once a second: a Log line ("Downloaded 120.3 of 312.0 MB (38%), 21.4 MB/s") through
    // `log` and the row's {phase: "downloading", progress, bytes, total, rate} through `event`, for download's `bytes`.
    static func downloadTicks(log: ((String) -> Void)?, event: (([String: Any]) -> Void)?) -> (Int64, Int64) -> Void {
        var meter = DownloadMeter()
        let lock = NSLock()
        return { n, total in
            lock.lock()
            let tick = meter.add(n, of: total)
            lock.unlock()
            guard let t = tick else { return }
            log?(t.line)
            event?(t.event)
        }
    }

    @discardableResult
    static func download(_ url: URL, http: HTTPPolicy = .ask, emit: @escaping (String, Double) -> Void,
                         bytes: ((Int64, Int64) -> Void)? = nil, answer: ((WaitingIPA.Answer) -> Void)? = nil,
                         done: @escaping (Result<URL, Error>) -> Void) -> DebFetch {
        let file = SignBridge.work.appendingPathComponent("\(SignBridge.token())-in.ipa")
        let progress = { (p: Double) in emit("downloading", p) }
        // R49: KeepAlive (silent audio, mixed with others) while the IPA downloads. Without it iOS 27 suspended
        // iFizBox 16 s after the user left it, and on return the download failed ("The network connection was
        // lost"); with it, the download carries on in the background at full speed, as Safari's does.
        KeepAlive.shared.begin()
        let released = Once()
        let finished = { (err: String?) in
            if released.first() { KeepAlive.shared.end() }
            if let e = err { try? FileManager.default.removeItem(at: file); return done(.failure(Failed(text: e))) }
            SignBridge.queue.async { done(.success(file)) }
        }
        // F400: the answer's headers, and whether it came over plain http
        let over = { (plain: Bool) -> ([String: String]) -> Void in { (h: [String: String]) -> Void in answer?(WaitingIPA.Answer(headers: h, plain: plain)) } }
        guard let twin = httpsTwin(url) else {
            return Download.start(url, to: file, max: SignBridge.maxIPA, progress: progress, bytes: bytes, answer: over(false), done: finished)
        }
        if http == .allow {
            DeviceLog.say("[sideload] plain http download (Install Anyway): " + url.absoluteString)
            return PlainDownload.start(url, to: file, max: SignBridge.maxIPA, progress: progress, bytes: bytes, answer: over(true), done: finished)
        }
        let chain = HTTPChain()
        chain.set(Download.start(twin, to: file, max: SignBridge.maxIPA, timeout: twinTimeout, progress: progress, bytes: bytes,
                                 answer: over(false)) { err in
            guard let e = err else { return finished(nil) }
            if chain.cancelled || !twinMissing(e) { return finished(e) }
            DeviceLog.say("[sideload] no https twin for \(url.absoluteString) (\(e))")
            guard http == .fallback else {
                return finished("insecure: \(url.host ?? url.absoluteString) offers this IPA only over plain http, without encryption")
            }
            chain.set(PlainDownload.start(url, to: file, max: SignBridge.maxIPA, progress: progress, bytes: bytes, answer: over(true), done: finished))
        })
        return chain
    }

    // Signs `input` (deleted after), serves it on the local HTTP server and opens the itms-services link (the
    // manifest from `servers.manifest`), or, for iFizBox's own call (`servers.host`), uploads it there. `opened`
    // gets the result once iOS has been handed the link; `served` once iOS has fetched the whole IPA (or it expired
    // unfetched: false). Runs on SignBridge.queue.
    // iFizBox's own update: upload the IPA signed here to the server, which holds it for its 10 minutes and answers the
    // itms-services link; then iOS installs from the server, unaffected by iFizBox closing.
    // B394: the same IPA handed over again (Try Again, or the update started again) while the link of the last upload
    // still lives opens that link: iOS may still take it, and a second copy on the server would only be a duplicate.
    static func hostAndOpen(_ output: URL, server: String, app: SignedApp, record: SignedRecord, job: SignJob? = nil,
                            log: ((String) -> Void)? = nil, opened: @escaping (Result<(SignedApp, SignedRecord), Error>) -> Void, served: ((Bool) -> Void)?,
                            serving: (() -> Void)? = nil, // B439: gives the caller's hold back while the link waits for the app in front
                            phase: ((String) -> Void)? = nil) { // B424: "uploading", then "handoff" (the link going to iOS)
        let hand = { (h: CloseForUpdate.Hosted) in
            phase?("handoff")
            awaitOwnUpdate(h.record) // B822: recorded by the new copy, not while iOS still asks "Install?"
            // B178: iFizBox closes itself once iOS has begun the download, with no notification (the progress page says so)
            CloseForUpdate.inFront(idle: serving) {
                guard h.age < h.life - CloseForUpdate.reuseSpare else { // came back too late
                    opened(.failure(Failed(text: "server: the install link expired while \(Brand.name) was in the background. Try again.")))
                    served?(false)
                    return
                }
                UIApplication.shared.open(h.link)
                CloseForUpdate.afterPrompt(h, app: app)
                opened(.success((app, record)))
                served?(true)
            }
        }
        DispatchQueue.main.async {
            if let h = CloseForUpdate.reusable(record, server: server) {
                try? FileManager.default.removeItem(at: output)
                job?.end()
                if job?.cancelled == true { opened(.failure(SignJob.cancelledError)); served?(false); return }
                log?("\(app.name) is already on \(server) from the last try: asking iOS again, nothing uploaded")
                hand(h)
                return
            }
            // The Worker (worker/src/index.js) doesn't open the IPA: the app says what it is. B215: sent in parts (HostUpload).
            phase?("uploading")
            log?("Uploading to \(server)/sign/host (\(app.name) replaces this app, so iOS installs it from the server)")
            let upload = HostUpload(output, server: server, app: app) { res in
                try? FileManager.default.removeItem(at: output)
                job?.end()
                if job?.cancelled == true { opened(.failure(SignJob.cancelledError)); served?(false); return } // F196
                let json: [String: Any]
                switch res {
                case .failure(let e): opened(.failure(e)); served?(false); return
                case .success(let j): json = j
                }
                guard let link = (json["itms"] as? String).flatMap({ URL(string: $0) }) else {
                    opened(.failure(Failed(text: "server: it gave no install link"))); served?(false)
                    return
                }
                // B83: the link's status route, which says what iOS has asked the server for (CloseForUpdate)
                let status = (json["manifest"] as? String).flatMap { m in
                    m.hasSuffix("/manifest.plist") ? URL(string: String(m.dropLast("manifest.plist".count)) + "status") : nil
                }
                let h = CloseForUpdate.Hosted(link: link, status: status, record: record, server: server, at: Date(),
                                              life: (json["expiresIn"] as? Double) ?? 600)
                DispatchQueue.main.async {
                    CloseForUpdate.hosted = h
                    hand(h)
                }
            }
            job?.onCancel { upload.cancel() } // F196
            upload.start()
        }
    }

    static func signAndOpen(_ input: URL, url: String, id: SecIdentity, profile: Profile, options: SignOptions, servers: Servers,
                            emit: @escaping (String, Double) -> Void, log: ((String) -> Void)? = nil, job: SignJob? = nil,
                            opened: @escaping (Result<(SignedApp, SignedRecord), Error>) -> Void,
                            served: ((Bool) -> Void)? = nil, serving: (() -> Void)? = nil, step: ((String, Double) -> Void)? = nil,
                            sha256: String? = nil) {
        let tok = SignBridge.token()
        let output = SignBridge.work.appendingPathComponent("\(tok).ipa")
        defer { try? FileManager.default.removeItem(at: input) }
        let app: SignedApp, identity: KeychainIdentity, used: Profile // B502a: the profile it was signed with
        do {
            identity = try KeychainIdentity(id)
            if let log = log {
                let cert = try? Certificate(der: identity.certificate)
                log("Certificate: \(cert?.commonName ?? "?") (team \(cert?.team ?? profile.team))")
                log("Profile: \(profile.name), \(profile.kind.rawValue), app ID \(profile.appID)"
                    + (profile.expires.map { ", expires \(ISO8601DateFormatter().string(from: $0))" } ?? ""))
            }
            if let p = profile.problem(with: identity.certificate) { throw p }
            // F236: a profile without this iPhone fails here with what to do, not later with iOS's "integrity" alert
            let device = PhoneID.check(profile)
            log?("This iPhone in the profile: \(device.state.rawValue) (\(device.count) devices listed)")
            if let p = DeviceCheck.problem(device) { throw p }
            try job?.check() // F196: Cancel while it downloaded
            let signer = IPASigner(profile: profile, identity: identity)
            signer.options = options
            if let job = job { signer.stop = { job.cancelled } }
            if let log = log { let nslog = signer.log; signer.log = { nslog($0); log($0) } }
            if servers.host != nil { signer.level = 6 } // R41: uploaded to the server: small beats fast
            signer.installedAppID = { installedAppID($0, log: log) } // B138: an update keeps its App ID
            app = try signer.sign(input, to: output) { emit($0, $1) }
            used = signer.profile
            log?("Signed \(options.shownName(app.name)) \(app.version) as \(app.bundleID), \(Sideload.size(output))")
            try job?.check()
        } catch {
            try? FileManager.default.removeItem(at: output)
            IPAFetch.damaged(error, source: url, tweaks: options.tweaks != nil, log: log) // F400
            opened(.failure(error)); served?(false)
            return
        }
        let record = SignedRecord(bundleID: app.bundleID, originalBundleID: app.originalBundleID, name: app.name,
                                  version: app.version, url: url, signed: Date(),
                                  expires: used.signatureExpiry(certificate: identity.certificate), options: options.stored,
                                  appID: app.appID, signer: app.stamp, // B259
                                  sha256: keepOriginal(input, app: app, source: url, sha256: sha256, log: log), // F343
                                  certSerial: app.certSerial, // F458
                                  extensionAppIDs: app.extensionAppIDs) // F463c
        // B512: its App ID is taken while it installs, before there is a record to say so
        let claim: UUID?
        do { claim = used.pinsBundleID ? try FreeAppID.claims.add(record) : nil } catch {
            try? FileManager.default.removeItem(at: output)
            dropOriginal(app.bundleID, sha256: record.sha256)
            opened(.failure(error)); served?(false)
            return
        }
        // F343: an install that fails drops the IPA staged for it; the one kept before stays
        let answered = { (r: Result<(SignedApp, SignedRecord), Error>) in
            FreeAppID.claims.release(claim) // B512: installed (recorded by now) or failed
            if case .failure = r { SignBridge.queue.async { dropOriginal(app.bundleID, sha256: record.sha256) } }
            else if !servers.local { emit("prompt", 0) } // B424: iOS has the link; Re-sign All waits here
            opened(r)
        }
        if servers.local { // installd through the built-in VPN (phase "here"), not iOS's own install
            installHere(output, app: app, record: record, emit: emit, log: log, job: job, opened: answered, served: served, step: step)
            return
        }
        if let host = servers.host { // B64: this call's own choice, made when it started
            hostAndOpen(output, server: host, app: app, record: record, job: job, log: log, opened: answered, served: served,
                        serving: serving, phase: { emit($0, 0) })
            return
        }
        emit("handoff", 0) // B424: iOS gets the install link next; its own progress is signing.progress's
        serveAndOpen(output, server: servers.manifest, app: app, record: record, log: log, job: job, opened: answered, served: served,
                     serving: serving)
    }

    // The "This iPhone" route (Servers.local): `output` (deleted after) goes to installd through the built-in VPN, AFC upload then
    // installation_proxy (IDevice.install). Progress is the page's "here" phase ("Installing on this iPhone", apart from
    // "Downloading"): connected 2%, the upload up to 30%, then installd's own percentage. Every step has a time limit
    // (IDevice.Limit), so a phone that stops answering ends the install with an error instead of a page left waiting. `opened` and `served` get the result once installd has installed it, so the
    // signing.progress that follows finds the app there. iFizBox itself: installd ends this process while it installs,
    // so its record is kept first.
    static func installHere(_ output: URL, app: SignedApp, record: SignedRecord, emit: ((String, Double) -> Void)?,
                            log: ((String) -> Void)?, job: SignJob?, opened: @escaping (Result<(SignedApp, SignedRecord), Error>) -> Void,
                            served: ((Bool) -> Void)?, step: ((String, Double) -> Void)? = nil) {
        // B111: `step` (the IPA queue's signing.open) gets each step's own fraction: "copying" (the AFC upload's bytes
        // sent) then "installing" (installd's percent), so the run's row shows them and no "iOS prompt" step
        let isSelf = app.bundleID == Bundle.main.bundleIdentifier
        IDevice.ilog("This iPhone: \(app.bundleID) \(app.version), \(Sideload.size(output))")
        // F447: Connect Through's choice. B613: LocalDevVPN left the App Store, so its route is the Clash loopback module
        let way = "\(LocalVPN.viaApp ? "Clash" : LocalVPN.routeName) (\(IDevice.address))"
        log?("Using this iPhone's own install route through \(way); nothing goes to a Signing Server")
        emit?("here", 0)
        let hostBefore = SignedRecords.only(records(), bundleID: app.bundleID) // B822: read before either save below
        if isSelf {
            UserDefaults.standard.removeObject(forKey: "ifizbox.ownUpdate") // B822: an older, cancelled update's record
            saveRecords(SignedRecords.adding(record, to: records()))
            log?("\(app.name) replaces this app: it closes once iOS has the new one, so iOS can finish; open it again once it's done")
            // B124: installd ends this process mid-install, so the icon badge stops counting this update now
            BackgroundCheck.selfHandedOff(ids: [app.bundleID, app.originalBundleID], version: app.version)
        }
        // F576: the host of this guest (LiveContainer) goes down with its install too, so its record is kept first and the
        // next launch's checkRenewResult finds the new profile's expiry; a failed install puts the old record back.
        let hosted = !isSelf && HostBundle.isHostID(app.bundleID) && HostBundle.bundle(for: app.bundleID) != nil
        if hosted { saveRecords(SignedRecords.adding(record, to: records())) }
        // B159/B173: iOS 17.4+ installd waits for this copy to go instead of ending it (installation_proxy's Complete
        // never comes while iFizBox runs), so iFizBox closes itself once installd accepted the install (its first
        // status, SelfCloseClock): the call answers first (the page follows signing.selfUpdate to "Closing iFizBox"),
        // then CloseForUpdate.hereReady exits, with a backstop off the main queue.
        let closer: HereClose? = isSelf ? HereClose(job: job, log: log) { why in
            IDevice.ilog("This iPhone: \(why); closing \(Brand.name) so installd can finish")
            log?("iOS has the new \(app.name) (\(why)): closing \(Brand.name) so iOS can finish installing it")
            SignBridge.queue.async { opened(.success((app, record))); served?(true) }
            let spare = CloseForUpdate.restoreSpare // read before the close clears what is owed
            DispatchQueue.main.async { CloseForUpdate.hereReady() }
            CloseForUpdate.exitBackstop("This iPhone self-update", after: CloseForUpdate.backstop + spare)
        } : nil
        if isSelf { DispatchQueue.main.async { CloseForUpdate.hereBegan(app: app) } }
        DispatchQueue.main.async { KeepAlive.shared.begin(); IDevice.AppFront.watch() }
        HereLane.run { // F359: up to HereLane.width at once (SignBridge.swift)
            let result: Result<Void, Error>
            var held = true // KeepAlive
            do {
                try job?.check()
                log?("Connecting to iOS to copy the signed IPA (\(Sideload.size(output)))")
                // B246: the bundle ID and version let a dropped connection ask iOS for the app instead of failing
                try IDevice.install(output, bundleID: app.bundleID, version: app.version, cancelled: { job?.cancelled == true },
                                    note: { log?($0) }) { st in
                    switch st {
                    case .airplane: emit?("airplane", 0); step?("airplane", 0)
                    case .offCellular: emit?("offCellular", 0); step?("offCellular", 0)
                    case .airplaneOff: emit?("airplaneOff", 0); step?("airplaneOff", 0)
                    case .appWait(let p): // B423: paused, iOS may suspend the app (held: once each way)
                        if p == .over { if !held { held = true; KeepAlive.shared.begin() } }
                        else if held { held = false; KeepAlive.shared.end() }
                        if p == .app { emit?("appWait", 0); step?("appWait", 0) }
                        if p == .network { emit?("networkWait", 0); step?("networkWait", 0) }
                    case .connected: emit?("here", 0.02); step?("connecting", 0) // connected; the copy starts with its first chunk
                    case .upload(let p): emit?("here", 0.02 + p * 0.28); step?("copying", p); if p >= 1 { closer?.copied() }
                    case .install(let p): emit?("here", 0.301 + p * 0.699); step?("installing", p); closer?.installd(p)
                    }
                }
                result = .success(())
            } catch { result = .failure(error) }
            try? FileManager.default.removeItem(at: output)
            DispatchQueue.main.async { KeepAlive.shared.end() }
            SignBridge.queue.async {
                job?.end()
                // B159: iFizBox already answered and is closing; installd's late answer changes nothing
                if closer?.end() == true { return }
                if isSelf { DispatchQueue.main.async { CloseForUpdate.hereEnded() } }
                switch result {
                case .failure(let e):
                    var text = (e as? IDevice.Failure)?.errorDescription ?? SignBridge.text(e)
                    // B138: installd's error 15 (another App ID than the installed copy) in plain words
                    if AppIDMatch.isMismatch(text) {
                        IDevice.ilog("This iPhone: \(app.bundleID) refused by installd: \(text)")
                        text = "appid_mismatch: " + AppIDMatch.installdText(name: app.name)
                    }
                    IDevice.ilog("This iPhone: \(app.bundleID) failed: \(text)")
                    log?("This iPhone's install failed: \(text)")
                    // F576, B822: what was recorded before this install comes back (nothing, for a first one)
                    if hosted || isSelf { saveRecords(records().filter { $0.bundleID != app.bundleID } + hostBefore) }
                    opened(.failure(job?.cancelled == true ? SignJob.cancelledError : Failed(text: text))); served?(false)
                case .success:
                    IDevice.ilog("This iPhone: \(app.bundleID) installed")
                    log?("iOS installed \(app.name) \(app.version)")
                    if !isSelf { saveRecords(SignedRecords.adding(record, to: records())) }
                    reschedule()
                    if !isSelf { IPAFetch.installed(record) } // F400
                    if !isSelf { BackgroundCheck.appHandedOff(ids: [record.bundleID, record.originalBundleID], version: record.version) } // B264
                    opened(.success((app, record))); served?(true)
                }
            }
        }
    }

    // F77: the second half of signAndOpen, for an IPA signed already (My IPAs' signed copy): serves `output` (deleted
    // after) on the local HTTP server, records it and opens the itms-services link with `server`'s manifest.
    // F196: `job` (signing.install's, library.install's) stays the one signing.cancel stops until iOS has fetched the
    // IPA or the link expired; Cancel then stops serving it at once and releases KeepAlive.
    static func serveAndOpen(_ output: URL, server remote: String, app: SignedApp, record: SignedRecord, log: ((String) -> Void)? = nil,
                             job: SignJob? = nil, opened: @escaping (Result<(SignedApp, SignedRecord), Error>) -> Void,
                             served: ((Bool) -> Void)? = nil, serving: (() -> Void)? = nil) {
        let ipaPath = "/\(SignBridge.token())/app.ipa"
        let server = InstallServer.plain
        server.start { res in
            switch res {
            case .failure(let e):
                try? FileManager.default.removeItem(at: output)
                opened(.failure(Failed(text: "server: \(e.localizedDescription)"))); served?(false)
            case .success:
                if job?.cancelled == true { // F196: Cancel while the server started
                    try? FileManager.default.removeItem(at: output)
                    opened(.failure(SignJob.cancelledError)); served?(false)
                    return
                }
                guard var q = URLComponents(string: remote + "/sign/manifest") else {
                    try? FileManager.default.removeItem(at: output)
                    opened(.failure(Failed(text: noServer))); served?(false)
                    return
                }
                q.queryItems = [URLQueryItem(name: "bundleid", value: app.bundleID), URLQueryItem(name: "version", value: app.version),
                                URLQueryItem(name: "title", value: app.name),
                                // port and path, not the URL: proxies refuse queries holding "http://127.0.0.1"
                                URLQueryItem(name: "port", value: String(server.port)),
                                URLQueryItem(name: "path", value: String(ipaPath.dropFirst()))]
                let link = InstallManifest.itmsURL(manifest: q.url!.absoluteString)
                log?("Serving the IPA at http://127.0.0.1:\(server.port)\(ipaPath)")
                log?("Manifest: \(q.url!.absoluteString)")
                // B30: iOS shows nothing at all when it can't load the manifest, so fetch it first, here.
                checkManifest(q.url!, job: job) { failure in
                    if job?.cancelled == true {
                        try? FileManager.default.removeItem(at: output)
                        opened(.failure(SignJob.cancelledError)); served?(false)
                        return
                    }
                    if let text = failure {
                        log?(String(text.dropFirst("no_manifest: ".count)))
                        try? FileManager.default.removeItem(at: output)
                        opened(.failure(Failed(text: text))); served?(false)
                        return
                    }
                    log?(ManifestCheck.okLine(host: ManifestCheck.host(of: q.url!)))
                    serveChecked(output, server: server, remote: remote, ipaPath: ipaPath, link: link, app: app, record: record, log: log,
                                 job: job, opened: opened, served: served, serving: serving)
                }
            }
        }
    }

    // B30: GET the exact manifest URL iOS will be handed (ManifestCheck.timeout); calls back on SignBridge.queue
    // with nil when it is a manifest iOS can read, else the page's error ("no_manifest: ..."). Cancel (`job`) ends
    // the request at once; the caller sees job.cancelled.
    static func checkManifest(_ url: URL, job: SignJob? = nil, done: @escaping (String?) -> Void) {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: ManifestCheck.timeout)
        req.httpMethod = "GET"
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = ManifestCheck.timeout
        cfg.timeoutIntervalForResource = ManifestCheck.timeout
        cfg.waitsForConnectivity = false
        let session = URLSession(configuration: cfg)
        let task = session.dataTask(with: req) { data, resp, error in
            session.finishTasksAndInvalidate()
            let status = (resp as? HTTPURLResponse)?.statusCode
            let text = ManifestCheck.problem(status: status, body: data, error: error).map {
                ManifestCheck.errorText(host: ManifestCheck.host(of: url), reason: $0, reached: error == nil && status != nil)
            }
            SignBridge.queue.async { done(text) }
        }
        job?.onCancel { task.cancel() }
        task.resume()
    }

    // The rest of serveAndOpen once the manifest checked out (B30): serve the IPA, hand iOS the link, and record it
    // once iOS has fetched it in full (B822: iOS 27 never says whether it has the app, and a Cancel on its prompt fetches
    // nothing, so until then whatever was recorded before stays).
    private static func serveChecked(_ output: URL, server: InstallServer, remote: String, ipaPath: String, link: String, app: SignedApp,
                                     record: SignedRecord, log: ((String) -> Void)?, job: SignJob?,
                                     opened: @escaping (Result<(SignedApp, SignedRecord), Error>) -> Void,
                                     served: ((Bool) -> Void)?, serving: (() -> Void)?) {
        let once = Once()
        let hold = InstallPrompt.Awake(bundleID: app.bundleID, name: app.name) // B435: KeepAlive
        let fallback = HostFallback(hold: hold) // B89
        hold.start()
        serving?() // B437: the caller's own hold, not needed beside this one
        // B29: the bundle ID iOS is told to install (the manifest's, the signed Info.plist's) and what the
        // server sends, in the install log; the server's lines reach the page through signing.progress.
        InstallLog.reset(app.bundleID)
        Handoff.reset(app.bundleID)
        log?("Bundle ID: \(app.bundleID)" + (app.bundleID == app.originalBundleID ? "" : " (the app's own: \(app.originalBundleID))")
             + ", version \(app.version); serving \(Sideload.size(output))")
        let bid = app.bundleID
        let iosLink = URL(string: link)!
        // B85: any line from the IPA's route is iOS asking for it: Install was tapped (InstallPrompt.heard)
        let serverLog = { (s: String) in InstallPrompt.heard(bid, hold: hold); InstallLog.say(bid, s) }
        let end = { (ok: Bool) in
            guard once.first() else { return }
            fallback.finish() // B89
            hold.end() // B435
            InstallPrompt.end(bid, link: iosLink)
            job?.end()
            if ok {
                SignBridge.queue.async { // B822
                    if bid == Bundle.main.bundleIdentifier { UserDefaults.standard.removeObject(forKey: "ifizbox.ownUpdate") }
                    saveRecords(SignedRecords.adding(record, to: records()))
                    reschedule()
                    BackgroundCheck.appHandedOff(ids: [record.bundleID, record.originalBundleID], version: record.version) // B264
                }
            } else {
                InstallLog.say(bid, "iOS didn't fetch the whole IPA within 15 minutes; it is no longer served"); server.remove(ipaPath)
                SignBridge.queue.async { dropOriginal(bid, sha256: record.sha256) }
            }
            // B29: served: the route stays for the grace too. iOS's installer may ask again for parts, and
            // a route removed the moment one request reached the last byte answered those with 404.
            SignBridge.queue.asyncAfter(deadline: .now() + servedGrace) {
                if ok { server.remove(ipaPath) }
                try? FileManager.default.removeItem(at: output)
                hold.over()
            }
            served?(ok)
        }
        var route = InstallServer.Route(type: "application/octet-stream", body: .file(output), log: serverLog,
                                        onServed: { serverLog("The whole IPA is sent to iOS"); Handoff.served(bid); end(true) })
        // B89: iOS froze iFizBox while it served: the IPA goes to the Signing Server too, and iOS gets that link
        let note = { (s: String) in InstallLog.say(bid, s) }
        route.note = note
        route.onFrozen = { f in
            // B435: iOS suspended the app because its hold was given back: the listener is made again, nothing to upload
            if hold.slept(from: f.from) { return note("\(Brand.name) slept after the Install prompt; \(app.name) is still served here") }
            SignBridge.queue.asyncAfter(deadline: .now() + frozenGrace) {
                guard !server.asked(ipaPath, since: f.to) else {
                    return note("iOS asked for the IPA again after the freeze; it stays served here")
                }
                hostAfterFreeze(output, remote: remote, app: app, state: fallback, job: job, note: note) { ok in
                    if ok { Handoff.served(bid) }
                    end(ok)
                }
            }
        }
        server.serve(ipaPath, route)
        // F196: Cancel: no more serving, no minute's grace, the listener ends when nothing else is served.
        job?.onCancel {
            guard once.first() else { return }
            InstallPrompt.end(bid, link: iosLink)
            log?("Cancelled: the IPA is no longer served")
            server.cancel(ipaPath)
            SignBridge.queue.async {
                try? FileManager.default.removeItem(at: output)
                hold.over()
                dropOriginal(bid, sha256: record.sha256)
            }
            served?(false)
        }
        // B89: an IPA handed to the Signing Server after a freeze ends by that copy's status instead
        // B435: wall clock: the app may sleep meanwhile
        SignBridge.queue.asyncAfter(wallDeadline: .now() + 15 * 60) { if !fallback.hosting { end(false) } }
        DispatchQueue.main.async {
            log?("Handing iOS the install link; it asks \"Install \(app.name)?\"")
            // B85: once iFizBox is in front (an earlier app's prompt answered), and again when iOS drops it
            InstallPrompt.open(iosLink, bundleID: bid, name: app.name, hold: hold) { _ in
                if job?.cancelled == true { opened(.failure(SignJob.cancelledError)) } else { opened(.success((app, record))) }
            }
        }
    }

    // iOS's own install progress for an app, until it is done: at most 15 minutes, or 45 s with no progress seen.
    // B312: {busy: true | false} while iOS is installing the same bundle ID for another app; fails "install_busy: …"
    // (or "install_stalled: …") when the install iOS shows sits still for `stuckQuiet` before iOS has our IPA.
    // B29: meanwhile the install server's lines for it (InstallLog) go to the page's console as {log} events.
    static func progress(_ c: Bridge.Call) {
        guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: not in the jailbreak app") }
        guard let bid = c.params["bundleId"] as? String, !bid.isEmpty else { return Apt.reply(c, nil, "bad_request: bundleId") }
        DispatchQueue.main.async { InstallLog.attach(bid) { c.emitOnMain([["log": $0]]) } }
        // F235: the IPA queue waits longer for the Install tap (`wait` seconds) and stops one app's watch by its `tag`
        let wait = max(45, min(c.params["wait"] as? Double ?? 45, 15 * 60))
        let tag = (c.params["tag"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        watch(bid, ask: wait, tag: tag, onProgress: { c.emitOnMain([["phase": "installing", "progress": $0]]) },
              // B200: iOS has every byte: the page's queue counts the app as handed off and starts the next one
              onServed: { c.emitOnMain([["served": true]]) },
              // B312: another install of this bundle ID is running (SideDrop re-signing it): the row says so
              onBusy: { on in
                  if on { InstallLog.say(bid, "iOS is already installing \(bid) for another app; waiting for it to finish") }
                  c.emitOnMain([["busy": on]])
              },
              lost: { seen, away in
            // B76: a false here after a handoff is iFizBox losing sight of iOS's install, not iOS refusing it
            // (B85: a prompt the user dismissed is neither)
            !InstallPrompt.dismissed(bid) && Handoff.lostSight(served: Handoff.wasServed(bid), away: away, seen: seen)
        }, stuck: { busy in
            // B312: iOS's install went quiet before iOS had our IPA: end the row with why, not a page left spinning
            DispatchQueue.main.async {
                let text = busy
                    ? "install_busy: iOS is already installing \(bid) for another app, and it hasn't moved for \(Int(stuckQuiet)) seconds. Wait for it to finish, then install it again"
                    : "install_stalled: iOS didn't install \(bid): its install hasn't moved for \(Int(stuckQuiet)) seconds"
                DeviceLog.say("\(Brand.name) install \(bid): " + text)
                c.emit([["log": text]])
                InstallLog.detach(bid)
                Apt.reply(c, nil, text)
            }
        }) { installed, handedOff in
            DispatchQueue.main.async {
                // B85: a dismissed prompt ends that app's watch, and the run moves on (dismissed: true). B91: it stays
                // served (and hosted after a freeze), so the row's Try Again (signing.reprompt) can ask iOS again; the
                // tag's Stop or Cancel, or the 15-minute expiry, ends it
                let dismissed = installed == false && InstallPrompt.dismissed(bid)
                // B85: what the watch saw, so a row that ends wrong says why
                // F400: iOS took this IPA and has the app (an older copy of it alone doesn't count): nothing to keep for a retry
                if installed == true, Handoff.wasServed(bid) {
                    SignBridge.queue.async { if let r = records().first(where: { $0.bundleID == bid }) { IPAFetch.installed(r) } }
                }
                let seen = "Install watch ended: installed \(installed.map { String($0) } ?? "unknown")"
                    + (handedOff ? " (handed off to iOS)" : "") + (dismissed ? " (prompt dismissed)" : "")
                    + "; " + InstallPrompt.summary(bid) + ", IPA fetched in full \(Handoff.wasServed(bid) ? "yes" : "no")"
                DeviceLog.say("\(Brand.name) install \(bid): " + seen)
                c.emit([["log": seen]])
                InstallLog.detach(bid)
                Apt.reply(c, ["installed": installed.map { $0 as Any } ?? NSNull(), "handedOff": handedOff, "dismissed": dismissed], nil)
            }
        }
    }

    // B29: how long a fully fetched IPA stays served (and KeepAlive held) for iOS's late or repeated requests.
    static let servedGrace: TimeInterval = 120

    // ---- B89: the Signing Server's copy when iOS froze iFizBox mid-serve (InstallServer's heartbeat)
    //
    // iOS 27 can suspend iFizBox while it serves an IPA, and its listening socket stays shut: iOS's installer, sent to
    // 127.0.0.1, says "Unable to Install". Once iFizBox runs again (woken, or opened), and iOS hasn't asked for the IPA
    // within `frozenGrace` of that, the signed IPA goes up to the call's Signing Server (POST /sign/host, as iFizBox's
    // own update does). B91: no new prompt opens by itself (the user may have tapped Cancel, which iFizBox can't tell
    // from the freeze): InstallPrompt.rehost makes the row's Try Again (signing.reprompt) hand iOS the server's link.
    // iOS then installs from the server whether iFizBox is frozen again or not; its GET status says when iOS has the
    // whole IPA. The local route stays served meanwhile. Once per IPA.

    static let frozenGrace: TimeInterval = 5
    static let hostedLimit: TimeInterval = 10 * 60 // the Worker keeps a hosted IPA this long

    // One IPA's fallback: begun once, never after the IPA ended (served, expired, cancelled). Any queue.
    final class HostFallback {
        private let lock = NSLock()
        private var begun = false, ended = false, up = false
        let hold: InstallPrompt.Awake // B435: stays held while the upload runs
        init(hold: InstallPrompt.Awake) { self.hold = hold }
        var hosting: Bool { lock.lock(); defer { lock.unlock() }; return up }
        var over: Bool { lock.lock(); defer { lock.unlock() }; return ended }
        func begin() -> Bool {
            lock.lock(); defer { lock.unlock() }
            if begun || ended { return false }
            begun = true; up = true
            return true
        }
        func dropped() { lock.lock(); up = false; lock.unlock() } // the upload failed: the local timer ends it again
        func finish() { lock.lock(); ended = true; lock.unlock() }
    }

    // Uploads a copy of `output` (the local route keeps the original) and hands iOS the server's link; `done(true)` once
    // the server says iOS has the whole IPA, `done(false)` when its copy expired unfetched. Not called back on a Cancel
    // (the job's own onCancel ends the IPA) or when the upload failed (the local route's 15 minutes go on).
    static func hostAfterFreeze(_ output: URL, remote: String, app: SignedApp, state: HostFallback, job: SignJob?,
                                note: @escaping (String) -> Void, done: @escaping (Bool) -> Void) {
        guard job?.cancelled != true, state.begin() else { return }
        let bid = app.bundleID
        note("iOS hasn't asked for \(app.name) since the freeze; uploading it to \(remote)/sign/host so iOS can install "
             + "it from there")
        let copy = SignBridge.work.appendingPathComponent("\(SignBridge.token())-host.ipa")
        do { try FileManager.default.copyItem(at: output, to: copy) } catch {
            state.dropped()
            return note("Couldn't copy the IPA for the upload (\(error.localizedDescription)); it stays served here only")
        }
        state.hold.uploading(true)
        uploadHosted(copy, server: remote, app: app) { res in
            state.hold.uploading(false)
            try? FileManager.default.removeItem(at: copy)
            switch res {
            case .failure(let e):
                state.dropped()
                note("The upload failed (\(e.localizedDescription)); the IPA stays served here only")
            case .success(let (hosted, status)):
                if state.over || job?.cancelled == true { return } // iOS got it here meanwhile, or Cancel
                // B91: no prompt by itself: the user's tap (signing.reprompt) opens the server's link
                InstallPrompt.rehost(bid, link: hosted)
                guard let status = status else {
                    note("The server gave no status route: \(Brand.name) can't tell when iOS has the IPA")
                    return SignBridge.queue.asyncAfter(deadline: .now() + hostedLimit) { done(false) }
                }
                pollHosted(status, bundleID: bid, since: Date(), started: false, job: job, state: state) { finished, started in
                    if started && !finished { return note("iOS is fetching \(app.name) from the Signing Server") }
                    InstallPrompt.end(bid, link: hosted)
                    if job?.cancelled == true || state.over { return }
                    note(finished ? "iOS has the whole IPA (from the Signing Server)"
                         : "iOS didn't fetch the Signing Server's copy within \(Int(hostedLimit / 60)) minutes")
                    done(finished)
                }
            }
        }
    }

    // POST /sign/host (worker/src/index.js): the itms-services link and its status route. On SignBridge.queue.
    static func uploadHosted(_ file: URL, server: String, app: SignedApp, done: @escaping (Result<(URL, URL?), Error>) -> Void) {
        HostUpload(file, server: server, app: app) { res in // B215: in parts
            let result: Result<(URL, URL?), Error>
            switch res {
            case .failure(let e): result = .failure(e)
            case .success(let json):
                if let link = (json["itms"] as? String).flatMap({ URL(string: $0) }) {
                    let status = (json["manifest"] as? String).flatMap { m in
                        m.hasSuffix("/manifest.plist") ? URL(string: String(m.dropLast("manifest.plist".count)) + "status") : nil
                    }
                    result = .success((link, status))
                } else {
                    result = .failure(Failed(text: "server: it gave no install link"))
                }
            }
            SignBridge.queue.async { done(result) }
        }.start()
    }

    // Polls the hosted link's GET status every 2 s: `step(false, true)` once when iOS begins fetching, then
    // `step(true, _)` when it has the whole IPA or `step(false, false)` after `hostedLimit`. Stops on Cancel or once the
    // IPA ended. On SignBridge.queue.
    private static func pollHosted(_ url: URL, bundleID bid: String, since: Date, started: Bool, job: SignJob?, state: HostFallback,
                                   step: @escaping (Bool, Bool) -> Void) {
        if job?.cancelled == true || state.over { return step(false, false) }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            let marks = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any]
            let ok = (resp as? HTTPURLResponse)?.statusCode == 200
            SignBridge.queue.async {
                if ok, marks?["finished"] as? Bool == true { return step(true, true) }
                let now = ok && marks?["started"] as? Bool == true
                if now && !started {
                    InstallPrompt.heard(bid, hold: state.hold) // the prompt was answered with Install
                    step(false, true)
                }
                if Date().timeIntervalSince(since) > hostedLimit { return step(false, false) }
                SignBridge.queue.asyncAfter(deadline: .now() + 2) {
                    pollHosted(url, bundleID: bid, since: since, started: started || now, job: job, state: state, step: step)
                }
            }
        }.resume()
    }

    // F155: the progress page's "Open <app>" once iOS says it installed it. False when iOS refuses (or lacks the call).
    static func openApp(_ c: Bridge.Call) {
        guard let bid = c.params["bundleId"] as? String, !bid.isEmpty else { return Apt.reply(c, nil, "bad_request: bundleId") }
        DispatchQueue.main.async { Apt.reply(c, ["opened": Workspace.open(bid)], nil) }
    }

    // B28: once progress was seen, a nil read doesn't end the watch at once: iOS drops the progress object for a moment
    // between its download and install steps (big IPAs), and an update's old app (or a new one's placeholder) answers
    // isInstalled true all along. Only nil for `nilGrace` seconds in a row ends it (`nilGraceDone` once it reached 100%).
    static let nilGrace: TimeInterval = 6, nilGraceDone: TimeInterval = 1.5

    // B312: how long the install iOS shows may sit still, before iOS has our whole IPA, before the watch ends with why.
    static let stuckQuiet: TimeInterval = 60

    // nil: the private API isn't there, so it can't be told.
    // B76: `lost(seen, away)` is asked before a false is answered: true turns it into (nil, handedOff: true), as iFizBox
    // lost sight of the install (it went to the background during the watch: `away`), it didn't see iOS refuse it.
    // B200: `onServed` once, when iOS has fetched the whole IPA (Handoff.wasServed), while the watch goes on.
    // B312: `onBusy(true)` when iOS already shows an install of this bundle ID before it has our IPA (another app, such
    // as SideDrop re-signing every app, is installing it), `onBusy(false)` once that install ends and the watch starts
    // over for ours. `stuck(busy)` ends the watch (instead of `finish`) when the install iOS shows hasn't moved for
    // `stuckQuiet` seconds while iOS still hasn't fetched our IPA (after that the row is handed off anyway, B200).
    static func watch(_ bid: String, ask: TimeInterval = 45, tag: String? = nil, onProgress: @escaping (Double) -> Void,
                      onServed: (() -> Void)? = nil,
                      onBusy: ((Bool) -> Void)? = nil,
                      lost: @escaping (_ seen: Bool, _ away: Bool) -> Bool = { _, _ in false },
                      stuck: ((Bool) -> Void)? = nil,
                      done finish: @escaping (Bool?, Bool) -> Void) {
        guard Workspace.available else { return finish(nil, false) }
        var start = Date()
        var cancels: Int?
        var seen = false, last = -1
        var nilSince: Date?
        var first = true, busy = false // B312
        var moved = -1.0, movedAt = Date()
        // B76: iFizBox in the background at any time during the watch (iOS's home screen showing the install)
        var away = false
        var servedAt: Date?
        var servedTold = false // B200
        let nc = NotificationCenter.default
        let bg = nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in away = true }
        func done(_ installed: Bool?) {
            nc.removeObserver(bg)
            if installed == false {
                // B146: why the watch says "not installed", so a later fix can make Installed real (the page now ends
                // such a row Sent to iOS, as isInstalled is unreliable on iOS 27 and for re-signed apps)
                let why = "B146 watch \(bid): not installed; progress seen \(seen), last \(last)%, away \(away), "
                    + "after \(Int(Date().timeIntervalSince(start))) s, isInstalled now \(Workspace.isInstalled(bid).map { String($0) } ?? "unknown")"
                DeviceLog.say("\(Brand.name) " + why)
            }
            if installed == false, lost(seen, away) { return finish(nil, true) }
            finish(installed, false)
        }
        func tick() {
            if UIApplication.shared.applicationState == .background { away = true }
            if cancels == nil { cancels = watchCancels }
            if cancels != watchCancels { return done(nil) } // F196: signing.cancel
            if let t = tag, SignJob.wasCancelled(tag: t) { return done(nil) } // F235: signing.cancel {tag}
            if !servedTold, Handoff.wasServed(bid) { servedTold = true; onServed?() }
            let progress = Workspace.installProgress(bid)
            if first {
                first = false
                // B312: nothing can have fetched our IPA yet (the prompt has only just opened), so a progress now is
                // another install of the same bundle ID
                if progress != nil && !Handoff.wasServed(bid) { busy = true; onBusy?(true) }
            }
            if busy && progress == nil {
                // B312: the other install ended (nil for `nilGrace` in a row, as B28: iOS drops the progress for a
                // moment between steps): watch for ours from here, with the whole `ask` again
                let since = nilSince ?? Date()
                nilSince = since
                if Date().timeIntervalSince(since) >= nilGrace {
                    busy = false; seen = false; last = -1; nilSince = nil; moved = -1; start = Date()
                    onBusy?(false)
                }
            } else if let p = progress {
                seen = true
                nilSince = nil
                let f = p.fractionCompleted
                if f != moved { moved = f; movedAt = Date() }
                else if !Handoff.wasServed(bid), Date().timeIntervalSince(movedAt) >= stuckQuiet {
                    DeviceLog.say("\(Brand.name) B312 watch \(bid): stuck at \(Int(f * 100))%, busy \(busy)")
                    guard let stuck = stuck else { return done(nil) }
                    nc.removeObserver(bg)
                    return stuck(busy)
                }
                let pct = Int(f * 100)
                if !busy, pct != last { last = pct; onProgress(f) }
            } else if seen {
                let since = nilSince ?? Date()
                nilSince = since
                if Date().timeIntervalSince(since) >= (last >= 100 ? nilGraceDone : nilGrace) {
                    return done(Workspace.isInstalled(bid))
                }
            } else if Date().timeIntervalSince(start) > ask {
                return done(false)
            } else if Handoff.wasServed(bid) {
                // B76: iOS has the whole IPA but shows iFizBox no progress: it's iOS's now (the queue needn't wait `ask`)
                let since = servedAt ?? Date()
                servedAt = since
                if Date().timeIntervalSince(since) >= Handoff.servedQuiet { return done(false) }
            } else if InstallPrompt.dismissed(bid) {
                return done(false) // B85: the prompt closed and iOS never asked for the IPA: Cancel was tapped
            }
            if Date().timeIntervalSince(start) > 15 * 60 { return done(seen ? Workspace.isInstalled(bid) : false) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: tick)
        }
        DispatchQueue.main.async(execute: tick)
    }

    // ---- Re-sign All: each recorded app from the IPA kept at install (F343), else downloaded again from its URL, signed
    // as before, installed one by one (the next starts once iOS has fetched the previous IPA, or that link expired).

    static func resignAll(_ c: Bridge.Call) { resign(c, allowHost: false) { $0 } }

    // F91: one app, from the queue's "resign" job: the same path with only its record.
    static func resignOne(_ c: Bridge.Call) {
        let bid = c.params["bundleId"] as? String ?? ""
        if SignedRecords.only(records(), bundleID: bid).isEmpty, let app = HostBundle.bundle(for: bid),
           let r = HostBundle.record(bundleID: bid, app: app) {
            // F552: a guest's host with no record is adopted: its own bundle is signed, no IPA kept
            saveRecords(SignedRecords.adding(r, to: records()))
        }
        guard !SignedRecords.only(records(), bundleID: bid).isEmpty else {
            return Apt.reply(c, nil, "not_signed: \(Brand.name) has no record of signing \(bid.isEmpty ? "that app" : bid)")
        }
        resign(c) { SignedRecords.only($0, bundleID: bid) }
    }

    // F458: a free Apple ID's refresh (sign/Refresh.swift): signing.refresh {profiles: [base64], route: "idevice"}.
    // The apps still on the current certificate get the new profile through misagent, nothing signed or copied; the
    // others are signed again as Re-sign All does (iFizBox last). profiles: Apple's for other App IDs than the held
    // profile's. -> {renewed: [bundleId], done, failed}.
    // F462: iFizBox with no record (a Computer Install) gets the new profile for its embedded one's App ID too.
    static func embeddedProfile() -> Profile? {
        Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) }.flatMap { try? Profile($0) }
    }

    // signing.installed's `own`: that App ID, so the page fetches its profile and runs a refresh with no recorded app.
    // nil without the pairing, as there is no misagent then.
    static func ownRefreshID(_ list: [SignedRecord]) -> String? {
        guard let embedded = embeddedProfile(), embedded.isFree, let id = SignStore.identity(),
              let certificate = try? KeychainIdentity(id).certificate, IDevice.pairing() != nil else { return nil }
        return ProfileRefresh.ownAppID(list, bundleID: Bundle.main.bundleIdentifier, embedded: embedded, certificate: certificate)
    }

    static func refresh(_ c: Bridge.Call) {
        guard let (id, profile) = ready(c) else { return }
        guard let servers = servers(c, allowHost: false) else { return Apt.reply(c, nil, noServer) }
        if refusesFree(c, profile, servers) { return }
        let log = { (s: String) in c.emitOnMain([["log": s]]) }
        SignBridge.queue.async {
            let nothing: [String: Any] = ["renewed": [String](), "done": [String](), "failed": [[String: Any]]()]
            // without the pairing there is no misagent, and no app was installed with this profile
            guard profile.isFree, IDevice.pairing() != nil else { return Apt.reply(c, nothing, nil) }
            let certificate: Data
            do { certificate = try KeychainIdentity(id).certificate } catch { return Apt.reply(c, nil, SignBridge.text(error)) }
            let fetched = (c.params["profiles"] as? [String] ?? []).compactMap { Data(base64Encoded: $0).flatMap { try? Profile($0) } }
            // B502a: an app signed again below takes its own renewed profile (keep refuses the ones that aren't one)
            for p in fetched { _ = try? FreeAppID.keep(p.data, held: profile, certificate: certificate, in: appProfilesDir) }
            let list = records()
            let me = Bundle.main.bundleIdentifier, embedded = embeddedProfile()
            if list.isEmpty && ProfileRefresh.ownAppID(list, bundleID: me, embedded: embedded, certificate: certificate) == nil {
                return Apt.reply(c, nothing, nil)
            }
            IDevice.queue.async {
                var again = Set<String>()
                do {
                    let (plan, out) = try IDevice.withMisagent { installed, misagent -> (ProfileRefresh.Plan, ProfileRefresh.Outcome) in
                        // F459: `busy` is the page's app queue; SignJob covers a signing or serving the page doesn't know of
                        let busy = c.params["busy"] as? Bool == true || SignJob.current != nil
                        let plan = ProfileRefresh.plan(list, certificate: certificate, profiles: [profile] + fetched, installed: installed, busy: busy,
                                                       ownID: me, embedded: embedded)
                        return (plan, ProfileRefresh.run(plan, misagent: misagent, log: log) { again = Set($0.map(\.bundleID)) })
                    }
                    SignBridge.queue.async {
                        for r in plan.gone { log("iOS doesn't have \(r.bundleID): it is no longer listed as signed") }
                        saveRecords(ProfileRefresh.updated(records(), plan: plan, result: out))
                        reschedule()
                        let why = { (e: Error) in (e as? IDevice.Failure)?.errorDescription ?? SignBridge.text(e) }
                        var failed = out.failed.map { ["bundleId": $0.record.bundleID, "name": $0.record.name,
                                                       "error": why($0.error)] as [String: Any] }
                        if let e = out.ownError { failed.append(["bundleId": me ?? "", "name": Brand.name, "error": why(e)]) }
                        let renewed = out.renewed.map(\.record.bundleID) + [out.ownRenewed].compactMap { $0 }
                        resign(c, allowHost: false, renewed: renewed, earlier: failed) { all in
                            let rest = all.filter { again.contains($0.bundleID) }
                            return rest.filter { $0.bundleID != me } + rest.filter { $0.bundleID == me } // installd closes it
                        }
                    }
                } catch {
                    Apt.reply(c, nil, (error as? IDevice.Failure)?.errorDescription ?? SignBridge.text(error))
                }
            }
        }
    }

    static func resign(_ c: Bridge.Call, allowHost: Bool = true, renewed: [String]? = nil, earlier: [[String: Any]] = [],
                       pick: @escaping ([SignedRecord]) -> [SignedRecord]) {
        guard let (id, profile) = ready(c) else { return }
        // F91: iFizBox's own re-sign (signing.resign with `host: true`, one record) is hosted; Re-sign All never is.
        guard let servers = servers(c, allowHost: allowHost) else { return Apt.reply(c, nil, noServer) }
        // B65: the progress page's console gets each app's steps (as signing.install's), so a run that stops shows where
        let log = { (s: String) in c.emitOnMain([["log": s]]) }
        SignBridge.queue.async {
            let list = pick(records())
            var done = [String](), failed = earlier
            var stopped = false // B65: signing.cancel (the page's Cancel, or its stall timeout) ends the whole run
            func step(_ i: Int) {
                if stopped { return Apt.reply(c, nil, SignBridge.text(SignJob.cancelledError)) }
                guard i < list.count else {
                    var out: [String: Any] = ["done": done, "failed": failed]
                    if let r = renewed { out["renewed"] = r } // F458: signing.refresh
                    return Apt.reply(c, out, nil)
                }
                let r = list[i]
                let job = SignJob.begin() // B65: what signing.cancel stops, one app at a time
                let next = { job.end(); if job.cancelled { stopped = true }; step(i + 1) }
                log("Re-signing \(r.shownName) (\(r.bundleID))")
                let throttle = Throttle()
                let emit = { (phase: String, p: Double) in
                    if throttle.pass(phase, p) {
                        c.emitOnMain([["index": i, "count": list.count, "name": r.name, "phase": phase, "progress": p]])
                    }
                }
                let fail = { (e: Error) in
                    failed.append(["bundleId": r.bundleID, "name": r.name,
                                   "error": (e as? Failed)?.text ?? SignBridge.text(e)])
                }
                let signThat = { (file: URL, sha: String?) in
                    signAndOpen(file, url: r.url, id: id, profile: profile, options: SignOptions(r.options), servers: servers, emit: emit,
                                log: log, job: job,
                                opened: { if case .failure(let e) = $0 { SignBridge.queue.async { fail(e) } } },
                                served: { ok in
                                    SignBridge.queue.async {
                                        if ok { done.append(r.bundleID) }
                                        else if !failed.contains(where: { $0["bundleId"] as? String == r.bundleID }) {
                                            fail(Failed(text: "cancelled: iOS didn't fetch it"))
                                        }
                                        next()
                                    }
                                }, sha256: sha) // F343
                }
                let own = profile.pinsBundleID ? (try? KeychainIdentity(id).certificate).map { // B502a: the app's own profile
                    appProfile(SignOptions(r.options).bundleID ?? r.originalBundleID, original: r.originalBundleID, held: profile, certificate: $0)
                } : nil
                if let e = FreeAppID.resignRefusal(r, own ?? profile) { fail(e); return next() } // B502
                // F329a: iFizBox signed from its own bundle (your own icon) signs from it again; the bundle keeps the picture
                if r.url == SelfIPA.url {
                    let out = SignBridge.work.appendingPathComponent("\(SignBridge.token())-self.ipa")
                    do { try SelfIPA.make(app: Bundle.main.bundleURL, to: out) { job.cancelled }; return signThat(out, nil) } catch {
                        try? FileManager.default.removeItem(at: out)
                        fail(error); return next()
                    }
                }
                // F552: a guest's host adopted without a record's IPA signs from its own bundle
                if r.url == HostBundle.url {
                    guard let app = HostBundle.bundle(for: r.bundleID) else {
                        fail(Failed(text: "gone: \(r.name) isn't the app this one runs inside")); return next()
                    }
                    let out = SignBridge.work.appendingPathComponent("\(SignBridge.token())-host.ipa")
                    do { try SelfIPA.make(app: app, to: out) { job.cancelled }; return signThat(out, nil) } catch {
                        try? FileManager.default.removeItem(at: out)
                        fail(error); return next()
                    }
                }
                // F77: an app installed from My IPAs signs from the library's file, not a download.
                if MyIPAs.fileOf(r.url) != nil {
                    do {
                        if let file = try MyIPAs.copyForResign(r.url) { return signThat(file, nil) }
                    } catch { fail(Failed(text: "gone: \(r.name) isn't in My IPAs any more")); return next() }
                }
                guard let url = Apt.httpURL(r.url) else { fail(Failed(text: "bad_url: \(r.url)")); return next() }
                // F343: the IPA kept at install, when it is still there and the one the record was signed from
                if let file = takeOriginal(r, log: log) { return signThat(file, r.sha256) }
                // B104: its http link was let through at install; B262: the download's Log line once a second; F400
                let d = IPAFetch.run(url, listed: .init(), http: .fallback, emit: emit, log: log,
                                     bytes: downloadTicks(log: log, event: nil)) { res in
                    switch res {
                    case .failure(let e): fail(e); next()
                    case .success(let file): signThat(file, nil)
                    }
                }
                job.onCancel { d.cancel() }
            }
            step(0)
        }
    }

    // ---- the record of signed apps (Application Support/Signing/signed.json)

    static var recordsURL: URL { SignStore.dir.appendingPathComponent("signed.json") }
    static func records() -> [SignedRecord] { (try? Data(contentsOf: recordsURL)).map(SignedRecords.decode) ?? [] }
    static func saveRecords(_ list: [SignedRecord]) {
        let before = records()
        try? SignedRecords.encode(list).write(to: recordsURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        // F343: an install's staged IPA replaces the kept one once its record is written; it goes with the record
        for bid in OriginalIPA.dropped(old: before, new: list) { OriginalIPA.remove(bid) }
        for r in list { if let s = r.sha256 { OriginalIPA.commit(r.bundleID, sha256: s) } }
        LinksBridge.refresh() // F600a: the Safari extension's map follows the installed apps
    }

    // ---- F343: the IPA each app was signed from, kept for Re-sign (native/sign/OriginalIPA.swift)

    // Once `input` is signed as `app` from `source`: staged in Caches when that app keeps one, to replace the kept one
    // when the install is recorded. -> the record's sha256 (`sha256`, or hashed here); nil when nothing is kept
    // (`input` stays for signAndOpen to delete).
    static func keepOriginal(_ input: URL, app: SignedApp, source: String, sha256: String?, log: ((String) -> Void)?) -> String? {
        guard OriginalIPA.keeps(source: source, bundleID: app.bundleID, originalBundleID: app.originalBundleID,
                                own: Bundle.main.bundleIdentifier),
              let sha = sha256?.lowercased() ?? IPAHash.of(input),
              OriginalIPA.stage(input, bundleID: app.bundleID, sha256: sha) else { return nil }
        log?("Keeping the IPA for Re-sign once it is installed (Caches/\(app.bundleID).ipa)")
        return sha
    }

    // keepOriginal undone for an install that didn't happen: the staged IPA goes, the one kept before stays.
    static func dropOriginal(_ bid: String, sha256: String?) {
        if let s = sha256 { OriginalIPA.discard(bid, sha256: s) }
    }

    // Re-sign's input: a copy of the IPA kept for `r` when it is there and its SHA-256 is the record's; nil: download it.
    static func takeOriginal(_ r: SignedRecord, log: (String) -> Void) -> URL? {
        guard OriginalIPA.keeps(source: r.url, bundleID: r.bundleID, originalBundleID: r.originalBundleID,
                                own: Bundle.main.bundleIdentifier) else { return nil }
        let to = SignBridge.work.appendingPathComponent("\(SignBridge.token())-kept.ipa")
        switch OriginalIPA.take(r.bundleID, sha256: r.sha256, to: to, hash: IPAHash.of) {
        case .file(let u):
            log("Signing from the IPA kept at install (\(size(u))), no download")
            return u
        case .mismatch: log("The kept IPA isn't the one \(r.shownName) was signed from: it goes, and is downloaded again")
        case .missing: if r.sha256 != nil { log("The kept IPA is gone (iOS clears caches when storage runs low): downloading it again") }
        case .unknown: break // signed before IPAs were kept
        case .unreadable: log("The kept IPA couldn't be read: downloading it again")
        }
        return nil
    }

    // B138: the application-identifier the installed app `bid` carries, so an update keeps it (IPASigner): our record of
    // signing it, else installd's own answer through the pairing (records from before B138 don't have it, nor apps
    // another signer installed). nil when it isn't installed or can't be told (no pairing, the VPN not starting, or no
    // answer within 25 s: the IDevice queue may be busy pairing); installd's error 15 then still reads plainly.
    static func installedAppID(_ bid: String, log: ((String) -> Void)? = nil) -> String? {
        let rec = records().first { $0.bundleID == bid }
        guard rec != nil || Workspace.isInstalled(bid) == true else { return nil }
        if let a = rec?.appID, !a.isEmpty { return a }
        guard IDevice.pairing() != nil else { return nil }
        final class Box { var id: String? }
        let box = Box(), lock = NSLock(), sem = DispatchSemaphore(value: 0)
        IDevice.queue.async {
            let id: String? = (try? IDevice.installedAppID(bid)) ?? nil
            lock.lock(); box.id = id; lock.unlock()
            sem.signal()
        }
        guard sem.wait(timeout: .now() + 25) == .success else { log?("iOS didn't say which App ID \(bid) has"); return nil }
        lock.lock(); defer { lock.unlock() }
        if let a = box.id { log?("\(bid) is installed under App ID \(a)") }
        return box.id
    }

    // B726: whether the installed copy of `bid` is the App Store's, through the pairing (applicationIsInstalled says
    // false for everything on iOS 27, B229). nil when no such app is listed or iOS can't be asked: only true matters.
    static func storeCopy(_ bid: String) -> Bool? {
        guard IDevice.pairing() != nil else { return nil }
        final class Box { var v: Bool? }
        let box = Box(), lock = NSLock(), sem = DispatchSemaphore(value: 0)
        IDevice.queue.async {
            let v: Bool? = (try? IDevice.fromAppStore(bid)) ?? nil
            lock.lock(); box.v = v; lock.unlock()
            sem.signal()
        }
        guard sem.wait(timeout: .now() + 20) == .success else { return nil }
        lock.lock(); defer { lock.unlock() }
        return box.v
    }

    // B822: iFizBox's own update through the Signing Server closes while iOS is still downloading, so it can't see the
    // IPA arrive. Its record waits here, and the next copy of iFizBox to run (B445: each install has a path of its
    // own) takes it. A Cancel on iOS's prompt leaves this copy running, so the record from before stays.
    static func awaitOwnUpdate(_ record: SignedRecord) {
        guard let data = try? JSONEncoder().encode(record) else { return }
        UserDefaults.standard.set(["by": Bundle.main.bundlePath, "record": data] as [String: Any], forKey: "ifizbox.ownUpdate")
    }

    static func adoptOwnUpdate(path: String = Bundle.main.bundlePath,
                               version: String? = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) {
        guard let kept = UserDefaults.standard.dictionary(forKey: "ifizbox.ownUpdate"), kept["by"] as? String != path else { return }
        UserDefaults.standard.removeObject(forKey: "ifizbox.ownUpdate")
        // another version got installed some other way: not what was signed
        guard let data = kept["record"] as? Data, let record = try? JSONDecoder().decode(SignedRecord.self, from: data),
              record.version == version else { return }
        saveRecords(SignedRecords.adding(record, to: records()))
        reschedule()
        BackgroundCheck.appHandedOff(ids: [record.bundleID, record.originalBundleID], version: record.version) // B264
    }

    // F575: in a guest, the host with no record is listed (and kept) as soon as the list is read, so the page's Renew host
    // finds it before it asks signing.resign for it (F552 adopted it only at resign, after the page had said no-host).
    static func adoptHostIfGuest() {
        guard let exe = HostBundle.executablePath(), let app = HostBundle.appFolder(of: exe),
              let info = NSDictionary(contentsOf: app.appendingPathComponent("Info.plist")),
              let bid = info["CFBundleIdentifier"] as? String, SignedRecords.only(records(), bundleID: bid).isEmpty,
              HostBundle.bundle(for: bid) != nil, let r = HostBundle.record(bundleID: bid, app: app) else { return }
        saveRecords(SignedRecords.adding(r, to: records()))
    }

    static func installedJSON() -> [String: Any] {
        adoptHostIfGuest()
        adoptOwnUpdate()
        let list = records()
        let free = SignStore.profile().flatMap { $0.pinsBundleID ? $0.team : nil }
        var out: [String: Any] = ["apps": list.map { r -> [String: Any] in
            guard r.url == HostBundle.url, let team = free, let app = HostBundle.bundle(for: r.bundleID) else { return r.json }
            return HostBundle.listing(r, app: app, team: team) // B764: its extensions, so they get profiles
        }]
        if let (x, names) = SignedRecords.nextExpiry(list) {
            out["next"] = ["expires": ISO8601DateFormatter().string(from: x), "apps": names]
        } else { out["next"] = NSNull() }
        out["signer"] = SignerStamp.currentJSON // B259: records with an older stamp are listed under Needs Re-sign
        out["own"] = ownRefreshID(list) ?? NSNull() // F462
        return out
    }

    // ---- the certificate's revocation status (cached; I6's status() shows the last answer)

    static let ocspKey = "ifizbox.signing.ocsp"

    static func checkCertificate(_ c: Bridge.Call) {
        guard let (sid, _) = ready(c) else { return }
        SignBridge.queue.async {
            do {
                let ident = try KeychainIdentity(sid)
                guard let issuer = ident.chain.first else { throw SignError("ocsp", "The certificate's issuer isn't one \(Brand.name) knows.") }
                let cert = ident.certificate
                guard let responder = OCSP.responder(cert) else { throw SignError("ocsp", "The certificate names no OCSP responder.") }
                var req = URLRequest(url: responder, timeoutInterval: 20)
                req.httpMethod = "POST"
                req.setValue("application/ocsp-request", forHTTPHeaderField: "Content-Type")
                req.httpBody = try OCSP.request(certificate: cert, issuer: issuer)
                URLSession.shared.dataTask(with: req) { data, resp, err in
                    SignBridge.queue.async {
                        do {
                            if let e = err { throw Failed(text: "network: \(e.localizedDescription)") }
                            guard let d = data, (resp as? HTTPURLResponse)?.statusCode == 200 else {
                                throw Failed(text: "network: the OCSP responder answered \((resp as? HTTPURLResponse)?.statusCode ?? 0)")
                            }
                            let st = try OCSP.status(d, certificate: cert)
                            var j: [String: Any] = ["status": st.name, "checked": ISO8601DateFormatter().string(from: Date()),
                                                    "cert": sha256(cert).base64EncodedString()]
                            if case .revoked(let at?) = st { j["revokedAt"] = ISO8601DateFormatter().string(from: at) }
                            UserDefaults.standard.set(j, forKey: ocspKey)
                            j.removeValue(forKey: "cert")
                            Apt.reply(c, j, nil)
                        } catch { Apt.reply(c, nil, (error as? Failed)?.text ?? SignBridge.text(error)) }
                    }
                }.resume()
            } catch { Apt.reply(c, nil, SignBridge.text(error)) }
        }
    }

    // The last OCSP answer for this certificate, for signing.status.
    static func cachedRevocation(_ cert: Data) -> [String: Any]? {
        guard var j = UserDefaults.standard.dictionary(forKey: ocspKey),
              j["cert"] as? String == sha256(cert).base64EncodedString() else { return nil }
        j.removeValue(forKey: "cert")
        return j
    }

    // ---- the re-sign reminder: one local notification, moved whenever the apps or the setting change

    static let remindKey = "ifizbox.signing.remindDays"
    static let reminderID = "ifizbox.resign"

    @discardableResult
    static func reschedule(ask: Bool = false) -> Date? {
        let days = UserDefaults.standard.integer(forKey: remindKey)
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [reminderID])
        var expiry: Date?, names = [String]()
        if let (x, n) = SignedRecords.nextExpiry(records()) { expiry = x; names = n }
        else if let sid = SignStore.identity(), let der = SignStore.certificateDER(sid), let p = SignStore.profile() {
            expiry = p.signatureExpiry(certificate: der)
        }
        guard let x = expiry, let at = Reminder.date(expiry: x, daysBefore: days) else { return nil }
        let words = Reminder.text(apps: names, expiry: x, now: at)
        let schedule = {
            let content = UNMutableNotificationContent()
            content.title = words.title
            content.body = words.body
            content.sound = .default
            let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: at)
            center.add(UNNotificationRequest(identifier: reminderID, content: content,
                                             trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)))
        }
        // Badges too: iOS asks once, so a first ask without them left the icon badge off for good (user 2026-11-18).
        if ask { center.requestAuthorization(options: [.alert, .badge, .sound]) { ok, _ in if ok { schedule() } } }
        else { schedule() }
        return at
    }
}

// True the first time only.
final class Once {
    private var done = false
    private let lock = NSLock()
    func first() -> Bool { lock.lock(); defer { lock.unlock() }; if done { return false }; done = true; return true }
}

// Silent audio while iOS downloads an IPA from iFizBox (Feather's BackgroundAudioManager, docs/sideload.md): the
// install sheet sends iFizBox to the background, and beginBackgroundTask alone gives about 30 s, too little for a big
// IPA. UIBackgroundModes has `audio` in the sideload build (Info-sideload.plist). Mixed with others, so the user's
// music keeps playing; held while any install needs it.
final class KeepAlive {
    static let shared = KeepAlive()
    private var player: AVAudioPlayer?
    private(set) var holds = 0 // main queue

    func begin() {
        DispatchQueue.main.async {
            self.holds += 1
            guard self.player == nil else { return }
            let s = AVAudioSession.sharedInstance()
            try? s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try? s.setActive(true)
            if let p = try? AVAudioPlayer(data: KeepAlive.silence) {
                p.numberOfLoops = -1
                p.volume = 0
                p.play()
                self.player = p
            }
            self.resumeAfterInterruptions()
        }
    }

    // B89: an audio interruption (a call, Siri, another app's audio session) stops the silent loop, and iOS may then
    // suspend iFizBox mid-serve; once the interruption ends, the loop plays again while any install still holds it.
    private var interruptions: NSObjectProtocol?
    private func resumeAfterInterruptions() {
        guard interruptions == nil else { return }
        interruptions = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil,
                                                               queue: .main) { [weak self] n in
            let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard let self = self, raw.flatMap(AVAudioSession.InterruptionType.init) == .ended, let p = self.player else { return }
            try? AVAudioSession.sharedInstance().setActive(true)
            p.play()
            DeviceLog.say("\(Brand.name) KeepAlive: audio interruption ended; silent loop playing again")
        }
        // B246: iOS doesn't always send the interruption's end (another app's audio that never lets go). Coming back
        // to the front starts the loop again while an install holds it, so leaving the app a second time keeps the
        // install running rather than suspending it.
        foreground = NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil,
                                                            queue: .main) { [weak self] _ in
            guard let self = self, let p = self.player, !p.isPlaying else { return }
            try? AVAudioSession.sharedInstance().setActive(true)
            p.play()
            DeviceLog.say("\(Brand.name) KeepAlive: back in front; silent loop playing again")
        }
    }
    private var foreground: NSObjectProtocol?

    func end() {
        DispatchQueue.main.async {
            self.holds = max(0, self.holds - 1)
            guard self.holds == 0, let p = self.player else { return }
            p.stop()
            self.player = nil
            if GuidePiP.shared.holdsAudio { return } // F630: its window plays on; it lets go of the session itself
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    // One second of silence: a WAV, 8 kHz, 16-bit mono.
    static let silence: Data = {
        let rate: UInt32 = 8000, samples = 8000
        var d = Data()
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); u32(UInt32(36 + samples * 2)); d.append(contentsOf: Array("WAVE".utf8))
        d.append(contentsOf: Array("fmt ".utf8)); u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16)
        d.append(contentsOf: Array("data".utf8)); u32(UInt32(samples * 2)); d.append(Data(count: samples * 2))
        return d
    }()
}

// Private LSApplicationWorkspace calls that work from a sideloaded app (docs/sideload.md, Feather's
// UIApplication+open_private): install progress, whether an app is installed, and opening it (F155). Looked up at run time; when iOS
// lacks one, `available` is false and the callers say they can't tell.
enum Workspace {
    static var shared: NSObject? {
        guard let cls = NSClassFromString("LSApplicationWorkspace") as? NSObject.Type else { return nil }
        let sel = NSSelectorFromString("defaultWorkspace")
        guard cls.responds(to: sel) else { return nil }
        return cls.perform(sel)?.takeUnretainedValue() as? NSObject
    }

    static var available: Bool {
        shared?.responds(to: NSSelectorFromString("installProgressForBundleID:makeSynchronous:")) == true
    }

    static func installProgress(_ id: String) -> Progress? {
        let sel = NSSelectorFromString("installProgressForBundleID:makeSynchronous:")
        guard let ws = shared, let m = class_getInstanceMethod(type(of: ws), sel) else { return nil }
        typealias F = @convention(c) (NSObject, Selector, NSString, Bool) -> Unmanaged<NSObject>?
        let f = unsafeBitCast(method_getImplementation(m), to: F.self)
        return f(ws, sel, id as NSString, true)?.takeUnretainedValue() as? Progress
    }

    static func isInstalled(_ id: String) -> Bool? {
        guard seesInstalls else { return nil }
        return rawIsInstalled(id)
    }

    private static func rawIsInstalled(_ id: String) -> Bool? {
        let sel = NSSelectorFromString("applicationIsInstalled:")
        guard let ws = shared, let m = class_getInstanceMethod(type(of: ws), sel) else { return nil }
        typealias F = @convention(c) (NSObject, Selector, NSString) -> Bool
        let f = unsafeBitCast(method_getImplementation(m), to: F.self)
        return f(ws, sel, id as NSString)
    }

    // B229: on iOS 27 a sideloaded app's applicationIsInstalled: answers false for every app, iFizBox itself and
    // Safari included (seen on the iPhone 15 Pro, 27.0.1), so its false means "can't tell", not "not installed".
    // Asked once per launch with iFizBox's own ID: when even that is false, isInstalled answers nil (callers then
    // go by their records, as when the call is missing).
    static let seesInstalls: Bool = {
        guard let me = Bundle.main.bundleIdentifier, !me.isEmpty else { return true }
        return rawIsInstalled(me) != false
    }()

    static func open(_ id: String) -> Bool {
        let sel = NSSelectorFromString("openApplicationWithBundleID:")
        guard let ws = shared, let m = class_getInstanceMethod(type(of: ws), sel) else { return false }
        typealias F = @convention(c) (NSObject, Selector, NSString) -> Bool
        let f = unsafeBitCast(method_getImplementation(m), to: F.self)
        return f(ws, sel, id as NSString)
    }
}

// iOS doesn't finish installing a new iFizBox over the one that's running (user 2026-11-18: the update waited until
// iFizBox was closed by hand), so iFizBox closes itself for its own update, but only once iOS has accepted the install.
// B83: closing on a fixed 8 s guess lost updates (user 2026-11-19, 0.9.8 to 0.9.9 while another app installed: the
// notification came before iOS had downloaded the IPA, the user opened the old iFizBox, and iOS wouldn't install over
// it). Now, once iOS's "would like to install" prompt is answered (iFizBox active again), iFizBox stays alive
// (KeepAlive's silent audio) and polls the Signing Server's GET /sign/host/<t>/status (worker/src/index.js).
// B394: what iOS 27 does (measured on the 15 Pro): Install -> HEAD app.ipa (`asked`) -> maybe one more question (Low Data
// Mode, cellular; cancelling that one ends the install) -> it registers the install, asks for iFizBox to be ended (refused
// while it is in front, done while it isn't) -> GET app.ipa (`started`), from its own background session. So `started` is
// the first moment iOS has accepted the install and no longer needs iFizBox: it closes then (B178: with no notification;
// the progress page says so) instead of waiting for the last byte. Until then it stays open, whatever the prompt's answer.
// The link lives `life` s; iFizBox follows it that long (the page offers Try Again and Return after seconds), then says
// notStarted.
// A server without the status route (404 three times) gets the old 8 s close.
// State on the main queue.
enum CloseForUpdate {
    enum State: String {
        case prompt, waiting, asked, finished, notStarted, guessed
        var ends: Bool { [.finished, .notStarted, .guessed].contains(self) }
    }
    static var token: NSObjectProtocol?
    private static var resignToken: NSObjectProtocol?
    private static var backgroundToken: NSObjectProtocol? // B123
    // B123: how long iOS's prompt has to make iFizBox resign active before the wait starts without it
    static let promptGrace: TimeInterval = 5
    private(set) static var state: State?
    private static var sinks = [(State?) -> Bool]() // signing.selfUpdate watches; false: done with it
    private static var run = 0 // each afterPrompt bumps it: an older run's polls stop
    static let pollEvery: TimeInterval = 2
    static let quickPoll: TimeInterval = 1, quickFor: TimeInterval = 30 // B394: the first half minute

    // B394: the last upload and its install link, which the same IPA handed over again reuses. Main queue.
    struct Hosted: Codable {
        let link: URL, status: URL?, record: SignedRecord, server: String, at: Date, life: TimeInterval
        var by: String? = Bundle.main.bundlePath // B445: the copy of iFizBox that uploaded it; each install has a path of its own
        var again = false // reused: its `asked` mark may be the try before's, so it says nothing
        var age: TimeInterval { Date().timeIntervalSince(at) }
    }
    // Kept across a close by hand; dropped once iOS has begun the download or the link has died.
    private static let hostedKey = "ifizbox.selfUpdateHosted"
    static var hosted: Hosted? {
        get { UserDefaults.standard.data(forKey: hostedKey).flatMap { try? JSONDecoder().decode(Hosted.self, from: $0) } }
        set { UserDefaults.standard.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: hostedKey) }
    }
    // B445: the run's KeepAlive hold, one whatever Try Again does. Given back PromptHold.quiet s after the prompt was
    // dismissed, or after iFizBox went to the background, also when iOS asked for the IPA by then (its second
    // question, for Low Data Mode, can be cancelled too). The self-close isn't lost: iOS's prompt stays over the Home
    // Screen, and an Install tapped there ends a suspended iFizBox; in front, the polls go on and close it.
    private static var hold: InstallPrompt.Awake?
    private static func keep(_ new: InstallPrompt.Awake?) {
        let old = hold
        hold = new
        new?.start() // before the old one goes, so the audio doesn't stop in between
        old?.over()
    }
    static let reuseSpare: TimeInterval = 30 // of the link's life, for the tap and iOS's requests
    static func reusable(_ r: SignedRecord, server: String) -> Hosted? {
        guard var h = hosted, h.age < h.life - reuseSpare, h.server == server else { return nil }
        // B445: this copy is the installed update (iOS ended the last one while suspended, so `hosted` was never dropped):
        // its `started` mark would close iFizBox at once
        guard h.by == Bundle.main.bundlePath else { return nil }
        let o = h.record
        h.again = true
        let same = o.sha256 != nil && r.sha256 != nil ? o.sha256 == r.sha256 : o.url == r.url
        return same && o.bundleID == r.bundleID && o.version == r.version && o.appID == r.appID
            && o.expires == r.expires && o.options == r.options ? h : nil
    }

    // B394: iOS drops an itms-services link opened while iFizBox isn't in front (left during the upload): `go` runs now,
    // or once it is back. B439: after PromptHold.quiet s of that wait `idle` gives the caller's KeepAlive hold back, and
    // the page's goes too (Sideload.yieldPageHold): iOS may suspend the app, the link is on the server. Main queue.
    private static var frontToken: NSObjectProtocol?
    private static var frontRun = 0 // each wait bumps it: a wait another one replaced is over
    static func inFront(idle: (() -> Void)? = nil, _ go: @escaping () -> Void) {
        frontToken.map(NotificationCenter.default.removeObserver); frontToken = nil
        if UIApplication.shared.applicationState != .background { return go() }
        IDevice.ilog("self-update: uploaded in the background; the prompt opens once \(Brand.name) is in front")
        frontToken = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            frontToken.map(NotificationCenter.default.removeObserver); frontToken = nil
            go()
        }
        frontRun += 1
        let mine = frontRun
        DispatchQueue.main.asyncAfter(wallDeadline: .now() + PromptHold.quiet) {
            idle?() // once however often it is called; already done when the call has answered
            Sideload.yieldPageHold { frontToken != nil && frontRun == mine }
        }
    }

    // B124: the update being handed off (its IDs and version), for the icon badge when iFizBox closes
    private static var handing: (ids: Set<String>, version: String)?

    // `h.status`: the link's GET status URL (nil: the old 8 s close). Main queue.
    static func afterPrompt(_ h: Hosted, app: SignedApp? = nil) {
        handing = app.map { ([$0.bundleID, $0.originalBundleID], $0.version) }
        run += 1
        let mine = run
        set(.prompt)
        var resigned = false
        let nc = NotificationCenter.default
        // B394: the polls start now, so an Install tapped at once is seen at once
        if h.status != nil {
            keep(InstallPrompt.Awake(bundleID: h.record.bundleID, name: h.record.name) { mine == run && state?.ends == false })
            poll(h, run: mine, misses: 0)
        } else {
            keep(nil)
        }
        // B123: the wait starts once the prompt is answered (active again after resigning), or when iFizBox goes to
        // the background (Install, then Home: KeepAlive keeps the polls going), or when iOS's prompt never made
        // iFizBox resign active within `promptGrace` (it was left in .prompt for ever, the page locked, nothing closing)
        let begin = {
            guard mine == run, state == .prompt else { return }
            token.map(nc.removeObserver); token = nil
            resignToken.map(nc.removeObserver); resignToken = nil
            backgroundToken.map(nc.removeObserver); backgroundToken = nil
            IDevice.ilog("self-update: waiting (resigned \(resigned), state \(UIApplication.shared.applicationState.rawValue))")
            guard h.status != nil else { return guess() }
            set(.waiting)
        }
        resignToken.map(nc.removeObserver)
        resignToken = nc.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
            resigned = true
            IDevice.ilog("self-update: resigned active")
        }
        token.map(nc.removeObserver)
        token = nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            guard resigned else { return } // the prompt hasn't shown yet
            if mine == run { hold?.dismissed() } // B445
            begin()
        }
        backgroundToken.map(nc.removeObserver)
        backgroundToken = nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in begin() }
        DispatchQueue.main.asyncAfter(deadline: .now() + promptGrace) { if !resigned { begin() } }
        // B208: resigned, but neither active again nor in the background (the prompt's answer never brought a
        // become-active): the wait begins anyway, so the page never sits on "Waiting for iOS" with nothing polling
        DispatchQueue.main.asyncAfter(deadline: .now() + promptLimit) { begin() }
    }

    // B208: how long after the prompt opened the wait begins whatever iFizBox heard (begin only acts from .prompt)
    static let promptLimit: TimeInterval = 30

    // signing.selfUpdate: `sink` gets the state now (nil: no self-update running) and each change after; it answers
    // false once it is done listening.
    static func watch(_ sink: @escaping (State?) -> Bool) {
        if sink(state) { sinks.append(sink) }
    }

    private static func set(_ s: State) {
        state = s
        sinks = sinks.filter { $0(s) }
    }

    private static func poll(_ h: Hosted, run mine: Int, misses: Int) {
        guard mine == run, let url = h.status else { return }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            let code = (resp as? HTTPURLResponse)?.statusCode
            let marks = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any]
            DispatchQueue.main.async {
                guard mine == run else { return }
                let mark = { (k: String) in marks?[k] as? Bool == true }
                let known = code == 200 && marks?["finished"] != nil
                if known, mark("started") || mark("finished") {
                    IDevice.ilog("self-close: iOS began the download (finished \(mark("finished")))")
                    return finish()
                }
                if known, mark("asked"), state != .asked, !h.again {
                    IDevice.ilog("self-update: iOS asked for the IPA (Install was tapped)")
                    set(.asked)
                }
                // an older Signing Server, without the status route: the old guess
                let miss = !known && code == 404 ? misses + 1 : (known ? 0 : misses)
                if miss >= 3, state == .waiting { return guess() }
                if h.age > h.life { return giveUp(late: h.age > h.life + lateBy) }
                DispatchQueue.main.asyncAfter(deadline: .now() + (h.age < quickFor ? quickPoll : pollEvery)) { poll(h, run: mine, misses: miss) }
            }
        }.resume()
    }

    // iOS has accepted the install: out, so iOS installs over this one. B178: no notification (user 2026-11-20); the
    // progress page already says iFizBox closes.
    private static func finish() {
        hosted = nil
        set(.finished)
        closeWith()
    }

    private static func guess() {
        set(.guessed)
        closeWith()
    }

    // ---- B159: the This iPhone route (Sideload.installHere, installd through the built-in VPN, RemotePairing)

    // iFizBox's own IPA is going to installd: a run of its own (an older hosted run's polls stop), followed as
    // `waiting` until installd stands still (hereReady) or answers (hereEnded). Main queue.
    static func hereBegan(app: SignedApp) {
        handing = ([app.bundleID, app.originalBundleID], app.version)
        run += 1
        for t in [token, resignToken, backgroundToken] { t.map(NotificationCenter.default.removeObserver) }
        token = nil; resignToken = nil; backgroundToken = nil
        keep(nil) // B445: the hosted run's polls stop, and installHere holds on its own
        set(.waiting)
    }

    // How long after finished iFizBox exits on this route: the install call has just answered, and the page needs
    // a moment to ask signing.selfUpdate and draw "Closing iFizBox".
    static let hereExit: TimeInterval = 2
    // B440: iOS 27 asks again 6 s after it found the VPN extension busy (measured on the 15 Pro).
    static let vpnAsk: TimeInterval = 6.5

    // installd has the new IPA and waits for this copy to go: finished, and out (B178: no notification). Main queue.
    // B173: closes from any state but finished (a state some other path left behind must not keep iFizBox open).
    static func hereReady() {
        guard state != .finished else { return }
        if state != .waiting { IDevice.ilog("self-close: closing from state \(state?.rawValue ?? "none")") }
        set(.finished)
        closeWith(exitAfter: hereExit, restore: true)
    }

    // installd answered (installed it, or refused it) while iFizBox was still here: nothing is closing. A watch
    // gets nil (the page's "close it from the app switcher" ends). Main queue.
    static func hereEnded() {
        guard state == .waiting else { return }
        state = nil
        sinks = sinks.filter { $0(nil) }
    }

    static let backIn: TimeInterval = 0.5 // after the back run: iFizBox is in front again before it goes
    // F438: what Restore My VPN's back run before the close may add to it; none with nothing owed.
    static var restoreSpare: TimeInterval { RestoreBack.mayClose ? RestoreBack.closeLimit : 0 }

    // `restore`: the back run goes before the exit, when it is owed and can run unasked.
    private static func closeWith(exitAfter: TimeInterval = 0.6, restore: Bool = false) {
        let spare = restore ? restoreSpare : 0
        // B124: the icon badge counted this very update and iOS keeps it through the install: drop it now (other
        // updates stay counted). B178: no notification goes with the close.
        BackgroundCheck.selfHandedOff(ids: handing?.ids ?? [], version: handing?.version ?? "")
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["ifizbox.updating"])
        // B440: our VPN goes off first: iOS doesn't replace the app while its VPN extension runs. It asks again every
        // few seconds, so iFizBox leaves once it has asked with the VPN off: iOS then goes on the moment iFizBox exits,
        // and the old copy can't be opened in between (one in front keeps iOS waiting for a swipe).
        KeepAlive.shared.begin() // until the exit: the install's own hold ends with its connection
        DispatchQueue.global(qos: .userInitiated).async {
            let wait = LocalVPN.downToClose() ? max(exitAfter, vpnAsk) : exitAfter
            let off = DispatchTime.now()
            if spare > 0 {
                let over = DispatchSemaphore(value: 0)
                DispatchQueue.global(qos: .userInitiated).async { RestoreBack.closing(); over.signal() }
                if over.wait(timeout: off + spare) == .timedOut { IDevice.ilog("self-close: the back run isn't over, going on") }
            }
            let at = max(off + wait, spare > 0 ? .now() + backIn : off) // off + wait: B440's close
            IDevice.ilog("self-close: exiting \(wait) s after the VPN went off\(spare > 0 ? ", the back run over" : "")")
            DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: at) {
                _ = LocalVPN.downToClose() // a start already going on when it went off
                IDevice.ilog("self-close: exit")
                exit(0)
            }
        }
        // B173: the exit never waits on the main queue alone
        exitBackstop("closeWith", after: LocalVPN.downWait + vpnAsk + 1 + spare)
    }

    // B173: exit(0) from a queue of its own `after` seconds from now, whatever the main queue is doing (any queue).
    // The polite exit (closeWith) comes first; this one only runs if it didn't.
    static let backstop: TimeInterval = LocalVPN.downWait + vpnAsk + 2
    static func exitBackstop(_ why: String, after: TimeInterval = backstop) {
        DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + after) {
            _ = LocalVPN.downToClose() // B440: nothing to do when closeWith ran
            IDevice.ilog("self-close: exit (backstop: \(why))")
            exit(0)
        }
    }

    // Not started: iFizBox stays open (the page offers Try Again); from the background, a notification says so.
    // B445: `late`: iFizBox was suspended past the link's life and is being opened now: the page says it, no notification.
    static let lateBy: TimeInterval = 30 // longer than one poll
    private static func giveUp(late: Bool) {
        hosted = nil
        set(.notStarted)
        keep(nil)
        guard !late, UIApplication.shared.applicationState != .active else { return }
        let c = UNMutableNotificationContent()
        c.title = "The \(Brand.name) Update Didn't Start"
        c.body = "Open \(Brand.name) to try again."
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "ifizbox.updating", content: c, trigger: nil))
    }
}

// B159: installHere's timer for iFizBox's own update: copied() and installd(p) from IDevice.queue feed SelfCloseClock
// on its own queue (B173: not the main queue, so nothing the main queue waits on can hold the close back); when it is
// due (and the job wasn't cancelled, and installd hasn't answered) `fire` runs once on that queue with the reason.
// end() (any queue) stops it and says whether it fired already. Each step goes to the device log and the page's console.
final class HereClose {
    private var clock = SelfCloseClock() // on `q`
    private let q = DispatchQueue(label: "ifizbox.hereclose")
    private let lock = NSLock()
    private var fired = false, ended = false // under lock
    private let job: SignJob?
    private let log: ((String) -> Void)?
    private let fire: (String) -> Void

    init(job: SignJob?, log: ((String) -> Void)? = nil, fire: @escaping (String) -> Void) { self.job = job; self.log = log; self.fire = fire }

    func copied() {
        q.async {
            guard self.clock.copiedAt == nil else { return }
            self.clock.copied(at: Date())
            IDevice.ilog("self-close: IPA copied; closing in \(Int(SelfCloseClock.firstQuiet)) s unless installd answers sooner")
            self.arm()
        }
    }
    func installd(_ p: Double) {
        q.async {
            let pct = Int((min(max(p, 0), 1) * 100).rounded())
            guard self.clock.installd(pct, at: Date()) else { return }
            IDevice.ilog("self-close: installd accepted the install (\(pct)%); closing in \(SelfCloseClock.accepted) s")
            self.log?("installd accepted the new \(Brand.name) (\(pct)%): closing so iOS can finish")
            self.arm()
        }
    }

    func end() -> Bool {
        lock.lock(); defer { lock.unlock() }
        ended = true
        return fired
    }

    private func arm() {
        guard let at = clock.closeAt else { return }
        q.asyncAfter(deadline: .now() + max(0, at.timeIntervalSinceNow) + 0.05) {
            guard self.clock.due(Date()) else { return }
            if self.job?.cancelled == true { IDevice.ilog("self-close: the job was cancelled; staying open"); return }
            self.lock.lock()
            let go = !self.fired && !self.ended
            if go { self.fired = true }
            self.lock.unlock()
            if go { self.fire(self.clock.reason) }
        }
    }
}

// B76: on a stock phone iFizBox can't watch iOS's install once it is in the background, so signing.progress's false
// after a handoff means "lost sight", not "refused". Handed off: iFizBox went to the background during the watch, or
// iOS fetched the whole IPA (the install server's onServed) and no progress was seen after. A false seen while iFizBox
// stayed in front, with iOS never fetching the IPA or with progress seen to the end, stays a refusal.
// State per bundle ID, on the main queue; served/reset from any queue.
enum Handoff {
    private static var fetched = Set<String>()

    static func reset(_ bundleID: String) { DispatchQueue.main.async { fetched.remove(bundleID) } }
    static func served(_ bundleID: String) { DispatchQueue.main.async { fetched.insert(bundleID) } }
    static func wasServed(_ bundleID: String) -> Bool { fetched.contains(bundleID) }

    static func lostSight(served: Bool, away: Bool, seen: Bool) -> Bool { away || (served && !seen) }

    // How long a watch waits, once iOS has the whole IPA, for install progress to show before calling it handed off.
    static let servedQuiet: TimeInterval = 30
}

// B228: this file's device-log lines. NSLog never reaches the device log on iOS 27 (idevicesyslog and pymobiledevice3
// syslog live show none of it), os_log does, and %{public}@ keeps the text readable there, as IDevice.ilog.
enum DeviceLog {
    private static let log = OSLog(subsystem: "ifizbox.sideload", category: "install")
    static func say(_ s: String) { os_log("%{public}@", log: log, type: .default, s); AppLog.write(s) } // F601: and the app log
}

// B29: the install server's lines (each request iOS makes for the IPA, the bytes it got, a 404 after serving ended)
// for the progress page's console. They come after signing.install (or library.install) has answered, when its
// stream is closed, so they wait here per bundle ID until signing.progress (the page's follow of iOS's install)
// attaches and emits them. Also in the device log. say() from any queue; the rest on the main queue.
enum InstallLog {
    private static var waiting = [String: [String]]()
    private static var sinks = [String: (String) -> Void]()

    static func say(_ bundleID: String, _ line: String) {
        DeviceLog.say("\(Brand.name) install \(bundleID): " + line)
        DispatchQueue.main.async {
            if let sink = sinks[bundleID] { return sink(line) }
            var w = waiting[bundleID] ?? []
            w.append(line)
            waiting[bundleID] = Array(w.suffix(200))
        }
    }

    static func attach(_ bundleID: String, _ sink: @escaping (String) -> Void) {
        sinks[bundleID] = sink
        for l in waiting.removeValue(forKey: bundleID) ?? [] { sink(l) }
    }

    static func detach(_ bundleID: String) { sinks.removeValue(forKey: bundleID) }

    // A new install of the app: lines left from an earlier one are dropped.
    static func reset(_ bundleID: String) { DispatchQueue.main.async { waiting.removeValue(forKey: bundleID) } }
}

// B215: POST /sign/host in parts (worker/src/index.js): ?size= -> {token, partSize, parts}, PUT /sign/host/<t>/<i> each
// part, POST /sign/host/<t>/done -> {itms, manifest, ...}. A KV value holds 25 MB, so one body capped the signed IPA
// there (0.17.2's was 29.6 MB). Each step is tried up to 3 times on a dropped connection or a 5xx; a 4xx ends it with
// the server's own words. `done` gets the done answer's JSON or the error, once, off the main queue; cancel() stops it
// and hands `done` an error at once, as a cancelled upload task did.
final class HostUpload {
    private let file: URL, base: String, query: [URLQueryItem]
    private let onDone: (Result<[String: Any], Error>) -> Void
    private let lock = NSLock()
    private var task: URLSessionTask?, stopped = false, ended = false

    init(_ file: URL, server: String, app: SignedApp, done: @escaping (Result<[String: Any], Error>) -> Void) {
        self.file = file; self.base = server + "/sign/host"; self.onDone = done
        query = [URLQueryItem(name: "bundleid", value: app.bundleID), URLQueryItem(name: "version", value: app.version),
                 URLQueryItem(name: "title", value: app.name)]
    }

    private func done(_ r: Result<[String: Any], Error>) {
        lock.lock(); let first = !ended; ended = true; lock.unlock()
        if first { onDone(r) }
    }

    @discardableResult
    func start() -> HostUpload {
        let size = ((try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? NSNumber)?.int64Value ?? 0
        guard size > 0 else { done(.failure(Sideload.Failed(text: "server: the signed IPA is missing"))); return self }
        var q = URLComponents(string: base)!
        q.queryItems = query + [URLQueryItem(name: "size", value: String(size))]
        // a Signing Server from before B215 answers a POST without a body 413: it gets the IPA as one body, which it takes
        // up to 25 MB (a bigger IPA keeps the server's 413, as does a new server's "over HOST_MAX")
        let old = size <= 25 * 1024 * 1024
        send(q.url!, "POST", nil, failed: { code, e in code == 413 && old ? self.whole() : self.done(.failure(e)) }) { j in
            guard let t = j["token"] as? String, let part = (j["partSize"] as? NSNumber)?.int64Value, part > 0,
                  let parts = (j["parts"] as? NSNumber)?.intValue, parts > 0 else {
                return self.whole()
            }
            self.part(0, of: parts, size: part, total: size, token: t)
        }
        return self
    }

    private func whole() {
        var q = URLComponents(string: base)!
        q.queryItems = query
        send(q.url!, "POST", nil, file: file) { self.done(.success($0)) }
    }

    func cancel() {
        lock.lock(); stopped = true; let t = task; lock.unlock()
        t?.cancel()
        done(.failure(Sideload.Failed(text: "server: the upload was cancelled")))
    }

    private func part(_ i: Int, of parts: Int, size: Int64, total: Int64, token t: String) {
        if i == parts {
            return send(URL(string: "\(base)/\(t)/done")!, "POST", nil) { self.done(.success($0)) }
        }
        let data: Data
        do {
            let h = try FileHandle(forReadingFrom: file)
            defer { try? h.close() }
            try h.seek(toOffset: UInt64(Int64(i) * size))
            data = h.readData(ofLength: Int(min(size, total - Int64(i) * size)))
        } catch {
            return done(.failure(Sideload.Failed(text: "server: couldn't read the signed IPA (\(error.localizedDescription))")))
        }
        send(URL(string: "\(base)/\(t)/\(i)")!, "PUT", data) { _ in
            self.part(i + 1, of: parts, size: size, total: total, token: t)
        }
    }

    // One request (`body`, or `file` as the body); `next` gets its JSON on a 200. Retried twice on a dropped connection
    // or a 5xx; then `failed` (HTTP status, 0 without one) or `done` gets the error.
    private func send(_ url: URL, _ method: String, _ body: Data?, file: URL? = nil, tries: Int = 3,
                      failed: ((Int, Error) -> Void)? = nil, next: @escaping ([String: Any]) -> Void) {
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 300
        let finished = { (data: Data?, resp: URLResponse?, error: Error?) in
            self.lock.lock(); let stop = self.stopped; self.lock.unlock()
            if stop { return }
            let json = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any]
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if error == nil, code == 200, let j = json { return next(j) }
            if tries > 1, error != nil || code >= 500 {
                DeviceLog.say("[sideload] \(method) \(url.path) failed (\(error?.localizedDescription ?? "HTTP \(code)")), trying again")
                return DispatchQueue.global().asyncAfter(deadline: .now() + 2) {
                    self.send(url, method, body, file: file, tries: tries - 1, failed: failed, next: next)
                }
            }
            let why = (json?["error"] as? String) ?? error?.localizedDescription ?? "the server didn't answer"
            let e = Sideload.Failed(text: "server: \(why)")
            if let failed = failed { return failed(code, e) }
            self.done(.failure(e))
        }
        let t: URLSessionTask
        if let file = file { t = URLSession.shared.uploadTask(with: req, fromFile: file, completionHandler: finished) }
        else if let body = body { t = URLSession.shared.uploadTask(with: req, from: body, completionHandler: finished) }
        else { t = URLSession.shared.dataTask(with: req, completionHandler: finished) }
        lock.lock()
        if stopped { lock.unlock(); return }
        task = t
        lock.unlock()
        t.resume()
    }
}
