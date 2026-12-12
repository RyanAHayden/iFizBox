// SPDX-License-Identifier: GPL-3.0-or-later
// F582: the app identity index: one answer for an app's icons (in order), category and badge.
import test from "node:test";
import assert from "node:assert/strict";
import { createAppIndex, iconKey, keptIconUrl } from "./appindex.js";

const entry = (key, id, name, iconURL, section) => ({ key, id, bundle: id, section, stanza: { name, ipa: { iconURL } } });

test("icons: record, then the credited entry, then other entries, then the App Store's artwork last", () => {
  const ix = createAppIndex();
  ix.addRecords([{ id: "com.a", icon: "rec.png" }]);
  ix.addSigned([{ bundleId: "com.a", name: "A", credit: { key: "s2", name: "A" } }]);
  ix.addEntries([entry("s1", "com.a", "A", "s1.png"), entry("s2", "com.a", "A", "s2.png")]);
  ix.addStore({ "com.a": [4, 1, "A", "1", "Games", "art.png"] });
  assert.deepEqual(ix.icons("COM.A"), ["rec.png", "s2.png", "s1.png", "art.png"]);
  assert.equal(ix.icon("com.a"), "rec.png");
});

test("a re-signed app finds its original ID's entries and record", () => {
  const ix = createAppIndex();
  ix.addSigned([{ bundleId: "com.a.team", originalBundleId: "com.a", name: "A" }]);
  ix.addEntries([entry("s1", "com.a", "A", "s1.png")]);
  assert.deepEqual(ix.icons("com.a.team"), ["s1.png"]);
  ix.addRecords([{ id: "com.a", icon: "rec.png" }]);
  assert.deepEqual(ix.icons("com.a.team"), ["rec.png", "s1.png"]);
});

test("the iFizBox's own record gives no icon; unknown apps give none", () => {
  const ix = createAppIndex().addRecords([{ id: "me", icon: "x.png", self: true }]);
  assert.deepEqual(ix.icons("me"), []);
  assert.equal(ix.icon("nope"), null);
});

test("a failed icon is skipped for ttl ms, then asked again", () => {
  let t = 0;
  const ix = createAppIndex({ now: () => t, ttl: 1000 });
  ix.addEntries([entry("s1", "com.a", "A", "a.png")]).addStore({ "com.a": [0, 0, "", "", "", "art.png"] });
  ix.markFailed("a.png");
  assert.deepEqual(ix.icons("com.a"), ["art.png"]);
  t = 1000;
  assert.deepEqual(ix.icons("com.a"), ["a.png", "art.png"]);
  ix.markFailed("a.png"); ix.clearFailed();
  assert.equal(ix.failed("a.png"), false);
});

test("category: the source's, then other sources' sections, then the App Store's genre; unmapped ones are skipped", () => {
  const ix = createAppIndex();
  ix.addEntries([entry("s1", "com.g", "G", "g.png", "Apps (Games)")]);
  ix.addStore({ "com.g": [0, 0, "", "", "Utilities", ""], "com.h": [0, 0, "", "", "Utilities", ""], "com.n": [0, 0, "", "", "Zork", ""] });
  assert.equal(ix.category("com.g"), "Games");
  assert.equal(ix.category("com.g", { source: "Utilities" }), "Utilities");
  assert.equal(ix.category("com.h"), "Utilities");
  assert.equal(ix.category("com.n"), null);
  assert.equal(ix.badge("com.n"), null);
  assert.match(ix.badge("com.g").url, /Games/);
});

test("package IDs find their entry", () => {
  const ix = createAppIndex().addEntries([{ key: "s", id: "ws.hbang.x", stanza: { name: "X" } }]);
  assert.equal(ix.package("ws.hbang.x").key, "s");
});

test("icon key: 16 hex digits, stable, per URL", () => {
  const k = iconKey("https://example.com/icon.png");
  assert.match(k, /^[0-9a-f]{16}$/);
  assert.equal(k, iconKey("https://example.com/icon.png"));
  assert.notEqual(k, iconKey("https://example.com/icon2.png"));
  // the same vectors as IconCache.key in Swift
  assert.equal(iconKey(""), "811c9dc59f37782a");
  assert.equal(iconKey("http://a/b.png"), "6d80acb2f6051019");
});

test("kept icon URL goes through the app scheme", () => {
  assert.equal(keptIconUrl("http://a/b.png"), `ifizbox://app/icon/${iconKey("http://a/b.png")}`);
});
