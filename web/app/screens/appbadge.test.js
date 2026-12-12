// F556: the badge categories for a list: sources first, the App Store lookup only for what they leave open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeCategories } from "./appbadge.js";

test("F556: OpenTennis gets Games from the source, Facebook Social from the App Store, one lookup", async () => {
  const asked = [];
  const got = await badgeCategories([{ bundleId: "io.github.fizl0.hst" }, { bundleId: "com.facebook.Facebook" }, { bundleId: "com.x.news" }], {
    sources: async () => new Map([["io.github.fizl0.hst", ["Apps (Games)"]]]),
    store: async (ids) => { asked.push(ids); return { "com.facebook.facebook": [4, 9, "Facebook", "1", "Social Networking"], "com.x.news": [0, 0, "N", "1", "Stickers"] }; },
  });
  assert.equal(got.get("io.github.fizl0.hst"), "Games");
  assert.equal(got.get("com.facebook.facebook"), "Social");
  assert.equal(got.has("com.x.news"), false);
  assert.deepEqual(asked, [["com.facebook.facebook", "com.x.news"]]);
});
