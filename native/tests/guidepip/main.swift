// native/test_guidepip.py builds this with Sources/GuidePiP.swift's Foundation part.
import Foundation

var failed = 0
func check(_ name: String, _ ok: Bool) {
    print("\(ok ? "ok  " : "FAIL") \(name)")
    if !ok { failed += 1 }
}

// What the page sends arrives as JSON objects.
func json(_ s: String) -> [String: Any] { try! JSONSerialization.jsonObject(with: Data(s.utf8)) as! [String: Any] }
func parse(_ steps: String) -> [GuideStep]? { GuideSteps.parse(json("{\"steps\": \(steps)}")["steps"]) }

let two = #"[{"header": "Allow Access", "rows": ["Contacts", "Photos"], "mark": 0, "caption": "tap Contacts"}, {"code": "123456"}]"#
let got = parse(two)
check("two steps", got?.count == 2)
check("fields", got?.first == GuideStep(header: "Allow Access", rows: ["Contacts", "Photos"], mark: 0, caption: "tap Contacts"))
check("code alone", got?.last == GuideStep(code: "123456"))
check("null is absent", parse(#"[{"caption": "hi", "mark": null, "rows": null, "code": null}]"#) == [GuideStep(caption: "hi")])
check("no steps", parse("[]") == nil && GuideSteps.parse(nil) == nil && parse(#""x""#) == nil)
check("too many steps", parse("[" + Array(repeating: #"{"caption": "a"}"#, count: 21).joined(separator: ",") + "]") == nil)
check("too many rows", parse("[{\"rows\": [" + Array(repeating: "\"a\"", count: 13).joined(separator: ",") + "]}]") == nil)
check("mark outside rows", parse(#"[{"rows": ["a"], "mark": 1}]"#) == nil && parse(#"[{"rows": ["a"], "mark": -1}]"#) == nil)
check("mark not whole", parse(#"[{"rows": ["a", "b"], "mark": 0.5}]"#) == nil)
check("wrong types", parse(#"[{"caption": 3}]"#) == nil && parse(#"[{"rows": [1]}]"#) == nil && parse("[1]") == nil)
check("nothing to show", parse(#"[{"header": "h"}]"#) == nil)
check("loop", [0, 2.4, 2.5, 5, 7.6].map { GuideSteps.index(at: $0, count: 3) } == [0, 0, 1, 2, 0])
let many = (0..<12).map { "\($0)" }
check("first row", [0, 3, 6, 11].map { GuideSteps.firstRow(GuideStep(rows: many, mark: $0)) } == [0, 1, 4, 7])
check("marked row shows, with a code too", ["", "123456"].allSatisfy { code in
    many.indices.allSatisfy { mark in
        let s = GuideStep(rows: many, mark: mark, code: code)
        return (0..<GuideSteps.shownRows(s)).contains(mark - GuideSteps.firstRow(s))
    }
})
check("a code leaves room for fewer rows", GuideSteps.shownRows(GuideStep(code: "1")) == 3)

final class Fake: GuidePlayer {
    var supported = true, active = false, starts = true
    var log: [String] = []
    func start(_ steps: [GuideStep], done: @escaping (Bool) -> Void) {
        log.append("start \(steps.count)")
        active = starts
        done(starts)
    }
    func update(_ steps: [GuideStep]) { log.append("update \(steps.count)") }
    func stop() { log.append("stop"); active = false }
}

func call(_ method: String, _ player: Fake, _ params: String = "{}") -> String {
    var out = "no reply"
    GuideCalls.handle(method, json(params), player) { value, error in
        if let e = error { out = e; return }
        let d = value as! [String: Bool]
        out = "supported \(d["supported"]!), active \(d["active"]!)"
    }
    return out
}

let steps = "{\"steps\": \(two)}"
let p = Fake()
check("methods", GuideCalls.methods == ["guide.start", "guide.update", "guide.stop", "guide.status"])
check("status idle", call("guide.status", p) == "supported true, active false")
check("start", call("guide.start", p, steps) == "supported true, active true")
check("status up", call("guide.status", p) == "supported true, active true")
check("update", call("guide.update", p, steps) == "supported true, active true")
check("stop", call("guide.stop", p) == "supported true, active false")
check("player calls", p.log == ["start 2", "update 2", "stop"])
check("bad steps", call("guide.start", p) == "bad_params: steps" && call("guide.update", p, #"{"steps": []}"#) == "bad_params: steps")
p.starts = false
check("couldn't start", call("guide.start", p, steps) == "supported false, active false")
let none = Fake()
none.supported = false
check("unsupported", call("guide.start", none, steps) == "supported false, active false" && none.log.isEmpty)

print(failed == 0 ? "all passed" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
