// A Find Sources source not added yet (catalog.js): its page and its apps' pages answer from its URL, read only when
// one is opened. Made-up sources. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB, memStorage } from "./fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();

const URL_ = "https://made-up.test/apps.json", KEY = `alt:${URL_}`;
const SOURCE = JSON.stringify({ name: "Made Up", apps: [{ name: "Tube", bundleIdentifier: "com.x.tube", developerName: "D",
  versions: [{ version: "1.0", date: "2026-01-01", size: 1000, downloadURL: "https://made-up.test/tube.ipa" }] }] });
const LIST = [{ url: URL_, name: "Made Up", first: "2026-01-01", upd: "2026-01-01", count: 1,
  apps: [{ n: "Tube", b: "com.x.tube", d: "D", i: "", t: "2026-01-01" }] }];
globalThis.fetch = async (url) => (String(url).endsWith("/api/directory.json")
  ? { ok: true, json: async () => LIST } : { ok: false, status: 404, text: async () => "" });

const { catalog } = await import("./catalog.js");
const { getBackend } = await import("./backend.js");
const { settlePreview } = await import("./shared-app-preview.js");

const read = [];
let added = [], down = false;
const backend = getBackend();
backend.sources = async () => added;
backend.text = async (url) => { read.push(url); if (down) throw new Error("down"); return SOURCE; };

test("listing and searching never read it", async () => {
  await catalog.list("*", "*");
  await catalog.search("Tube");
  assert.equal(await catalog.package("com.x.tube"), null);
  assert.deepEqual(read, []);
});

test("a source the directory doesn't list is not read", async () => {
  assert.equal(await catalog.altSource("alt:https://other.test/apps.json"), null);
  assert.deepEqual(read, []);
});

test("a failed read says so and is tried again", async () => {
  down = true;
  await assert.rejects(catalog.altSource(KEY), /down/);
  down = false;
  assert.equal((await catalog.altSource(KEY)).name, "Made Up");
  assert.equal(read.length, 2);
});

test("its page, lists, app pages and versions open; Search still has none of its apps", async () => {
  read.length = 0;
  assert.deepEqual((await catalog.list(KEY)).map((r) => r.name), ["Tube"]);
  assert.equal((await catalog.sections(KEY)).total, 1);
  const pkg = await catalog.package("com.x.tube", KEY);
  assert.equal(pkg.stanza.ipa.versions[0].version, "1.0");
  assert.equal(pkg.preview.url, URL_);
  assert.equal((await catalog.history("com.x.tube", KEY)).versions.length, 1);
  assert.deepEqual(await catalog.list("*", "*"), []);
  assert.deepEqual(read, [], "kept from the read before");
});

test("an installed package with the same ID doesn't stand in for its app", async () => {
  await catalog.setStatus("Package: com.x.tube\nStatus: install ok installed\nVersion: 0.5\nArchitecture: iphoneos-arm64\n");
  assert.equal((await catalog.package("com.x.tube", KEY)).preview?.url, URL_);
});

test("Install adds the source first, with the page's own adder", async () => {
  const pkg = await catalog.package("com.x.tube", KEY);
  assert.equal(typeof pkg.preview.add, "function");
  const asked = [];
  pkg.preview.add = async (url) => { asked.push(url); return false; };
  assert.equal(await settlePreview(pkg, async () => assert.fail("the shared link's adder")), false);
  assert.deepEqual(asked, [URL_]);
  assert.ok(pkg.preview, "cancelled: still a preview");
});

test("once added it is the catalog's own", async () => {
  added = [{ key: KEY, uri: URL_, updated: 0 }];
  assert.equal((await catalog.package("com.x.tube", KEY))?.preview, undefined);
});
