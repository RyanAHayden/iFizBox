import { test } from "node:test";
import assert from "node:assert/strict";
import { linksStatus, openLinkSettings } from "./safarilinks.js";

test("linksStatus: the bridge's answer, or unavailable", async () => {
  const apps = { "com.google.ios.youtube": ["www.youtube.com"] };
  assert.deepEqual(await linksStatus({ call: async (m) => (m === "links.status" ? { available: true, apps } : null) }),
    { available: true, apps, banner: true }); // F604: the Open banner is on unless the app says off
  assert.deepEqual(await linksStatus(null), { available: false, apps: {}, banner: true });
  assert.deepEqual(await linksStatus({ call: async () => null }), { available: false, apps: {}, banner: true });
  assert.deepEqual(await linksStatus({ call: async () => { throw new Error("unavailable"); } }), { available: false, apps: {}, banner: true });
});

test("openLinkSettings calls links.openSettings", async () => {
  const seen = [];
  assert.deepEqual(await openLinkSettings({ call: async (m) => { seen.push(m); return { opened: "safari" }; } }), { opened: "safari" });
  assert.deepEqual(seen, ["links.openSettings"]);
});
