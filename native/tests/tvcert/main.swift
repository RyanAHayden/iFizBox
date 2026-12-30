// F625: the rules for imported Apple TV certificates on Linux (test_appletv.py): what import refuses, the kept
// entry's ID and which certificate signs for a TV.
//   tvcert <fixtures>
import Foundation

var failed = 0
func check(_ ok: Bool, _ what: String) {
    if !ok { print("FAIL \(what)"); failed += 1 }
}

let fixtures = URL(fileURLWithPath: CommandLine.arguments[1])
func fixture(_ name: String) throws -> Data { try Data(contentsOf: fixtures.appendingPathComponent(name)) }
func profile(_ name: String) throws -> Profile { try Profile(try fixture(name + ".mobileprovision")) }

let cert = try fixture("cert.der"), other = try fixture("other.der")
let tv = try profile("tv"), renewed = try profile("tv-long"), wild = try profile("tv-wild")
let second = try profile("tv-second"), seller = try profile("other-wild")

// ---- import
check(TVSign.importProblem(tv, certificate: cert) == nil, "a tvOS profile with this certificate")
let phone = TVSign.importProblem(try profile("phone"), certificate: cert)
check(phone?.code == "not_tv_profile" && phone?.message.contains("isn't an Apple TV") == true, "an iPhone profile")
check(TVSign.importProblem(tv, certificate: other)?.code == "cert_not_in_profile", "a profile without this certificate")
check(TVSign.importProblem(try profile("tv-expired"), certificate: cert)?.code == "profile_expired", "expired")

// ---- the kept entry
let id = TVSign.certificateID(cert, profile: tv)
check(id.count == 64 && id == TVSign.certificateID(cert, profile: renewed), "a renewed profile takes the old one's place")
check(id != TVSign.certificateID(cert, profile: second), "another TV's is kept beside it")
check(id != TVSign.certificateID(other, profile: seller), "another certificate's too")

// ---- which signs
let all: [(certificate: Data, profile: Profile)] = [(cert, wild), (cert, tv), (cert, second), (other, seller)]
let app = "com.me.fixture"
check(TVSign.pickCertificate(all, udid: "tvudid", bundleID: app) == 1, "its own App ID before a wildcard")
check(TVSign.pickCertificate(all, udid: "TVUDID", bundleID: "com.else.app") == 0, "a wildcard for another app")
check(TVSign.pickCertificate(all, udid: "SECOND", bundleID: app) == 2, "the one that lists that TV")
check(TVSign.pickCertificate(all, udid: "THIRD", bundleID: app) == 3, "another seller's certificate for its TV")
check(TVSign.pickCertificate(all, udid: "NONE", bundleID: app) == nil, "no certificate lists the TV")
check(TVSign.pickCertificate([(cert, tv)], udid: "TVUDID", bundleID: "com.else.app") == 0, "another app's App ID, as the last choice (B829a)")
check(TVSign.pickCertificate([(cert, try profile("phone")), (cert, try profile("tv-expired"))], udid: "TVUDID", bundleID: app) == nil,
      "neither an iPhone profile nor an expired one")
check(TVSign.pickCertificate([(cert, tv), (cert, renewed)], udid: "TVUDID", bundleID: app) == 1, "the one good longest")
check(TVSign.pickCertificate([], udid: "TVUDID", bundleID: app) == nil, "none imported")

if failed > 0 { exit(1) }
print("all passed")
