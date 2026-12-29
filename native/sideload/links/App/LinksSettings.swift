// Open Links in Apps: the button that takes the person to Safari's extensions page (links.openSettings).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import UIKit

enum LinksSettings {
    // B702: iOS 18+ moved Safari under Settings > Apps, where "SAFARI" only reaches the Apps list; its bundle ID reaches Safari's page.
    // iOS 15-17 keep the old root pane.
    static func safariSettingsURL(major: Int = ProcessInfo.processInfo.operatingSystemVersion.majorVersion) -> String {
        major >= 18 ? "App-prefs:com.apple.mobilesafari&path=WEB_EXTENSIONS" : "App-prefs:SAFARI&path=WEB_EXTENSIONS"
    }

    static func open(_ c: Bridge.Call) {
        // Safari > Extensions; iOS may refuse a third-party app's prefs: link, then the app's own page
        guard let safari = URL(string: safariSettingsURL()) else { return }
        UIApplication.shared.open(safari, options: [:]) { ok in
            if ok { return c.reply(["opened": "safari"], nil) }
            // F632: the floating guide is up with Safari's rows; on the app's page the way starts somewhere else
            if let steps = GuideSteps.parse(c.params["appSteps"]) { GuidePiP.shared.update(steps) }
            guard let app = URL(string: UIApplication.openSettingsURLString) else { return c.reply(nil, "no settings link") }
            UIApplication.shared.open(app, options: [:]) { ok in c.reply(ok ? ["opened": "app"] : nil, ok ? nil : "Settings didn't open") }
        }
    }
}
