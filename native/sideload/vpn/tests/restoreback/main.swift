// RestoreBack.swift as the app drives it, one case a launch (argument 1): what a return does with a run owed (B736a).
// Prints "back" (the own VPN turned on unasked), "ask" (the popup) or "none".
// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

let which = CommandLine.arguments[1]
func post(_ n: Notification.Name) { NotificationCenter.default.post(name: n, object: nil) }
func leave() { Phone.front = false; post(UIApplication.didEnterBackgroundNotification) }
func comeBack() { post(UIApplication.willEnterForegroundNotification); Phone.front = true }
/// The last install ends, `ago` seconds before now.
func queueEnds(_ ago: TimeInterval) { Phone.installing = false; RestoreBack.ended(at: Date() - ago) }

/// B736b: a return as iOS makes it: in front first, its look there (AppFront's), active only a moment later.
func comeBackAsIOSDoes() {
    noNextTurn()
    Phone.active = false
    comeBack()
    RestoreBack.look()
    // the look has seen the app not active and waits: however slow the machine, only becoming active goes on
    guard Phone.waits.wait(timeout: .now() + 30) == .success else { print("the look never waited"); exit(0) }
    Phone.active = true
    post(UIApplication.didBecomeActiveNotification)
    report()
}

/// B736b: active arrives while the return's look is reading, after it saw the app not active.
func becomesActiveMidLook() {
    noNextTurn()
    Phone.active = false
    Phone.midLook = { Phone.active = true; post(UIApplication.didBecomeActiveNotification) }
    comeBack()
    RestoreBack.look()
    report()
}

/// The look's next turn (`again`) never comes on its own in these cases, so a run or a popup is the wake's doing,
/// with no clock to tell the two apart.
func noNextTurn() { RestoreBack.again = 3600 }
func report() {
    let until = Date() + 30 // only ends a failing case
    while Date() < until, Phone.runs == 0, !RestoreBack.isAsking { Thread.sleep(forTimeInterval: 0.02) }
    print(Phone.runs > 0 ? "back" : RestoreBack.isAsking ? "ask" : "none")
    exit(0)
}

RestoreBack.watch()
RestoreBack.stored()
if which == "never" { _ = RestoreBack.answer(.never) }
if which == "killed" {
    // the mark an app killed mid-install left
    Phone.otherVPN = true
    RestoreBack.note()
    exit(0)
}
if which != "relaunch" {
    Phone.installing = true
    RestoreBack.note() // ours takes the other VPN's place
}
Phone.otherVPN = false

switch which {
case "midInstall", "never": leave(); comeBack(); queueEnds(0)
case "after1min": leave(); queueEnds(60); comeBack()
case "after10min": leave(); queueEnds(600); comeBack()
case "leftTwice": leave(); comeBack(); queueEnds(600); leave(); comeBack() // the second return is long after the end
case "tunnelLeftUp": Phone.installing = false; Phone.tunnelUp = true; leave(); comeBack(); Phone.tunnelUp = false
case "relaunch": break // opened after a kill: no return is posted
case "activeLateBack": leave(); queueEnds(60); comeBackAsIOSDoes()
case "activeLateAsk": leave(); queueEnds(600); comeBackAsIOSDoes()
case "activeMidLook": leave(); queueEnds(60); becomesActiveMidLook()
case "backMidLook": // a look that began away must not mark it left again after the return
    let looked = DispatchSemaphore(value: 0)
    leave()
    Phone.midLook = { comeBack(); looked.signal() }
    RestoreBack.look()
    looked.wait()
    Thread.sleep(forTimeInterval: 0.3) // that look's step
    queueEnds(0)
default: exit(2)
}

RestoreBack.look()
let until = Date() + 5
while Date() < until, Phone.runs == 0, !RestoreBack.isAsking { Thread.sleep(forTimeInterval: 0.05) }
print(Phone.runs > 0 ? "back" : RestoreBack.isAsking ? "ask" : "none")
exit(0)
