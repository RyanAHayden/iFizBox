// LocalVPN.start() on Linux (../../test_vpn.py, B849), against stand-ins for iOS: the app left while the VPN starts.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum Brand { static let name = "App" }

enum IDevice {
    struct Failure: Error { let code: String, text: String }
    enum AppFront {
        static var now = true
        static var lefts = 0
        static func leave() { now = false; lefts += 1 }
        static func back() { now = true }
    }
}

enum NEVPNStatus { case disconnected, connected }

final class Connection {
    var status = NEVPNStatus.disconnected
    func startVPNTunnel() throws {
        starts += 1
        onStart(starts, self)
    }
}
final class NETunnelProviderManager { let connection = Connection() }

var starts = 0
var onStart: (Int, Connection) -> Void = { _, _ in }

enum LocalVPN {
    enum Path { static func online() -> Bool { true } }
    static let name = "VPN"
    static let lock = NSLock()
    static var refusal: Date?
    static var cached: NETunnelProviderManager?
    static let startLimit: TimeInterval = 1.2
    static let routeWait: TimeInterval = 0
    static func connectedNow() -> Bool { false }
    static func noNetwork() -> IDevice.Failure { IDevice.Failure(code: "no_network", text: "") }
    static func routeUp(wait: TimeInterval) -> Bool { true }
    static func manager() throws -> NETunnelProviderManager { NETunnelProviderManager() }
    static func mustWait() -> Bool { !IDevice.AppFront.now }
    static func takeDown(_ m: NETunnelProviderManager) {}
    static func logWhy(_ c: Connection) {}
    static func log(_ s: String) {}
    static var here = VPNStart.Away.Now()
    static func awayNow() -> VPNStart.Away.Now {
        var n = here
        n.absence = IDevice.AppFront.lefts
        return n
    }
    static func stateOf(_ s: NEVPNStatus) -> VPNStart.State { s == .connected ? .on : .off }
}
enum RestoreBack { static func note() {} }

func run(_ what: String, finishing: Bool = false, check: Bool = false, _ during: @escaping (Int, Connection) -> Void) {
    starts = 0
    IDevice.AppFront.back()
    onStart = during
    var end = "on"
    // an install whose background start is used up; a check has none at all
    let used = VPNStart.Away()
    _ = used.take(VPNStart.Away.Now())
    do { try LocalVPN.start(finishing: finishing, away: check ? nil : used, { _ in }) }catch { end = (error as? IDevice.Failure)?.code ?? "\(error)" }
    print("\(what): \(end) after \(starts)")
}

run("left in start 1") { _, _ in IDevice.AppFront.leave() }
run("left and back in start 1") { n, _ in if n == 1 { IDevice.AppFront.leave(); IDevice.AppFront.back() } }
run("left in start 2") { n, _ in if n == 2 { IDevice.AppFront.leave() } }
run("stall in front") { _, _ in }
run("finishing, left", finishing: true) { _, _ in IDevice.AppFront.leave() }
run("left, but it connects") { _, c in IDevice.AppFront.leave(); c.status = .connected }
run("a check, left", check: true) { _, _ in IDevice.AppFront.leave() }

// An install's one start with the app in the background (`away`: left before the start)
func install(_ what: String, _ away: VPNStart.Away, leaveAgain: Bool = true, _ during: @escaping (Int, Connection) -> Void) {
    starts = 0
    if leaveAgain { IDevice.AppFront.back(); IDevice.AppFront.leave() }
    onStart = during
    var end = "on"
    do { try LocalVPN.start(finishing: false, away: away, { _ in }) } catch { end = (error as? IDevice.Failure)?.code ?? "\(error)" }
    print("\(what): \(end) after \(starts)")
}
let connects: (Int, Connection) -> Void = { _, c in c.status = .connected }

var one = VPNStart.Away()
install("away", one, connects)
install("away, the same install again", one, connects)
install("away, it stalls", VPNStart.Away()) { _, _ in }
LocalVPN.here.cellular = true
one = VPNStart.Away()
install("away on cellular", one, connects)
LocalVPN.here.cellular = false
print("not spent on cellular: \(!one.spent)")
LocalVPN.here.shortcut = true
install("away, Cellular Installs going", VPNStart.Away(), connects)
LocalVPN.here.shortcut = false
install("away, a queue's first", VPNStart.Away(), connects)
LocalVPN.here.otherVPN = true
install("the next, their VPN back on", VPNStart.Away(), leaveAgain: false, connects)
install("left once more", VPNStart.Away(), connects)
LocalVPN.here.otherVPN = false
IDevice.AppFront.back()
starts = 0
onStart = { n, c in if n == 1 { IDevice.AppFront.leave() } else { c.status = .connected } }
try! LocalVPN.start(finishing: false, away: VPNStart.Away(), { _ in })
print("left in start 1, the install's one start: on after \(starts)")
