// F613/B766: the options a plain Install signs with, shared by signing.install (Sideload.swift) and signing.prepare
// (SignAhead.swift, what Install then Confirm uses). A call with no Keep Bundle ID choice (Custom Install always sends
// its switch) for an app that checks its own App ID, under a profile for another one, starts the switch off; `keptOff`
// (that profile's App ID) goes back to the page, which says why (core/keepid.js keptOffLine).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

extension SignOptions {
    func startingKeep(for file: URL, profile: Profile, log: (String) -> Void) -> (options: SignOptions, keptOff: String?) {
        guard !keepChosen, keepBundleID, let d = try? Inspect.ipa(file), d.refusesKept(by: profile) else { return (self, nil) }
        var o = self
        o.keepBundleID = false
        log("\(d.name) runs only under its own App ID, which this profile (\(profile.appID)) isn't: signing it with Keep Bundle ID off")
        return (o, profile.appID)
    }
}
