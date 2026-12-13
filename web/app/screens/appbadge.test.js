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

// B652: a painted badge follows a theme switch (iOS 6 PNG set -> iOS 5 SVGs) without a page rebuild.
test("B652: refreshCornerBadges repaints a drawn badge with the current theme's art", async () => {
  const { paintCornerBadge, refreshCornerBadges } = await import("./appbadge.js");
  const style = { v: "ios6" };
  const mkImg = () => { const a = {}; return { className: "", dataset: {}, remove() {}, setAttribute(k, v) { a[k] = v; }, getAttribute: (k) => a[k] ?? null, set src(v) { a.src = v; }, get src() { return a.src; } }; };
  const imgs = [];
  const host = { querySelector: () => imgs[0] ?? null, append: (i) => imgs.push(i) };
  globalThis.document = { documentElement: { getAttribute: () => style.v }, createElement: mkImg, querySelectorAll: () => imgs };
  paintCornerBadge(host, "Games");
  const before = imgs[0].src;
  assert.match(before, /Games\.png$/);
  style.v = "ios5";
  refreshCornerBadges(globalThis.document);
  assert.match(imgs[0].src, /ios5\/Games\.svg$/);
  assert.notEqual(imgs[0].src, before);
  delete globalThis.document;
});

// B656: a package-list row's badge (.pkg-badge, url kept in data-url) follows the theme switch too.
test("B656: refreshCornerBadges repaints a package row's badge", async () => {
  const { refreshCornerBadges } = await import("./appbadge.js");
  const style = { v: "ios5" };
  globalThis.document = { documentElement: { getAttribute: () => style.v } };
  const mk = (url) => ({ dataset: { url }, src: url });
  const a = mk("icons/sections/Games.png"), b = mk("icons/sections/purposes/daemon.png"), c = mk("icons/sections/ios5/Social.svg");
  const doc = { querySelectorAll: (sel) => (sel === ".pkg-badge" ? [a, b, c] : []) };
  refreshCornerBadges(doc);
  assert.equal(a.src, "icons/sections/ios5/Games.svg");
  assert.equal(b.src, "icons/sections/ios5/purposes/daemon.svg");
  assert.equal(c.src, "icons/sections/ios5/Social.svg");
  style.v = "ios6";
  refreshCornerBadges(doc);
  assert.equal(a.src, "icons/sections/Games.png");
  assert.equal(c.dataset.url, "icons/sections/Social.png");
  delete globalThis.document;
});
