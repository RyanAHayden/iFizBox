// Search's rows from sources not added (screens/search.js over findsources.js): in the one list with ADD, the person's
// own first at an equal name match, no duplicates, gone under Only My Sources, ordered by the sorts, no menu or swipe,
// and a directory that is slow to come never holds the person's own results back. Made-up sources.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, memStorage, fakeIndexedDB, tick } from "../fakes.test-helper.js";
import { createCatalog } from "../core/catalog.js";

const app = (n, b) => ({ n, b, d: `${n} does things`, i: "", t: "2026-03-01" });
const LIST = [{ url: "https://alpha.test/apps.json", name: "Alpha Apps", icon: "", first: "2026-01-02", upd: "2026-03-01", stars: 9, count: 4,
  apps: [app("Paint", "test.other"), app("Paint Pro", "test.paintpro"), app("Paint Own", "test.own"), app("Best Paint", "test.best")] }];
let release;
const directory = new Promise((done) => { release = done; });

globalThis.localStorage = memStorage({ "ifizbox.device": "none" });
globalThis.document = fakeDocument();
const make = document.createElement;
document.createElement = (t) => Object.assign(make.call(document, t), { getBoundingClientRect: () => ({ bottom: 100 }), clientHeight: 600, scrollTop: 0, offsetTop: 0 });
globalThis.location = { hash: "#/search" };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame = (f) => { f(); return 0; };
globalThis.cancelAnimationFrame = () => {};
globalThis.getComputedStyle = () => ({ paddingTop: "0px" });
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.Image ??= function Image() { return document.createElement("img"); };
globalThis.indexedDB = fakeIndexedDB();
globalThis.fetch = async (url) => {
  if (!String(url).endsWith("/api/directory.json")) throw new Error("offline");
  await directory;
  return { ok: true, json: async () => LIST };
};
delete globalThis.ifizboxNative;

const { catalog } = await import("../catalog.js");
const { settings } = await import("../settings-store.js");
const { getBackend } = await import("../backend.js");
const search = await import("./search.js");

const own = [{ id: "test.own", name: "Paint Own" }, { id: "test.mine", name: "Paint Mine" }]
  .map((r) => ({ ...r, key: "A", version: "1", short: "own", section: "Tools", kind: "ipa" }));
catalog.ensure = async () => {};
catalog.loading = () => false;
const real = createCatalog();
Object.assign(catalog.partial, { search: async () => own, sections: async () => real.sections("*"), refine: async (rows) => rows });
getBackend().sources = async () => [{ key: "A", uri: "https://a.example/", name: "Mine" }];
getBackend().installs = { counts: async () => ({ "test.best": 50 }) };

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const settle = async () => { for (let i = 0; i < 30; i++) await tick(); };

function mount() {
  const body = document.createElement("div"), host = document.createElement("div");
  body.isConnected ??= true;
  host.append(body);
  document.body.append(host);
  settings.listFilters.clear();
  search.render(body, { tab: "search", path: [] }, { showHUD: () => () => {}, go() {} });
  const rows = () => body.querySelectorAll(".pkg-row").filter((r) => !r.hidden)
    .sort((a, b) => parseFloat(a.style.transform.slice(11)) - parseFloat(b.style.transform.slice(11)));
  const names = () => rows().map((r) => r._.name.textContent);
  const type = async (q) => {
    const input = body.querySelector("input");
    input.value = q;
    input.dispatchEvent({ type: "input" });
    await wait(150);
    await settle();
  };
  return { body, rows, names, type };
}

test("merge: a filtered-out own app has no copy, a name comes once, and own go first at an equal match", async () => {
  const { merge } = await import("./findsources.js");
  const out = (name, bundle) => ({ id: `out:${bundle}:${name}`, name, bundle });
  const extra = [out("Best Paint", "b"), out("Paint Gone", "g"), out("Paint Two", "t"), out("Paint Two", "u")];
  const rows = [{ id: "com.paint.tool", name: "Canvas" }, { id: "x", name: "My Paint" }];
  const got = merge(rows, extra, "paint", [...rows, { id: "g", name: "Paint Gone" }]).map((r) => r.name);
  assert.deepEqual(got, ["Paint Two", "Canvas", "My Paint", "Best Paint"]);
});

test("own results show while the directory is still coming; its apps join them when it does", async () => {
  const s = mount();
  await s.type("paint");
  await wait(400);
  await settle();
  assert.deepEqual(s.names(), ["Paint Own", "Paint Mine"]);
  release();
  await wait(20);
  await settle();
  // "Paint" is the exact match; then own before the others at "starts with"; Paint Own is not listed twice
  assert.deepEqual(s.names(), ["Paint", "Paint Own", "Paint Mine", "Paint Pro", "Best Paint"]);
});

test("a row from a source not added has ADD, names its source, and is marked for no menu or swipe", async () => {
  const s = mount();
  await s.type("paint");
  const [outside, mine] = s.rows();
  assert.equal(outside.querySelector(".find-add").textContent, "ADD");
  assert.match(outside._.desc.textContent, /^Alpha Apps · /);
  assert.equal(outside._item.outside.app.n, "Paint");
  assert.equal(mine.querySelector(".find-add"), null);
  assert.equal(s.body.textContent.includes("Recommended Sources"), false);
});

test("Only My Sources leaves them out; a sort reorders them with the person's own", async () => {
  const s = mount();
  await s.type("paint");
  settings.listFilters.set({ mine: true });
  await wait(20);
  await settle();
  assert.deepEqual(s.names(), ["Paint Own", "Paint Mine"]);
  assert.ok(s.body.querySelector(".scope-filter").classList.contains("selected"));
  settings.listFilters.clear();
  await wait(20);
  await settle();
  assert.equal(s.names().length, 5);
  s.body.querySelector(".scope-filter").click();
  await settle();
  const headers = document.body.querySelectorAll(".group-header").map((h) => h.textContent);
  assert.deepEqual(headers.slice(0, 2), ["Search In", "Sort"]);
  document.body.querySelectorAll(".filter-drop").at(-1).querySelectorAll(".cell-inner").find((c) => c.textContent.startsWith("Most Installed")).click();
  await wait(20);
  await settle();
  assert.equal(s.names()[0], "Best Paint");
});
