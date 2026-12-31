// The "no server" install route (docs/sideload.md, "idevice"): the app talks to this phone's own installd through
// idevice (MIT, built from source by build.sh beside this file) as if it were a computer on USB. The phone is
// reached at the built-in VPN's address for this phone, 10.7.0.1:
//   - iOS 17.4+ (and iOS 27, where lockdown's 62078 is refused over loopback): the RemotePairing service on 49152,
//     an RPPairing tunnel (tunnel_create_rppairing) and RSD, with a RemotePairing pairing made on the phone
//     (pairable host: Settings > Developer > Pair with <app> on this iPhone, a 6-digit code).
//   - older iOS: plain TCP lockdown on 62078 with a pairing file made on a computer (idevice_pair, jitterbugpair)
//     and imported, plus a heartbeat while it is connected.
// Install: AFC writes the signed IPA to PublicStaging, then installation_proxy installs it with progress. No
// itms-services manifest, so nothing goes to the Signing Server, and the app can update itself (installd closes it).
// The pairing is a full credential for the phone: it lives in the Keychain, this device only.
import Darwin
import dnssd
import Foundation
import IDeviceFFI
import os
import Security
import UIKit

enum IDevice {
    static let address = "10.7.0.1" // the phone itself, through the built-in VPN
    static let lockdownPort: UInt16 = 62078
    // The RemotePairing service. iOS advertises it over mDNS (_remotepairing._tcp); 49152 is the port it had on the
    // iPhone 15 (iOS 27.0.1) for every probe (journal/2026-11-19-f15-idevice-install/notes.md).
    static let remotePairingPort: UInt16 = 49152
    static let stagingDir = "/PublicStaging"
    static let queue = DispatchQueue(label: "ifizbox.idevice", qos: .userInitiated)

    struct Failure: LocalizedError {
        let code: String, text: String
        var lib: Int32? = nil // idevice's error code, when idevice gave the error (HereRecheck.droppedCodes)
        var errorDescription: String? { "\(code): \(text)" }
        /// B246: the connection to iOS went away (a drop or the watchdog's timeout), not an answer from iOS.
        var dropped: Bool { HereRecheck.isDropped(code: code, lib: lib) }
    }

    /// Throws idevice's error (and frees it). `code` is the bridge-facing prefix for this step.
    static func check(_ err: UnsafeMutablePointer<IdeviceFfiError>?, _ code: String) throws {
        guard let err = err else { return }
        let msg = err.pointee.message.map { String(cString: $0) } ?? "error \(err.pointee.code)"
        let n = err.pointee.code
        idevice_error_free(err)
        throw Failure(code: code, text: "\(msg) (\(n))", lib: n)
    }

    // ---- The pairing, in the Keychain

    enum Kind: String { case remotePairing = "rp", lockdown }

    private static let service = "ifizbox.idevice.pairing"

    static func savePairing(_ data: Data, kind: Kind) throws {
        // B507: nothing is deleted first, so a refused save leaves the kept pairing as it was
        let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                   kSecAttrAccount as String: kind.rawValue]
        let value: [String: Any] = [kSecValueData as String: data,
                                    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var st = SecItemUpdate(item as CFDictionary, value as CFDictionary)
        if st == errSecItemNotFound { st = SecItemAdd(item.merging(value) { $1 } as CFDictionary, nil) }
        guard st == errSecSuccess else { throw Failure(code: "keychain", text: "could not keep the pairing (\(st))") }
        deletePairing(kind == .remotePairing ? .lockdown : .remotePairing) // one pairing at a time
    }

    static func pairing() -> (kind: Kind, data: Data)? {
        for k in [Kind.remotePairing, .lockdown] {
            let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecAttrAccount as String: k.rawValue, kSecReturnData as String: true]
            var out: CFTypeRef?
            if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data { return (k, d) }
        }
        return nil
    }

    static func deletePairing(_ kind: Kind) {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                       kSecAttrAccount as String: kind.rawValue] as CFDictionary)
    }

    static func isLockdownRecord(_ data: Data) -> Bool {
        let plist = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
        return plist?["HostCertificate"] != nil
    }

    /// Which kind of pairing a file is: a lockdown pairing record (idevice_pair, jitterbugpair: a plist with
    /// HostCertificate/HostPrivateKey) or a RemotePairing one (idevice's rp_pairing_file). Checked by idevice itself.
    static func importPairing(_ data: Data) throws -> Kind {
        if isLockdownRecord(data) {
            var pf: OpaquePointer?
            try data.withUnsafeBytes { try check(idevice_pairing_file_from_bytes($0.baseAddress?.assumingMemoryBound(to: UInt8.self), UInt(data.count), &pf), "bad_pairing") }
            idevice_pairing_file_free(pf)
            try savePairing(data, kind: .lockdown)
            return .lockdown
        }
        var rp: OpaquePointer?
        try data.withUnsafeBytes { try check(rp_pairing_file_from_bytes($0.baseAddress?.assumingMemoryBound(to: UInt8.self), UInt(data.count), &rp), "bad_pairing") }
        rp_pairing_file_free(rp)
        try savePairing(data, kind: .remotePairing)
        return .remotePairing
    }

    // ---- Pairing on the phone (iOS 27): this app is the "computer" the phone pairs with
    //
    // idevice generates the host identity and TXT records (pairable_host_prepare) and runs the pairing on a socket
    // the phone has connected to (pairable_host_accept_fd); the networking is Apple's. A dual-stack listener on every
    // interface, published with DNSServiceRegister, so mDNSResponder advertises its own host name and the addresses
    // the phone's remotepairingdeviced can reach (loopback included). idevice's all-in-one pairable_host_accept
    // binds IPv4 only and answers mDNS itself (mdns-sd, an "idevice-XXXX.local." host): on the iPhone 15 Pro (iOS
    // 27.0.1) the phone resolved it but its connection stalled and never reached the listener (SYN in: 0).

    static let pairableHostService = "_remotepairing-pairable-host._tcp" // idevice's PAIRABLE_HOST_SERVICE_TYPE

    /// Ends a waiting pairOnPhone from any thread: stops accepting and shuts down a pairing in progress.
    final class PairCancel {
        private let lock = NSLock()
        private var canceled = false
        private var conn: Int32 = -1
        var isCanceled: Bool { lock.lock(); defer { lock.unlock() }; return canceled }
        func signal() {
            lock.lock(); canceled = true; let fd = conn; lock.unlock()
            if fd >= 0 { shutdown(fd, SHUT_RDWR) } // wakes idevice's read on its dup of this socket
        }
        fileprivate func track(_ fd: Int32) -> Bool {
            lock.lock(); defer { lock.unlock() }
            conn = fd
            return !canceled
        }
    }

    /// What pairOnPhone tells the page while it waits.
    enum PairEvent { case step(String, String), failed(String, String), pin(String) }

    // os_log, public: NSLog's lines never reached the syslog relay on iOS 27 (f15pair2), and os_log redacts a
    // dynamic string as <private> unless it is marked public.
    private static let pairLog = OSLog(subsystem: "ifizbox.idevice", category: "pair")
    static func log(_ s: String) { os_log("%{public}@", log: pairLog, type: .default, "\(Brand.name) pair: \(s)") }

    /// The 6-digit code for one pairing: made before anything listens, shown at once, and used by every try.
    static func newPairingCode() -> String { String(format: "%06d", Int.random(in: 0..<1_000_000)) }

    private final class PinBox { let show: (String) -> Void; init(_ f: @escaping (String) -> Void) { show = f } }

    private final class RegBox {
        let done = DispatchSemaphore(value: 0)
        var err: DNSServiceErrorType = 0
        var name = ""
        var signalled = false
    }

    /// Advertises the app as a pairable host and waits (blocking; call it on `queue`) until the phone pairs, the
    /// user cancels, or it fails. `code` (newPairingCode) is the 6-digit code pair-setup uses on every try, so the
    /// page shows it before the phone connects. `event` gets the steps and a failed try (the phone can try again).
    static func pairOnPhone(code: String, cancel: PairCancel, event: @escaping (PairEvent) -> Void) throws {
        // 1. The identity and what to publish
        var handle: OpaquePointer?
        var sid: UnsafeMutablePointer<CChar>?
        var txtPtr: UnsafeMutablePointer<UInt8>?
        var txtLen: UInt = 0
        try check(pairable_host_prepare(Brand.name, nil, false, &handle, &sid, &txtPtr, &txtLen, nil), "pair_failed")
        defer { pairable_host_free(handle) }
        // Our code, not one idevice draws after the phone connects (patches/0001: pairable_host_set_pin)
        try check(pairable_host_set_pin(handle, code), "pair_failed")
        let serviceID = sid.map { String(cString: $0) } ?? ""
        if let sid = sid { idevice_string_free(sid) }
        let txtPlist = txtPtr.map { Data(bytes: $0, count: Int(txtLen)) } ?? Data()
        if let t = txtPtr { idevice_data_free(t, txtLen) }
        guard let txt = (try? PropertyListSerialization.propertyList(from: txtPlist, format: nil)) as? [String: String] else {
            throw Failure(code: "pair_failed", text: "idevice gave no TXT records")
        }
        var record = Data() // DNS TXT: length-prefixed key=value strings
        for (k, v) in txt.sorted(by: { $0.key < $1.key }) {
            let kv = Data("\(k)=\(v)".utf8).prefix(255)
            record.append(UInt8(kv.count)); record.append(kv)
        }
        log("identity \(serviceID), TXT keys \(txt.keys.sorted().joined(separator: ","))")

        // 2. The listener: IPv6 socket that takes IPv4 too, every interface, a free port
        let lfd = socket(AF_INET6, SOCK_STREAM, IPPROTO_TCP)
        guard lfd >= 0 else { throw Failure(code: "pair_failed", text: "socket: \(String(cString: strerror(errno)))") }
        defer { close(lfd) }
        var off: Int32 = 0, on: Int32 = 1
        setsockopt(lfd, IPPROTO_IPV6, IPV6_V6ONLY, &off, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(lfd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
        var any = sockaddr_in6()
        any.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
        any.sin6_family = sa_family_t(AF_INET6)
        any.sin6_addr = in6addr_any
        let bound = withUnsafePointer(to: &any) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(lfd, $0, socklen_t(MemoryLayout<sockaddr_in6>.size)) } }
        guard bound == 0, listen(lfd, 4) == 0 else { throw Failure(code: "pair_failed", text: "listen: \(String(cString: strerror(errno)))") }
        var got = sockaddr_in6(); var gl = socklen_t(MemoryLayout<sockaddr_in6>.size)
        _ = withUnsafeMutablePointer(to: &got) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(lfd, $0, &gl) } }
        let port = UInt16(bigEndian: got.sin6_port)
        log("listening on [::]:\(port) (IPv4 and IPv6, every interface); addresses: \(interfaceAddresses())")
        event(.step("listening", "Listening on port \(port)."))

        // 3. Bonjour, by mDNSResponder
        let reg = RegBox()
        let regCtx = Unmanaged.passRetained(reg)
        defer { regCtx.release() }
        var sdRef: DNSServiceRef?
        let cb: DNSServiceRegisterReply = { _, _, err, name, _, _, ctx in
            guard let ctx = ctx else { return }
            let r = Unmanaged<RegBox>.fromOpaque(ctx).takeUnretainedValue()
            r.err = err
            r.name = name.map { String(cString: $0) } ?? ""
            if !r.signalled { r.signalled = true; r.done.signal() }
        }
        let st = record.withUnsafeBytes { buf in
            DNSServiceRegister(&sdRef, 0, 0, serviceID, pairableHostService, nil, nil, port.bigEndian,
                               UInt16(buf.count), buf.baseAddress, cb, regCtx.toOpaque())
        }
        guard st == kDNSServiceErr_NoError, let sd = sdRef else {
            log("DNSServiceRegister failed: \(st)")
            throw Failure(code: "pair_failed", text: bonjourError(st))
        }
        let bq = DispatchQueue(label: "ifizbox.idevice.bonjour")
        defer { bq.sync { DNSServiceRefDeallocate(sd) } } // on its queue: no callback runs after this
        DNSServiceSetDispatchQueue(sd, bq)
        if reg.done.wait(timeout: .now() + 10) == .timedOut {
            log("Bonjour: no answer from mDNSResponder in 10 s; still waiting for the iPhone")
        } else {
            let err = bq.sync { reg.err }
            guard err == kDNSServiceErr_NoError else {
                log("Bonjour registration failed: \(err)")
                throw Failure(code: "pair_failed", text: bonjourError(err))
            }
            log("Bonjour: registered \(bq.sync { reg.name }).\(pairableHostService) port \(port), every interface")
        }
        event(.step("advertised", "Waiting for the iPhone to connect (port \(port))."))

        // 4. Accept: one try at a time; a failed try keeps listening, so Pair can be tapped again on the phone
        let box = Unmanaged.passRetained(PinBox { event(.pin($0)) })
        defer { box.release() }
        let pinCb: @convention(c) (UnsafePointer<CChar>?, UnsafeMutableRawPointer?) -> Void = { p, ctx in
            guard let p = p, let ctx = ctx else { return }
            IDevice.log("pair-setup started; the phone asks for the code")
            Unmanaged<PinBox>.fromOpaque(ctx).takeUnretainedValue().show(String(cString: p))
        }
        while !cancel.isCanceled {
            var pfd = pollfd(fd: lfd, events: Int16(POLLIN), revents: 0)
            let n = poll(&pfd, 1, 250)
            if n < 0 && errno != EINTR { throw Failure(code: "pair_failed", text: "poll: \(String(cString: strerror(errno)))") }
            guard n > 0 else { continue }
            var peer = sockaddr_storage(); var pl = socklen_t(MemoryLayout<sockaddr_storage>.size)
            let cfd = withUnsafeMutablePointer(to: &peer) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { accept(lfd, $0, &pl) } }
            guard cfd >= 0 else { log("accept failed: \(String(cString: strerror(errno)))"); continue }
            let from = numericHost(&peer, pl)
            log("connection from \(from)")
            event(.step("connected", "The iPhone connected. Pairing…"))
            guard cancel.track(cfd) else { close(cfd); break }
            var out: OpaquePointer?
            let err = pairable_host_accept_fd(handle, cfd, pinCb, box.toOpaque(), nil, &out)
            _ = cancel.track(-1)
            close(cfd)
            do {
                try check(err, "pair_failed")
                defer { rp_pairing_file_free(out) }
                try savePairing(try bytes(out), kind: .remotePairing)
                log("paired; the pairing is saved")
                return
            } catch let e as Failure {
                if cancel.isCanceled { break }
                log("pairing with \(from) failed: \(e.text)")
                event(.failed("pairing", e.text))
            }
        }
        log("canceled")
        throw Failure(code: "canceled", text: "pairing stopped")
    }

    private static func bonjourError(_ e: DNSServiceErrorType) -> String {
        if e == kDNSServiceErr_NoAuth || e == kDNSServiceErr_PolicyDenied {
            return "Local Network access is off for this app: turn it on in Settings > Privacy & Security > Local Network (Bonjour error \(e))"
        }
        return "could not advertise on the local network (Bonjour error \(e))"
    }

    private static func numericHost(_ ss: UnsafeMutablePointer<sockaddr_storage>, _ len: socklen_t) -> String {
        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST)), serv = [CChar](repeating: 0, count: Int(NI_MAXSERV))
        let r = ss.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            getnameinfo($0, len, &host, socklen_t(host.count), &serv, socklen_t(serv.count), NI_NUMERICHOST | NI_NUMERICSERV)
        }
        return r == 0 ? "\(String(cString: host)) port \(String(cString: serv))" : "?"
    }

    /// This phone's interfaces and addresses, for the log ("lo0 127.0.0.1, en0 fe80::…, utun4 10.7.0.0").
    static func interfaceAddresses() -> String {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return "?" }
        defer { freeifaddrs(list) }
        var out: [String] = []
        for p in sequence(first: first, next: { $0.pointee.ifa_next }) {
            guard let a = p.pointee.ifa_addr, (p.pointee.ifa_flags & UInt32(IFF_UP)) != 0 else { continue }
            let fam = Int32(a.pointee.sa_family)
            guard fam == AF_INET || fam == AF_INET6 else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            let len = socklen_t(fam == AF_INET ? MemoryLayout<sockaddr_in>.size : MemoryLayout<sockaddr_in6>.size)
            if getnameinfo(a, len, &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                out.append("\(String(cString: p.pointee.ifa_name)) \(String(cString: host))")
            }
        }
        return out.joined(separator: ", ")
    }

    private static func bytes(_ rp: OpaquePointer?) throws -> Data {
        var p: UnsafeMutablePointer<UInt8>?
        var n: UInt = 0
        try check(rp_pairing_file_to_bytes(rp, &p, &n), "pair_failed")
        defer { idevice_data_free(p, n) }
        return p.map { Data(bytes: $0, count: Int(n)) } ?? Data()
    }

    // ---- Logging and time limits for connecting and installing
    //
    // One os_log line per step (subsystem ifizbox.idevice, category install), public, so the syslog relay shows it
    // (NSLog never reached it on iOS 27). idevice's own log (Info: no keys, no payloads) goes to Caches/idevice.log;
    // its last lines are copied into os_log when a step fails or stops answering.
    //
    // No idevice call has a read timeout (its 5 s limit covers TCP connects only), so a phone that stops answering
    // left the install waiting for ever (f15pair4, 2026-11-19: the tunnel stayed up, 14.4 MB went over it, then only
    // empty TCP segments, and the page never got an error). Every step now runs under a Watch: the work runs on its
    // own thread, and when a step goes quiet past its limit the tunnel is closed (adapter_close on a clone), which
    // makes idevice's waiting read fail, and the install fails with what stopped.

    private static let installLog = OSLog(subsystem: "ifizbox.idevice", category: "install")
    static func ilog(_ s: String) { os_log("%{public}@", log: installLog, type: .default, "\(Brand.name) install: \(s)") }

    static let libraryLogURL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("idevice.log")
    private static let libraryLogStarted: Bool = {
        var path = Array(libraryLogURL.path.utf8CString)
        let r = path.withUnsafeMutableBufferPointer { idevice_init_logger(Disabled, Info, $0.baseAddress) }
        ilog("idevice log: \(libraryLogURL.path) (\(r))")
        return true
    }()

    /// The last lines of idevice's own log, into os_log (after a failure).
    static func relayLibraryLog(_ lines: Int = 30) {
        guard let fh = try? FileHandle(forReadingFrom: libraryLogURL) else { return }
        defer { try? fh.close() }
        let end = (try? fh.seekToEnd()) ?? 0
        try? fh.seek(toOffset: end > 8192 ? end - 8192 : 0)
        let text = String(decoding: (try? fh.readToEnd()) ?? Data(), as: UTF8.self)
        for line in text.split(separator: "\n").suffix(lines) { ilog("idevice: \(line)") }
    }

    /// Time limits, in seconds. A step fails when nothing moved for its limit; progress (an uploaded chunk, an
    /// installd percentage) starts the clock again.
    enum Limit {
        static let tunnel: TimeInterval = 30   // RPPairing verify, the tunnel, the RSD handshake (or lockdown)
        static let service: TimeInterval = 20  // connecting to AFC or installation_proxy through RSD
        static let afcStep: TimeInterval = 20  // one AFC request (mkdir, open, close, remove)
        static let upload: TimeInterval = HereRecheck.CopyQuiet.ceiling // one 1 MB chunk; B292: shorter once chunks land fast
        static let install: TimeInterval = 180 // installd's next percentage (a big app verifies for a while)
        static let grace: TimeInterval = 10    // after closing the tunnel, for the stuck call to come back
    }

    /// The step running now and when it last moved; the watchdog's view of the work thread.
    final class Watch {
        private let lock = NSLock()
        private var step = "starting", limit = Limit.tunnel, last = Date()
        private var closer: OpaquePointer? // an AdapterHandle clone, only for adapter_close; freed here
        private(set) var detail = ""
        // B251: called by the watchdog with the step's quiet seconds, for this step only (begin clears it)
        private var quietHook: ((TimeInterval) -> Void)?
        private var stepNo = 0
        private var stopWhy: String? // set: the watchdog ends the step now (a second look found the work done)

        func begin(_ s: String, _ l: TimeInterval) {
            lock.lock(); step = s; limit = l; last = Date(); quietHook = nil; stepNo += 1; lock.unlock()
            IDevice.ilog("step: \(s) (limit \(Int(l)) s)")
        }
        /// B741: runs cleanup whose own steps don't stay: afterwards the step is the one it interrupted again, so
        /// watched's FAILED line names where the work stopped. A timeout inside still names the cleanup's step.
        func cleanup(_ body: () -> Void) {
            lock.lock(); let (s, l) = (step, limit); lock.unlock()
            body()
            lock.lock(); step = s; limit = l; last = Date(); lock.unlock()
        }
        /// B251: `f` gets the quiet seconds on every watchdog tick while the current step runs; it must not block.
        /// Returns the step's number, for stop(_:step:).
        func whileQuiet(_ f: @escaping (TimeInterval) -> Void) -> Int {
            lock.lock(); defer { lock.unlock() }
            quietHook = f
            return stepNo
        }
        var hook: ((TimeInterval) -> Void)? { lock.lock(); defer { lock.unlock() }; return quietHook }
        /// B251: ends step `n` now, if it is still the step running: `then` runs first, under the lock, so whatever
        /// it records is there before the watchdog acts. False when the step already ended.
        func stop(_ why: String, step n: Int, then: () -> Void) -> Bool {
            lock.lock(); defer { lock.unlock() }
            guard n == stepNo, stopWhy == nil else { return false }
            then()
            stopWhy = why
            return true
        }
        var stopRequest: String? { lock.lock(); defer { lock.unlock() }; return stopWhy }
        func alive(_ d: String? = nil) { lock.lock(); last = Date(); if let d = d { detail = d }; lock.unlock() }
        /// B292: a new quiet limit for the step running now (the copy's, from how fast chunks land).
        func setLimit(_ l: TimeInterval) { lock.lock(); limit = l; lock.unlock() }
        /// B292: how often the watchdog saw the app suspended; the copy leaves such gaps out of its pace.
        private var suspendedCount = 0
        func noteSuspended() { lock.lock(); suspendedCount += 1; lock.unlock() }
        var suspensions: Int { lock.lock(); defer { lock.unlock() }; return suspendedCount }
        var now: (step: String, limit: TimeInterval, quiet: TimeInterval) {
            lock.lock(); defer { lock.unlock() }
            return (step, limit, Date().timeIntervalSince(last))
        }
        func setCloser(_ a: OpaquePointer?) { lock.lock(); closer = a; lock.unlock() }
        /// Shuts the tunnel's TCP stack down: every read waiting on it fails at once.
        func closeTunnel() -> Bool {
            lock.lock(); defer { lock.unlock() }
            guard let c = closer else { return false }
            adapter_close(c).map(idevice_error_free)
            return true
        }
        func releaseCloser() {
            lock.lock(); let c = closer; closer = nil; lock.unlock()
            if let c = c { adapter_free(c) }
        }
    }

    private final class Outcome<T> {
        let done = DispatchSemaphore(value: 0)
        var result: Result<T, Error>?
    }

    /// Runs `body` on its own thread under a Watch and waits for it, at most each step's limit of quiet. A step that
    /// overruns closes the tunnel and throws "timeout: <step> …"; if the call still doesn't come back, its thread is
    /// left with everything it holds (nothing is freed under it).
    static func watched<T>(_ what: String, _ body: @escaping (Watch) throws -> T) throws -> T {
        _ = libraryLogStarted
        let w = Watch(), out = Outcome<T>()
        let t0 = Date()
        let th = Thread {
            do { out.result = .success(try body(w)) } catch { out.result = .failure(error) }
            out.done.signal()
        }
        th.stackSize = 4 << 20 // idevice runs its futures on this thread (block_on)
        th.qualityOfService = .userInitiated // B246: as IDevice.queue, so leaving the app doesn't demote the copy
        th.start()
        var tick = Date()
        while out.done.wait(timeout: .now() + 0.5) == .timedOut {
            // B246: a wait that took far longer than 0.5 s means iOS suspended the app (it left the front without
            // KeepAlive holding it). The step's clock starts again: its call gets its whole limit after the app is
            // back, rather than a timeout for the time nothing here could run.
            let gap = Date().timeIntervalSince(tick)
            tick = Date()
            if gap > 5 {
                ilog("the app was suspended for \(Int(gap)) s (\(AppFront.now ? "in front" : "in the background") now); \(w.now.step) gets its time again")
                w.alive()
                w.noteSuspended()
                continue
            }
            if let why = w.stopRequest {
                // B251: the work is done elsewhere (a second look); the call still waits on the first connection
                ilog("ending \(w.now.step): \(why); closing the tunnel")
                let closed = w.closeTunnel()
                if out.done.wait(timeout: .now() + Limit.grace) == .timedOut {
                    ilog("the waiting call didn't come back (tunnel closed: \(closed)); leaving it")
                } else if case .success(let v)? = out.result {
                    ilog("\(what): done in \(String(format: "%.1f", Date().timeIntervalSince(t0))) s (finished on its own)")
                    return v
                }
                throw Failure(code: "stopped", text: why)
            }
            let n = w.now
            w.hook?(n.quiet)
            guard n.quiet > n.limit else { continue }
            let why = "\(n.step): no answer from iOS for \(Int(n.limit)) s" + (w.detail.isEmpty ? "" : " (\(w.detail))")
            ilog("TIMEOUT \(why); closing the tunnel")
            let closed = w.closeTunnel()
            if out.done.wait(timeout: .now() + Limit.grace) == .timedOut {
                ilog("the stuck call didn't come back (tunnel closed: \(closed)); leaving it")
            } else if case .failure(let e)? = out.result {
                ilog("the stuck call ended with: \(e.localizedDescription)")
            }
            relayLibraryLog()
            throw Failure(code: "timeout", text: "\(why). Check the connection and try again")
        }
        switch out.result! {
        case .success(let v):
            ilog("\(what): done in \(String(format: "%.1f", Date().timeIntervalSince(t0))) s")
            return v
        case .failure(let e):
            ilog("\(what): FAILED at \(w.now.step) after \(String(format: "%.1f", Date().timeIntervalSince(t0))) s: \((e as? Failure)?.errorDescription ?? e.localizedDescription)")
            relayLibraryLog()
            throw e
        }
    }

    /// B246: whether the app is in front, readable from any thread (for the copy's speed in the log and on the page,
    /// and the watchdog's suspension note).
    enum AppFront {
        private static let lock = NSLock()
        private static var front = true
        private static var watching = false
        private static var leftAt: Date? // guarded by lock: nil in front
        private static var left = 0 // guarded by lock
        /// B849: how often the app was left, so a start can tell it was, though the app is back.
        static var lefts: Int { lock.lock(); defer { lock.unlock() }; return left }
        /// B423: how long the app has been in the background; 0 in front.
        static var away: TimeInterval { lock.lock(); defer { lock.unlock() }; return leftAt.map { Date().timeIntervalSince($0) } ?? 0 }
        static var now: Bool { lock.lock(); defer { lock.unlock() }; return front }
        private static func set(_ f: Bool) { lock.lock(); if front, !f { left += 1 }; front = f; leftAt = f ? nil : leftAt ?? Date(); lock.unlock() }

        /// Starts following the app's state; call it on the main thread (idempotent).
        static func watch() {
            guard !watching else { return }
            watching = true
            set(UIApplication.shared.applicationState != .background)
            let nc = NotificationCenter.default
            nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { _ in
                set(false); IDevice.ilog("the app went to the background")
            }
            nc.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { _ in
                set(true); IDevice.ilog("the app is in front again")
                LocalVPN.takeDownLeftOver()
            }
            // the first launch's own way to the front
            nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { _ in set(true) }
        }
    }

    /// B246: install() connects again after a drop and carries on where the last try stopped.
    private final class HereRun {
        let ipa: URL, size: Int, remote: String, bundleID: String?, version: String?
        let began = Date()      // R91: for the connect time in the log
        var connected = false   // the first try got as far as a session: later drops are worth connecting again
        var before: HereRecheck.Before?  // what iOS listed before the install; nil until asked
        var sent = 0            // bytes of the IPA iOS has
        var copied = false      // the whole IPA is in PublicStaging
        var speed = HereRecheck.CopySpeed()
        var copyStart: Date?
        var lastLanded: Date?   // B293: when the last chunk landed, kept across reconnects for the speed summary
        var installSent = false // installation_proxy got the install
        var askUntil: Date?     // after a drop, how long to keep asking iOS for the app (one deadline per install)
        var onConnect: (() -> Void)? // after an airplane wait: what to say once the connection is open
        let away = VPNStart.Away() // B849: this install's one VPN start with the app in the background
        var lookedInstalled = false // B251: a second look found the new copy while installd's step was quiet
        var cancelled: () -> Bool = { false } // B443: a first connect's VPN start ends on Cancel
        /// B490: the copy, and the reconnects, end on Cancel too, so the VPN's hold goes at once.
        func checkCancelled() throws { if cancelled() { throw Failure(code: "cancelled", text: "Cancelled") } }
        var plain = false       // B433: iOS refused the Developer package; the one retry goes without it
        func copyAgainPlain() {
            plain = true; copied = false; installSent = false; sent = 0
            speed = HereRecheck.CopySpeed(); copyStart = nil; lastLanded = nil
        }
        init(ipa: URL, size: Int, remote: String, bundleID: String?, version: String?) {
            self.ipa = ipa; self.size = size; self.remote = remote; self.bundleID = bundleID; self.version = version
        }
    }

    // ---- B220: which port RemotePairing listens on
    //
    // remotepairingd's port isn't fixed: 49152 is the first port of iOS's dynamic range, which it gets when it starts
    // early, and a restart (the phone's or the service's) can leave it elsewhere. Every connect to 49152 was then
    // refused while the app said the pairing was fine. The service is advertised over mDNS (_remotepairing._tcp), as
    // idevice's own pair_rsd_ios finds it. The port that worked last is tried first, then 49152, then every advertised
    // port; a probe on 10.7.0.1 picks the one this phone answers on (another
    // device's advertised port is refused here, so it costs a millisecond). Every port refused means nothing serves
    // RemotePairing for this pairing any more (the phone dropped it): code "refused", and the page pairs again.

    static let remotePairingService = "_remotepairing._tcp"
    // The port that answered last, for this run of the app only (nothing of the route is kept outside the Keychain).
    private static let portLock = NSLock()
    private static var lastPort: UInt16?
    static var lastRemotePairingPort: UInt16? {
        get { portLock.lock(); defer { portLock.unlock() }; return lastPort }
        set { portLock.lock(); lastPort = newValue; portLock.unlock() }
    }

    /// The ports to try, in order, before the advertised ones: the last good one, then 49152.
    static func knownRemotePairingPorts() -> [UInt16] {
        var out: [UInt16] = []
        for p in [lastRemotePairingPort, remotePairingPort].compactMap({ $0 }) where !out.contains(p) { out.append(p) }
        return out
    }

    /// The port this phone answers RemotePairing on, by `probe` (a TCP connect over the route in use). Throws
    /// "refused" when every candidate refused; otherwise the first port that didn't answer (a refused one can't be
    /// it), and the connect says what's wrong (the VPN off). Blocking.
    static func findRemotePairingPort(via: String = "the VPN", probe: (UInt16) -> VPNCheck.Probe) throws -> UInt16 {
        var tried: [UInt16] = [], refused: [UInt16] = [], silent: [UInt16] = []
        func attempt(_ ports: [UInt16]) -> UInt16? {
            for p in ports where !tried.contains(p) {
                tried.append(p)
                switch probe(p) {
                case .connected: return p
                case .refused: refused.append(p)
                case .silent: silent.append(p)
                }
            }
            return nil
        }
        let known = knownRemotePairingPorts()
        var found = attempt(known)
        if found == nil {
            let advertised = advertisedRemotePairingPorts()
            ilog("RemotePairing: \(known.map(String.init).joined(separator: ", ")) didn't answer; advertised: \(advertised.isEmpty ? "none" : advertised.map(String.init).joined(separator: ", "))")
            found = attempt(advertised)
        }
        if let p = found {
            if p != lastRemotePairingPort { lastRemotePairingPort = p; ilog("RemotePairing is on port \(p)") }
            return p
        }
        // A port that didn't answer may still be the one (a slow route); one that refused isn't
        if let p = silent.first { return p }
        // B316: lockdownd (62078) listens whatever app is paired. When it refuses too, the route turns every connection
        // down (the user's phone on cellular refused 49152 and 62078 alike, while the desktop reached
        // the 15's on Wi-Fi), and pairing again can't help: "route_refused", with the route named.
        let control = probe(lockdownPort)
        ilog("RemotePairing refused on \(refused.map(String.init).joined(separator: ", ")); lockdown's \(lockdownPort) through \(via): \(control)")
        if control == .refused {
            throw Failure(code: "route_refused", text: "this iPhone refused every connection through \(via), lockdown's port \(lockdownPort) too, so it isn't the pairing")
        }
        throw Failure(code: "refused", text: "this iPhone refused RemotePairing on port \(refused.map(String.init).joined(separator: ", ")): it no longer has this pairing. Pair again")
    }

    private final class BrowseBox {
        let lock = NSLock()
        var ports: [UInt16] = []
        var refs: [DNSServiceRef] = [] // the resolves under way, freed with the browse
        var error: DNSServiceErrorType = 0
        let queue = DispatchQueue(label: "ifizbox.idevice.browse") // every callback runs here
    }

    private static let resolvedReply: DNSServiceResolveReply = { _, _, _, err, _, _, port, _, _, c in
        guard err == kDNSServiceErr_NoError, let c = c else { return }
        let b = Unmanaged<BrowseBox>.fromOpaque(c).takeUnretainedValue()
        let p = UInt16(bigEndian: port)
        b.lock.lock(); if p > 0, !b.ports.contains(p) { b.ports.append(p) }; b.lock.unlock()
    }

    /// The ports _remotepairing._tcp is advertised on (this phone's own service among them), gathered for `wait`
    /// seconds. Needs Local Network access and the type in Info-sideload.plist's NSBonjourServices; [] without them.
    static func advertisedRemotePairingPorts(wait: TimeInterval = 2) -> [UInt16] {
        let box = BrowseBox()
        let ctx = Unmanaged.passRetained(box)
        defer { ctx.release() }
        let q = box.queue
        var browse: DNSServiceRef?
        let found: DNSServiceBrowseReply = { _, flags, iface, err, name, type, domain, c in
            guard let c = c else { return }
            let b = Unmanaged<BrowseBox>.fromOpaque(c).takeUnretainedValue()
            guard err == kDNSServiceErr_NoError else { b.error = err; return }
            guard flags & DNSServiceFlags(kDNSServiceFlagsAdd) != 0, let name = name, let type = type, let domain = domain else { return }
            var r: DNSServiceRef?
            guard DNSServiceResolve(&r, 0, iface, name, type, domain, IDevice.resolvedReply, c) == kDNSServiceErr_NoError, let ref = r else { return }
            DNSServiceSetDispatchQueue(ref, b.queue)
            b.refs.append(ref)
        }
        let st = DNSServiceBrowse(&browse, 0, 0, remotePairingService, nil, found, ctx.toOpaque())
        guard st == kDNSServiceErr_NoError, let br = browse else {
            ilog("RemotePairing browse failed: \(st)")
            return []
        }
        DNSServiceSetDispatchQueue(br, q)
        Thread.sleep(forTimeInterval: wait)
        q.sync { // on its queue: no callback runs after this
            for r in box.refs { DNSServiceRefDeallocate(r) }
            box.refs = []
            DNSServiceRefDeallocate(br)
        }
        if box.error != 0 { ilog("RemotePairing browse: error \(box.error)") }
        box.lock.lock(); defer { box.lock.unlock() }
        return box.ports
    }

    /// B220: a failed RemotePairing connect, by what it means for the page: "refused" (nothing listens: the pairing
    /// is gone from the phone) and "pairing_rejected" (the phone answered but turned the pairing down) both mean
    /// pair again; anything else stays connect_failed (the VPN, the network).
    static func connectFailure(_ e: Failure) -> Failure {
        let t = e.text
        if t.contains("RemotePairing(") || t.contains("PairVerifyFailed") || t.contains("Pairing rejected") {
            return Failure(code: "pairing_rejected", text: "this iPhone didn't accept the pairing (\(t)). Pair again")
        }
        if t.localizedCaseInsensitiveContains("connection refused") {
            return Failure(code: "refused", text: "this iPhone refused the connection (\(t)): it no longer has this pairing. Pair again")
        }
        return e
    }

    /// B274: the phone took the TCP connection, then reset the RemotePairing channel during pair-verify (idevice's
    /// Socket(UnexpectedEof "early eof") from tunnel_create_rppairing; remotepairingd's verifyManualPairing dropping
    /// it, R55 on the iPhone 15 Pro): a pairing it no longer accepts. Matched as the page does (core/installroute.js
    /// earlyEOF). Not folded into connectFailure: on a reconnect mid-install it stays a drop that is tried again.
    /// B416: a reset is the same: with no host paired, remotepairingd takes the TCP connection, then resets it
    /// (Socket(Os { code: 54, kind: ConnectionReset, … })); the page's connectReset.
    static func isEarlyEOF(_ e: Failure) -> Bool {
        e.code == "connect_failed" && (e.text.contains("UnexpectedEof") || e.text.localizedCaseInsensitiveContains("early eof")
            || e.text.contains("ConnectionReset") || e.text.localizedCaseInsensitiveContains("connection reset by peer"))
    }

    /// B274: the install's first connect ending in isEarlyEOF, in the words Check Connection uses for it (Pair Again).
    static func pairAgain(_ e: Failure, via: String) -> Failure {
        Failure(code: "pair_again", text: "this iPhone answered through \(via), then closed the connection: it no longer accepts \(Brand.name)'s pairing. Pair again in Settings > Installation", lib: e.lib)
    }

    // ---- Connecting

    static func sockaddr4(_ port: UInt16, host: String = address) -> sockaddr_in {
        var a = sockaddr_in()
        a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        a.sin_family = sa_family_t(AF_INET)
        a.sin_port = port.bigEndian
        inet_pton(AF_INET, host, &a.sin_addr)
        return a
    }

    /// One connection to the phone's services, over whichever route the stored pairing is for. Made and used on the
    /// one thread `watched` runs (idevice's handles aren't thread safe); only the Watch's adapter clone is touched
    /// from the watchdog.
    ///
    /// RemotePairing (the order idevice's own pair_rsd_ios tool and StikDebug use): tunnel_create_rppairing does the
    /// TCP connect to 49152, pair-verify, createListener, the TLS-PSK tunnel on the port the phone answers, and the
    /// RSD handshake to the RSD port the tunnel's handshake names, all through idevice's userspace TCP stack (jktcp)
    /// to the tunnel's server address (fd4f:…::1), not the OS network. The adapter's I/O task keeps running on
    /// idevice's multi-thread runtime after the call returns, for as long as `adapter` (or a clone) lives. The
    /// RPPairing control connection is dropped when the call returns ("host disconnected" in remotepairingdeviced's
    /// log): the tunnel stays up without it (its stats go on every 30 s), as for every idevice user.
    final class Session {
        private var provider: OpaquePointer? // lockdown: IdeviceProviderHandle
        private var adapter: OpaquePointer?  // RemotePairing: AdapterHandle (the tunnel)
        private var handshake: OpaquePointer? // and its RsdHandshakeHandle
        private var heartbeat: OpaquePointer?
        private var beating = false
        private let watch: Watch
        private let finishing: Bool // B423: an install already connected: the VPN may start in the background
        private let cancelled: () -> Bool // B443: asked while the VPN starts
        private let second: Bool // a second look beside the install's own session: rides on its VPN
        private var away: VPNStart.Away? // B849: an install's one VPN start with the app in the background
        let kind: Kind
        private var awake: LocalVPN.BackgroundHold? // B423: a check has no KeepAlive: leaving the app lets it end
        private var builtIn = false // through the built-in VPN, held (LocalVPN.begin) until deinit
        var via: String { LocalVPN.routeName }

        /// Where to connect for `port`: the built-in VPN turns on here and the connect goes to 10.7.0.1 through it.
        /// F447: through LocalDevVPN (Connect Through, or a build without Network Extensions) nothing turns on: the
        /// connect goes to 10.7.0.1 through its tunnel when that is up, and says to turn it on when not.
        private func endpoint(_ port: UInt16) throws -> (String, UInt16) {
            if LocalVPN.viaApp {
                guard VPNCheck.appUp() else { throw LocalVPN.appOff() }
                return (address, port)
            }
            guard LocalVPN.available else { throw Failure(code: "vpn_failed", text: "this build has no Network Extensions, so \(Brand.name) can't connect to this iPhone") }
            // it failed a moment ago: the same error again, not a new start
            if LocalVPN.failedNow() { throw Session.lastVPNFailure() }
            if second || builtIn { return (address, port) } // a second look rides on the install's own session's VPN
            watch.begin("turning on \(LocalVPN.name)", Limit.tunnel)
            let w = watch
            do {
                try LocalVPN.begin(finishing: finishing, away: away) {
                    w.alive($0)
                    if self.cancelled() { throw Failure(code: "cancelled", text: "Cancelled") }
                }
                builtIn = true
                awake = LocalVPN.BackgroundHold("\(LocalVPN.name) on")
                return (address, port)
            } catch {
                let failure = (error as? Failure) ?? Failure(code: "vpn_failed", text: "\(LocalVPN.name) didn't start: \(error.localizedDescription)")
                if failure.code != "cancelled" { Session.keepVPNFailure(failure) }
                throw failure
            }
        }

        // B378: the built-in VPN's last start failure, said again while LocalVPN.failedNow skips a new start
        private static let failureLock = NSLock()
        private static var vpnFailure: Failure? // guarded by failureLock
        static func keepVPNFailure(_ f: Failure) { failureLock.lock(); vpnFailure = f; failureLock.unlock() }
        static func lastVPNFailure() -> Failure {
            failureLock.lock(); defer { failureLock.unlock() }
            return vpnFailure ?? Failure(code: "vpn_failed", text: "\(LocalVPN.name) didn't start a moment ago")
        }
        init(watch: Watch, second: Bool = false, finishing: Bool = false, cancelled: @escaping () -> Bool = { false }, away: VPNStart.Away? = nil) throws {
            self.watch = watch
            self.away = away
            self.cancelled = cancelled
            self.finishing = finishing
            self.second = second
            guard let (kind, data) = IDevice.pairing() else {
                throw Failure(code: "not_paired", text: "pair this iPhone first (Settings > Installation)")
            }
            self.kind = kind
            switch kind {
            case .remotePairing:
                ilog("addresses: \(interfaceAddresses())")
                let first = try endpoint(remotePairingPort)
                let host = first.0
                var port = first.1
                // the port it listens on now, by a probe over the same route
                watch.begin("finding RemotePairing's port through \(via)", Limit.tunnel)
                let w = watch
                let rpPort = try IDevice.findRemotePairingPort(via: via) { p in
                    w.alive("probing port \(p)") // each probe gets the step's whole limit
                    return VPNCheck.probe(p)
                }
                if rpPort != remotePairingPort { port = rpPort }
                watch.begin("connecting to iOS at \(host):\(port) through \(via) (RemotePairing tunnel, RSD)", Limit.tunnel)
                var rp: OpaquePointer?
                try data.withUnsafeBytes { try check(rp_pairing_file_from_bytes($0.baseAddress?.assumingMemoryBound(to: UInt8.self), UInt(data.count), &rp), "bad_pairing") }
                defer { rp_pairing_file_free(rp) }
                var a = sockaddr4(port, host: host)
                let t0 = Date()
                let err = withUnsafePointer(to: &a) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        tunnel_create_rppairing($0, socklen_t(MemoryLayout<sockaddr_in>.size), Brand.name, rp, nil, nil, &adapter, &handshake)
                    }
                }
                do { try check(err, "connect_failed") } catch let e as Failure { throw IDevice.connectFailure(e) }
                guard adapter != nil, handshake != nil else { throw Failure(code: "connect_failed", text: "idevice made no tunnel") }
                watch.setCloser(adapter_clone(adapter))
                ilog("tunnel and RSD up in \(String(format: "%.2f", Date().timeIntervalSince(t0))) s: \(rsdSummary())")
                // A pair-verify that fell back to pair-setup updates the file in place: keep what it is now.
                if let now = try? IDevice.bytes(rp), now != data { try? savePairing(now, kind: .remotePairing) }
            case .lockdown:
                let (host, port) = try endpoint(lockdownPort)
                watch.begin("connecting to iOS at \(host):\(port) through \(via) (lockdown)", Limit.tunnel)
                var pf: OpaquePointer?
                try data.withUnsafeBytes { try check(idevice_pairing_file_from_bytes($0.baseAddress?.assumingMemoryBound(to: UInt8.self), UInt(data.count), &pf), "bad_pairing") }
                var a = sockaddr4(port, host: host)
                let err = withUnsafePointer(to: &a) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { idevice_tcp_provider_new($0, pf, Brand.name, &provider) }
                }
                if err != nil { idevice_pairing_file_free(pf) } // consumed only on success
                try check(err, "connect_failed")
                try check(heartbeat_connect(provider, &heartbeat), "connect_failed")
                ilog("lockdown connected, heartbeat on")
                startHeartbeat()
            }
        }

        /// "RSD <uuid>, 63 services; AFC on 52012, installation_proxy on 52040", for the log.
        private func rsdSummary() -> String {
            var parts: [String] = []
            var uuid: UnsafeMutablePointer<CChar>?
            if rsd_get_uuid(handshake, &uuid).map({ idevice_error_free($0) }) == nil, let u = uuid {
                parts.append("RSD \(String(cString: u))"); rsd_free_string(u)
            }
            var all: UnsafeMutablePointer<CRsdServiceArray>?
            if rsd_get_services(handshake, &all).map({ idevice_error_free($0) }) == nil, let s = all {
                parts.append("\(s.pointee.count) services"); rsd_free_services(s)
            }
            for (label, name) in [("AFC", "com.apple.afc.shim.remote"), ("installation_proxy", "com.apple.mobile.installation_proxy.shim.remote")] {
                var info: UnsafeMutablePointer<CRsdService>?
                if let e = rsd_get_service_info(handshake, name, &info) { idevice_error_free(e); parts.append("\(label) MISSING") }
                else if let i = info { parts.append("\(label) on \(i.pointee.port)"); rsd_free_service(i) }
            }
            return parts.joined(separator: ", ")
        }

        /// lockdown drops a client that stops answering its heartbeat: answer marco with polo while connected.
        private func startHeartbeat() {
            beating = true
            Thread.detachNewThread { [weak self] in
                var interval: UInt64 = 15
                while let s = self, s.beating, let hb = s.heartbeat {
                    var next: UInt64 = 0
                    if heartbeat_get_marco(hb, interval, &next) != nil || heartbeat_send_polo(hb) != nil { break }
                    if next > 0 { interval = next }
                }
            }
        }

        func afc() throws -> OpaquePointer? {
            watch.begin("connecting to AFC", Limit.service)
            var c: OpaquePointer?
            switch kind {
            case .remotePairing: try check(afc_client_connect_rsd(adapter, handshake, &c), "afc_failed")
            case .lockdown: try check(afc_client_connect(provider, &c), "afc_failed")
            }
            ilog("AFC connected")
            return c
        }

        /// This phone's UDID from lockdown (GetValue UniqueDeviceID): for registering it in the developer account
        /// (native/Sources/ASC.swift), when the app's own profile lists several devices.
        func udid() throws -> String {
            watch.begin("asking lockdown for the UDID", Limit.service)
            var c: OpaquePointer?
            switch kind {
            case .remotePairing: try check(lockdownd_connect_rsd(adapter, handshake, &c), "udid_failed")
            case .lockdown: try check(lockdownd_connect(provider, &c), "udid_failed")
            }
            defer { lockdownd_client_free(c) }
            var value: plist_t?
            try check(lockdownd_get_value(c, "UniqueDeviceID", nil, &value), "udid_failed")
            defer { plist_free(value) }
            var s: UnsafeMutablePointer<CChar>?
            plist_get_string_val(value, &s)
            guard let p = s else { throw Failure(code: "udid_failed", text: "lockdown gave no UniqueDeviceID") }
            defer { plist_mem_free(p) }
            return String(cString: p)
        }

        func installationProxy() throws -> OpaquePointer? {
            watch.begin("connecting to installation_proxy", Limit.service)
            var c: OpaquePointer?
            switch kind {
            case .remotePairing: try check(installation_proxy_connect_rsd(adapter, handshake, &c), "install_failed")
            case .lockdown: try check(installation_proxy_connect(provider, &c), "install_failed")
            }
            ilog("installation_proxy connected")
            return c
        }

        // F458: misagent keeps the phone's provisioning profiles (RSD's com.apple.misagent.shim.remote)
        func misagent() throws -> OpaquePointer {
            watch.begin("connecting to misagent", Limit.service)
            var c: OpaquePointer?
            switch kind {
            case .remotePairing: try check(misagent_connect_rsd(adapter, handshake, &c), "profile_failed")
            case .lockdown: try check(misagent_connect(provider, &c), "profile_failed")
            }
            guard let client = c else { throw Failure(code: "profile_failed", text: "idevice made no misagent client") }
            ilog("misagent connected")
            return client
        }

        deinit {
            beating = false
            watch.releaseCloser()
            if let h = heartbeat { heartbeat_client_free(h) }
            if let h = handshake { rsd_handshake_free(h) }
            if let a = adapter { adapter_free(a) }
            if let p = provider { idevice_provider_free(p) }
            if builtIn { LocalVPN.end() } // its own background task first
            awake?.end()
        }
    }

    /// Connects once with the stored pairing: "is the pairing still good and the built-in VPN on". Blocking.
    static func verify() throws -> Kind {
        try watched("verify") { w in
            let s = try Session(watch: w)
            if let u = try? s.udid() { PhoneID.remember(u) } // a check is a free chance to learn it
            return s.kind
        }
    }

    /// This phone's UDID through the pairing (blocking). PhoneID keeps it.
    static func readUDID() throws -> String {
        let u = try watched("udid") { try Session(watch: $0).udid() }
        PhoneID.remember(u)
        return u
    }

    /// B138: the application-identifier iOS has for the installed app `bundleID` (installation_proxy Browse, its
    /// Entitlements), or nil when iOS lists no such user app or no entitlements. Blocking; call it on `queue`.
    static func installedAppID(_ bundleID: String) throws -> String? {
        try watched("appid") { (w: Watch) -> String? in
            let s = try Session(watch: w)
            let ip = try s.installationProxy()
            defer { installation_proxy_client_free(ip) }
            w.begin("asking installation_proxy for \(bundleID)", Limit.service)
            let opts = plist_new_dict()
            defer { plist_free(opts) } // browse copies it
            plist_dict_set_item(opts, "ApplicationType", plist_new_string("User"))
            let ids = plist_new_array()
            plist_array_append_item(ids, plist_new_string(bundleID))
            plist_dict_set_item(opts, "BundleIDs", ids)
            let attrs = plist_new_array()
            plist_array_append_item(attrs, plist_new_string("CFBundleIdentifier"))
            plist_array_append_item(attrs, plist_new_string("Entitlements"))
            plist_dict_set_item(opts, "ReturnAttributes", attrs)
            var list: UnsafeMutablePointer<plist_t?>?
            var n = 0
            try check(installation_proxy_browse(ip, opts, &list, &n), "appid_failed")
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
            guard let l = list else { return nil }
            for i in 0..<n where string(l[i], "CFBundleIdentifier") == bundleID {
                guard let app = l[i], let ents = plist_dict_get_item(app, "Entitlements") else { return nil }
                let id = string(ents, "application-identifier")
                ilog("installed \(bundleID): application-identifier \(id ?? "none")")
                return id
            }
            return nil
        }
    }

    /// B726: whether the installed copy of `bundleID` came from the App Store (installation_proxy Browse: its
    /// SignerIdentity is Apple's own, or it carries iTunesMetadata); nil when iOS lists no such user app. iOS refuses
    /// to install a copy over it with its own "Already Installed" alert. Blocking; call it on `queue`.
    static func fromAppStore(_ bundleID: String) throws -> Bool? {
        try watched("appstore") { (w: Watch) -> Bool? in
            let s = try Session(watch: w)
            let ip = try s.installationProxy()
            defer { installation_proxy_client_free(ip) }
            w.begin("asking installation_proxy who signed \(bundleID)", Limit.service)
            let opts = plist_new_dict()
            defer { plist_free(opts) } // browse copies it
            plist_dict_set_item(opts, "ApplicationType", plist_new_string("User"))
            let ids = plist_new_array()
            plist_array_append_item(ids, plist_new_string(bundleID))
            plist_dict_set_item(opts, "BundleIDs", ids)
            let attrs = plist_new_array()
            for a in ["CFBundleIdentifier", "SignerIdentity", "iTunesMetadata"] { plist_array_append_item(attrs, plist_new_string(a)) }
            plist_dict_set_item(opts, "ReturnAttributes", attrs)
            var list: UnsafeMutablePointer<plist_t?>?
            var n = 0
            try check(installation_proxy_browse(ip, opts, &list, &n), "appstore_failed")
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
            guard let l = list else { return nil }
            for i in 0..<n where string(l[i], "CFBundleIdentifier") == bundleID {
                let signer = string(l[i], "SignerIdentity") ?? ""
                let store = signer.hasPrefix("Apple iPhone OS Application Signing") || plist_dict_get_item(l[i], "iTunesMetadata") != nil
                ilog("installed \(bundleID): signer \(signer.isEmpty ? "none" : signer), App Store \(store)")
                return store
            }
            return nil
        }
    }

    // ---- Installing

    /// airplane: on cellular, waiting for Airplane Mode; offCellular: that wait is over; airplaneOff: connected after that wait, so it can go off.
    /// B423: appWait(true): paused until the app is opened (its KeepAlive is let go); appWait(false): going on.
    enum Step { case airplane, offCellular, airplaneOff, appWait(LocalVPN.Pause), connected, upload(Double), install(Double) }

    private final class ProgressBox { let f: (UInt64) -> Void; init(_ f: @escaping (UInt64) -> Void) { self.f = f } }

    /// Installs a signed IPA on this phone (blocking; call it on `queue`). Every step has a time limit (Limit), so
    /// it ends with an error rather than waiting for ever. Installing this app itself works too: installd ends the
    /// process, so the call never returns then. `note` gets a line per step for the progress page's console.
    ///
    /// B246: `bundleID` and `version` (the signed app's) let a dropped connection end well. A drop (the app left the
    /// front, the tunnel reset) connects again, up to HereRecheck.reconnects times: during the copy it
    /// carries on from the end of iOS's file; once the install was sent, it asks iOS for the app and reports it
    /// installed when iOS lists the new copy. Only installd's own error (or a drop that never reconnects) fails.
    static func install(_ ipa: URL, bundleID: String? = nil, version: String? = nil, cancelled: @escaping () -> Bool = { false },
                        note: @escaping (String) -> Void = { _ in }, progress: @escaping (Step) -> Void) throws {
        let size = (try? ipa.resourceValues(forKeys: [.fileSizeKey]).fileSize).flatMap { $0 } ?? 0
        ilog("installing \(ipa.lastPathComponent) (\(mb(size)))\(bundleID.map { " as \($0) \(version ?? "?")" } ?? "")")
        let run = HereRun(ipa: ipa, size: size, remote: "\(stagingDir)/\(UUID().uuidString).ipa", bundleID: bundleID, version: version)
        run.cancelled = cancelled
        var attempt = 0
        var firstDrop: Failure?
        LocalVPN.installBegan() // B395: its reconnects share one queue, so the VPN stays on through them
        // B490: after a Cancel, off with no linger; once installd was asked, iOS installs it anyway: the linger stays
        var succeeded = false // B494: the install ended well: ours goes off at once when no other install is queued
        defer { LocalVPN.installEnded(cancelled: cancelled() && !run.installSent, finished: succeeded) }
        let wait = UUID() // F417a2: Cellular Installs keeps cellular data off until this connection is open
        defer { CellularShortcut.connected(wait) }
        let paused = { (p: LocalVPN.Pause) -> Void in // B423
            if p == .app { note("Open \(Brand.name) to go on") }
            if p == .network { note("No network: join Wi-Fi or toggle Airplane Mode") }
            progress(.appWait(p))
            if p == .over, !cancelled() { progress(run.installSent ? .install(0) : .connected) } // the row leaves that line
        }
        while true {
            if !run.connected { try LocalVPN.waitForApp(away: run.away, cancelled: cancelled, paused: paused) }
            CellularShortcut.connects(wait)
            // a reconnect waits again when cellular data is back
            let waited: Bool
            do {
                waited = try LocalVPN.waitOffCellular(finishing: run.connected, away: run.away, cancelled: cancelled, paused: paused) {
                    note("On cellular: join Wi-Fi or use Airplane Mode")
                    progress(.airplane)
                }
            } catch let f as Failure {
                // B849: the app was left as the VPN started: paused, not failed
                if f.code == "vpn_left" { try LocalVPN.pauseAfterTry(away: run.away, cancelled: cancelled, paused: paused); continue }
                if f.code == "vpn_failed" { Session.keepVPNFailure(f) }
                if f.code == "airplane_timeout", run.installSent {
                    throw Failure(code: f.code, text: "lost the connection to iOS while it was installing, and Airplane Mode wasn't turned on to ask it. iOS may still have installed it: look on the Home Screen")
                }
                throw f
            }
            // Wi-Fi ended the wait as well: then there is no Airplane Mode to turn off, and the row leaves the wait's
            // line (B419: a reconnect emits no .connected of its own)
            let wifi = LocalVPN.Path.now().wifi
            if waited { progress(.offCellular) } // F417: the page's popup goes now
            run.onConnect = waited ? {
                note("The connection is open")
                if !wifi { progress(.airplaneOff) } else if run.connected { progress(run.installSent ? .install(0) : .connected) }
            } : nil
            // B849: was the app away at any point of this try
            let wasFront = AppFront.now, lefts = AppFront.lefts
            do {
                try watched(attempt == 0 ? "install" : "install, connection \(attempt + 1)") { (w: Watch) -> Void in
                    try installTry(run, wait: wait, watch: w, note: note, progress: progress)
                }
                succeeded = true
                return
            } catch where run.lookedInstalled {
                // B251: a second look found the new copy while the install's own connection was quiet
                ilog("installed (seen on a second connection); the first one ended with: \(error.localizedDescription)")
                note("iOS lists \(run.bundleID ?? "the app") \(run.version ?? ""): installed")
                progress(.install(1))
                succeeded = true
                return
            } catch let f as Failure where !run.connected && LocalVPN.inUse && f.code != "cancelled"
                && (f.code == "vpn_left" || !wasFront || AppFront.lefts != lefts) {
                // B849: a try the app was away for isn't a failed install: it goes again, in front
                ilog("not connected, and the app was left: \(f.errorDescription ?? f.text)")
                try LocalVPN.pauseAfterTry(away: run.away, cancelled: cancelled, paused: paused)
            } catch let f as Failure where !run.connected && isEarlyEOF(f) && IDevice.pairing()?.kind == .remotePairing {
                // B274: Pair Again, not the socket error (the row and its log say what to do)
                let via = LocalVPN.routeName
                ilog("first connect reset during pair-verify through \(via): \(f.text); the pairing is stale")
                note("The first connection closed: \(f.errorDescription ?? f.text)") // B416: the raw text, grey
                throw pairAgain(f, via: via)
            } catch let f as Failure where run.connected && HereRecheck.shouldReconnect(code: f.code, lib: f.lib, reconnecting: firstDrop != nil) && !cancelled() {
                attempt += 1
                if firstDrop == nil { firstDrop = f }
                let stage = run.installSent ? "while iOS was installing it" : run.copied ? "after the copy" : "during the copy (\(mb(run.sent)) of \(mb(size)))"
                guard attempt <= HereRecheck.reconnects else {
                    ilog("gave up \(stage) after \(HereRecheck.reconnects) tries: \(f.errorDescription ?? f.text)")
                    let first = firstDrop ?? f
                    // installd goes on without us: the app may be on the Home Screen anyway
                    let maybe = run.installSent ? ". iOS may still have installed it: look on the Home Screen" : ""
                    throw Failure(code: first.code, text: "lost the connection to iOS \(stage) and couldn't get it back (\(first.text))\(maybe)", lib: first.lib)
                }
                ilog("dropped \(stage): \(f.errorDescription ?? f.text) (try \(attempt) of \(HereRecheck.reconnects))")
                note("Lost the connection, trying again (\(attempt) of \(HereRecheck.reconnects))")
                Thread.sleep(forTimeInterval: HereRecheck.pause(attempt))
            }
        }
    }

    /// One connection's worth of install(): connect, ask what iOS has (once), copy what iOS lacks, then install, or
    /// after a drop, ask iOS whether the install it was sent landed.
    private static func installTry(_ run: HereRun, wait: UUID, watch w: Watch, note: @escaping (String) -> Void,
                                   progress: @escaping (Step) -> Void) throws {
        let s = try Session(watch: w, finishing: run.connected, cancelled: run.connected ? { false } : run.cancelled, away: run.away)
        CellularShortcut.connected(wait)
        run.onConnect?()
        run.onConnect = nil
        let route = s.kind == .remotePairing ? "\(s.via) (RemotePairing tunnel)" : "\(s.via) (lockdown)"
        if !run.connected {
            note("Connected through \(route)")
            progress(.connected)
            run.connected = true
        } else {
            note("Connected again through \(route)")
        }
        if run.before == nil, let bid = run.bundleID {
            do {
                let ip = try s.installationProxy()
                defer { installation_proxy_client_free(ip) }
                let st = try appState(ip, bid, watch: w)
                run.before = st.map { .present($0) } ?? .absent
                ilog("before the install, iOS lists \(bid): \(st.map(describe) ?? "nothing")")
            } catch let f as Failure where f.dropped {
                throw f
            } catch {
                run.before = .unknown
                ilog("before the install, couldn't ask iOS for \(bid): \(error.localizedDescription)")
            }
        }
        if !run.copied {
            do { try upload(run, session: s, watch: w, note: note, progress: progress) } catch let f as Failure where f.code == "cancelled" {
                removeStaged(run.remote, session: s, watch: w) // B490: the part copied before Cancel
                throw f
            }
            run.copied = true
        }
        let ip = try s.installationProxy()
        defer { installation_proxy_client_free(ip) }
        if run.installSent {
            if try askInstalled(run, ip, watch: w, note: note) {
                removeStaged(run.remote, session: s, watch: w)
                progress(.install(1))
                return
            }
            removeStaged(run.remote, session: s, watch: w)
            throw Failure(code: "install_failed", text: "lost the connection to iOS while it was installing, and iOS doesn't list \(run.bundleID ?? "the app") \(run.version ?? "") after \(Int(HereRecheck.askFor)) s. It may still be installing it: look on the Home Screen")
        }
        w.begin("iOS installing the app (installd)", Limit.install)
        // R91: what the quiet before installd's first percentage is: iOS unpacks and checks the staged IPA first
        // (measured on the iPhone 15 Pro: about 8 of 9.5 s for 12,000 files, 2 of 4 s for one file of the same size)
        note("Installing")
        let requestAt = Date()
        var lastPct: UInt64 = .max
        let box = Unmanaged.passRetained(ProgressBox { pct in
            w.alive("\(pct)% installed")
            if pct != lastPct {
                lastPct = pct
                ilog("installd: \(pct)% \(String(format: "%.1f", Date().timeIntervalSince(requestAt))) s after the request")  // R91
            }
            progress(.install(Double(min(pct, 100)) / 100))
        })
        defer { box.release() }
        let cb: @convention(c) (UInt64, UnsafeMutableRawPointer?) -> Void = { pct, ctx in
            guard let ctx = ctx else { return }
            Unmanaged<ProgressBox>.fromOpaque(ctx).takeUnretainedValue().f(pct)
        }
        try run.checkCancelled() // B490: a Cancel during the copy installs nothing
        run.installSent = true
        lookWhileQuiet(run, watch: w)
        let developer = !run.plain && HerePackage.developer(bundleID: run.bundleID, own: Bundle.main.bundleIdentifier)
        do {
            do {
                try sendInstall(ip, run.remote, developer: developer, cb, box.toOpaque())
            } catch let f as Failure where developer && HerePackage.retryPlain(code: f.code, lib: f.lib, text: f.text) {
                // B433: iOS refused the Developer package: once more as a plain install. installd deletes the staged
                // IPA when it refuses, so it is copied again (a drop from here on reconnects plainly too).
                ilog("installd refused the Developer package: \(f.text); copying it again for a plain install")
                note("iOS refused: \(f.text). Trying again")
                run.copyAgainPlain()
                do { try upload(run, session: s, watch: w, note: note, progress: progress) } catch let u as Failure where !u.dropped {
                    ilog("couldn't copy it again: \(u.text)")
                    throw f // iOS's refusal, not the copy's error
                }
                run.copied = true
                let plain = try s.installationProxy()
                defer { installation_proxy_client_free(plain) }
                w.begin("iOS installing the app (installd)", Limit.install)
                run.installSent = true
                lookWhileQuiet(run, watch: w)
                try sendInstall(plain, run.remote, developer: false, cb, box.toOpaque())
            }
        } catch let f as Failure where f.dropped && run.bundleID != nil && run.version != nil {
            throw f // install() connects again and asks iOS; the staged IPA stays for a second try
        } catch {
            removeStaged(run.remote, session: s, watch: w)
            throw error
        }
        ilog("installd: Complete \(String(format: "%.1f", Date().timeIntervalSince(requestAt))) s after the request")
        removeStaged(run.remote, session: s, watch: w)
        progress(.install(1))
    }

    /// Asks installd to install the staged IPA and waits for its answer. B433: `developer` sends PackageType=Developer,
    /// which makes iOS end the app being replaced even when it is in front or playing audio (HerePackage).
    private static func sendInstall(_ ip: OpaquePointer?, _ remote: String, developer: Bool,
                                    _ cb: @convention(c) (UInt64, UnsafeMutableRawPointer?) -> Void,
                                    _ ctx: UnsafeMutableRawPointer) throws {
        let opts: plist_t? = developer ? plist_new_dict() : nil
        defer { if let o = opts { plist_free(o) } } // the call copies it
        if let o = opts { plist_dict_set_item(o, "PackageType", plist_new_string(HerePackage.type)) }
        ilog("installd: install asked, package type \(developer ? HerePackage.type : "plain")")
        try check(installation_proxy_install_with_callback(ip, remote, opts, cb, ctx), "install_failed")
    }

    /// After a drop once the install was sent: asks iOS for the app every HereRecheck.askEvery seconds, for up to
    /// HereRecheck.askFor (installd goes on without us). True when iOS lists the new copy (or the version asked for,
    /// when nothing tells it from what was there before); false when it still lists what it had, or nothing.
    private static func askInstalled(_ run: HereRun, _ ip: OpaquePointer?, watch w: Watch, note: (String) -> Void) throws -> Bool {
        guard let bid = run.bundleID, let version = run.version else {
            throw Failure(code: "install_failed", text: "lost the connection to iOS while it was installing, and can't ask it for the app")
        }
        note("Asking iOS whether it installed \(bid) \(version)")
        // one deadline for the whole install, however many times it connects again
        if run.askUntil == nil { run.askUntil = Date().addingTimeInterval(HereRecheck.askFor) }
        let until = run.askUntil!
        var said = ""
        var unsureSince: Date?
        while true {
            let now = try appState(ip, bid, watch: w)
            let v = HereRecheck.verdict(version: version, before: run.before ?? .unknown, now: now)
            ilog("iOS lists \(bid): \(now.map(describe) ?? "nothing") -> \(v)")
            if v != .cannotTell { unsureSince = nil }
            switch v {
            case .installed:
                note("iOS lists \(bid) \(version): installed")
                return true
            case .cannotTell where Date().timeIntervalSince(unsureSince ?? Date()) >= HereRecheck.settle:
                note("iOS lists \(bid) \(version)")
                return true
            case .cannotTell, .notYet, .sameAsBefore:
                if v == .cannotTell, unsureSince == nil { unsureSince = Date() }
                if Date() >= until { return v == .cannotTell }
                let line = v == .notYet ? "not yet" : v == .sameAsBefore ? "still the earlier copy" : "this version, nothing to tell it from the earlier copy"
                if line != said { said = line; note("Not listed yet (\(line)), asking again") }
                w.begin("waiting for iOS to list \(bid) \(version)", HereRecheck.askEvery + Limit.service)
                Thread.sleep(forTimeInterval: HereRecheck.askEvery)
            }
        }
    }

    /// B251: the looks' state for one installd step, shared by the watchdog's ticks and the look's own thread.
    private final class Looker {
        let lock = NSLock()
        var state = HereRecheck.SecondLook()
        var busy = false
    }

    /// B251: while installd's step is quiet, a second connection asks iOS for the app (HereRecheck.SecondLook); when
    /// iOS lists the new copy, the step ends and install() reports it installed. Each look runs on its own thread
    /// under its own Watch, so the watchdog's tick never waits on it. Nothing to ask without the bundle ID and version.
    private static func lookWhileQuiet(_ run: HereRun, watch w: Watch) {
        guard let bid = run.bundleID, let version = run.version else { return }
        let looker = Looker()
        var step = 0
        step = w.whileQuiet { quiet in
            looker.lock.lock()
            guard !looker.busy, looker.state.due(quiet: quiet) else { looker.lock.unlock(); return }
            looker.busy = true
            looker.lock.unlock()
            ilog("installd quiet for \(Int(quiet)) s: asking iOS for \(bid) \(version) on a second connection")
            let th = Thread {
                let v = secondLook(run, bid: bid, version: version)
                looker.lock.lock(); looker.busy = false; looker.lock.unlock()
                guard HereRecheck.SecondLook.ends(v) else { return }
                let stopped = w.stop("iOS lists \(bid) \(version) (asked on a second connection)", step: step) {
                    run.lookedInstalled = true
                }
                ilog(stopped ? "second look: installed; ending the wait for installd" : "second look: installed, but the step had already ended")
            }
            th.stackSize = 4 << 20 // as watched's own threads
            th.qualityOfService = .userInitiated
            th.start()
        }
    }

    /// B251: one second look: a session of its own beside the install's (sharing its route), installation_proxy
    /// Browse for the app, and the verdict; nil when iOS couldn't be asked (the route is down, or a second
    /// connection wasn't let in). A look that sees the new copy installed removes the staged IPA, as the install
    /// would have.
    private static func secondLook(_ run: HereRun, bid: String, version: String) -> HereRecheck.Verdict? {
        do {
            return try watched("second look") { (w: Watch) -> HereRecheck.Verdict in
                let s = try Session(watch: w, second: true)
                let ip = try s.installationProxy()
                defer { installation_proxy_client_free(ip) }
                let now = try appState(ip, bid, watch: w)
                let v = HereRecheck.verdict(version: version, before: run.before ?? .unknown, now: now)
                ilog("second look: iOS lists \(bid): \(now.map(describe) ?? "nothing") -> \(v)")
                if v == .installed { removeStaged(run.remote, session: s, watch: w) }
                return v
            }
        } catch {
            ilog("second look: couldn't ask iOS (\(error.localizedDescription)); waiting on installd")
            return nil
        }
    }

    /// What iOS lists for the user app `bundleID` (installation_proxy Browse), or nil when it lists none.
    private static func appState(_ ip: OpaquePointer?, _ bundleID: String, watch w: Watch) throws -> HereRecheck.AppState? {
        w.begin("asking installation_proxy for \(bundleID)", Limit.service)
        let opts = plist_new_dict()
        defer { plist_free(opts) } // browse copies it
        plist_dict_set_item(opts, "ApplicationType", plist_new_string("User"))
        let ids = plist_new_array()
        plist_array_append_item(ids, plist_new_string(bundleID))
        plist_dict_set_item(opts, "BundleIDs", ids)
        let attrs = plist_new_array()
        for a in ["CFBundleIdentifier", "CFBundleVersion", "CFBundleShortVersionString", "Path"] {
            plist_array_append_item(attrs, plist_new_string(a))
        }
        plist_dict_set_item(opts, "ReturnAttributes", attrs)
        var list: UnsafeMutablePointer<plist_t?>?
        var n = 0
        try check(installation_proxy_browse(ip, opts, &list, &n), "install_failed")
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
        guard let l = list else { return nil }
        for i in 0..<n where string(l[i], "CFBundleIdentifier") == bundleID {
            return HereRecheck.AppState(path: string(l[i], "Path"), version: string(l[i], "CFBundleVersion"),
                                        shortVersion: string(l[i], "CFBundleShortVersionString"))
        }
        return nil
    }

    private static func describe(_ s: HereRecheck.AppState) -> String {
        // the bundle container's folder (…/Application/<UUID>/X.app): a new install gets a new one
        "\(s.shortVersion ?? "?") (\(s.version ?? "?")) in \(s.path.map { (($0 as NSString).deletingLastPathComponent as NSString).lastPathComponent } ?? "?")"
    }

    private static func removeStaged(_ remote: String, session s: Session, watch w: Watch) {
        w.cleanup {
            guard let afc = try? s.afc() else { return }
            w.begin("removing the staged IPA", Limit.afcStep)
            afc_remove_path(afc, remote).map(idevice_error_free); afc_client_free(afc)
        }
    }

    static let chunk = 1 << 20

    /// T79: the copy's test switch. Only a debug build reads it (the setting `afcChunkMB`: 1, 4 or 8, and
    /// `afcPipelined`: true reads the next chunk while the last write runs); a release build always sends 1 MB
    /// chunks one at a time. The speed of each run goes to the log either way.
    static var copySwitch: (chunk: Int, pipelined: Bool) {
        #if DEBUG
        let d = UserDefaults.standard
        let mbs = d.integer(forKey: "afcChunkMB")
        return ([1, 4, 8].contains(mbs) ? mbs << 20 : chunk, d.bool(forKey: "afcPipelined"))
        #else
        return (chunk, false)
        #endif
    }

    /// T80: the test switch for concurrent writes. Only a debug build reads it (the setting `afcParallel`: 2 to 8
    /// AFC connections, each writing its own range of the file at once); a release build always uses one.
    static var parallelWrites: Int {
        #if DEBUG
        let n = UserDefaults.standard.integer(forKey: "afcParallel")
        return n >= 2 && n <= 8 ? n : 1
        #else
        return 1
        #endif
    }

    /// T80: copies the whole IPA with `count` AFC connections at once, one range of the file each (a fresh copy only;
    /// the first connection has the file open already). A range that fails fails the copy.
    private static func uploadParallel(_ run: HereRun, first: OpaquePointer?, firstFile: OpaquePointer?, session s: Session,
                                       watch w: Watch, count: Int, chunk: Int, progress: (Step) -> Void) throws {
        let total = run.size, remote = run.remote
        // connections and open files first, one after another (the session is not for several threads)
        var clients: [OpaquePointer?] = [first], files: [OpaquePointer?] = [firstFile]
        defer {
            for (i, c) in clients.enumerated() where i > 0 {
                if i < files.count { afc_file_close(files[i]).map(idevice_error_free) }
                afc_client_free(c)
            }
        }
        for _ in 1..<count {
            let c = try s.afc()
            clients.append(c)
            var f: OpaquePointer?
            try check(afc_file_open(c, remote, AfcRw, &f), "upload_failed") // r+: the first one made the file
            files.append(f)
        }
        let per = ((total + count - 1) / count + chunk - 1) / chunk * chunk // count ranges cover the whole file
        ilog("AFC: test switch: \(count) connections, \(per >> 20) MB each, \(chunk >> 20) MB chunks")
        final class Shared: @unchecked Sendable {
            let lock = NSLock()
            var sent = 0
            var failure: Error?
        }
        let shared = Shared()
        let group = DispatchGroup()
        let t0 = Date()
        w.begin("copying the IPA to iOS (AFC)", Limit.upload)
        run.copyStart = run.copyStart ?? t0
        for i in 0..<count {
            let start = i * per, end = min(total, start + per)
            if start >= end { continue }
            let f = files[i], url = run.ipa
            group.enter()
            DispatchQueue.global().async {
                defer { group.leave() }
                do {
                    let fh = try FileHandle(forReadingFrom: url)
                    defer { try? fh.close() }
                    try fh.seek(toOffset: UInt64(start))
                    var pos: Int64 = 0
                    if start > 0 { try check(afc_file_seek(f, Int64(start), 0, &pos), "upload_failed") }
                    var at = start
                    while at < end {
                        shared.lock.lock(); let bad = shared.failure != nil; shared.lock.unlock()
                        if bad { return }
                        try run.checkCancelled()
                        guard let d = try fh.read(upToCount: min(chunk, end - at)), !d.isEmpty else { throw Failure(code: "upload_failed", text: "the file ended early") }
                        try d.withUnsafeBytes { try check(afc_file_write(f, $0.baseAddress?.assumingMemoryBound(to: UInt8.self), d.count), "upload_failed") }
                        at += d.count
                        shared.lock.lock(); shared.sent += d.count; shared.lock.unlock()
                    }
                } catch {
                    shared.lock.lock(); shared.failure = shared.failure ?? error; shared.lock.unlock()
                }
            }
        }
        var counted = 0
        while group.wait(timeout: .now() + 0.25) == .timedOut {
            shared.lock.lock(); let sent = shared.sent; shared.lock.unlock()
            if sent > counted { run.speed.add(sent - counted, 0.25, front: AppFront.now); counted = sent }
            run.sent = sent
            w.alive("\(mb(sent)) of \(mb(total)) copied")
            progress(.upload(total > 0 ? Double(sent) / Double(total) : 0))
        }
        run.sent = shared.sent
        if let e = shared.failure { afc_file_close(firstFile).map(idevice_error_free); throw e }
        guard shared.sent == total else { afc_file_close(firstFile).map(idevice_error_free); throw Failure(code: "upload_failed", text: "sent \(shared.sent) of \(total) bytes") }
        let secs = max(Date().timeIntervalSince(t0), 0.001)
        ilog("AFC: copied \(mb(shared.sent)) in \(String(format: "%.1f", secs)) s (this run \(String(format: "%.1f", Double(shared.sent) / 1_048_576 / secs)) MB/s, \(count) connections, \(chunk >> 20) MB chunks)")
    }

    static func mb(_ n: Int) -> String { String(format: "%.1f MB", Double(n) / 1_048_576) }

    /// Copies the IPA to PublicStaging. B246: after a drop it carries on from the end of iOS's file (a whole chunk
    /// back, HereRecheck.resumeAt) instead of starting over, and the speed in front and in the background goes to the
    /// log, for telling a slow copy in the background from a slow route.
    private static func upload(_ run: HereRun, session s: Session, watch w: Watch,
                               note: (String) -> Void, progress: (Step) -> Void) throws {
        let total = run.size, remote = run.remote
        let (chunk, pipelined) = copySwitch
        let parallel = parallelWrites
        if chunk != Self.chunk || pipelined { ilog("AFC: test switch: \(chunk >> 20) MB chunks, \(pipelined ? "pipelined" : "one at a time")") }
        let fh = try FileHandle(forReadingFrom: run.ipa)
        defer { try? fh.close() }
        let afc = try s.afc()
        defer { afc_client_free(afc) }
        w.begin("opening \(remote) on iOS (AFC)", Limit.afcStep)
        afc_make_directory(afc, stagingDir).map(idevice_error_free) // there already: an error, and fine
        var from = 0
        if run.sent > 0 {
            var info = AfcFileInfo()
            if afc_get_file_info(afc, remote, &info).map({ idevice_error_free($0) }) == nil {
                from = HereRecheck.resumeAt(remoteSize: Int(info.size), sent: run.sent, chunk: chunk)
                afc_file_info_free(&info)
            }
        }
        var file: OpaquePointer?
        if from > 0 {
            try check(afc_file_open(afc, remote, AfcRw, &file), "upload_failed") // r+: keeps what iOS has
            var pos: Int64 = 0
            do { try check(afc_file_seek(file, Int64(from), 0 /* SEEK_SET */, &pos), "upload_failed") } catch {
                afc_file_close(file).map(idevice_error_free)
                throw error
            }
            try fh.seek(toOffset: UInt64(from))
            ilog("AFC: carrying on from \(mb(from)) of \(mb(total)) (iOS had \(mb(run.sent)) when the connection dropped)")
            note("Copying from \(mb(from)) of \(mb(total))")
        } else {
            try check(afc_file_open(afc, remote, AfcWrOnly, &file), "upload_failed")
            note("Copying \(mb(total))")
        }
        if from == 0, parallel > 1 {
            // T80: debug-only test: the file in `parallel` ranges, each on its own AFC connection
            try uploadParallel(run, first: afc, firstFile: file, session: s, watch: w, count: parallel, chunk: chunk, progress: progress)
            w.begin("closing \(remote) on iOS (AFC)", Limit.afcStep)
            try check(afc_file_close(file), "upload_failed")
            note("Copied \(mb(run.sent)) to iOS")
            return
        }
        w.begin("copying the IPA to iOS (AFC)", Limit.upload)
        var sent = from, logged = from
        run.sent = from
        if run.copyStart == nil { run.copyStart = Date() }
        let t0 = Date()
        var last = Date()
        var quiet = HereRecheck.CopyQuiet(), shown = Limit.upload, suspensions = w.suspensions
        // T79: pipelined, the next chunk is read on another queue while the current one is written
        final class Ahead: @unchecked Sendable {
            let queue = DispatchQueue(label: "afc.read"), group = DispatchGroup()
            var result: Result<Data?, Error> = .success(nil)
            var running = false
        }
        let box = Ahead()
        func readAhead() {
            box.running = true
            box.group.enter()
            box.queue.async { box.result = Result { try fh.read(upToCount: chunk) }; box.group.leave() }
        }
        func nextChunk() throws -> Data? {
            if !pipelined { return try fh.read(upToCount: chunk) }
            if !box.running { readAhead() }
            box.group.wait()
            box.running = false
            return try box.result.get()
        }
        do {
            while let d = try nextChunk(), !d.isEmpty {
                try run.checkCancelled()
                if pipelined { readAhead() }
                try d.withUnsafeBytes { try check(afc_file_write(file, $0.baseAddress?.assumingMemoryBound(to: UInt8.self), d.count), "upload_failed") }
                sent += d.count
                run.sent = sent
                let now = Date()
                // B293: the gap since the last chunk landed, a drop and its reconnect included: CopySpeed counts
                // its stalled part as waiting
                run.speed.add(d.count, now.timeIntervalSince(run.lastLanded ?? t0), front: AppFront.now)
                run.lastLanded = now
                // B292: notice a dead route sooner than 30 s when chunks have been landing fast
                // after a suspension the pace starts over: the watchdog may count it only after the chunk whose gap
                // spans it was added, so that gap goes too
                let s = w.suspensions
                if s != suspensions { quiet = HereRecheck.CopyQuiet() } else { quiet.add(now.timeIntervalSince(last)) }
                suspensions = s
                last = now
                let limit = quiet.limit
                w.setLimit(limit)
                if abs(limit - shown) >= 5 {
                    ilog("AFC: quiet limit \(Int(limit)) s (from how fast chunks land)")
                    shown = limit
                }
                w.alive("\(mb(sent)) of \(mb(total)) copied")
                if sent - logged >= 8 * chunk || sent == total {
                    logged = sent
                    let secs = max(now.timeIntervalSince(t0), 0.001)
                    ilog("AFC: \(mb(sent)) of \(mb(total)) (\(String(format: "%.1f", Double(sent - from) / 1_048_576 / secs)) MB/s, \(AppFront.now ? "in front" : "in the background"))")
                }
                progress(.upload(total > 0 ? Double(sent) / Double(total) : 0))
            }
        } catch {
            if box.running { box.group.wait() }
            afc_file_close(file).map(idevice_error_free)
            throw error
        }
        w.begin("closing \(remote) on iOS (AFC)", Limit.afcStep)
        try check(afc_file_close(file), "upload_failed")
        let secs = Date().timeIntervalSince(run.copyStart ?? t0)
        let rate = Double(sent - from) / 1_048_576 / max(Date().timeIntervalSince(t0), 0.001)
        ilog("AFC: copied \(mb(sent)) in \(String(format: "%.1f", secs)) s: \(run.speed.summary) (this run \(String(format: "%.1f", rate)) MB/s, \(chunk >> 20) MB chunks, \(pipelined ? "pipelined" : "one at a time"))")
        note("Copied \(mb(sent)) to iOS")
    }

    // ---- F458: a free Apple ID's refresh (native/sign/Refresh.swift): new profiles only, nothing signed or copied

    private struct ProfileInstaller: Misagent {
        let client: OpaquePointer, watch: Watch
        func install(_ profile: Data) throws {
            watch.begin("installing a provisioning profile (misagent)", Limit.service)
            try profile.withUnsafeBytes {
                try IDevice.check(misagent_install(client, $0.baseAddress?.assumingMemoryBound(to: UInt8.self), $0.count), "profile_failed")
            }
            IDevice.ilog("misagent installed a profile (\(profile.count) bytes)")
        }
    }

    /// One connection for the whole refresh: the user apps iOS lists (installation_proxy Browse; nil when it won't
    /// say), then misagent for the profiles `body` installs. Blocking; call it on `queue`.
    static func withMisagent<T>(_ body: @escaping (_ installed: Set<String>?, _ misagent: Misagent) throws -> T) throws -> T {
        try watched("refresh") { (w: Watch) -> T in
            let s = try Session(watch: w)
            let installed = try? userApps(s, watch: w)
            let client = try s.misagent()
            defer { misagent_client_free(client) }
            return try withExtendedLifetime(s) { try body(installed, ProfileInstaller(client: client, watch: w)) }
        }
    }

    /// F463d: the user apps iOS lists, so apps deleted from the phone are forgotten. Blocking; call it on `queue`.
    static func phoneApps() throws -> Set<String> {
        try watched("apps") { try userApps(try Session(watch: $0), watch: $0) }
    }

    private static func userApps(_ s: Session, watch w: Watch) throws -> Set<String> {
        let ip = try s.installationProxy()
        defer { installation_proxy_client_free(ip) }
        w.begin("asking installation_proxy for this iPhone's apps", Limit.service)
        let opts = plist_new_dict()
        defer { plist_free(opts) } // browse copies it
        plist_dict_set_item(opts, "ApplicationType", plist_new_string("User"))
        let attrs = plist_new_array()
        plist_array_append_item(attrs, plist_new_string("CFBundleIdentifier"))
        plist_dict_set_item(opts, "ReturnAttributes", attrs)
        var list: UnsafeMutablePointer<plist_t?>?
        var n = 0
        try check(installation_proxy_browse(ip, opts, &list, &n), "appid_failed")
        defer { if let l = list { idevice_plist_array_free(l, UInt(n)) } }
        var out = Set<String>()
        guard let l = list else { return out }
        for i in 0..<n {
            guard let app = l[i], let v = plist_dict_get_item(app, "CFBundleIdentifier"), plist_get_node_type(v) == PLIST_STRING else { continue }
            var p: UnsafeMutablePointer<CChar>?
            plist_get_string_val(v, &p)
            if let c = p { out.insert(String(cString: c)); plist_mem_free(c) }
        }
        return out
    }
}
