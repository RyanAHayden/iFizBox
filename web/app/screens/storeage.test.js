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
  const ids = new URL(url, "https://site.test").searchParams.get("bundleIds")?.split(",") ?? [];
  const results = ids.map((bundleId) => ({ bundleId, trackName: "BeReal", averageUserRating: 0, version: "3.2" }));
  return { ok: true, text: async () => JSON.stringify({ results }) };
};

const { olderThanStore, olderWatcher, olderLine, storeQueue } = await import("./storeage.js");
const browse = await import("./browse.js");
const { storeRatingsLoader } = await import("../core/applookup.js");

const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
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
  const { load, calls } = fakeStore({ "com.bereal": "3.2" });
  let drew = 0;
  const w = olderWatcher(storeQueue({ lookup: async () => load }), () => { drew++; });
  const a = { bundle: "com.BeReal", name: "BeReal", version: "0.31" }, b = { bundle: "com.bereal", name: "BeReal", version: "3.1" };
  w.list([a, b, { id: "pkg" }]);
  w.see(a);
  w.see(b);
  await settle();
  w.see(a);
  await settle();
  assert.deepEqual(calls, [["com.bereal"]]);
  assert.equal(drew, 1);
  assert.equal(w.versionOf(a), "3.2");
  assert.equal(w.versionOf(b), null);
});

test("watcher: a lookup that fails is asked again, and the rows are drawn again once it answers", async () => {
  let n = 0, drew = 0;
  const { load, calls } = fakeStore({ "com.x": "2.0" }, { fail: () => n++ === 0 });
  const w = olderWatcher(storeQueue({ lookup: async () => load, sleep: async () => {} }), () => { drew++; });
  const r = { bundle: "com.x", name: "X", version: "1.0" };
  w.list([r]);
  w.see(r);
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(w.versionOf(r), "2.0");
  assert.equal(drew, 1);
});

test("watcher: a row asks with the rows around it, not the whole list", async () => {
  const { load, calls } = fakeStore({ "*": "1.0" });
  const w = olderWatcher(storeQueue({ lookup: async () => load }), () => {});
  const rows = Array.from({ length: 4000 }, (_, i) => app(`com.r${i}`));
  w.list(rows);
  w.see(rows[2000]);
  w.see(rows[2001]);
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 50);
  assert.ok(calls[0].includes("com.r1980") && calls[0].includes("com.r2020"), "both ways, for scrolling up too");
});

test("queue: scrolling through 4,000 rows for a minute stays at 15 requests, the rows now on screen next", async () => {
  const { load, calls } = fakeStore({ "*": "1.0" });
  let clock = 0, wake = null;
  const w = olderWatcher(storeQueue({ lookup: async () => load, now: () => clock,
    sleep: (ms) => new Promise((done) => { wake = () => { clock += ms; done(); }; }) }), () => {});
  const rows = Array.from({ length: 4000 }, (_, i) => app(`com.s${i}`));
  w.list(rows);
  for (let i = 0; i < 4000; i += 100) { w.see(rows[i]); await settle(); }
  assert.equal(calls.length, 15);
  wake();
  await settle();
  assert.ok(calls[15].includes("com.s3900"), "newest first");
});

test("queue: get answers several askers from one request, with what the App Store knows", async () => {
  const { load, calls } = fakeStore({ "com.a": "1.0" });
  const q = storeQueue({ lookup: async () => load });
  const [a, b] = await Promise.all([q.get(["com.A"]), q.get(["com.b"])]);
  assert.equal(calls.length, 1);
  assert.equal(a["com.a"][3], "1.0");
  assert.deepEqual(b, {});
  assert.deepEqual(Object.keys(await q.get(["com.a"])), ["com.a"], "kept: no new request");
  assert.equal(calls.length, 1);
});

test("queue: get ends when the App Store keeps refusing", async () => {
  const { load } = fakeStore({}, { fail: () => true });
  const q = storeQueue({ lookup: async () => load, sleep: async () => {} });
  assert.deepEqual(await q.get(["com.a"]), {});
});

test("a list row: red version and 'Older than the App Store's 3.2' under the name, only for the older copy", async () => {
  const page = Object.assign(fakePage(), { clientHeight: 800, scrollTop: 0 });
  const rows = [
    { id: "com.bereal", name: "BeReal", key: "alt:x", version: "0.31", short: "Be real", kind: "ipa", bundle: "com.bereal" },
    { id: "com.fresh", name: "BeReal", key: "alt:x", version: "3.2", short: "Fresh", kind: "ipa", bundle: "com.fresh" },
  ];
  const list = browse.packageList(page, { tab: "search", path: [] }, rows, { letters: false, olderCopy: true });
  await new Promise((r) => setTimeout(r, 400)); // past the queue's gathering
  const [old, fresh] = list.el.querySelectorAll(".pkg-row");
  assert.equal(old._.version.classList.contains("older"), true);
  assert.equal(old._.desc.textContent, "Older than the App Store's 3.2");
  assert.equal(fresh._.version.classList.contains("older"), false);
  assert.equal(fresh._.desc.textContent, "Fresh");
  assert.equal(asked.filter((u) => u.includes("applookup")).length, 1, "one batch for both rows");
});

// ---- F618: Hide Outdated Apps ----------------------------------------------------------------------------------
const { outdatedFilter, outdated } = await import("./storeage.js");
const { settings } = await import("../settings-store.js");
const { createSettings } = await import("../core/settings.js");
const { openFilterPanel, emptyFilters } = await import("./filterpanel.js");

const app = (id, version = "1.0") => ({ id, key: "alt:x", bundle: id, version });
// The batch lookup's loader over the real cache: `store` maps a bundle ID to the App Store's version ("" not there).
function fakeStore(versions, { fail = () => false } = {}) {
  const calls = [];
  const load = storeRatingsLoader({ get: async (url) => {
    const ids = new URL(url, "https://site.test").searchParams.get("bundleIds").split(",");
    calls.push(ids);
    if (fail()) throw new Error("HTTP 403");
    return JSON.stringify({ results: ids.filter((i) => versions[i] ?? versions["*"]).map((i) => ({ bundleId: i, version: versions[i] ?? versions["*"] })) });
  } });
  return { load, calls };
}

test("Hide Outdated Apps: hides a whole major behind; keeps current, unknown, not on the App Store and packages", async () => {
  const { load } = fakeStore({ "com.old": "3.0", "com.new": "1.4" });
  let on = true, told = 0;
  const f = outdatedFilter({ lookup: async () => load, active: () => on });
  f.subscribe(() => { told++; });
  const rows = [app("com.old"), app("com.new"), app("com.nowhere"), { id: "a.package", version: "0.1" }];
  assert.equal(f.rows(rows).length, 4, "no answer yet: everything stays");
  await settle();
  assert.ok(told > 0, "the list is told as answers land");
  assert.deepEqual(f.rows(rows).map((r) => r.id), ["com.new", "com.nowhere", "a.package"]);
  on = false;
  assert.equal(f.rows(rows), rows, "off: the list as it came");
});

test("Hide Outdated Apps: a day-old answer still hides, over a restart, while it is asked for again", async () => {
  const storage = memStorage();
  let clock = 0, calls = 0;
  const get = async () => { calls++; return JSON.stringify({ results: [{ bundleId: "com.old", version: "3.0" }] }); };
  await storeRatingsLoader({ get, store: storage, now: () => clock })(["com.old"]);
  clock = 2 * 86400000;
  const load = storeRatingsLoader({ get, store: storage, now: () => clock });
  const f = outdatedFilter({ lookup: async () => load, active: () => true });
  await f.ready();
  assert.deepEqual(f.rows([app("com.old")]), []);
  await settle();
  assert.equal(calls, 2, "and asked again");
});

test("Hide Outdated Apps: a cut list takes the next rows into the gaps", async () => {
  const { load } = fakeStore({ a: "5.0", b: "1.0", c: "1.0" });
  const f = outdatedFilter({ lookup: async () => load, active: () => true });
  const rows = [app("a"), app("b"), app("c")];
  f.rows(rows, 2);
  await settle();
  assert.deepEqual(f.rows(rows, 2).map((r) => r.id), ["b", "c"]);
});

test("Hide Outdated Apps: the whole list in batches of 50, no more requests a minute than allowed", async () => {
  const { load, calls } = fakeStore({ "*": "1.0" });
  let clock = 0;
  const slept = [];
  const f = outdatedFilter({ lookup: async () => load, active: () => true, perMinute: 3, now: () => clock,
    sleep: async (ms) => { slept.push(ms); clock += ms; } });
  f.rows(Array.from({ length: 320 }, (_, i) => app(`com.a${i}`)));
  await settle();
  assert.equal(calls.length, 7);
  assert.ok(calls.every((c) => c.length <= 50));
  assert.equal(calls[0].includes("com.a0"), true, "the top of the list first");
  assert.deepEqual(slept, [60000, 60000]);
});

test("Hide Outdated Apps: a refused lookup backs off, gives up after three, and the apps stay", async () => {
  const { load, calls } = fakeStore({}, { fail: () => true });
  const slept = [];
  const f = outdatedFilter({ lookup: async () => load, active: () => true, now: () => 1, sleep: async (ms) => { slept.push(ms); } });
  const rows = [app("com.a")];
  f.rows(rows);
  await settle();
  assert.equal(calls.length, 3);
  assert.deepEqual(slept, [30000, 30000, 30000]);
  assert.equal(f.rows(rows).length, 1);
  await settle();
  assert.equal(calls.length, 3, "not asked again straight away");
});

test("Hide Outdated Apps: saved with the other filters, off by default; Clear Filters turns it off", () => {
  const storage = memStorage();
  const s = createSettings({ storage, mode: "site" });
  assert.equal(s.listFilters.get().hideOutdated, null);
  s.listFilters.set({ hideOutdated: true });
  assert.equal(createSettings({ storage, mode: "site" }).listFilters.get().hideOutdated, true, "over a restart");
  s.listFilters.clear();
  assert.equal(s.listFilters.get().hideOutdated, null);
});

test("Hide Outdated Apps: the Filter panel's switch and its footer", async () => {
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  const filters = emptyFilters();
  let changed = 0;
  const panel = openFilterPanel({ filters, anchor: { getBoundingClientRect: () => ({ bottom: 100 }) }, alive: () => true,
    changed: () => changed++ });
  const drop = () => document.body.querySelectorAll(".filter-drop").at(-1);
  const sw = drop().querySelectorAll(".switch").find((n) => n.getAttribute("aria-label") === "Hide Outdated Apps");
  assert.equal(sw.getAttribute("aria-checked"), "false", "off by default");
  assert.ok(drop().querySelectorAll(".group-footer").some((n) => n.textContent === "Hides apps a whole version behind the App Store's."));
  assert.equal(outdated.active(), false);
  const clear = () => drop().querySelectorAll(".cell-inner").some((n) => n.textContent === "Clear Filters");
  sw.click();
  assert.equal(filters.hideOutdated, true);
  assert.equal(clear(), true, "Clear Filters comes under it");
  assert.equal(drop().querySelectorAll(".switch").includes(sw), true, "the switch isn't drawn again");
  sw.click();
  assert.equal(filters.hideOutdated, null);
  assert.equal(clear(), false);
  assert.equal(changed, 2);
  panel.close();
});
