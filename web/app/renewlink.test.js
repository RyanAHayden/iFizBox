// F517: ifizbox://renew
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleIncoming } from "./incoming.js";
import { renewHost, hostRecord } from "./renewlink.js";

const ready = { paired: true, vpn: { available: true, tested: true } };
const hud = () => { const log = []; const f = (t) => { log.push(t); return { set() {}, hide() {}, done: (x) => log.push(x) }; }; f.log = log; return f; };
const fast = { every: 1, limit: 5 };
const noWait = async () => {};
const later = (fn) => fn();

function phone({ status = ready, apps, resign = () => new Promise(() => {}) }) {
  const calls = [];
  let n = 0;
  return { calls, call: async (m, p) => {
    calls.push([m, p]);
    if (m === "idevice.status") return status;
    if (m === "signing.installed") return { apps: typeof apps === "function" ? apps(n++) : apps };
    if (m === "signing.resign") return resign(p);
    return null;
  } };
}
const lc = (expires) => ({ bundleId: "com.kdt.livecontainer.ABCDE12345", name: "LiveContainer", expires });

test("the route reaches renewHost, with no alert", async () => {
  let ran = 0;
  const alert = () => { throw new Error("no alert"); };
  assert.equal(await handleIncoming("ifizbox://renew", { renew: async () => { ran++; }, alert }), "renew");
  assert.equal(ran, 1);
});

test("hostRecord finds LiveContainer by its bundle ID", () => {
  assert.equal(hostRecord([{ bundleId: "a" }, lc("x")]).name, "LiveContainer");
  assert.equal(hostRecord([{ bundleId: "a" }]), null);
});

test("re-signs the host and waits until its signature is newer, though the call never returns", async () => {
  const n = phone({ apps: (i) => [lc(i < 3 ? "2026-12-01T00:00:00Z" : "2026-12-08T00:00:00Z")] });
  const r = await renewHost({ native: n, hud: hud(), wait: noWait, handProfiles: async () => true, limits: { every: 1, limit: 20 }, later });
  assert.equal(r, "renewed");
  const resign = n.calls.find(([m]) => m === "signing.resign");
  assert.equal(resign[1].bundleId, "com.kdt.livecontainer.ABCDE12345");
  assert.equal(resign[1].route, "idevice");
});

test("no pairing: a notice, nothing signed", async () => {
  const n = phone({ status: { paired: false }, apps: [lc("2026-12-01T00:00:00Z")] });
  const h = hud();
  assert.equal(await renewHost({ native: n, hud: h, wait: noWait, later }), "no-pairing");
  assert.ok(!n.calls.some(([m]) => m === "signing.resign"));
  assert.match(h.log[0], /pair/i);
});

test("no route: a notice, nothing signed", async () => {
  const n = phone({ status: { paired: true, vpn: { available: true, tested: false } }, apps: [lc("x")] });
  assert.equal(await renewHost({ native: n, hud: hud(), wait: noWait, later }), "no-route");
  assert.ok(!n.calls.some(([m]) => m === "signing.resign"));
});

test("no host among the signed apps: a notice", async () => {
  const n = phone({ apps: [{ bundleId: "a", expires: "2026-12-01T00:00:00Z" }] });
  assert.equal(await renewHost({ native: n, hud: hud(), wait: noWait, later }), "no-host");
});

test("a signature that never gets newer ends with a notice", async () => {
  const n = phone({ apps: [lc("2026-12-01T00:00:00Z")] });
  assert.equal(await renewHost({ native: n, hud: hud(), wait: noWait, handProfiles: async () => true, limits: fast, later }), "failed");
});

test("B607: a guest on the Clash route (vpn not available, not tested) still renews", async () => {
  const n = phone({ status: { paired: true, vpn: { available: false, tested: false } }, apps: (i) => [lc(i < 1 ? "2026-12-01T00:00:00Z" : "2026-12-08T00:00:00Z")] });
  const r = await renewHost({ native: n, hud: hud(), wait: noWait, handProfiles: async () => true, limits: { every: 1, limit: 20 }, later });
  assert.equal(r, "renewed");
});

test("B607: the built-in VPN present but not tested is still no-route", async () => {
  const n = phone({ status: { paired: true, vpn: { available: true, tested: false } }, apps: [lc("x")] });
  assert.equal(await renewHost({ native: n, hud: hud(), wait: noWait, later }), "no-route");
});

test("B612: a guest on the Clash route (via app, available false, not tested) is not no-route", async () => {
  const n = phone({ status: { paired: true, vpn: { available: false, tested: false, via: "app" } }, apps: [lc("2026-12-01T00:00:00Z")] });
  const r = await renewHost({ native: n, hud: hud(), wait: noWait, handProfiles: async () => true, limits: fast, later });
  assert.notEqual(r, "no-route");
});

test("B614: no built-in VPN but a tested flag kept from an earlier try is still not no-route", async () => {
  for (const vpn of [{ available: false, tested: true }, { available: false, tested: true, via: "builtin" }, { available: false }, undefined]) {
    const n = phone({ status: { paired: "wifi", vpn }, apps: [lc("2026-12-01T00:00:00Z")] });
    const r = await renewHost({ native: n, hud: hud(), wait: noWait, handProfiles: async () => true, limits: fast, later });
    assert.notEqual(r, "no-route", JSON.stringify(vpn));
  }
});

// B665: no Free Apple ID session = no fresh profile; re-signing under the old one would not move the expiry
test("B665 no Free Apple ID sign-in: nothing signed, the sign-in opens, a notice says why", async () => {
  const n = phone({ apps: [lc("2026-12-01T00:00:00Z")] });
  const h = hud();
  let opened = 0;
  const r = await renewHost({ native: n, hud: h, wait: noWait, handProfiles: async () => false, openSignIn: async () => { opened++; }, later });
  assert.equal(r, "no-session");
  assert.ok(!n.calls.some(([m]) => m === "signing.resign"));
  assert.equal(opened, 1);
  assert.match(h.log[0], /Free Apple ID/);
});

// B689: handFreeProfiles answers "no-profile" (no pinned profile / team differs) or "error"; only true means a fresh profile went in
for (const answer of ["no-profile", "error"]) {
  test(`B689 handFreeProfiles says ${answer}: nothing signed, a notice, no sign-in opened`, async () => {
    const n = phone({ apps: [lc("2026-12-01T00:00:00Z")] });
    const h = hud();
    let opened = 0;
    const r = await renewHost({ native: n, hud: h, wait: noWait, handProfiles: async () => answer, openSignIn: async () => { opened++; }, later });
    assert.equal(r, "no-profile");
    assert.ok(!n.calls.some(([m]) => m === "signing.resign"));
    assert.equal(opened, 0);
    assert.match(h.log[0], /Renew/);
  });
}
