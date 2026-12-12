import Foundation

// native/test_own_slots.py builds this with native/Sources/OwnSlots.swift alone and checks for "all passed".
var failed = 0
func check(_ name: String, _ ok: Bool, _ detail: @autoclosure () -> String = "") {
    if ok { print("ok   \(name)") } else { failed += 1; print("FAIL \(name) \(detail())") }
}

// chosen: wanted first, then newest first, each once, no more than the sets
let kept = (1...10).map { "own\($0)" }
check("chosen: wanted then newest", OwnSlots.chosen(kept: kept, wanted: "own2", n: 4) == ["own2", "own10", "own9", "own8"])
check("chosen: wanted newest once", OwnSlots.chosen(kept: ["a1", "a2"], wanted: "a2", n: 8) == ["a2", "a1"])
check("chosen: two sets", OwnSlots.chosen(kept: ["a1", "a2", "a3"], wanted: nil, n: 2) == ["a3", "a2"])

// a fresh bundle: every kept icon gets its own set, the wanted one first, none in the shown set
let fresh = OwnSlots.assign(names: ["w", "n1", "n2"], held: [:], wanted: "w", shown: "a")
check("fresh: distinct sets", Set(fresh.values).count == 3 && fresh.count == 3, "\(fresh)")
check("fresh: wanted avoids the shown set", fresh["w"] != "a", "\(fresh)")

// held icons keep their set: switching to one needs no write
let held = ["w": "c", "n1": "a", "n2": "b"]
check("held keep sets", OwnSlots.assign(names: ["w", "n1", "n2"], held: held, wanted: "w", shown: "a") == held)

// a new picture beside held ones takes a free set, not the shown one or a held one
let one = OwnSlots.assign(names: ["w", "n1"], held: ["n1": "b"], wanted: "w", shown: "a")
check("new picture: free set, not shown", one["n1"] == "b" && one["w"] == "c", "\(one)")

// all eight taken but the shown set free: the oldest held icon swaps into it
let names = ["w", "k1", "k2", "k3", "k4", "k5", "k6", "k7"]
var h = [String: String]()
for (i, n) in names.dropFirst().enumerated() { h[n] = OwnSlots.all[i + 1] }   // b..h; a is free and shown
let full = OwnSlots.assign(names: names, held: h, wanted: "w", shown: "a")
check("full: wanted leaves the shown set", full["w"] == "h" && full["k7"] == "a", "\(full)")
check("full: others stay", names.dropFirst().dropLast().allSatisfy { full[$0] == h[$0] }, "\(full)")

// only two sets in an old build
let old = OwnSlots.assign(names: ["w", "n1", "n2"], held: [:], wanted: "w", shown: nil, slots: ["a", "b"])
check("old build: two sets", old.count == 2 && old["w"] != nil, "\(old)")

// a held icon outside the build's sets is not kept there
check("held in a set the build lacks", OwnSlots.assign(names: ["w"], held: ["w": "h"], wanted: "w", shown: nil, slots: ["a", "b"])["w"] == "a")

print(failed == 0 ? "all passed" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
