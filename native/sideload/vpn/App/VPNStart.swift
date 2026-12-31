// One start of the built-in VPN, and once more after a stall (B443): LocalVPN.start() starts it, this watches the status.
// Foundation only: ../tests/vpnstart/main.swift tests it on Linux.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum VPNStart {
    /// NEVPNStatus, as far as a start needs it. other: on its way down.
    enum State: String { case off, starting, on, other }

    /// How a start failed. neverBegan: the status never started connecting. noRoute: connected, yet the tunnel
    /// interface isn't there (LocalVPN sees that, not watch()). The raw value is the log's word.
    enum Stall: String {
        case neverBegan = "never began", turnedOff = "turned off as it started", timeout = "didn't connect", noRoute = "connected without a route"

        /// B798b: the error's text, after the VPN's name.
        func said(limit: TimeInterval) -> String {
            switch self {
            case .neverBegan: return "didn't start: iOS never began connecting it"
            case .turnedOff: return "turned off as it started"
            case .timeout: return "was still connecting after \(Int(limit)) s"
            case .noRoute: return "connected, but this iPhone got no route through it"
            }
        }
    }

    /// B849: the one start an install may make with the app in the background (both tries of twice()). One per install;
    /// none on cellular (Cellular Installs needs Shortcuts, which only an app in front can open) or with that Shortcut
    /// going; and not over the person's own VPN a second time while they are away, so a queue doesn't keep switching it.
    final class Away {
        private(set) var spent = false
        private static let lock = NSLock()
        private static var lastAbsence: Int? // guarded by lock: the absence a background start was last made in

        /// absence: how often the app was left so far, so the same number is the same time away.
        struct Now { var cellular = false, shortcut = false, otherVPN = false, absence = 0 }

        func may(_ n: Now) -> Bool {
            Away.lock.lock(); defer { Away.lock.unlock() }
            return !spent && !n.cellular && !n.shortcut && !(n.otherVPN && Away.lastAbsence == n.absence)
        }

        /// may(), and spent by saying yes.
        func take(_ n: Now) -> Bool {
            guard may(n) else { return false }
            Away.lock.lock(); defer { Away.lock.unlock() }
            spent = true
            Away.lastAbsence = n.absence
            return true
        }

        /// A try in the background failed: no other, the install waits for the app.
        func end() { spent = true }
    }

    /// quiet: how long the first start may stay off. The second has the whole limit.
    static func quiet(_ attempt: Int, limit: TimeInterval) -> TimeInterval { attempt == 1 ? min(3, limit) : limit }

    /// Blocking: nil once connected, else how it stalled. `step` runs about once a second and throws to cancel.
    static func watch(limit: TimeInterval, quiet: TimeInterval, state: () -> State, clock: () -> Date = { Date() },
                      sleep: (TimeInterval) -> Void = { Thread.sleep(forTimeInterval: $0) }, step: () throws -> Void) throws -> Stall? {
        let t0 = clock()
        var began = false, stepped = t0
        while true {
            let s = state(), t = clock().timeIntervalSince(t0)
            switch s {
            case .on: return nil
            case .starting: began = true
            case .off:
                if began { return .turnedOff }
                if t >= quiet { return .neverBegan }
            case .other: break
            }
            if t >= limit { return began ? .timeout : .neverBegan }
            if clock().timeIntervalSince(stepped) >= 1 {
                try step()
                stepped = clock()
            }
            sleep(0.05)
        }
    }

    /// `attempt` (1, then 2 after a stall that `again` lets through) starts and watches: the last stall, nil once connected.
    /// What either throws (cancelled, no network, a refused configuration) ends it.
    static func twice(_ attempt: (Int) throws -> Stall?, again: (Stall) throws -> Bool) rethrows -> Stall? {
        guard let first = try attempt(1) else { return nil }
        guard try again(first) else { return first }
        return try attempt(2)
    }
}
