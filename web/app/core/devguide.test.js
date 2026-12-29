// F633: the floating guide's Developer Mode and Trust step lists, the Open Settings button and the fallback.
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEV_MODE_GUIDE, trustGuide, guideSupported, openGuide, devModeFix, devModeAlert, OPEN_SETTINGS, DEV_MODE_FIX, SETTINGS_URL } from "./devguide.js";
import { addTrustGuide } from "../screens/free-apple-id.js";

const OFF = Object.assign(new Error("install_failed: DeveloperModeRequired"), { code: "install_failed" });
const sideload = { mode: "sideload" };
function bridge({ supported = true, fail = [] } = {}) {
  const calls = [];
  return { calls, call: async (m, p) => {
    calls.push([m, p]);
    if (fail.includes(m)) throw new Error(`unknown_method: ${m}`);
    return m.startsWith("guide.") ? { supported, active: false } : { opened: true };
  } };
}
const captions = (steps) => steps.map((s) => s.caption);
const marked = (steps) => steps.map((s) => s.rows[s.mark]);
// GuideSteps.parse's limits (native/Sources/GuidePiP.swift), and the marked row on screen without a code.
const usable = (steps) => steps.length >= 1 && steps.length <= 20 && steps.every((s) => s.header && s.caption
  && s.rows.length <= 12 && s.rows.every((r) => typeof r === "string") && s.rows[s.mark]);

// Settings reopens on the page it was left on, so both lists start by going back to its first one.
const BACK = "Tap ‹ back to Settings";

test("Developer Mode steps: back to Settings, Privacy & Security, Developer Mode, turn it on, Restart", () => {
  assert.deepEqual(marked(DEV_MODE_GUIDE), ["‹ Back", "Privacy & Security", "Developer Mode", "Developer Mode", "Restart"]);
  assert.deepEqual(captions(DEV_MODE_GUIDE), [BACK, "Tap Privacy & Security", "Tap Developer Mode", "Turn it on", "Tap Restart"]);
  assert.ok(usable(DEV_MODE_GUIDE));
});

test("Trust steps: back to Settings, General, VPN & Device Management, the developer, Trust", () => {
  const steps = trustGuide("me@example.org");
  assert.deepEqual(marked(steps), ["‹ Back", "General", "VPN & Device Management", "Apple Development: me@example.org", "Trust"]);
  assert.deepEqual(captions(steps), [BACK, "Tap General", "Tap VPN & Device Management", "Tap the developer", "Tap Trust"]);
  assert.ok(usable(steps) && usable(trustGuide()));
  assert.doesNotMatch(JSON.stringify(trustGuide()), /undefined/);
});

test("supported only where the shell says so", async () => {
  assert.equal(await guideSupported(bridge()), true);
  assert.equal(await guideSupported(bridge({ supported: false })), false);
  assert.equal(await guideSupported(bridge({ fail: ["guide.status"] })), false); // an older shell
  assert.equal(await guideSupported(null), false); // the website
});

test("Open Settings starts the window before it opens Settings, and opens Settings even when the window fails", async () => {
  for (const native of [bridge(), bridge({ fail: ["guide.start"] })]) {
    await openGuide(native, DEV_MODE_GUIDE);
    assert.deepEqual(native.calls, [["guide.start", { steps: DEV_MODE_GUIDE }], ["app.openURL", { url: SETTINGS_URL }]]);
  }
});

test("the button: only for Developer Mode, in the sideload app, where the window can start", async () => {
  assert.deepEqual(await devModeFix(OFF, bridge(), sideload), { fix: DEV_MODE_FIX, button: OPEN_SETTINGS });
  assert.equal(await devModeFix(new Error("disk full"), bridge(), sideload), null);
  assert.equal(await devModeFix(OFF, bridge({ supported: false }), sideload), null);
  for (const mode of ["web", "jailbreak"]) assert.equal(await devModeFix(OFF, bridge(), { mode }), null);
});

test("a failed install's alert: Open Settings runs the guide, OK doesn't; unsupported keeps the written steps and OK", async () => {
  const why = { title: "Turn On Developer Mode", message: "steps" };
  const run = async (index, native) => {
    let shown;
    await devModeAlert(async (a) => { shown = a; return { index }; }, why, OFF, native, sideload);
    return { shown, methods: native.calls.map((c) => c[0]) };
  };
  const open = await run(1, bridge());
  assert.deepEqual(open.shown, { ...why, buttons: ["OK", OPEN_SETTINGS], cancel: 0 });
  assert.deepEqual(open.methods, ["guide.status", "guide.start", "app.openURL"]);
  assert.deepEqual((await run(0, bridge())).methods, ["guide.status"]);
  const plain = await run(0, bridge({ supported: false }));
  assert.deepEqual(plain.shown, { ...why, buttons: ["OK"] });
});

test("the Trust step's button: added where the window is supported, and it runs the Trust steps", async () => {
  const added = [];
  const body = { append: (b) => added.push(b) };
  const make = (label, onClick) => ({ label, onClick });
  assert.equal(await addTrustGuide(body, bridge({ supported: false }), "me@example.org", { make }), false);
  assert.equal(await addTrustGuide(body, null, "", { make }), false);
  assert.deepEqual(added, []);
  const native = bridge();
  assert.equal(await addTrustGuide(body, native, "me@example.org", { make }), true);
  assert.equal(added[0].label, OPEN_SETTINGS);
  await added[0].onClick();
  assert.deepEqual(native.calls.slice(1), [["guide.start", { steps: trustGuide("me@example.org") }], ["app.openURL", { url: SETTINGS_URL }]]);
});
