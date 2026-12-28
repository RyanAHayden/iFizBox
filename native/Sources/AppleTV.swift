// F612: an Apple TV over Wi-Fi, from the Lite app, with the pinned idevice (no computer, no VPN):
//   pair     the TV's own screen (Settings > Remotes and Devices > Remote App and Devices) advertises
//            _remotepairing-manual-pairing._tcp; rppairing_pair_network does pair-setup with the code it shows
//   connect  later the TV advertises _remotepairing._tcp, told apart by the altIRK pairing gave (TVAdvert);
//            tunnel_create_rppairing makes the RPPairing tunnel and RSD through idevice's userspace TCP stack
//   install  AFC upload and installation_proxy, on an IPA already signed for tvOS with this TV in its profile
// The bridge calls (sideload build only; the jailbreak app refuses them):
//   appletv.list               {tvs: [{id, name, model, udid, tvos?}]}: tvos as the last appletv.apps read it
//   appletv.nearby             {tvs: [{id, name, model}]}: the TVs showing their pairing screen now
//   appletv.pair {id}          emits [{step: "code"}] when the TV shows its code; answers {id, name, model, udid}
//   appletv.code {code}        that code ({ok: false} when it isn't 6 digits or no pairing waits for one)
//   appletv.pairCancel         ends a pairing that waits for the code
//   appletv.apps {id}          {apps: [{bundleID, name, version}]}
//   appletv.launch {id, bundleID}  starts an installed app on the TV (CoreDevice app service); {ok: true}
//   appletv.install {id, path} emits [{step: "upload"|"install", done: 0...1}]; answers {ok: true}
//   appletv.forget {id}        -> appletv.list
// Seen working on a real Apple TV 4K (tvOS 26.5): pair, apps, sign, install, launch (sideload/idevice/README.md).
import Foundation
import IDeviceFFI
import Security
import dnssd

enum AppleTV {
    static let pairingService = "_remotepairing-manual-pairing._tcp"
    static let tunnelService = "_remotepairing._tcp"
    private static let keychainService = "ifizbox.appletv"
    private static let codeLimit: TimeInterval = 300
    private static let queue = DispatchQueue(label: "ifizbox.appletv", qos: .userInitiated) // one connection at a time
    private static let pairQueue = DispatchQueue(label: "ifizbox.appletv.pair", qos: .userInitiated)

    typealias Failure = IDevice.Failure

    /// A paired TV, kept in the Keychain. `pairing` is idevice's rp_pairing_file.
    struct TV: Codable {
        let id: String, name: String, model: String, udid: String
        let altIRK: Data
        var pairing: Data
        var tvos: String? // its tvOS version, once a connection read it
        var info: [String: Any] {
            var i = ["id": id, "name": name, "model": model, "udid": udid]
            if let v = tvos { i["tvos"] = v }
            return i
        }
    }

    // ---- The paired TVs

    private static func query(_ id: String?) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService]
        if let id = id { q[kSecAttrAccount as String] = id }
        return q
    }

    static func paired() -> [TV] {
        var q = query(nil)
        q[kSecReturnAttributes as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitAll
        var found: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &found) == errSecSuccess, let items = found as? [[String: Any]] else { return [] }
        return items.compactMap { $0[kSecAttrAccount as String] as? String }.compactMap(tv).sorted { $0.name < $1.name }
    }

    private static func tv(_ id: String) -> TV? {
        var q = query(id)
        q[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &found) == errSecSuccess, let d = found as? Data else { return nil }
        return try? PropertyListDecoder().decode(TV.self, from: d)
    }

    private static func save(_ t: TV) throws {
        let value: [String: Any] = [kSecValueData as String: try PropertyListEncoder().encode(t),
                                    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var st = SecItemUpdate(query(t.id) as CFDictionary, value as CFDictionary)
        if st == errSecItemNotFound { st = SecItemAdd(query(t.id).merging(value) { $1 } as CFDictionary, nil) }
        guard st == errSecSuccess else { throw Failure(code: "keychain", text: "could not keep the Apple TV's pairing (\(st))") }
    }

    private static func known(_ id: String) throws -> TV {
        guard let t = tv(id) else { throw Failure(code: "not_paired", text: "pair this Apple TV first") }
        return t
    }

    private static func installID() -> String {
        let key = "ifizbox.appletv.install"
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: key)
        return id
    }

    // ---- Bonjour

    struct Advert { let instance: String, host: String, port: UInt16, txt: [String: String] }

    private final class Browse {
        let queue = DispatchQueue(label: "ifizbox.appletv.browse")
        var refs: [DNSServiceRef] = [], found: [String: Advert] = [:], names: [DNSServiceRef: String] = [:]
        var error: DNSServiceErrorType = 0
    }

    /// The services of `type` seen in `wait` seconds, resolved.
    private static func browse(_ type: String, wait: TimeInterval = 2) throws -> [Advert] {
        let box = Browse()
        let ctx = Unmanaged.passRetained(box)
        defer { ctx.release() }
        let added: DNSServiceBrowseReply = { _, flags, iface, err, name, type, domain, c in
            guard let c = c else { return }
            let b = Unmanaged<Browse>.fromOpaque(c).takeUnretainedValue()
            guard err == kDNSServiceErr_NoError else { b.error = err; return }
            guard flags & DNSServiceFlags(kDNSServiceFlagsAdd) != 0, let name = name, let type = type, let domain = domain else { return }
            var r: DNSServiceRef?
            guard DNSServiceResolve(&r, 0, iface, name, type, domain, AppleTV.resolved, c) == kDNSServiceErr_NoError, let ref = r else { return }
            b.names[ref] = String(cString: name)
            b.refs.append(ref)
            DNSServiceSetDispatchQueue(ref, b.queue)
        }
        var ref: DNSServiceRef?
        let st = DNSServiceBrowse(&ref, 0, 0, type, nil, added, ctx.toOpaque())
        guard st == kDNSServiceErr_NoError, let br = ref else { throw bonjourFailure(st) }
        DNSServiceSetDispatchQueue(br, box.queue)
        Thread.sleep(forTimeInterval: wait)
        box.queue.sync { // on its queue: no callback runs after this
            box.refs.forEach { DNSServiceRefDeallocate($0) }
            DNSServiceRefDeallocate(br)
        }
        if box.error != 0 { throw bonjourFailure(box.error) }
        return box.found.values.sorted { $0.instance < $1.instance }
    }

    /// A static, so the browse callback (a C function, no captures) can reach it.
    private static let resolved: DNSServiceResolveReply = { ref, _, _, err, _, host, port, len, record, c in
        guard err == kDNSServiceErr_NoError, let ref = ref, let c = c, let host = host else { return }
        let b = Unmanaged<Browse>.fromOpaque(c).takeUnretainedValue()
        guard let name = b.names[ref] else { return }
        let txt = record.map { TVAdvert.txt(Array(UnsafeBufferPointer(start: $0, count: Int(len)))) } ?? [:]
        b.found[name] = Advert(instance: name, host: String(cString: host), port: UInt16(bigEndian: port), txt: txt)
    }

    private static func bonjourFailure(_ e: DNSServiceErrorType) -> Failure {
        if e == kDNSServiceErr_NoAuth || e == kDNSServiceErr_PolicyDenied {
            return Failure(code: "local_network", text: "Local Network access is off for this app: turn it on in Settings > Privacy & Security > Local Network")
        }
        return Failure(code: "browse_failed", text: "could not look on the local network (Bonjour error \(e))")
    }

    /// The advert's host, resolved (IPv4 or IPv6, as the network gives it), passed to `body` as a sockaddr.
    private static func withAddress<T>(_ a: Advert, _ body: (UnsafePointer<sockaddr>, socklen_t) throws -> T) throws -> T {
        var hints = addrinfo()
        hints.ai_socktype = SOCK_STREAM
        var list: UnsafeMutablePointer<addrinfo>?
        let r = getaddrinfo(a.host, String(a.port), &hints, &list)
        guard r == 0, let first = list, let sa = first.pointee.ai_addr else {
            throw Failure(code: "connect_failed", text: "no address for \(a.host)")
        }
        defer { freeaddrinfo(first) }
        return try body(sa, first.pointee.ai_addrlen)
    }

    static func nearby() throws -> [[String: Any]] {
        try browse(pairingService).map { ["id": $0.instance, "name": $0.txt["name"] ?? $0.instance, "model": $0.txt["model"] ?? ""] }
    }

    // ---- Pairing

    /// Waits, on the pairing's thread, for the code the page sends.
    private final class CodeWait {
        let asked: () -> Void
        private let lock = NSLock(), answered = DispatchSemaphore(value: 0)
        private var code: String?, waiting = false, over = false
        private(set) var kept: UnsafeMutablePointer<CChar>? // what idevice was handed; freed with the pairing
        init(asked: @escaping () -> Void) { self.asked = asked }
        deinit { free(kept) }

        func give(_ c: String) -> Bool {
            lock.lock(); defer { lock.unlock() }
            guard waiting, !over else { return false }
            code = c; waiting = false
            answered.signal()
            return true
        }
        func cancel() {
            lock.lock(); over = true; waiting = false; lock.unlock()
            answered.signal()
        }
        var cancelled: Bool { lock.lock(); defer { lock.unlock() }; return over }

        /// "000000" (a wrong code, which ends the pairing) after a cancel or codeLimit.
        func next() -> UnsafePointer<CChar>? {
            lock.lock(); let go = !over; waiting = go; lock.unlock()
            if go {
                asked()
                if answered.wait(timeout: .now() + codeLimit) == .timedOut { cancel() }
            }
            lock.lock(); let c = over ? nil : code; lock.unlock()
            free(kept)
            kept = strdup(c ?? "000000")
            return kept.map { UnsafePointer($0) }
        }
    }

    private static let lock = NSLock()
    private static var waiting: CodeWait? // the pairing that runs; guarded by lock

    /// Ends the pairing that runs and takes its place. Called before the new one is queued: queued behind the old one,
    /// it couldn't end it.
    private static func newWait(asked: @escaping () -> Void) -> CodeWait {
        let wait = CodeWait(asked: asked)
        lock.lock(); waiting?.cancel(); waiting = wait; lock.unlock()
        return wait
    }

    /// idevice puts no time limit on its reads and nothing can interrupt them: the pairing runs on a thread of its own,
    /// which is left behind when a cancel or the time limit isn't answered, so the next pairing can run.
    private static func pair(_ id: String, wait: CodeWait) throws -> TV {
        defer { lock.lock(); if waiting === wait { waiting = nil }; lock.unlock() }
        final class Outcome: @unchecked Sendable { let done = DispatchSemaphore(value: 0); var result: Result<TV, Error>? }
        let out = Outcome()
        let th = Thread {
            out.result = Result { try pairNow(id, wait: wait) }
            out.done.signal()
        }
        th.stackSize = 4 << 20 // idevice runs its futures on this thread
        th.start()
        let deadline = Date().addingTimeInterval(codeLimit + 60)
        var stopBy: Date?
        while out.done.wait(timeout: .now() + 0.5) == .timedOut {
            if stopBy == nil, wait.cancelled || Date() > deadline { wait.cancel(); stopBy = Date().addingTimeInterval(IDevice.Limit.grace) }
            if let s = stopBy, Date() > s { throw Failure(code: "canceled", text: "pairing stopped: the Apple TV didn't answer") }
        }
        return try out.result!.get()
    }

    private static func pairNow(_ id: String, wait: CodeWait) throws -> TV {
        if wait.cancelled { throw Failure(code: "canceled", text: "pairing stopped") }
        guard let a = try browse(pairingService).first(where: { $0.instance == id }) else {
            throw Failure(code: "not_found", text: "that Apple TV isn't showing its pairing screen any more")
        }
        var file: OpaquePointer?
        // the name makes the identifier the TV files the pairing under: one of this install's own (B781), or another
        // iPhone's pairing takes its place
        try IDevice.check(rp_pairing_file_generate("\(Brand.name) \(installID())", &file), "pair_failed")
        defer { rp_pairing_file_free(file) }
        var peer: UnsafeMutablePointer<RpPairingPeerDeviceC>?
        let pin: @convention(c) (UnsafeMutableRawPointer?) -> UnsafePointer<CChar>? = { ctx in
            ctx.flatMap { Unmanaged<CodeWait>.fromOpaque($0).takeUnretainedValue().next() }
        }
        do {
            try withAddress(a) { sa, len in
                try IDevice.check(rppairing_pair_network(sa, len, Brand.name, file, pin,
                                                         Unmanaged.passUnretained(wait).toOpaque(), &peer), "pair_failed")
            }
        } catch {
            if wait.cancelled { throw Failure(code: "canceled", text: "pairing stopped") }
            throw error
        }
        guard let p = peer else { throw Failure(code: "pair_failed", text: "the Apple TV sent no identity") }
        defer { rppairing_peer_device_free(p) }
        func s(_ c: UnsafeMutablePointer<CChar>?) -> String { c.map { String(cString: $0) } ?? "" }
        let irk = withUnsafeBytes(of: p.pointee.alt_irk) { Data($0) }
        let t = TV(id: s(p.pointee.account_id), name: s(p.pointee.name), model: s(p.pointee.model),
                   udid: s(p.pointee.udid), altIRK: irk, pairing: try bytes(file))
        if wait.cancelled { throw Failure(code: "canceled", text: "pairing stopped") }
        try save(t)
        IDevice.ilog("Apple TV paired: \(t.model)")
        return t
    }

    static func giveCode(_ typed: String) -> Bool {
        guard let c = TVAdvert.code(typed) else { return false }
        lock.lock(); let w = waiting; lock.unlock()
        return w?.give(c) ?? false
    }

    static func cancelPairing() {
        lock.lock(); let w = waiting; lock.unlock()
        w?.cancel()
    }

    private static func bytes(_ rp: OpaquePointer?) throws -> Data {
        var p: UnsafeMutablePointer<UInt8>?
        var n: UInt = 0
        try IDevice.check(rp_pairing_file_to_bytes(rp, &p, &n), "pair_failed")
        defer { idevice_data_free(p, n) }
        return p.map { Data(bytes: $0, count: Int(n)) } ?? Data()
    }

    // ---- The tunnel

    /// One tunnel to a paired TV, on the thread IDevice.watched runs.
    private final class Session {
        var adapter: OpaquePointer?, handshake: OpaquePointer?
        private let watch: IDevice.Watch

        init(_ t: TV, watch: IDevice.Watch) throws {
            self.watch = watch
            watch.begin("looking for the Apple TV", IDevice.Limit.tunnel)
            guard let a = try browse(tunnelService).first(where: { TVAdvert.matches(altIRK: Array(t.altIRK), txt: $0.txt) }) else {
                throw Failure(code: "not_found", text: "\(t.name) isn't on this Wi-Fi. Wake it and try again")
            }
            watch.begin("connecting to the Apple TV (RemotePairing tunnel, RSD)", IDevice.Limit.tunnel)
            var rp: OpaquePointer?
            try t.pairing.withUnsafeBytes {
                try IDevice.check(rp_pairing_file_from_bytes($0.baseAddress?.assumingMemoryBound(to: UInt8.self), UInt(t.pairing.count), &rp), "bad_pairing")
            }
            defer { rp_pairing_file_free(rp) }
            // A pairing the TV dropped makes idevice start a new one and ask for a code (with no callback it sends
            // "000000" by itself): the callback only notes that, so the failure says to pair again
            var askedForCode = false
            let pin: @convention(c) (UnsafeMutableRawPointer?) -> UnsafePointer<CChar>? = { ctx in
                ctx?.assumingMemoryBound(to: Bool.self).pointee = true
                return nil // idevice's "000000"
            }
            do {
                try withAddress(a) { sa, len in
                    try withUnsafeMutablePointer(to: &askedForCode) {
                        try IDevice.check(tunnel_create_rppairing(sa, len, Brand.name, rp, pin, $0, &adapter, &handshake), "connect_failed")
                    }
                }
            } catch let e as Failure {
                // B781: a TV that turns the pairing down hangs up before it asks for a code; patches/0003 then gives
                // pair-verify's own failure
                if askedForCode || IDevice.connectFailure(e).code == "pairing_rejected" {
                    IDevice.ilog("Apple TV refused the pairing: \(e.text)")
                    // not started with the TV's name: errorWords capitalises the sentence
                    throw Failure(code: "pairing_rejected", text: "this Apple TV no longer knows this iPhone: pair it again")
                }
                IDevice.ilog("Apple TV connect failed: \(e.text)")
                throw e
            }
            guard adapter != nil, handshake != nil else { throw Failure(code: "connect_failed", text: "idevice made no tunnel") }
            watch.setCloser(adapter_clone(adapter))
        }

        deinit {
            watch.releaseCloser()
            if let h = handshake { rsd_handshake_free(h) }
            if let a = adapter { adapter_free(a) }
        }

        func installationProxy() throws -> OpaquePointer? {
            watch.begin("connecting to installation_proxy", IDevice.Limit.service)
            var c: OpaquePointer?
            try IDevice.check(installation_proxy_connect_rsd(adapter, handshake, &c), "install_failed")
            return c
        }

        /// The TV's tvOS version from lockdown; nil when it doesn't say (the pages then leave the row out).
        func osVersion() -> String? {
            watch.begin("asking lockdown for the tvOS version", IDevice.Limit.service)
            var c: OpaquePointer?
            if let e = lockdownd_connect_rsd(adapter, handshake, &c) { idevice_error_free(e); return nil }
            defer { lockdownd_client_free(c) }
            var value: plist_t?
            if let e = lockdownd_get_value(c, "ProductVersion", nil, &value) { idevice_error_free(e); return nil }
            defer { plist_free(value) }
            var s: UnsafeMutablePointer<CChar>?
            plist_get_string_val(value, &s)
            guard let p = s else { return nil }
            defer { plist_mem_free(p) }
            return String(cString: p)
        }

        func launch(_ bundleID: String) throws {
            watch.begin("connecting to the Apple TV's app service", IDevice.Limit.service)
            var c: OpaquePointer?
            try IDevice.check(app_service_connect_rsd(adapter, handshake, &c), "launch_failed")
            defer { app_service_free(c) }
            watch.begin("opening the app on the Apple TV", IDevice.Limit.service)
            var response: UnsafeMutablePointer<LaunchResponseC>?
            // no arguments; a copy already running is brought forward, not killed; not suspended; no stdio
            try IDevice.check(app_service_launch_app(c, bundleID, nil, 0, 0, 0, nil, &response), "launch_failed")
            app_service_free_launch_response(response)
        }
    }

    static func launch(_ id: String, bundleID: String) throws {
        let t = try known(id)
        try IDevice.watched("Apple TV launch") { w in
            try Session(t, watch: w).launch(bundleID)
        }
    }

    /// Keeps the version on a TV that is still paired (read again: forgotten or paired anew meanwhile).
    private static func keep(tvos: String?, of id: String) {
        guard let v = tvos, var t = tv(id), t.tvos != v else { return }
        t.tvos = v
        do { try save(t) } catch { IDevice.ilog("Apple TV: tvOS version not kept: \(error)") }
    }

    static func apps(_ id: String) throws -> [[String: Any]] {
        let t = try known(id)
        var version: String?
        let found: [[String: Any]] = try IDevice.watched("Apple TV apps") { w in
            let s = try Session(t, watch: w)
            version = s.osVersion()
            let ip = try s.installationProxy()
            defer { installation_proxy_client_free(ip) }
            w.begin("asking the Apple TV for its apps", IDevice.Limit.service)
            let opts = plist_new_dict()
            defer { plist_free(opts) }
            plist_dict_set_item(opts, "ApplicationType", plist_new_string("User"))
            var list: UnsafeMutablePointer<plist_t?>?
            var n = 0
            try IDevice.check(installation_proxy_browse(ip, opts, &list, &n), "apps_failed")
            defer { if let l = list { idevice_plist_array_free(l, UInt(n)) } }
            func string(_ dict: plist_t?, _ key: String) -> String? {
                guard let d = dict, plist_get_node_type(d) == PLIST_DICT, let v = plist_dict_get_item(d, key),
                      plist_get_node_type(v) == PLIST_STRING else { return nil }
                var p: UnsafeMutablePointer<CChar>?
                plist_get_string_val(v, &p)
                guard let c = p else { return nil }
                defer { plist_mem_free(c) }
                return String(cString: c)
            }
            guard let l = list else { return [] }
            return (0..<n).compactMap { i -> [String: Any]? in
                guard let bid = string(l[i], "CFBundleIdentifier") else { return nil }
                return ["bundleID": bid, "name": string(l[i], "CFBundleDisplayName") ?? string(l[i], "CFBundleName") ?? bid,
                        "version": string(l[i], "CFBundleShortVersionString") ?? ""]
            }
        }
        keep(tvos: version, of: id)
        return found
    }

    // ---- Installing

    private final class Progress { let f: (UInt64) -> Void; init(_ f: @escaping (UInt64) -> Void) { self.f = f } }

    /// `ipa` is signed for tvOS, its profile listing this TV.
    static func install(_ id: String, ipa: URL, progress: @escaping (String, Double) -> Void) throws {
        let t = try known(id)
        let size = (try ipa.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        try IDevice.watched("Apple TV install") { w in
            let s = try Session(t, watch: w)
            let remote = "\(IDevice.stagingDir)/\(UUID().uuidString).ipa"
            var afc: OpaquePointer?
            w.begin("connecting to AFC", IDevice.Limit.service)
            try IDevice.check(afc_client_connect_rsd(s.adapter, s.handshake, &afc), "afc_failed")
            defer { afc_client_free(afc) }
            // the staged copy goes, installed or not; a failure is still logged at the step that failed
            defer { w.cleanup { w.begin("removing \(remote)", IDevice.Limit.afcStep); afc_remove_path(afc, remote).map(idevice_error_free) } }
            try copy(ipa, size: size, to: remote, afc: afc, watch: w, progress: progress)
            do { try installStaged(remote, developer: true, session: s, watch: w, progress: progress) }
            catch let f as Failure where HerePackage.retryPlain(code: f.code, lib: f.lib, text: f.text) {
                // as the phone's route (B433): refused as a Developer package, once more as a plain one. installd
                // deleted the staged IPA when it refused, so it is copied again.
                IDevice.ilog("the Apple TV refused the Developer package: \(f.text); trying a plain install")
                do { try copy(ipa, size: size, to: remote, afc: afc, watch: w, progress: progress) } catch { throw f }
                try installStaged(remote, developer: false, session: s, watch: w, progress: progress)
            }
        }
    }

    private static func copy(_ ipa: URL, size: Int, to remote: String, afc: OpaquePointer?, watch w: IDevice.Watch,
                             progress: (String, Double) -> Void) throws {
            w.begin("opening \(remote) on the Apple TV", IDevice.Limit.afcStep)
            afc_make_directory(afc, IDevice.stagingDir).map(idevice_error_free) // there already: an error, and fine
            var file: OpaquePointer?
            try IDevice.check(afc_file_open(afc, remote, AfcWrOnly, &file), "upload_failed")
            do {
                let fh = try FileHandle(forReadingFrom: ipa)
                defer { try? fh.close() }
                var sent = 0
                w.begin("copying the IPA to the Apple TV", IDevice.Limit.upload)
                while let d = try fh.read(upToCount: 1 << 20), !d.isEmpty {
                    try d.withUnsafeBytes { try IDevice.check(afc_file_write(file, $0.baseAddress?.assumingMemoryBound(to: UInt8.self), d.count), "upload_failed") }
                    sent += d.count
                    w.alive("\(IDevice.mb(sent)) of \(IDevice.mb(size)) copied")
                    progress("upload", size > 0 ? Double(sent) / Double(size) : 0)
                }
            } catch {
                afc_file_close(file).map(idevice_error_free)
                throw error
            }
            w.begin("closing \(remote)", IDevice.Limit.afcStep)
            try IDevice.check(afc_file_close(file), "upload_failed")
    }

    private static func installStaged(_ remote: String, developer: Bool, session s: Session, watch w: IDevice.Watch,
                                      progress: @escaping (String, Double) -> Void) throws {
        let ip = try s.installationProxy()
        defer { installation_proxy_client_free(ip) }
        w.begin("installing on the Apple TV", IDevice.Limit.install)
        let opts: plist_t? = developer ? plist_new_dict() : nil
        defer { if let o = opts { plist_free(o) } }
        if let o = opts { plist_dict_set_item(o, "PackageType", plist_new_string(HerePackage.type)) }
        let box = Unmanaged.passRetained(Progress { pct in
            w.alive("\(pct)%")
            progress("install", Double(pct) / 100)
        })
        defer { box.release() }
        let cb: @convention(c) (UInt64, UnsafeMutableRawPointer?) -> Void = { pct, ctx in
            guard let ctx = ctx else { return }
            Unmanaged<Progress>.fromOpaque(ctx).takeUnretainedValue().f(pct)
        }
        try IDevice.check(installation_proxy_install_with_callback(ip, remote, opts, cb, box.toOpaque()), "install_failed")
    }

    // ---- The bridge

    static func register(_ b: Bridge) {
        AppleTVReminder.register(b) // F627: appletv.remind (AppleTVReminder.swift)
        b.on("appletv.list") { c in IDeviceBridge.quick(c) { ["tvs": paired().map { $0.info }] } }
        b.on("appletv.nearby") { c in run(c) { ["tvs": try nearby()] } }
        b.on("appletv.apps") { c in run(c) { ["apps": try apps(try text(c, "id"))] } }
        b.on("appletv.launch") { c in
            run(c) {
                try launch(try text(c, "id"), bundleID: try text(c, "bundleID"))
                return ["ok": true]
            }
        }
        b.on("appletv.pair") { c in
            let wait = newWait { c.emitOnMain([["step": "code"]]) } // asked on idevice's thread: WebKit is main only
            run(c, on: pairQueue) { try pair(try text(c, "id"), wait: wait).info }
        }
        b.on("appletv.code") { c in IDeviceBridge.quick(c) { ["ok": giveCode(c.params["code"] as? String ?? "")] } }
        b.on("appletv.pairCancel") { c in IDeviceBridge.quick(c) { cancelPairing(); return ["ok": true] } }
        b.on("appletv.install") { c in
            run(c) {
                // only a file of the app's own: the page names it
                let url = URL(fileURLWithPath: try text(c, "path")).standardizedFileURL
                let home = URL(fileURLWithPath: NSHomeDirectory()).standardizedFileURL.path
                guard url.path.hasPrefix(home + "/") else { throw Failure(code: "bad_file", text: "not one of this app's files") }
                KeepAlive.shared.begin() // the copy goes on when the app is left
                defer { KeepAlive.shared.end() }
                var last = -1
                try install(try text(c, "id"), ipa: url) { step, done in
                    let now = Int(done * 100)
                    guard now != last else { return }
                    last = now
                    c.emitOnMain([["step": step, "done": done]])
                }
                return ["ok": true]
            }
        }
        b.on("appletv.forget") { c in
            run(c) {
                SecItemDelete(query(try text(c, "id")) as CFDictionary)
                return ["tvs": paired().map { $0.info }]
            }
        }
    }

    private static func text(_ c: Bridge.Call, _ key: String) throws -> String {
        guard let s = c.params[key] as? String, !s.isEmpty else { throw Failure(code: "bad_request", text: "no \(key)") }
        return s
    }

    /// IDeviceBridge.run on this file's own queues: a connect to a TV must not hold up the phone's installs.
    private static func run(_ c: Bridge.Call, on q: DispatchQueue = queue, _ f: @escaping () throws -> Any?) {
        guard AppMode.current != .jailbreak else { return Apt.reply(c, nil, "jailbreak: Apple TV apps install from the sideload app") }
        q.async {
            do { Apt.reply(c, try f(), nil) } catch let e as Failure { Apt.reply(c, nil, e.errorDescription) } catch {
                Apt.reply(c, nil, "internal: \(error.localizedDescription)")
            }
        }
    }
}
