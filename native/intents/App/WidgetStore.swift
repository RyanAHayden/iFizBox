// N8: the app's side of the Home Screen widget (native/widget/): the update count goes into the App Group's defaults
// (WidgetShare, ../Core.swift; B785: whichever groups this signature has) and the widget is told to reload. Called by Check for Updates and Install All Updates
// (Intents.swift) and by the page's app.badge (Sources/Notifications.swift), which sends Changes' count whenever it
// changes. Without the App Group (a signer whose profile has none) there is nowhere to write: the widget then shows
// "Open iFizBox". Kept apart from Intents.swift: WidgetKit and AppIntents in one file pull in a strongly linked
// cross-import overlay (see there).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import WidgetKit

enum WidgetStore {
    static func save(count: Int, names: [String], now: Date = Date()) {
        let stores = WidgetShare.signedGroups.compactMap { UserDefaults(suiteName: $0) }
        var old = stores.map { WidgetShare.decode($0.object(forKey: WidgetShare.key)) }.reduce(nil, WidgetShare.pick)
        let s = WidgetShare.Snapshot(count: max(0, count), names: names, checked: now)
        for d in stores { d.set(WidgetShare.encode(s), forKey: WidgetShare.key) }
        // B787: jailbroken, the widget reads the count from a file, written before the reload (the defaults reach the
        // disk seconds later). The widget shows the file's count or the daemon's, not the defaults': `old` is the one
        // of those two that differs, if either does.
        var jailbroken = false
        if PhoneHost.shared.jailbroken {
            let path = WidgetShare.file(PhoneHost.shared.prefix)
            let file = WidgetShare.fileSnapshot(FileManager.default.contents(atPath: path))
            let daemon = PhoneHost.shared.read(WidgetShare.daemonFile).flatMap(WidgetShare.daemonState)
            if let d = WidgetShare.fileData(s), (try? d.write(to: URL(fileURLWithPath: path), options: .atomic)) != nil {
                jailbroken = true
                old = file?.count == s.count ? WidgetShare.pick(file, daemon) : file
            }
        }
        // A reload costs one of the widget's daily budget: only when what it shows changes.
        if old?.count == s.count { return }
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetShare.kind)
        if jailbroken { reloadThroughChrono() }
    }

    // B787: chronod refuses WidgetKit's reload from the jailbreak app (ChronoCoreErrorDomain 10, iOS 15.8); it takes
    // the same request through ChronoServices' own controller, given the com.apple.chronoservices entitlement. Private
    // API, so looked up at run time and skipped where it isn't there.
    private static func reloadThroughChrono() {
        _ = dlopen("/System/Library/PrivateFrameworks/ChronoServices.framework/ChronoServices", RTLD_NOW)
        let make = NSSelectorFromString("initForAvocadoIdentifier:inBundleIdentifier:")
        let reload = NSSelectorFromString("reloadTimelineWithReason:")
        guard let type = NSClassFromString("CHSTimelineController") as? NSObject.Type, type.instancesRespond(to: make),
              type.instancesRespond(to: reload), let app = Bundle.main.bundleIdentifier,
              let raw = (type as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue(),
              let controller = raw.perform(make, with: WidgetShare.kind, with: app + ".widget")?.takeRetainedValue()
        else { return }
        if let error = controller.perform(reload, with: "count changed")?.takeUnretainedValue() {
            NSLog("widget reload through chronod: %@", String(describing: error))
        }
    }
}
