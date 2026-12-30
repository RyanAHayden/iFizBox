// Find Sources (screens/findsources.js): the page over core/directory.js (made-up sources), its search, its whole
// lists, ADD's Unknown Source question, the rows Search takes from it, and no import loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeDocument, fakePage, memStorage, fakeIndexedDB, tick } from "../fakes.test-helper.js";

const app = (n, b, t) => ({ n, b, d: `${n} does things`, i: "", t });
const LIST = [
  { url: "https://alpha.test/apps.json", name: "Alpha Apps", icon: "", first: "2026-01-02", upd: "2026-03-01", stars: 1200, count: 2,
    apps: [app("Paint Box", "test.paint", "2026-03-01"), app("Note Pad", "test.note", "2026-02-01")] },
  { url: "https://beta.test/repo.json", name: "Beta Shelf", icon: "", first: "2026-02-02", upd: "2026-02-10", stars: 5, count: 1,
    apps: [app("Paint Pro", "test.paintpro", "2026-02-10")] },
];
const asked = []; // every URL fetched
let online = false;

globalThis.localStorage = memStorage({ "ifizbox.device": "none" });
globalThis.document = fakeDocument();
globalThis.location ??= { hash: "" };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.indexedDB = fakeIndexedDB();
globalThis.fetch = async (url) => {
  asked.push(String(url));
  if (!online || !String(url).endsWith("/api/directory.json")) throw new Error("offline");
  return { ok: true, json: async () => LIST };
};
delete globalThis.ifizboxNative;

const more = await import("./moresources.js");
const finder = await import("./findsources.js");

const ctx = () => ({ go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {} });
const texts = (el, sel) => el.querySelectorAll(sel).map((n) => n.textContent);
const route = (...path) => ({ tab: "sources", path: ["more", ...path] });
async function draw(r) {
  const body = fakePage(), c = ctx();
  const bar = more.nav(r, c);
  await more.render(body, r, c);
  for (let i = 0; i < 10; i++) await tick();
  return { body, bar };
}

test("offline: a note says the list couldn't be loaded, and it is asked again next time", async () => {
  const { body } = await draw(route());
  assert.match(body.textContent, /Couldn't load the list of sources/);
  online = true;
  const again = await draw(route());
  assert.match(again.body.textContent, /Alpha Apps/);
});

test("the page: New first, each source with ADD and its facts, the credit under them; no source URL is read", async () => {
  const { body, bar } = await draw(route());
  assert.equal(bar.title, "Find Sources");
  assert.equal(bar.right.label, "Add All");
  assert.deepEqual(texts(body, ".cell-label"), ["Beta Shelf", "Alpha Apps"]);
  assert.deepEqual(texts(body, ".section-header"), ["New"]);
  assert.deepEqual(texts(body, ".find-add"), ["ADD", "ADD"]);
  assert.match(texts(body, ".dir-line")[0], /1 app · found /);
  assert.match(body.textContent, /Found on GitHub, on iOS-Hub and by users\./);
  assert.ok(!asked.some((u) => u.includes("alpha.test") || u.includes("beta.test")), asked.join(", "));
});

test("a search finds sources by name and apps in them, in two sections", async () => {
  const { body } = await draw(route("find", "paint"));
  assert.deepEqual(texts(body, ".section-header"), ["Apps"]);
  assert.deepEqual(texts(body, ".cell-label"), ["Paint Box", "Paint Pro"]);
  const named = await draw(route("find", "beta"));
  assert.deepEqual(texts(named.body, ".section-header"), ["Sources"]);
  assert.deepEqual(texts(named.body, ".cell-label"), ["Beta Shelf"]);
  const none = await draw(route("find", "zzz"));
  assert.match(none.body.textContent, /No sources or apps found\./);
});

test("the whole lists: popular sources, and recently updated apps", async () => {
  const s = await draw(route("all", "sources", "popular"));
  assert.equal(s.bar.title, "Popular Sources");
  assert.deepEqual(texts(s.body, ".cell-label"), ["Alpha Apps", "Beta Shelf"]);
  const a = await draw({ tab: "sources", path: ["more", "all", "apps", "updated"] });
  assert.equal(a.bar.title, "Recently Updated Apps");
  assert.deepEqual(texts(a.body, ".cell-label"), ["Paint Box", "Paint Pro", "Note Pad"]);
});

test("ADD asks the Unknown Source question first", async () => {
  const { body } = await draw(route());
  body.querySelectorAll(".find-add")[0].click();
  for (let i = 0; i < 20; i++) await tick();
  assert.match(document.body.textContent, /Unknown Source/);
});

test("Search's rows: apps of sources not added, filtered and placed by how well the name matches", async () => {
  const rows = await finder.forSearch("paint");
  assert.deepEqual(rows.map((r) => r.name), ["Paint Box", "Paint Pro"]);
  assert.ok(finder.passes(rows[0], {}) && !finder.passes(rows[0], { mine: true }) && !finder.passes(rows[0], { price: "paid" }));
  const own = [{ id: "test.paint", name: "Paint Box" }, { id: "x", name: "My Paint" }];
  assert.deepEqual(finder.merge(own, rows, "paint").map((r) => r.name), ["Paint Box", "Paint Pro", "My Paint"]);
});

test("no import loop: nothing this page imports leads back to it or to moresources.js; manage.js leads to neither", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const statics = (file) => [...readFileSync(file, "utf8").matchAll(/(?:^import\s*|^(?:import|export|\})[^;"'()]*?\bfrom\s*)["'](\.[^"']+\.js)["']/gm)]
    .map((m) => resolve(dirname(file), m[1]));
  const reaches = (from) => {
    const seen = new Set(), todo = statics(resolve(here, from));
    while (todo.length) {
      const f = todo.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      todo.push(...statics(f));
    }
    return seen;
  };
  const page = resolve(here, "findsources.js"), moreSources = resolve(here, "moresources.js");
  const got = reaches("findsources.js");
  assert.ok(got.has(resolve(here, "manage.js")) && got.has(resolve(here, "browse.js")), "the walk follows imports");
  assert.ok(!got.has(page) && !got.has(moreSources));
  for (const f of ["manage.js", "browse.js"]) assert.ok(!reaches(f).has(page) && !reaches(f).has(moreSources), f);
});
