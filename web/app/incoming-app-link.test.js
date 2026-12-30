// F492: ifizbox://app?id=…&source=… (a shared app link tapped in the app, native/Sources/App.swift openWebpage).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleIncoming } from "./incoming.js";
import { format } from "./router.js";
import { freeEntitlements } from "./core/freeroute.js";

test("without a source it opens the app's page", async () => {
  const opened = [];
  assert.equal(await handleIncoming("ifizbox://app?id=com.x.y", { open: (r) => opened.push(r) }), "app");
  assert.deepEqual(opened, [format({ tab: "search", path: ["package:com.x.y"] })]);
});

test("with a source it hands the link to app.js's opener", async () => {
  const got = [];
  const link = "ifizbox://app?id=com.x.y&source=" + encodeURIComponent("https://a.example/apps.json");
  assert.equal(await handleIncoming(link, { appLink: async (l) => got.push(l), open: () => assert.fail("no route") }), "app");
  assert.deepEqual(got, [{ id: "com.x.y", source: "https://a.example/apps.json" }]);
});

test("a link without a usable id does nothing", async () => {
  assert.equal(await handleIncoming("ifizbox://app?id=", { open: () => assert.fail("no route"), appLink: () => assert.fail("none") }), "app");
});

test("a free profile's signing leaves out Associated Domains", () => {
  const out = freeEntitlements({ "com.apple.developer.associated-domains": ["applinks:ifizbox.com"], "application-identifier": "T.x" }, { Entitlements: {} });
  assert.equal("com.apple.developer.associated-domains" in out, false);
});

// F495: a shared app link's source that is not in the list is read, not offered; Install adds it.
import { openSharedApp } from "./app-link.js";
import { readPreviewApp, previewOf, settlePreview } from "./shared-app-preview.js";

const SRC = "https://a.example/repo.json";
const JSON_ = JSON.stringify({ name: "A", apps: [{ name: "Tube", bundleIdentifier: "com.x.tube", developerName: "D",
  versions: [{ version: "1.0", date: "2026-01-01", size: 1000, downloadURL: "https://a.example/tube.ipa" }] }] });

test("an app of an unlisted source opens its page with no add", async () => {
  const calls = [];
  const deps = {
    backend: { sources: async () => [] }, ctx: { loadData: async () => {} },
    add: async (u) => { calls.push(`add ${u}`); return null; },
    sourcesScreen: async () => ({}), has: async () => false, go: (r) => calls.push(`go ${format(r)}`),
    read: (link) => readPreviewApp(link, { text: async () => JSON_ }),
  };
  const to = await openSharedApp({ id: "com.x.tube", source: SRC }, deps);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^go /);
  assert.equal(to.path[0], `package:com.x.tube@alt:${SRC}`);
  assert.ok(previewOf("com.x.tube", `alt:${SRC}`).preview);
});

test("Install asks first and adds nothing; Cancel goes no further", async () => {
  const pkg = await readPreviewApp({ id: "com.x.tube", source: SRC }, { text: async () => JSON_ });
  const add = async () => assert.fail("nothing is added at Install");
  assert.equal(await settlePreview(pkg, add, { ask: async () => null }), false);
  assert.equal(await settlePreview(pkg, add, { ask: async (url) => ({ url, trust: false }) }), true);
  assert.deepEqual(pkg.preview.answer, { url: SRC, trust: false });
});

test("an app the source does not list falls back to offering the source", async () => {
  assert.equal(await readPreviewApp({ id: "com.no", source: SRC }, { text: async () => JSON_ }), null);
  assert.equal(await readPreviewApp({ id: "com.x.tube", source: SRC }, { text: async () => { throw new Error("down"); } }), null);
});
