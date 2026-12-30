// F513: a newly added source is marked New until opened (the set logic, and Sources' diff of the list).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addedKeys, markNew, clearNew, loadNew, NEW_KEY } from "./newsources.js";
import { noteAdded, opened } from "./sources.js";

const memory = (init) => {
  const m = new Map(init ? [[NEW_KEY, init]] : []);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test("addedKeys: the keys after that were not before, in order", () => {
  assert.deepEqual(addedKeys(["a", "b"], ["a", "c", "b", "d"]), ["c", "d"]);
  assert.deepEqual(addedKeys(["a"], ["a"]), []);
});

test("markNew keeps the set, drops sources that are gone; clearNew removes one", () => {
  const s = memory();
  markNew(["x", "y"], { storage: s });
  assert.deepEqual([...loadNew(s)], ["x", "y"]);
  markNew(["z"], { existing: ["y", "z"], storage: s });
  assert.deepEqual([...loadNew(s)], ["y", "z"]);
  assert.equal(clearNew("y", s), true);
  assert.equal(clearNew("y", s), false);
  assert.deepEqual([...loadNew(s)], ["z"]);
});

test("a broken or missing store is an empty set and never throws", () => {
  assert.equal(loadNew(memory("{not json")).size, 0);
  assert.equal(loadNew(memory('{"a":1}')).size, 0);
  assert.equal(loadNew(null).size, 0);
  assert.doesNotThrow(() => markNew(["a"], { storage: { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } } }));
});

test("Sources: the first list teaches, a later add is New, opening it clears the mark", async () => {
  const backend = (keys) => ({ sources: async () => keys.map((key) => ({ key })) });
  const store = memory();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
  assert.deepEqual(await noteAdded(backend(["a", "b"])), []);
  assert.deepEqual(await noteAdded(backend(["a", "b", "c"])), ["c"]);
  assert.ok(loadNew(store).has("c"));
  opened("c");
  assert.equal(loadNew(store).has("c"), false);
});

// Find Sources on the Sources page (made-up sources): the last test, as it sets up a page's globals.
test("popular sources not added sit under the person's own; a search there offers the ones it matches", async () => {
  const fakes = await import("../fakes.test-helper.js");
  const source = (name, stars, n) => ({ url: `https://${n}.test/apps.json`, name, icon: "", first: "2026-01-02", upd: "2026-03-01",
    stars, count: 1, apps: [{ n: `${name} App`, b: `test.${n}`, d: "does things", i: "", t: "2026-03-01" }] });
  const list = [source("Alpha Apps", 1200, "alpha"), source("Beta Shelf", 5, "beta"), source("Quiet One", null, "quiet")];
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fakes.memStorage({ "ifizbox.device": "none" }) });
  globalThis.document = fakes.fakeDocument();
  // as browse-partial.test.js: the nodes pull to refresh looks up in its innerHTML
  const create = document.createElement;
  document.createElement = (tag) => {
    const node = create(tag);
    Object.defineProperty(node, "innerHTML", { configurable: true, set(html) {
      if (!String(html).includes("pull-refresh")) return;
      const area = create("div");
      area.className = "pull-refresh";
      for (const c of ["pull-title", "pull-time"]) { const s = create("span"); s.className = c; area.append(s); }
      node.append(area);
    } });
    return node;
  };
  globalThis.indexedDB = fakes.fakeIndexedDB();
  globalThis.location = { hash: "#/sources" };
  globalThis.CSS ??= { escape: (s) => String(s) };
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.cancelAnimationFrame = clearTimeout;
  globalThis.fetch = async (url) => {
    if (!String(url).endsWith("/api/directory.json")) throw new Error("offline");
    return { ok: true, json: async () => list };
  };
  const { getBackend } = await import("../backend.js");
  getBackend().sources = async () => [];
  const sources = await import("./sources.js");
  const page = fakes.fakePage(), ctx = { go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {}, rightButton: () => null };
  const settle = async () => { for (let i = 0; i < 30; i++) await fakes.tick(); };
  sources.render(page, { tab: "sources", path: [] }, ctx);
  await settle();
  const offered = () => page.querySelectorAll(".dir-source").map((li) => li.querySelector(".cell-label").textContent);
  assert.match(page.textContent, /Popular Sources You Don't Have/);
  assert.deepEqual(offered(), ["Alpha Apps", "Beta Shelf"], "by stars; a source with none is not popular");
  const input = page.querySelector("input");
  input.value = "quiet";
  input.dispatch("input");
  await new Promise((done) => setTimeout(done, 400)); // the field's own delay
  await settle();
  assert.match(page.textContent, /More Sources to Add/);
  assert.deepEqual(offered(), ["Quiet One"]);
});
