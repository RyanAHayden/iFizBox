// B812: idevice.verify may spend two 10 s tries on a built-in VPN that stays connecting (native VPNStart.twice), so the
// check's deadline outlasts both and the page says the VPN's own error, not Not Responding.
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDocument } from "../fakes.test-helper.js";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = fakeDocument();

const { drawInstallation, hudHooks, forgetStatus, leave, NOT_RESPONDING } = await import("./installroute.js");
const { routeFailure, clearRouteFailure, BUILTIN_VPN } = await import("../core/installroute.js");
hudHooks.show = () => () => {};

const all = (e) => [e, ...e.children.flatMap(all)];
const withClass = (box, c) => all(box).filter((n) => n._cls.has(c));
const cellOf = (box, label) => withClass(box, "cell-inner").find((n) => withClass(n, "cell-label")[0]?.textContent === label);
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const PAIRED = { paired: "rp", pairOnPhone: true, otherVPN: false, vpn: { available: true, tested: true } };
const STUCK = `vpn_failed: ${BUILTIN_VPN} was still connecting after 10 s`;

// Check Connection, idevice.verify failing as the shell does after `ms`
async function check(t, ms) {
  forgetStatus();
  clearRouteFailure();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const native = { call: (m) => {
    if (m !== "idevice.verify") return Promise.resolve(m === "idevice.status" ? PAIRED : {});
    return new Promise((_, no) => setTimeout(() => no(Object.assign(new Error(STUCK), { code: "vpn_failed" })), ms));
  } };
  const alerts = [];
  const box = document.createElement("div");
  await drawInstallation(box, "pair", { store: { get: () => "iphone", set: () => {} }, native, alert: async (a) => { alerts.push(a); return { index: 0 }; } });
  const done = Promise.all(cellOf(box, "Check Connection").listeners.click.map((f) => f({})));
  await flush();
  t.mock.timers.tick(ms);
  await flush();
  await done;
  leave();
  return alerts;
}

// 21 s: measured on the iPhone 15 Pro (20.1 s). 38 s: 8 s waiting for a network, then two tries, each 10 s to
// connect, 3 s for a route and 2 s for iOS's reason (LocalVPN.swift's limits)
for (const ms of [21_000, 38_000]) {
  test(`a VPN that didn't start, said after ${ms / 1000} s, shows its own message`, async (t) => {
    const alerts = await check(t, ms);
    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /was still connecting after 10 s/);
    assert.notEqual(alerts[0].title, NOT_RESPONDING);
    assert.equal(routeFailure().title, `${BUILTIN_VPN} Didn't Start`);
    clearRouteFailure();
  });
}
