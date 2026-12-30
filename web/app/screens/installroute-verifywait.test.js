// B816: before the built-in VPN says why it didn't start, the shell may wait for a network (8 s), then make two start
// tries (VPNStart.twice), each reading the VPN configuration (10 s), saving it when needed (90 s: iOS's Allow) and
// reading it back (10 s), then 10 s to connect, 3 s for a route and 2 s for iOS's reason. The check outlasts that.
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDocument } from "../fakes.test-helper.js";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = fakeDocument();

const { drawInstallation, recheckPairing, quietPairingCheck, hudHooks, forgetStatus, leave, NOT_RESPONDING } = await import("./installroute.js");
const { routeFailure, clearRouteFailure, BUILTIN_VPN } = await import("../core/installroute.js");
hudHooks.show = () => () => {};

const all = (e) => [e, ...e.children.flatMap(all)];
const withClass = (box, c) => all(box).filter((n) => n._cls.has(c));
const cellOf = (box, label) => withClass(box, "cell-inner").find((n) => withClass(n, "cell-label")[0]?.textContent === label);
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const BUILT_IN = { paired: "rp", pairOnPhone: true, otherVPN: false, vpn: { available: true, tested: true, wifi: true } };
const VIA_APP = { paired: "rp", pairOnPhone: true, vpn: { available: true, tested: true, via: "app", otherVPN: true } };
const STUCK = `vpn_failed: ${BUILTIN_VPN} was still connecting after 10 s`;
const store = { get: () => "iphone", set: () => {} };

// idevice.verify rejects as the shell does, `ms` after it's asked
const bridge = (status, ms) => ({ call: (m) => {
  if (m !== "idevice.verify") return Promise.resolve(m === "idevice.status" ? status : {});
  return new Promise((_, no) => setTimeout(() => no(Object.assign(new Error(STUCK), { code: "vpn_failed" })), ms));
} });

// Runs `start()` (which begins a check) and lets `ms` of fake time pass
async function pass(t, ms, start) {
  forgetStatus();
  clearRouteFailure();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const done = await start();
  await flush();
  t.mock.timers.tick(ms);
  await flush();
  return done.after ? done.after() : done.run;
}

async function checkConnection(t, status, ms) {
  const alerts = [];
  await pass(t, ms, async () => {
    const box = document.createElement("div");
    await drawInstallation(box, "pair", { store, native: bridge(status, ms), alert: async (a) => { alerts.push(a); return { index: 0 }; } });
    return { run: Promise.all(cellOf(box, "Check Connection").listeners.click.map((f) => f({}))) };
  });
  leave();
  return alerts;
}

// 21 s: two stalled starts (20.1 s on the iPhone 15 Pro). 61 s: a network wait, and both tries' reads at their limit.
// 161 s: the first try also waits the whole of iOS's Allow and the read after it.
for (const ms of [21_000, 61_000, 161_000]) {
  test(`Check Connection: a VPN that didn't start, said after ${ms / 1000} s, shows its own message`, async (t) => {
    const alerts = await checkConnection(t, BUILT_IN, ms);
    assert.equal(alerts.length, 1);
    assert.notEqual(alerts[0].title, NOT_RESPONDING);
    assert.match(JSON.stringify(alerts[0]), /was still connecting after 10 s/);
    assert.equal(routeFailure().title, `${BUILTIN_VPN} Didn't Start`);
    clearRouteFailure();
  });
}

test("the pairing check waits as long", async (t) => {
  const r = await pass(t, 161_000, async () => ({ run: recheckPairing(bridge(BUILT_IN, 161_000), async () => {}, () => {}, { spin: () => () => {} }) }));
  assert.equal(r, "failed");
  assert.equal(routeFailure().title, `${BUILTIN_VPN} Didn't Start`);
  clearRouteFailure();
});

test("the background check waits as long, and shows no warning for a VPN that didn't start", async (t) => {
  let answered = false; // a check that gave up would end "unknown" too: still running at 160 s is what shows the wait
  const r = await pass(t, 160_000, async () => {
    const run = quietPairingCheck(bridge(BUILT_IN, 161_000), store, { storage: globalThis.localStorage });
    run.then(() => { answered = true; });
    return { after: () => { assert.equal(answered, false, "gave up before the VPN answered"); t.mock.timers.tick(1000); return run; } };
  });
  assert.equal(r, "unknown");
  assert.equal(routeFailure(), null);
});

test("through LocalDevVPN nothing is started, so a silent check still ends at 40 s", async (t) => {
  const alerts = await checkConnection(t, VIA_APP, 41_000);
  assert.equal(alerts[0].title, NOT_RESPONDING);
  assert.match(alerts[0].message, /in 40 seconds/);
  clearRouteFailure();
});
