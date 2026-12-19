// I3: the sideload build's background update check. The page hands over the apps iFizBox remembers (each with the
// version Install recorded and the AltStore source it came from) and the updates it already shows; a
// BGAppRefreshTask then fetches those sources now and then while iFizBox isn't open, and when one offers an app a
// newer version than remembered, beyond the ones already counted or notified, posts "n Updates" (a tap opens
// Changes) and sets the icon badge (B47: Changes' last count plus updates it didn't count, UpdateCheck.badge). The rules are native/sign/Updates.swift (tested on Linux, native/test_updates.py).
//
//   updates.watch {apps: [{id, name, version, source}], known: ["<id> <version>"], counted?: ["<id> <version>"]}
//                 -> {scheduled: Bool}
//   (`counted`, B207: the keys of Changes' counted rows, sent when `known` also holds ignored versions; else `known`)
//
// iOS decides when the task runs (how often the app is used, battery, Low Power Mode): earliestBeginDate is only
// "not before". It never runs in the jailbreak build (N5's daemon checks apt there), and only registers where the
// Info.plist permits its identifier: register(forTaskWithIdentifier:) traps on one that isn't listed.
// Notification permission is asked once the page follows anything, iFizBox itself included (B34: before, only an app
// other than iFizBox asked, so a phone with nothing else recorded could never be told about iFizBox's own update in
// the background), or by app.badge's first count (Notifications.swift); in the background iOS can't ask, so until
// then the check only updates what it knows and sets nothing.
// SPDX-License-Identifier: GPL-3.0-or-later
import BackgroundTasks
import Foundation
import UIKit
import UserNotifications

enum BackgroundCheck {
    static let taskID = "com.ryha.ifizbox.updates"
    static let watchKey = "ifizbox.updates.watch" // UserDefaults: [UpdateCheck.Watched] as JSON
    static let knownKey = "ifizbox.updates.known" // UserDefaults: ["<id> <version>"]
    // B47: what Changes counted when last open: its "<id> <version>" keys (updates.watch's `known`, as sent) and the
    // icon count it set (app.badge, Notifications.swift). A background run's badge starts from these.
    static let pageKeysKey = "ifizbox.updates.pageKeys"
    static let pageCountKey = "ifizbox.updates.pageCount"
    // B124: the "<id> <version>" keys the last background run found (its badge's other part); app.badge drops them,
    // since the page's count then stands for everything.
    static let foundKey = "ifizbox.updates.foundKeys"
    // B264: the bundle IDs of Changes' Needs Re-sign rows in its last count (updates.resigns), so an app's re-sign
    // handed to iOS takes its row off the icon badge (appHandedOff) while the page can't count.
    static let pageResignKey = "ifizbox.updates.pageResign"
    // B264: the push server's registration as the page last sent it ({server, body} JSON: push.registered), so an
    // update handed to iOS reaches the server's badge while the page can't send its own (appHandedOff).
    static let pushRegistrationKey = "ifizbox.push.registration"
    static let interval: TimeInterval = 4 * 3600
    static let maxBytes = 64 << 20 // B675: unpacked, read from a file; fastsign.dev's source is 19 MB (0.9 MB on the wire)
    private static let queue = DispatchQueue(label: "com.ryha.ifizbox.updates")
    private static var registered = false

    static var permitted: Bool {
        (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?.contains(taskID) ?? false
    }

    // From application(_:didFinishLaunchingWithOptions:), before it returns.
    static func register() {
        guard AppMode.current == .sideload, permitted, !registered else { return }
        registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: taskID, using: nil) { task in
            guard let refresh = task as? BGAppRefreshTask else { return task.setTaskCompleted(success: false) }
            run(refresh)
        }
        schedule()
    }

    static func register(_ b: Bridge) {
        b.on("updates.watch") { c in
            guard AppMode.current == .sideload else { return Apt.reply(c, ["scheduled": false], nil) }
            let apps = UpdateCheck.watched(c.params["apps"])
            let page = Set((c.params["known"] as? [Any] ?? []).compactMap { $0 as? String })
            let counted = UpdateCheck.pageKeys(known: page, counted: c.params["counted"]) // B207
            queue.async {
                let known = UpdateCheck.mergeKnown(old: loadKnown(), oldWatch: loadWatch(), page: page, newWatch: apps)
                save(apps, known: known)
                UserDefaults.standard.set(counted.sorted(), forKey: pageKeysKey)
                // B34: iFizBox itself counts too, or a phone following only iFizBox never gets asked and its own
                // update can neither badge the icon nor notify from here.
                if !apps.isEmpty { askOnce() }
                Apt.reply(c, ["scheduled": schedule()], nil)
            }
        }
        // B264: updates.resigns {ids}: the apps Changes counted under Needs Re-sign (screens/changes.js badge), sent
        // with each count.
        b.on("updates.resigns") { c in
            let ids = (c.params["ids"] as? [Any] ?? []).compactMap { $0 as? String }
            queue.async {
                UserDefaults.standard.set(ids.sorted(), forKey: pageResignKey)
                Apt.reply(c, nil, nil)
            }
        }
        // B264: push.registered {server, body}: what core/push.js has on the push server; {} once Push is off.
        b.on("push.registered") { c in
            let server = c.params["server"] as? String, body = c.params["body"] as? [String: Any]
            let data = server.flatMap { s in body.flatMap { try? JSONSerialization.data(withJSONObject: ["server": s, "body": $0]) } }
            queue.async {
                if let data { UserDefaults.standard.set(data, forKey: pushRegistrationKey) }
                else { UserDefaults.standard.removeObject(forKey: pushRegistrationKey) }
                Apt.reply(c, nil, nil)
            }
        }
    }

    // B264: the push server's copy of the page's list after a hand-off (UpdateCheck.pushAfterHandOff), sent again
    // from here. On this queue.
    private static func pushHandedOff(ids: Set<String>, version: String) {
        guard let data = UserDefaults.standard.data(forKey: pushRegistrationKey),
              let reg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let server = reg["server"] as? String, let body = reg["body"] as? [String: Any],
              let next = UpdateCheck.pushAfterHandOff(body, ids: ids, version: version),
              let url = URL(string: server + "/api/push/register"),
              let json = try? JSONSerialization.data(withJSONObject: next),
              let saved = try? JSONSerialization.data(withJSONObject: ["server": server, "body": next]) else { return }
        UserDefaults.standard.set(saved, forKey: pushRegistrationKey)
        var r = URLRequest(url: url, timeoutInterval: 20)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = json
        DispatchQueue.main.async {
            var task = UIBackgroundTaskIdentifier.invalid
            let end = { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }
            task = UIApplication.shared.beginBackgroundTask(withName: "ifizbox.push") { end() }
            URLSession.shared.dataTask(with: r) { _, _, _ in DispatchQueue.main.async { end() } }.resume()
        }
    }

    // B264: an app's install or re-sign has been handed to iOS (`ids`: its bundle ID as installed and the source's;
    // `version`: the one handed over): the icon badge drops its Changes row now (UpdateCheck.afterHandOff), not when
    // the page next counts, which in the background may only be once iFizBox is opened again. The watch list moves it
    // to that version, as selfHandedOff does, so a background run doesn't badge the same update again. The page's
    // next count stands over this one. Sideload build only; any queue but this one's own.
    static func appHandedOff(ids: Set<String>, version: String) {
        guard AppMode.current == .sideload else { return }
        let d = UserDefaults.standard
        let n: Int? = queue.sync {
            let before = UpdateCheck.Counts(pageCount: d.integer(forKey: pageCountKey),
                                            pageKeys: Set(d.stringArray(forKey: pageKeysKey) ?? []),
                                            found: d.stringArray(forKey: foundKey) ?? [])
            let resign = Set(d.stringArray(forKey: pageResignKey) ?? [])
            let after = UpdateCheck.afterHandOff(ids, version: version, before, resign: resign)
            save(UpdateCheck.handedOff(loadWatch(), ids: ids, version: version), known: loadKnown())
            pushHandedOff(ids: ids, version: version)
            guard after.counts != before || after.resign != resign else { return nil }
            d.set(after.counts.pageCount, forKey: pageCountKey)
            d.set(after.counts.pageKeys.sorted(), forKey: pageKeysKey)
            d.set(after.counts.found, forKey: foundKey)
            d.set(after.resign.sorted(), forKey: pageResignKey)
            return after.counts.badge
        }
        guard let n else { return }
        WidgetStore.save(count: n, names: []) // N8: the widget shows the same count
        if n == 0 { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Notifications.upgradesID]) }
        Notifications.setIcon(n) // B158: in order with the page's app.badge
    }

    @discardableResult
    static func schedule() -> Bool {
        guard registered, !UserDefaults.standard.bool(forKey: offKey) else { return false }
        let r = BGAppRefreshTaskRequest(identifier: taskID)
        r.earliestBeginDate = Date(timeIntervalSinceNow: interval)
        do { try BGTaskScheduler.shared.submit(r); return true } catch { return false }
    }

    // ---- the stored lists

    private static func loadWatch() -> [UpdateCheck.Watched] {
        guard let d = UserDefaults.standard.data(forKey: watchKey) else { return [] }
        return (try? JSONDecoder().decode([UpdateCheck.Watched].self, from: d)) ?? []
    }

    // B675: per source, the ETag of the last full read, the watched bundle IDs it was read for, and the offers found:
    // a 304 reuses them.
    struct StoredOffer: Codable { let name: String; let version: String }
    struct SourceCache: Codable { let etag: String; let ios: String; let ids: [String]; let offers: [String: StoredOffer] }
    static let sourceCacheKey = "ifizbox.updates.sourceCache"
    fileprivate static func loadSourceCache() -> [String: SourceCache] {
        guard let d = UserDefaults.standard.data(forKey: sourceCacheKey) else { return [:] }
        return (try? JSONDecoder().decode([String: SourceCache].self, from: d)) ?? [:]
    }
    fileprivate static func saveSourceCache(_ c: [String: SourceCache]) {
        if let d = try? JSONEncoder().encode(c) { UserDefaults.standard.set(d, forKey: sourceCacheKey) }
    }

    private static func loadKnown() -> Set<String> { Set(UserDefaults.standard.stringArray(forKey: knownKey) ?? []) }

    private static func save(_ apps: [UpdateCheck.Watched], known: Set<String>) {
        if let d = try? JSONEncoder().encode(apps) { UserDefaults.standard.set(d, forKey: watchKey) }
        UserDefaults.standard.set(known.sorted(), forKey: knownKey)
    }

    // B124: iFizBox has handed iOS its own update (`version`, under any of `ids`; this copy's bundle ID always counts):
    // the icon badge drops that update now, rather than at the new version's first launch (app.js lastVersion), which
    // never comes when the install doesn't land. Other updates stay counted. The watch list moves iFizBox to that
    // version so a background run meanwhile doesn't badge it again (the new version's page sends its own list).
    // Returns the new count (B178: no closing notification uses it now). Sideload build only; any queue but this
    // one's own.
    @discardableResult
    static func selfHandedOff(ids: Set<String>, version: String) -> Int {
        guard AppMode.current == .sideload else { return 0 }
        var mine = ids
        if let b = Bundle.main.bundleIdentifier { mine.insert(b) }
        let d = UserDefaults.standard
        let n: Int = queue.sync {
            let before = UpdateCheck.Counts(pageCount: d.integer(forKey: pageCountKey),
                                            pageKeys: Set(d.stringArray(forKey: pageKeysKey) ?? []),
                                            found: d.stringArray(forKey: foundKey) ?? [])
            let after = UpdateCheck.without(mine, before)
            d.set(after.pageCount, forKey: pageCountKey)
            d.set(after.pageKeys.sorted(), forKey: pageKeysKey)
            d.set(after.found, forKey: foundKey)
            save(UpdateCheck.handedOff(loadWatch(), ids: mine, version: version), known: loadKnown())
            return after.badge
        }
        WidgetStore.save(count: n, names: []) // N8: the widget shows the same count
        let center = UNUserNotificationCenter.current()
        if n == 0 { center.removeDeliveredNotifications(withIdentifiers: [Notifications.upgradesID]) }
        Notifications.setIcon(n) // B158: in order with the page's app.badge
        return n
    }

    private static func askOnce() {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { s in
            guard s.authorizationStatus == .notDetermined else { return }
            center.requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in }
        }
    }

    // ---- the task

    static let lastRunKey = "ifizbox.backgroundCheck.lastRun"
    static let offKey = "ifizbox.backgroundCheck.off" // Settings > Update Alerts > Check in the Background, off
    private static func run(_ task: BGAppRefreshTask) {
        schedule() // the next one first, so a check cut short still has a successor
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: lastRunKey) // Settings shows it
        let check = Check()
        task.expirationHandler = { check.cancel() }
        check.start { ok in task.setTaskCompleted(success: ok) }
    }

    // One background run: every watched source at once, then the comparison, then at most one notification.
    private final class Check {
        private let lock = NSLock()
        private var tasks = [URLSessionTask]()
        private var finished = false
        private var done: ((Bool) -> Void)?
        private lazy var session: URLSession = {
            let cfg = URLSessionConfiguration.ephemeral
            cfg.timeoutIntervalForRequest = 20
            cfg.timeoutIntervalForResource = 25 // iOS gives a refresh task about 30 s
            cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
            return URLSession(configuration: cfg)
        }()

        func start(_ done: @escaping (Bool) -> Void) {
            self.done = done
            BackgroundCheck.queue.async { [self] in
                let watch = BackgroundCheck.loadWatch()
                let sources = Array(Set(watch.map(\.source))).sorted()
                guard !sources.isEmpty else { return finish(true) }
                let v = ProcessInfo.processInfo.operatingSystemVersion // not UIDevice: this is off the main thread
                let ios = "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
                let group = DispatchGroup()
                var offers = [String: [String: UpdateCheck.Offer]]()
                let gather = NSLock()
                var cache = BackgroundCheck.loadSourceCache()
                for s in sources {
                    guard var req = URL(string: s).map({ URLRequest(url: $0) }) else { continue }
                    let wanted = Set(watch.filter { $0.source == s }.map(\.id))
                    // B675: an ETag only counts when the offers it stands for cover every app watched now.
                    // and for this iOS (offers are cut to what runs on it).
                    gather.lock(); let stored = cache[s]; gather.unlock()
                    let had = stored.flatMap { $0.ios == ios && Set($0.ids).isSuperset(of: wanted) ? $0 : nil }
                    if let etag = had?.etag { req.setValue(etag, forHTTPHeaderField: "If-None-Match") }
                    group.enter()
                    // B675: to a file, scanned for the watched bundle IDs only (UpdateCheck.offers(file:)): a 19 MB
                    // source (fastsign.dev) is never held or parsed whole. The file goes when the handler returns.
                    let t = session.downloadTask(with: req) { location, response, _ in
                        defer { group.leave() }
                        let http = response as? HTTPURLResponse
                        let status = http?.statusCode ?? 0
                        if status == 304, let had {
                            gather.lock(); offers[s] = had.offers.mapValues { UpdateCheck.Offer(name: $0.name, version: $0.version) }; gather.unlock()
                            return
                        }
                        guard let location, (200..<300).contains(status) else { return }
                        let size = (try? FileManager.default.attributesOfItem(atPath: location.path)[.size] as? Int) ?? Int.max
                        guard size <= BackgroundCheck.maxBytes else { return }
                        let read = UpdateCheck.offers(file: location, ios: ios, watching: wanted)
                        gather.lock()
                        offers[s] = read
                        if let etag = http?.value(forHTTPHeaderField: "ETag") {
                            cache[s] = SourceCache(etag: etag, ios: ios, ids: wanted.sorted(), offers: read.mapValues { StoredOffer(name: $0.name, version: $0.version) })
                        } else { cache[s] = nil }
                        gather.unlock()
                    }
                    lock.lock(); tasks.append(t); lock.unlock()
                    t.resume()
                }
                group.notify(queue: BackgroundCheck.queue) { [self] in
                    if isFinished { return }
                    gather.lock(); let kept = cache; gather.unlock()
                    BackgroundCheck.saveSourceCache(kept.filter { sources.contains($0.key) })
                    let found = UpdateCheck.updates(watch, offers: offers)
                    // B47: the icon badge is Changes' count: what it counted when last open, plus updates for apps it
                    // didn't count (before, found.count alone, which disagreed with Changes' rows).
                    let pageKeys = Set(UserDefaults.standard.stringArray(forKey: BackgroundCheck.pageKeysKey) ?? [])
                    let known = BackgroundCheck.loadKnown()
                    let fresh = UpdateCheck.fresh(found, known: known)
                    // B207: a notice's badge never under the updates it tells of (UpdateCheck.noticeBadge)
                    let badge = UpdateCheck.noticeBadge(found, fresh: fresh,
                                                        pageCount: UserDefaults.standard.integer(forKey: BackgroundCheck.pageCountKey),
                                                        pageKeys: pageKeys)
                    UserDefaults.standard.set(found.map(\.key), forKey: BackgroundCheck.foundKey) // B124
                    UNUserNotificationCenter.current().getNotificationSettings { st in
                        guard st.badgeSetting == .enabled else { return }
                        Notifications.setIcon(badge) // B158: one setter, in order
                    }
                    guard !fresh.isEmpty else { return finish(true) }
                    post(found, badge: badge) { posted in
                        BackgroundCheck.queue.async { [self] in
                            // Only what reached the user counts as told: without permission, the next run tries again.
                            if posted { UserDefaults.standard.set(known.union(found.map(\.key)).sorted(), forKey: BackgroundCheck.knownKey) }
                            finish(true)
                        }
                    }
                }
            }
        }

        private var isFinished: Bool { lock.lock(); defer { lock.unlock() }; return finished }

        func cancel() {
            lock.lock()
            let ts = tasks
            lock.unlock()
            ts.forEach { $0.cancel() }
            finish(false)
        }

        private func finish(_ ok: Bool) {
            lock.lock()
            let first = !finished
            finished = true
            let f = done
            done = nil
            lock.unlock()
            if first { session.finishTasksAndInvalidate(); f?(ok) }
        }

        // "n Updates" with every update found (not only the new ones), under N5's identifier so app.badge's 0 takes
        // it away and Notifications.swift opens its route.
        private func post(_ found: [UpdateCheck.Found], badge: Int, _ done: @escaping (Bool) -> Void) {
            let center = UNUserNotificationCenter.current()
            center.getNotificationSettings { s in
                let ok: Set<UNAuthorizationStatus> = [.authorized, .provisional, .ephemeral]
                guard ok.contains(s.authorizationStatus) else { return done(false) }
                let content = UNMutableNotificationContent()
                content.title = UpdateCheck.title(found.count)
                content.body = UpdateCheck.body(found)
                content.sound = .default
                content.badge = NSNumber(value: badge) // B47: the same count as the icon badge above
                content.userInfo = ["url": "#/changes"]
                let req = UNNotificationRequest(identifier: Notifications.upgradesID, content: content, trigger: nil)
                center.add(req) { e in done(e == nil) }
            }
        }
    }
}
