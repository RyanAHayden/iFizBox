// Open Links in Apps: the button that takes the person to Safari's extensions page (links.openSettings).
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import UIKit

enum LinksSettings {
    static func open(_ c: Bridge.Call) {
        // Safari > Extensions; iOS may refuse a third-party app's prefs: link, then the app's own page
        guard let safari = URL(string: "App-prefs:SAFARI&path=WEB_EXTENSIONS") else { return }
        UIApplication.shared.open(safari, options: [:]) { ok in
            if ok { return c.reply(["opened": "safari"], nil) }
            guard let app = URL(string: UIApplication.openSettingsURLString) else { return c.reply(nil, "no settings link") }
            UIApplication.shared.open(app, options: [:]) { ok in c.reply(ok ? ["opened": "app"] : nil, ok ? nil : "Settings didn't open") }
        }
    }
}
