// F514: a list row whose copy is a whole major version behind the App Store's: red version, "Older than the App Store's X".
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.document = fakeDocument();
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const n = create(tag);
  n.clientHeight = 800;
  n.scrollTop = 0;
  n.offsetTop = 0;
  return n;
};
globalThis.innerWidth = 320;
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const ids = new URL(url, "https://site.test").searchParams.get("bundleIds").split(",");
  const results = ids.map((bundleId) => ({ bundleId, trackName: "BeReal", averageUserRating: 0, version: "3.2" }));
  return { ok: true, text: async () => JSON.stringify({ results }) };
};

const { olderThanStore, olderWatcher, olderLine } = await import("./storeage.js");
const browse = await import("./browse.js");

const info = [4, 9, "BeReal", "3.2"];
test("olderThanStore: only a whole major behind, and only the App Store's own app", () => {
  const row = { bundle: "com.bereal", name: "BeReal", version: "0.31" };
  assert.equal(olderThanStore(row, info), "3.2");
  assert.equal(olderThanStore({ ...row, version: "3.0" }, info), null, "same major");
  assert.equal(olderThanStore({ ...row, version: "4.1" }, info), null, "ahead");
  assert.equal(olderThanStore({ ...row, name: "BeRealBea", version: "3.5.0" }, [4, 9, "BeReal", "4.145"]), "4.145", "a renamed mod is older by bundle ID");
  assert.equal(olderThanStore({ ...row, name: "BeReal_0.31.0", version: "0.31.0" }, info), "3.2");
  assert.equal(olderThanStore({ ...row, bundle: undefined }, info), null, "a package, not an app");
  assert.equal(olderThanStore(row, [0, 0, "BeReal", ""]), null, "no App Store version");
  assert.equal(olderThanStore(row, undefined), null);
  assert.equal(olderLine("3.2"), "Older than the App Store's 3.2");
});

test("watcher: asks once per bundle, judges each row's own version, draws again", async () => {
  const calls = [];
  let drew = 0;
  const w = olderWatcher(async (ids) => { calls.push(ids); return { "com.bereal": info }; }, () => { drew++; });
  const a = { bundle: "com.BeReal", name: "BeReal", version: "0.31" }, b = { bundle: "com.bereal", name: "BeReal", version: "3.1" };
  await w.take([a, b, { id: "pkg" }]);
  await w.take([a]);
  assert.deepEqual(calls, [["com.bereal"]]);
  assert.equal(drew, 1);
  assert.equal(w.versionOf(a), "3.2");
  assert.equal(w.versionOf(b), null);
});

test("watcher: a lookup that fails is asked again with the next rows", async () => {
  let n = 0;
  const w = olderWatcher(async () => { if (n++ === 0) throw new Error("offline"); return { "com.x": [0, 0, "X", "2.0"] }; }, () => {});
  const r = { bundle: "com.x", name: "X", version: "1.0" };
  await w.take([r]);
  assert.equal(w.versionOf(r), null);
  await w.take([r]);
  assert.equal(w.versionOf(r), "2.0");
});

test("watcher: an answer too slow for the wait is asked for once more, then the rows are drawn again", async () => {
  let n = 0, drew = 0, later = null;
  const w = olderWatcher(async () => (n++ === 0 ? {} : { "com.x": [0, 0, "X", "2.0"] }), () => { drew++; }, (f) => { later = f; });
  const r = { bundle: "com.x", name: "X", version: "1.0" };
  await w.take([r]);
  assert.equal(w.versionOf(r), null);
  await later();
  assert.equal(w.versionOf(r), "2.0");
  assert.equal(drew, 1);
});

test("a list row: red version and 'Older than the App Store's 3.2' under the name, only for the older copy", async () => {
  const page = Object.assign(fakePage(), { clientHeight: 800, scrollTop: 0 });
  const rows = [
    { id: "com.bereal", name: "BeReal", key: "alt:x", version: "0.31", short: "Be real", kind: "ipa", bundle: "com.bereal" },
    { id: "com.fresh", name: "BeReal", key: "alt:x", version: "3.2", short: "Fresh", kind: "ipa", bundle: "com.fresh" },
  ];
  const list = browse.packageList(page, { tab: "search", path: [] }, rows, { letters: false, olderCopy: true });
  await new Promise((r) => setTimeout(r, 50));
  const [old, fresh] = list.el.querySelectorAll(".pkg-row");
  assert.equal(old._.version.classList.contains("older"), true);
  assert.equal(old._.desc.textContent, "Older than the App Store's 3.2");
  assert.equal(fresh._.version.classList.contains("older"), false);
  assert.equal(fresh._.desc.textContent, "Fresh");
  assert.equal(asked.length, 1, "one batch for both rows");
});
