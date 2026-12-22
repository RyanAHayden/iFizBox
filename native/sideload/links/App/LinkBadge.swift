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
    static func json(_ map: [String: AppLinks], names: [String: String], icons: [String: Data], banner: Bool = true) -> Data {
        var apps = [String: [String: Any]]()
        for (id, l) in map {
            var a: [String: Any] = ["domains": l.domains, "schemes": l.schemes]
            if let n = names[id], !n.isEmpty { a["name"] = n }
            if let png = icons[id], !png.isEmpty { a["icon"] = "data:image/png;base64," + png.base64EncodedString() }
            apps[id] = a
        }
        var top: [String: Any] = ["apps": apps]
        if !banner { top["banner"] = false } // F604: absent means on
        return (try? JSONSerialization.data(withJSONObject: top, options: [.sortedKeys])) ?? LinkMap.json(map)
    }

    // B703: the icon for `bundleID`'s banner, as ~60 px PNG: the one the signer kept from the app's own icon file, else the
    // one in its kept IPA (apps signed before icons were kept), else iOS's (below); nil when none is a real picture.
    static func icon(_ bundleID: String) -> Data? {
        if let u = keptURL(bundleID), let d = try? Data(contentsOf: u), !d.isEmpty { return d }
        if let u = OriginalIPA.url(bundleID), FileManager.default.fileExists(atPath: u.path),
           let a = try? Inspect.ipa(u), let path = a.iconPath, let z = try? ZipReader(url: u),
           let e = z.entries.first(where: { $0.name == path }), let png = try? z.data(e, limit: 4 << 20),
           let small = scaled(png) { keep(bundleID, scaledPNG: small); return small }
        return system(bundleID)
    }

    static var keptDir: URL { SignStore.dir.appendingPathComponent("link-icons", isDirectory: true) }
    static func keptURL(_ bundleID: String) -> URL? { OriginalIPA.url(bundleID, in: keptDir)?.deletingPathExtension().appendingPathExtension("png") }

    // IPASigner.signedIcon: keep the app's icon file (any PNG UIKit reads, Apple's CgBI form too) as a 60 px PNG
    static func keep(_ bundleID: String, png: Data) {
        if let small = scaled(png) { keep(bundleID, scaledPNG: small) }
    }

    private static func keep(_ bundleID: String, scaledPNG: Data) {
        guard let u = keptURL(bundleID) else { return }
        try? FileManager.default.createDirectory(at: keptDir, withIntermediateDirectories: true)
        try? scaledPNG.write(to: u, options: .atomic)
    }

    private static func scaled(_ data: Data) -> Data? {
        guard let img = UIImage(data: data), img.size.width > 0, img.size.height > 0 else { return nil }
        let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: iconSize, height: iconSize), format: fmt).pngData { _ in
            img.draw(in: CGRect(origin: .zero, size: CGSize(width: iconSize, height: iconSize)))
        }
    }

    // The installed app's icon as ~60 px PNG: the home screen's own picture (UIImage's private
    // _applicationIconImageForBundleIdentifier:format:scale:, as InstalledApps.icon does). A sideloaded iFizBox is only given
    // its own and the system apps' pictures: for any other app iOS answers one grey placeholder (the same for an ID that
    // isn't installed), which is not drawn: nil.
    private static func system(_ bundleID: String) -> Data? {
        let sel = NSSelectorFromString("_applicationIconImageForBundleIdentifier:format:scale:")
        guard let m = class_getClassMethod(UIImage.self, sel) else { return nil }
        typealias Fn = @convention(c) (AnyClass, Selector, NSString, Int32, CGFloat) -> UIImage?
        let f = unsafeBitCast(method_getImplementation(m), to: Fn.self)
        func draw(_ id: String) -> Data? {
            guard let img = f(UIImage.self, sel, id as NSString, 2, 2) else { return nil } // format 2: the Home Screen's masked icon
            let size = CGSize(width: iconSize, height: iconSize)
            let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1
            return UIGraphicsImageRenderer(size: size, format: fmt).pngData { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        }
        guard let png = draw(bundleID), png != draw("invalid.placeholder.probe") else { return nil }
        return png
    }
}
