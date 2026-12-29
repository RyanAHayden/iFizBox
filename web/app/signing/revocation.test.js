// B789b: Apple is asked about the certificate without a tap, at most once a day per certificate.
// SPDX-License-Identifier: GPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { firstInstallCheck } from "./device.js";

const DAY = 24 * 60 * 60 * 1000;
const revocation = () => import("./revocation.js");

// A shell: signing.status, and signing.checkCertificate answering `apple` ("good", "revoked", "unknown", "offline"),
// kept on the identity as Sideload.checkCertificate keeps it. Each test its own serial: the module remembers answers.
let serial = 0;
function shell(apple, identity = {}) {
  const calls = [];
  const id = { name: "Apple Development: A", serial: `AA${++serial}`, ...identity };
  return {
    calls, id,
    asked: () => calls.filter((c) => c === "signing.checkCertificate").length,
    async call(method) {
      calls.push(method);
      if (method === "signing.status") return { identity: id };
      if (method !== "signing.checkCertificate") return {};
      if (apple === "offline") throw new Error("network: offline");
      id.revocation = { status: apple, checked: new Date().toISOString(), ...(apple === "revoked" ? { revokedAt: "2026-11-10T08:00:00Z" } : {}) };
      return { ...id.revocation };
    },
  };
}
const ui = (answer = 0) => {
  const alerts = [], went = [];
  return { alerts, went, alert: async (a) => { alerts.push(a); return { index: answer }; }, go: (p) => went.push(p.join("/")) };
};
const install = (native, u, more = {}) => firstInstallCheck({ native, server: "https://sign.example.com", wait: async () => {}, from: "#/x", alert: u.alert, ...more });

for (const apple of ["good", "unknown", "offline"]) {
  test(`before an install: ${apple} never blocks`, async () => {
    const native = shell(apple), u = ui();
    assert.equal(await install(native, u), null);
    assert.equal(native.asked(), 1);
    assert.equal(u.alerts.length, 0);
  });
}

test("before an install: revoked stops it, says why and to replace an imported certificate", async () => {
  const native = shell("revoked"), u = ui();
  assert.equal(await install(native, u), "cancel");
  assert.equal(u.alerts[0].title, "Certificate Revoked");
  assert.match(u.alerts[0].message, /Apple revoked your certificate.*won't open.*Replace it/);
  assert.deepEqual(u.alerts[0].buttons, ["Cancel", "Replace Certificate"]);
  assert.ok(!native.calls.some((c) => /install|prepare|inspect/.test(c)), "nothing downloaded");
});

test("revoked on a free Apple ID: make a new certificate, and the button opens Free Apple ID", async () => {
  const { stopIfRevoked } = await revocation();
  const native = shell("revoked", { profile: { free: true } }), u = ui(1);
  assert.equal(await stopIfRevoked({ native, alert: u.alert, go: u.go }), true);
  assert.match(u.alerts[0].message, /Make a new one.*Refresh Profile or Sign In Again/);
  assert.deepEqual(u.alerts[0].buttons, ["Cancel", "Free Apple ID"]);
  assert.deepEqual(u.went, ["signing/free-id"]);
});

test("revoked, imported: the button opens the Certificate page", async () => {
  const { stopIfRevoked } = await revocation();
  const u = ui(1);
  await stopIfRevoked({ native: shell("revoked"), alert: u.alert, go: u.go });
  assert.deepEqual(u.went, ["signing/certificate"]);
});

test("at most once a day per certificate", async () => {
  const { askRevocation } = await revocation();
  const native = shell("good");
  const now = Date.now();
  await Promise.all([askRevocation(native.id, { native }), askRevocation(native.id, { native })]); // at once: one call
  await askRevocation(native.id, { native, now: now + DAY - 60000 });
  assert.equal(native.asked(), 1);
  await askRevocation(native.id, { native, now: now + DAY + 60000 });
  assert.equal(native.asked(), 2);
  const other = shell("good");
  await askRevocation(other.id, { native: other });
  assert.equal(other.asked(), 1, "another certificate has its own day");
});

test("an answer the shell kept counts, across launches; a revoked one is never asked again", async () => {
  const { askRevocation } = await revocation();
  const fresh = shell("good", { revocation: { status: "good", checked: new Date(Date.now() - DAY / 2).toISOString() } });
  await askRevocation(fresh.id, { native: fresh });
  assert.equal(fresh.asked(), 0);
  const gone = shell("good", { revocation: { status: "revoked", checked: "2026-01-01T00:00:00Z" } });
  assert.equal((await askRevocation(gone.id, { native: gone })).status, "revoked");
  assert.equal(gone.asked(), 0);
});

test("offline isn't an answer: asked again next time", async () => {
  const { askRevocation } = await revocation();
  const native = shell("offline");
  assert.equal(await askRevocation(native.id, { native }), null);
  await askRevocation(native.id, { native });
  assert.equal(native.asked(), 2);
});

test("a responder that doesn't answer holds an install only so long", async () => {
  const { stopIfRevoked } = await revocation();
  const native = { call: async (m) => (m === "signing.status" ? { identity: { serial: "SLOW" } } : new Promise(() => {})) };
  assert.equal(await stopIfRevoked({ native, alert: ui().alert, patience: 10 }), false);
});

test("Installation & Signing opening asks, and says so only when it found the certificate revoked", async () => {
  const { askOnOpen } = await revocation();
  for (const [apple, times] of [["good", 0], ["offline", 0], ["revoked", 1]]) {
    const native = shell(apple);
    let redrawn = 0;
    await askOnOpen(native.id, { native, onRevoked: () => redrawn++ });
    await askOnOpen(native.id, { native, onRevoked: () => redrawn++ }); // the redraw opens it again
    assert.deepEqual([redrawn, native.asked()], [times, apple === "offline" ? 2 : 1], apple);
  }
});

test("the renew link says revoked in a notice, never an alert, and signs nothing", async () => {
  const { renewHost, NOTICES } = await import("../renewlink.js");
  const native = shell("revoked");
  const call = native.call;
  native.call = async (m) => {
    if (m === "idevice.status") return { paired: "rp", vpn: { available: true, tested: true } };
    if (m === "signing.installed") return { apps: [{ bundleId: "com.kdt.livecontainer.TEAM" }] };
    return call(m);
  };
  const shown = [];
  const r = await renewHost({ native, hud: (t) => (shown.push(t), { hide() {} }), later: () => {}, sign: () => assert.fail("signed") });
  assert.deepEqual([r, shown], ["revoked", [NOTICES.revoked]]);
});

test("no certificate, or no shell: nothing to ask, nothing blocked", async () => {
  const { stopIfRevoked } = await revocation();
  assert.equal(await stopIfRevoked({ native: { call: async () => ({ identity: null }) } }), false);
  assert.equal(await stopIfRevoked({ native: { call: async () => { throw new Error("no"); } } }), false);
});
