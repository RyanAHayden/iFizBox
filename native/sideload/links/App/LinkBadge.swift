// B697a: what the Open banner (Resources/banner.js) shows for each mapped app: its display name and a small icon.
// linkmap.json (LinkMap.json, native/sign) carries domains and schemes; LinkBadge adds `name` and `icon` (a PNG data URL,
// about 60 px) per app, read from the installed app, so the banner shows the app, not the site name and a grey square.
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import ObjectiveC
import UIKit

enum LinkBadge {
    static let iconSize: CGFloat = 60

    // linkmap.json with {"name": ..., "icon": "data:image/png;base64,..."} added to each app that has them
    static func json(_ map: [String: AppLinks], names: [String: String], icons: [String: Data]) -> Data {
        var apps = [String: [String: Any]]()
        for (id, l) in map {
            var a: [String: Any] = ["domains": l.domains, "schemes": l.schemes]
            if let n = names[id], !n.isEmpty { a["name"] = n }
            if let png = icons[id], !png.isEmpty { a["icon"] = "data:image/png;base64," + png.base64EncodedString() }
            apps[id] = a
        }
        return (try? JSONSerialization.data(withJSONObject: ["apps": apps], options: [.sortedKeys])) ?? LinkMap.json(map)
    }

    // The installed app's icon as ~60 px PNG: the home screen's own picture (UIImage's private
    // _applicationIconImageForBundleIdentifier:format:scale:, as InstalledApps.icon does); nil when iOS has none.
    static func icon(_ bundleID: String) -> Data? {
        let sel = NSSelectorFromString("_applicationIconImageForBundleIdentifier:format:scale:")
        guard let m = class_getClassMethod(UIImage.self, sel) else { return nil }
        typealias Fn = @convention(c) (AnyClass, Selector, NSString, Int32, CGFloat) -> UIImage?
        let f = unsafeBitCast(method_getImplementation(m), to: Fn.self)
        guard let img = f(UIImage.self, sel, bundleID as NSString, 2, 2) else { return nil } // format 2: the Home Screen's masked icon
        let size = CGSize(width: iconSize, height: iconSize)
        let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1
        return UIGraphicsImageRenderer(size: size, format: fmt).pngData { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
    }
}
