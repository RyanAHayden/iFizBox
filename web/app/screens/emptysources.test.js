// F597: which added sources offer their removal (screens/emptysources.js), and the catalog's count behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { offerRemoval } from "./emptysources.js";
import { createCatalog } from "../core/catalog.js";

const KEY = "deb:https://jb.example/:./";
const source = { key: KEY, uri: "https://jb.example/", name: "JB Repo" };

function setup({ usable = 0, status = { error: null }, record = source, on = true, answer = 1, mode = "sideload", device = "none" } = {}) {
  const asked = [], removed = [], told = [], stored = new Map();
  const deps = {
    mode,
    removed: (k) => told.push(k),
    cat: { ensure: async () => {}, status: () => status, liteUsable: async () => usable },
    backend: { sources: async () => (record ? [record] : []), removeSource: async (k) => removed.push(k) },
    prefs: { deviceType: () => device, sourceFilters: { isOn: () => on } },
    alert: async (opts) => { asked.push(opts); return { index: answer }; },
    storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
  };
  return { deps, asked, removed, told };
}

test("nothing usable: one alert, Remove removes the source", async () => {
  const s = setup();
  assert.equal(await offerRemoval(source, s.deps), "removed");
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.asked[0].buttons, ["Keep", "Remove"]);
  assert.deepEqual(s.removed, [KEY]);
  assert.deepEqual(s.told, [KEY]);
});

test("Keep removes nothing and is remembered for that source", async () => {
  const s = setup({ answer: 0 });
  assert.equal(await offerRemoval(source, s.deps), "kept");
  assert.equal(await offerRemoval(source, s.deps), null);
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.removed, []);
});

for (const [name, opts, saved] of [
  ["some packages usable", { usable: 3 }],
  ["the load failed", { status: { error: "HTTP 404" } }],
  ["not loaded", { status: null }],
  ["the refresh failed", { record: { ...source, error: "Not Responding" } }],
  ["removed meanwhile", { record: null }],
  ["App Tweaks Only off (another filter emptied it)", { on: false }],
  ["the jailbreak build", { mode: "jailbreak", device: "rootless" }],
  ["an app source", {}, { key: "alt:https://a.example/apps.json" }],
  ["a GitHub releases source", {}, { key: "deb:https://github.com/o/r:./", uri: "https://github.com/o/r" }],
]) {
  test(`no alert: ${name}`, async () => {
    const s = setup(opts);
    assert.equal(await offerRemoval(saved ?? source, s.deps), null);
    assert.equal(s.asked.length, 0);
    assert.deepEqual(s.removed, []);
  });
}

test("it waits for the load to end before judging", async () => {
  const s = setup();
  let land;
  s.deps.cat.ensure = () => new Promise((r) => { land = r; });
  const done = offerRemoval(source, s.deps);
  await new Promise((r) => setImmediate(r));
  assert.equal(s.asked.length, 0);
  land();
  assert.equal(await done, "removed");
});

test("liteUsable: jailbreak tweaks count 0; other filters and hidden sections take nothing off", () => {
  const stanza = (id, arch, depends) => `Package: ${id}\nName: ${id}\nVersion: 1\nArchitecture: ${arch}\nSection: Tweaks\nDepends: ${depends}\n`;
  const c = createCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" });
  c.setTweakKnown({ worked: ["com.x.app", "com.x.old"] });
  c.load(KEY, stanza("com.x.old", "iphoneos-arm", "mobilesubstrate"), "https://jb.example/", "iphoneos-arm64", { tweaks: true });
  c.setFilters({}, { lite: true });
  assert.equal(c.liteUsable(KEY), 0);
  c.load(KEY, stanza("com.x.app", "iphoneos-arm64", "mobilesubstrate"), "https://jb.example/", "iphoneos-arm64", { tweaks: true });
  c.setFilters({ [KEY]: { unknown: true } }, { lite: true });
  c.setHidden(["Tweaks"]);
  assert.equal(c.sections(KEY).total, 0);
  assert.equal(c.liteUsable(KEY), 1);
});
