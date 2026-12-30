// F626: the Apple TV Certificate group: what it shows and the import, with a fake bridge. B829c: it is laid out and
// imports like the iPhone's Certificate group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tvCertParts, tvCertImport, tvPickImport, TV_CERT_HEADER, IPHONE_NONE_FOOTER, IPHONE_KEPT_FOOTER, EXPIRED_FOOTER, UNUSABLE_FOOTER,
  UNCOVERED_FOOTER } from "./tvcert.js";
import { certificateActions, certificateFooter, CERT_KEPT_FOOTER, CERT_NONE_FOOTER } from "./settings.js";
import { appleTv, tvCertFor } from "../core/appletv.js";

const DEN = { id: "tv1", name: "Den" }, LOFT = { id: "tv2", name: "Loft" };
const CERT = { id: "c1", name: "Apple Distribution: A Seller (ZZZZZ99999)", team: "ZZZZZ99999", profile: "TV", expires: "2027-12-01T00:00:00Z",
  expired: false, tvs: [DEN] };
const labels = (p) => p.rows.map((r) => r.label);
const foot = (p) => certificateFooter(p);

test("nothing until an Apple TV is paired or a certificate is kept; none kept is the Certificate group with Import", () => {
  assert.deepEqual(tvCertParts({}), []);
  const [none, ...rest] = tvCertParts({ tvs: [DEN] });
  assert.equal(rest.length, 0);
  assert.equal(none.header, TV_CERT_HEADER);
  assert.deepEqual([none.rows, none.has, none.staged], [[], false, false]); // certificateGroup's None row
  assert.deepEqual(certificateActions(none), ["Import Certificate"]);
  assert.equal(foot(none), CERT_NONE_FOOTER);
});

test("B829c: with the iPhone's certificate set up it says that one is used and asks for the profile only", () => {
  const [none] = tvCertParts({ tvs: [DEN], iPhone: true });
  assert.equal(foot(none), IPHONE_NONE_FOOTER);
  const [mine] = tvCertParts({ certs: [{ ...CERT, iPhone: true }], tvs: [DEN], iPhone: true });
  assert.equal(foot(mine), IPHONE_KEPT_FOOTER);
});

test("each certificate has its name, expiry, TVs, Replace and Remove; it stays listed with no TV paired", () => {
  const [one, two] = tvCertParts({ certs: [CERT, { ...CERT, id: "c2" }], tvs: [DEN] });
  assert.deepEqual([one.header, two.header], [TV_CERT_HEADER, null]);
  assert.deepEqual(labels(one), ["Name", "Expires", "Apple TVs"]);
  assert.equal(one.rows[0].subtitle, CERT.name);
  assert.equal(one.rows[2].detail, "Den");
  assert.deepEqual(certificateActions(one), ["Replace Certificate", "Remove Certificate"]);
  assert.equal(foot(one), CERT_KEPT_FOOTER);
  assert.equal(tvCertParts({ certs: [{ ...CERT, tvs: [] }] })[0].rows[2].detail, "None Paired");
});

test("an expired, unusable or uncovering certificate turns its footer into what's wrong", () => {
  const one = (c) => tvCertParts({ certs: [c], tvs: [DEN] })[0];
  assert.equal(one({ ...CERT, expired: true }).rows[1].detail, "Expired");
  assert.equal(foot(one({ ...CERT, expired: true })), EXPIRED_FOOTER);
  assert.equal(foot(one({ ...CERT, tvs: [] })), UNCOVERED_FOOTER);
  const changed = one({ ...CERT, iPhone: true, unusable: true, tvs: [] }); // B829b: its certificate is no longer the iPhone's
  assert.equal(foot(changed), UNUSABLE_FOOTER);
  assert.equal(changed.rows[2].detail, "None");
});

test("the certificate used for a TV is in date and lists it", () => {
  const old = { ...CERT, id: "old", expires: "2027-01-01T00:00:00Z" };
  assert.equal(tvCertFor([old, CERT], "tv1").id, "c1");
  assert.equal(tvCertFor([{ ...CERT, expired: true }], "tv1"), null);
  assert.equal(tvCertFor([CERT], "tv2"), null);
  assert.equal(tvCertFor(null, "tv1"), null);
});

const file = (name, text = "x") => ({ name, bytes: new TextEncoder().encode(text) });
const P12 = file("seller.p12"), PROFILE = file("tv.mobileprovision"), TXT = file("password.txt");

// A bridge like the app's (B829b). `refusal`: [code, message] for a profile sent alone; `refuse`: [code, message] for
// any import; `password`: the one the .p12 takes; `right`: the one found beside the files (or none: it is locked).
function setup({ password = "s3cret", right = null, refusal = null, refuse = null, check = async (_, p) => p === password, kept = [CERT] } = {}) {
  const calls = [], alerts = [], changes = [];
  const fail = ([code, message]) => Object.assign(new Error(message), { code });
  const native = { call: async (method, params) => {
    calls.push([method, params]);
    if (method === "appletv.cert.remove") return { certs: kept.filter((c) => c.id !== params.id) };
    if (refuse) throw fail(refuse);
    if (!params.p12 && refusal) throw fail(refusal);
    if (params.p12 && params.password !== password) throw fail(["wrong_password", "The password doesn't open that .p12."]);
    return { certs: kept };
  } };
  const flow = tvCertImport({ tvs: appleTv(native), hud: () => () => {}, changed: (c) => changes.push(c), check,
    alert: async (o) => { alerts.push(o); return { index: 0 }; },
    sort: async (files) => ({ p12: files.find((f) => f.name.endsWith(".p12")) ?? null,
      profile: files.find((f) => f.name.endsWith(".mobileprovision")) ?? null, passwords: files.includes(TXT) ? ["x"] : [] }),
    resolve: async () => (right ? { password: right, passwordOk: true, locked: false } : { password: null, passwordOk: null, locked: true }) });
  return { flow, calls, alerts, changes };
}
const sent = { p12: "eA==", password: "s3cret", profile: "eA==" };

test("B829c: a profile alone is imported with the iPhone's certificate", async () => {
  const s = setup();
  await s.flow.add([PROFILE]);
  assert.deepEqual(s.calls, [["appletv.cert.import", { profile: "eA==" }]]);
  assert.deepEqual(s.changes, [[CERT]]);
  assert.equal(s.flow.staged(), null);
});

for (const code of ["cert_not_in_profile", "no_identity"]) {
  test(`B829c: refused with ${code}, the .p12 is asked for and then sent with the profile`, async () => {
    const why = "\"TV\" doesn't include this iPhone's certificate, so choose its .p12 too.";
    const s = setup({ refusal: [code, why], right: "s3cret" });
    await s.flow.add([PROFILE]);
    assert.equal(s.calls.length, 1);
    assert.deepEqual(s.alerts, []);
    const [group] = tvCertParts({ tvs: [DEN], staged: s.flow.staged(), iPhone: true });
    assert.equal(foot(group), why);
    assert.deepEqual(certificateActions(group), ["Import Certificate", "Remove Certificate"]); // Incomplete, and droppable
    await s.flow.add([P12]);
    assert.deepEqual(s.calls[1], ["appletv.cert.import", sent]);
    assert.equal(s.flow.staged(), null);
  });
}

test("a .p12, its password file and the profile together import with no question", async () => {
  const s = setup({ right: "s3cret" });
  await s.flow.add([P12, PROFILE, TXT]);
  assert.deepEqual(s.alerts, []);
  assert.deepEqual(s.calls, [["appletv.cert.import", sent]]);
  assert.deepEqual(s.changes, [[CERT]]);
});

test("a locked .p12 waits for the Password field, and a wrong password keeps it waiting", async () => {
  const s = setup();
  await s.flow.add([P12, PROFILE]);
  assert.equal(s.calls.length, 0);
  assert.equal(s.flow.staged().focus, true);
  await s.flow.type("nope", true);
  assert.equal(s.calls.length, 0);
  assert.equal(s.flow.staged().passwordOk, false);
  await s.flow.type("s3cret");
  assert.deepEqual(s.calls, [["appletv.cert.import", sent]]);
  assert.equal(s.flow.staged(), null);
});

test("a .p12 that can't be checked here is tried once the entry is finished; the app says if it is wrong", async () => {
  const s = setup({ check: async () => null });
  await s.flow.add([P12, PROFILE]);
  await s.flow.type("nope");
  assert.equal(s.calls.length, 0);
  await s.flow.type("nope", true);
  assert.equal(s.flow.staged().passwordOk, false);
  await s.flow.type("s3cret", true);
  assert.equal(s.flow.staged(), null);
});

test("one file waits for the other", async () => {
  const s = setup({ right: "s3cret" });
  await s.flow.add([P12]);
  assert.equal(s.calls.length, 0);
  assert.equal(foot(tvCertParts({ staged: s.flow.staged() })[0]), "Choose the .mobileprovision too.");
  await s.flow.add([PROFILE]);
  assert.equal(s.calls.length, 1);
  assert.equal(s.flow.staged(), null);
});

test("Replace Certificate drops the old one once the new one covers its TVs, else both stay", async () => {
  const next = { ...CERT, id: "new" };
  const s = setup({ kept: [CERT, next] });
  await s.flow.add([PROFILE], { replaces: CERT, known: ["c1"] });
  assert.deepEqual(s.calls.at(-1), ["appletv.cert.remove", { id: "c1" }]);
  assert.deepEqual(s.changes, [[next]]);
  const other = setup({ kept: [CERT, { ...next, tvs: [LOFT] }] });
  await other.flow.add([PROFILE], { replaces: CERT, known: ["c1"] });
  assert.equal(other.calls.length, 1);
  const same = setup(); // the same one again, updated in place
  await same.flow.add([PROFILE], { replaces: CERT, known: ["c1"] });
  assert.equal(same.calls.length, 1);
});

test("the app's refusal is said in its own words", async () => {
  const why = "\"Phone\" isn't an Apple TV (tvOS) profile. Ask the seller for the Apple TV one.";
  const s = setup({ refuse: ["not_tv_profile", why] });
  await s.flow.add([PROFILE]);
  assert.deepEqual(s.alerts.map((a) => [a.title, a.message]), [["Couldn't Import", why]]);
  assert.equal(s.flow.staged(), null); // nothing waits, so no .p12 is asked for
});

test("with two certificates kept, the waiting picks are on the group whose Replace was tapped", () => {
  const second = { ...CERT, id: "c2" };
  const [one, two] = tvCertParts({ certs: [CERT, second], tvs: [DEN], staged: { why: "Why.", replaces: second } });
  assert.deepEqual([one.staged, foot(one)], [false, CERT_KEPT_FOOTER]);
  assert.deepEqual([two.staged, foot(two)], [true, "Why."]);
});

// B829e: a tvOS profile picked under the iPhone's Certificate, with the same fake bridge.
async function pick(what, opts = {}) {
  const calls = [], alerts = [];
  const native = { call: async (method, params) => {
    calls.push([method, params]);
    if (!params.p12 && opts.refusal) throw Object.assign(new Error("Why."), { code: opts.refusal });
    if (params.p12 && params.password !== "s3cret") throw Object.assign(new Error("Wrong."), { code: "wrong_password" });
    return { certs: [CERT] };
  } };
  await tvPickImport(what, { tvs: appleTv(native), hud: () => () => {}, alert: async (o) => { alerts.push(o); return { index: 0 }; },
    resolve: async () => ({ password: opts.right ?? null }) });
  return { calls, alerts };
}

test("B829e: from the iPhone's pick the profile goes with the iPhone's certificate, the .p12 not sent", async () => {
  const r = await pick({ profile: PROFILE, p12: P12 });
  assert.deepEqual(r.calls, [["appletv.cert.import", { profile: "eA==" }]]);
  assert.equal(r.alerts[0].title, "Apple TV Profile Imported");
});

test("B829e: a profile made for another certificate takes the .p12 picked with it", async () => {
  const r = await pick({ profile: PROFILE, p12: P12 }, { refusal: "cert_not_in_profile", right: "s3cret" });
  assert.deepEqual(r.calls[1], ["appletv.cert.import", sent]);
  assert.equal(r.alerts[0].title, "Apple TV Profile Imported");
});

test("B829e: refused from the iPhone's pick, it says why", async () => {
  const none = await pick({ profile: PROFILE }, { refusal: "no_identity" });
  assert.deepEqual([none.calls.length, none.alerts[0].title, none.alerts[0].message], [1, "Couldn't Import for Apple TV", "Why."]);
  const locked = await pick({ profile: PROFILE, p12: P12 }, { refusal: "cert_not_in_profile" });
  assert.match(locked.alerts[0].message, /^Wrong\. .*\.txt/);
});

test("B829e: under Apple TV Certificate the tvOS profile is the one imported", async () => {
  const calls = [];
  const flow = tvCertImport({ tvs: appleTv({ call: async (m, p) => { calls.push(p); return { certs: [] }; } }), hud: () => () => {},
    sort: async () => ({ p12: null, profile: file("phone.mobileprovision", "p"), tvProfile: PROFILE, passwords: [] }) });
  await flow.add([]);
  assert.deepEqual(calls, [{ profile: "eA==" }]);
});

test("files that are none of these say what to choose", async () => {
  const s = setup();
  await s.flow.add([file("photo.jpg")]);
  assert.equal(s.alerts[0].title, "No Certificate Files");
  assert.equal(s.calls.length, 0);
});
