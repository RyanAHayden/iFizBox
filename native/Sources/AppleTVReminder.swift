// F627: the notifications that ask for iFizBox to be opened so it can re-sign Apple TV apps. A background task can't
// do it (the signing runs in the page, and sending a tvOS IPA takes more than iOS gives), so they are scheduled
// ahead and iOS shows them whether or not iFizBox runs. web/app/core/tvreminders.js says when and what.
//
//   appletv.remind {notes: [{at (ms since 1970), title, body, url}]}  replaces the ones waiting; [] takes them away
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import UserNotifications

enum AppleTVReminder {
    static let ids = (0..<20).map { "ifizbox.appletv.resign.\($0)" } // tvreminders.js MAX_REMINDERS
    private static var latest = 0 // main thread only

    static func register(_ b: Bridge) {
        b.on("appletv.remind") { c in
            guard AppMode.current == .sideload else { return Apt.reply(c, nil, "jailbreak: Apple TV apps install from the sideload app") }
            let notes = c.params["notes"] as? [[String: Any]] ?? []
            DispatchQueue.main.async {
                set(notes)
                c.reply(nil, nil)
            }
        }
    }

    private static func set(_ notes: [[String: Any]]) {
        latest += 1
        let mine = latest
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: ids)
        center.removeDeliveredNotifications(withIdentifiers: ids) // iFizBox is open: a shown one may be out of date
        if notes.isEmpty { return }
        // a newer list may have come while iOS answered
        let add = { DispatchQueue.main.async { if mine == latest { schedule(notes) } } }
        center.getNotificationSettings { st in
            guard st.authorizationStatus == .notDetermined else { return add() }
            center.requestAuthorization(options: [.alert, .badge, .sound]) { ok, _ in if ok { add() } }
        }
    }

    private static func schedule(_ notes: [[String: Any]]) {
        for (id, n) in zip(ids, notes) {
            guard let ms = (n["at"] as? NSNumber)?.doubleValue, ms / 1000 > Date().timeIntervalSince1970,
                  let title = n["title"] as? String, let body = n["body"] as? String else { continue }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            if let url = n["url"] as? String { content.userInfo = ["url": url] } // Notifications.swift opens it
            let when = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second],
                                                       from: Date(timeIntervalSince1970: ms / 1000))
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content,
                                                                         trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
    }
}
