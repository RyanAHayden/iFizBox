// F626: the Apple TV Certificate group: what it shows and the import, with a fake bridge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tvCertParts, tvCertImport, TV_CERT_FOOTER, TV_CERT_HEADER, EXPIRED_FOOTER, UNCOVERED_FOOTER } from "./tvcert.js";
import { appleTv, tvCertFor } from "../core/appletv.js";

const DEN = { id: "tv1", name: "Den" };
const CERT = { id: "c1", name: "Apple Distribution: A Seller (ZZZZZ99999)", team: "ZZZZZ99999", profile: "TV", expires: "2027-12-01T00:00:00Z",
  expired: false, tvs: [DEN] };
const labels = (p) => p.rows.map((r) => r.label);
const buttons = (p) => (p.buttons ?? []).map((b) => b.label);

test("nothing until an Apple TV is paired or a certificate is kept; none kept says None and offers Import", () => {
  assert.deepEqual(tvCertParts({}), []);
  const [none, ...rest] = tvCertParts({ tvs: [DEN] });
  assert.equal(rest.length, 0);
  assert.equal(none.header, TV_CERT_HEADER);
  assert.deepEqual(labels(none), ["Certificate", "Import Certificate"]);
  assert.equal(none.footer, TV_CERT_FOOTER);
});

test("each certificate has its name, expiry, the TVs it covers and Remove; it stays listed with no TV paired", () => {
  const [one, add] = tvCertParts({ certs: [CERT], tvs: [DEN] });
  assert.equal(one.header, TV_CERT_HEADER);
  assert.deepEqual(labels(one), ["Name", "Expires", "Apple TVs"]);
  assert.equal(one.rows[0].subtitle, CERT.name);
  assert.equal(one.rows[2].detail, "Den");
  assert.deepEqual(buttons(one), ["Remove"]);
  assert.deepEqual(labels(add), ["Import Certificate"]);
  assert.equal(add.footer, TV_CERT_FOOTER);
  assert.equal(tvCertParts({ certs: [{ ...CERT, tvs: [] }] })[0].rows[2].detail, "None Paired");
});

test("an expired or uncovering certificate turns its footer into the fix, with Import beside Remove", () => {
  const expired = tvCertParts({ certs: [{ ...CERT, expired: true }], tvs: [DEN] });
  assert.equal(expired.length, 1);
  assert.equal(expired[0].rows[1].detail, "Expired");
  assert.equal(expired[0].footer, EXPIRED_FOOTER);
  assert.deepEqual(buttons(expired[0]), ["Import Certificate", "Remove"]);
  assert.equal(tvCertParts({ certs: [{ ...CERT, tvs: [] }], tvs: [DEN] })[0].footer, UNCOVERED_FOOTER);
  const beside = tvCertParts({ certs: [{ ...CERT, expired: true }, CERT], tvs: [DEN] });
  assert.equal(beside.at(-1).footer, TV_CERT_FOOTER);
});

test("the certificate used for a TV is in date and lists it", () => {
  const old = { ...CERT, id: "old", expires: "2027-01-01T00:00:00Z" };
  assert.equal(tvCertFor([old, CERT], "tv1").id, "c1");
  assert.equal(tvCertFor([{ ...CERT, expired: true }], "tv1"), null);
  assert.equal(tvCertFor([CERT], "tv2"), null);
  assert.equal(tvCertFor(null, "tv1"), null);
});

const file = (name, text = "x") => ({ name, bytes: new TextEncoder().encode(text) });
const P12 = file("seller.p12"), PROFILE = file("tv.mobileprovision");

// A bridge that takes one password; `answers`: the alerts' answers in turn.
function setup({ password = "s3cret", passwords = [], right = null, answers = [], refuse = null } = {}) {
  const calls = [], alerts = [], changes = [];
  const native = { call: async (method, params) => {
    calls.push([method, params]);
    if (refuse) throw Object.assign(new Error(refuse), { code: "not_tv_profile" });
    if (params.password !== password) throw Object.assign(new Error("The password doesn't open that .p12."), { code: "wrong_password" });
    return { certs: [CERT] };
  } };
  const flow = tvCertImport({ tvs: appleTv(native), hud: () => () => {}, changed: (c) => changes.push(c),
    alert: async (o) => { alerts.push(o); return answers.shift() ?? { index: 0 }; },
    sort: async (files) => ({ p12: files.find((f) => f.name.endsWith(".p12")) ?? null,
      profile: files.find((f) => f.name.endsWith(".mobileprovision")) ?? null, passwords }),
    resolve: async () => (right ? { password: right, passwordOk: true } : { password: null, passwordOk: null }) });
  return { flow, calls, alerts, changes };
}

test("a password found beside the files imports with no question", async () => {
  const s = setup({ right: "s3cret" });
  await s.flow.add([P12, PROFILE]);
  assert.deepEqual(s.alerts, []);
  assert.deepEqual(s.calls, [["appletv.cert.import", { p12: "eA==", password: "s3cret", profile: "eA==" }]]);
  assert.deepEqual(s.changes, [[CERT]]);
  assert.equal(s.flow.staged(), null);
});

test("a locked .p12 asks for the password in a secure field, again when wrong", async () => {
  const s = setup({ answers: [{ index: 1, value: "nope" }, { index: 1, value: "s3cret" }] });
  await s.flow.add([P12, PROFILE]);
  assert.deepEqual(s.alerts.map((a) => [a.input.type, a.message]),
    [["password", "Type the password seller.p12 was exported with."], ["password", "Wrong password. Try again."]]);
  assert.equal(s.calls.length, 2);
  assert.deepEqual(s.changes, [[CERT]]);
});

test("one file waits for the other; Cancel on the password keeps nothing", async () => {
  const s = setup();
  await s.flow.add([P12]);
  assert.equal(s.calls.length, 0);
  assert.equal(tvCertParts({ staged: s.flow.staged() })[0].footer, "Choose the .mobileprovision too.");
  await s.flow.add([PROFILE]);
  assert.equal(s.alerts.length, 1);
  assert.equal(s.calls.length, 0);
  assert.equal(s.flow.staged(), null);
});

test("the app's refusal is said in its own words", async () => {
  const why = "\"Phone\" isn't an Apple TV (tvOS) profile. Ask the seller for the Apple TV one.";
  const s = setup({ right: "s3cret", refuse: why });
  await s.flow.add([P12, PROFILE]);
  assert.deepEqual(s.alerts.map((a) => [a.title, a.message]), [["Couldn't Import", why]]);
});

test("files that are none of these say what to choose", async () => {
  const s = setup();
  await s.flow.add([file("photo.jpg")]);
  assert.equal(s.alerts[0].title, "No Certificate Files");
  assert.equal(s.calls.length, 0);
});
