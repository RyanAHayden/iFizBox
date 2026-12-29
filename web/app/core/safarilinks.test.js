import { test } from "node:test";
import assert from "node:assert/strict";
import { linksStatus, openLinkSettings, SAFARI_GUIDE, APP_GUIDE } from "./safarilinks.js";

test("linksStatus: the bridge's answer, or unavailable", async () => {
  const apps = { "com.google.ios.youtube": ["www.youtube.com"] };
  assert.deepEqual(await linksStatus({ call: async (m) => (m === "links.status" ? { available: true, apps } : null) }),
    { available: true, apps, banner: true }); // F604: the Open banner is on unless the app says off
  assert.deepEqual(await linksStatus(null), { available: false, apps: {}, banner: true });
  assert.deepEqual(await linksStatus({ call: async () => null }), { available: false, apps: {}, banner: true });
  assert.deepEqual(await linksStatus({ call: async () => { throw new Error("unavailable"); } }), { available: false, apps: {}, banner: true });
});

// F632: a bridge that records calls; `answers` maps a method to its answer, or to an Error it throws.
const bridge = (answers = {}) => {
  const calls = [];
  const answer = { "links.openSettings": { opened: "safari" }, ...answers };
  return { calls, call: async (m, p) => { calls.push([m, p]); if (answer[m] instanceof Error) throw answer[m]; return answer[m] ?? null; } };
};
const methods = (b) => b.calls.map(([m]) => m);

test("openLinkSettings starts the guide before opening Settings, and hands over the app page's steps", async () => {
  const b = bridge({ "guide.start": { supported: true, active: true } });
  assert.deepEqual(await openLinkSettings(b), { opened: "safari" });
  assert.deepEqual(methods(b), ["guide.start", "links.openSettings"]);
  assert.deepEqual(b.calls[0][1], { steps: SAFARI_GUIDE });
  assert.deepEqual(b.calls[1][1], { appSteps: APP_GUIDE });
});

test("openLinkSettings opens Settings as before without the floating window", async () => {
  for (const start of [{ supported: false, active: false }, null, new Error("unknown method")]) {
    const b = bridge({ "guide.start": start });
    assert.deepEqual(await openLinkSettings(b), { opened: "safari" });
    assert.deepEqual(b.calls[1], ["links.openSettings", {}]);
  }
});

test("openLinkSettings ends the guide when Settings doesn't open", async () => {
  const b = bridge({ "guide.start": { supported: true }, "links.openSettings": new Error("Settings didn't open") });
  await assert.rejects(openLinkSettings(b), /didn't open/);
  assert.deepEqual(methods(b), ["guide.start", "links.openSettings", "guide.stop"]);
});

// The limits of native/Sources/GuidePiP.swift's GuideSteps, which refuses the whole list otherwise.
test("guide steps: usable by the player, ending on the switch and Allow", () => {
  for (const steps of [SAFARI_GUIDE, APP_GUIDE]) {
    assert.ok(steps.length >= 1 && steps.length <= 20);
    for (const s of steps) {
      assert.ok(s.rows.length <= 12 && s.mark >= 0 && s.mark < s.rows.length && s.caption, JSON.stringify(s));
    }
    assert.ok(steps.some((s) => s.rows[s.mark] === "Allow Extension"));
    assert.equal(steps.at(-1).rows[steps.at(-1).mark], "Allow");
  }
  assert.deepEqual(APP_GUIDE.slice(-SAFARI_GUIDE.length), SAFARI_GUIDE);
});
