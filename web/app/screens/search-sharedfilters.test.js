// F617: Installed, Price, Source and Section are one stored setting: set on a list opened from Browse, seen on Search
// and after a reload; a Source or Section a list can't have is ignored there; Clear Filters under an emptied list.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, memStorage, tick } from "../fakes.test-helper.js";
import { createSettings } from "../core/settings.js";
import { createCatalog } from "../core/catalog.js";

globalThis.localStorage ??= memStorage();
globalThis.document = fakeDocument();
const make = document.createElement;
document.createElement = (t) => Object.assign(make.call(document, t), { getBoundingClientRect: () => ({ bottom: 100 }) });
globalThis.location = { hash: "#/home/browse/new" };
globalThis.requestAnimationFrame ??= () => 0;
globalThis.cancelAnimationFrame ??= () => {};
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.Image ??= function Image() { return document.createElement("img"); };
const { catalog } = await import("../catalog.js");
const { settings } = await import("../settings-store.js");
const browse = await import("./browse.js");
const search = await import("./search.js");
const { sharedFilters, emptyFilters } = await import("./searchscope.js");
const { getBackend } = await import("../backend.js");

const deb = (id, name, section, tag = "") => `Package: ${id}\nName: ${name}\nVersion: 1\nArchitecture: iphoneos-arm64\nSection: ${section}\n${tag}`;
settings.set("device", "iphoneos-arm64");
const real = createCatalog();
real.load("A", [deb("x.zed", "Zed pkg", "Tweaks"), deb("x.ann", "Ann pkg", "Tweaks", "Tag: cydia::commercial\n"),
  deb("x.net", "Net pkg", "Networking")].join("\n\n") + "\n");
catalog.ensure = async () => {};
catalog.loading = () => false;
Object.assign(catalog.partial, { refine: async (rows, o) => real.refine(rows, o), search: async (q, o) => real.search(q, o) });
getBackend().sources = async () => [{ key: "A", uri: "https://a.example/", name: "Alpha" }];
const listed = (...ids) => ids.map((id) => real.list().find((r) => r.id === id));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const ROW = 58;

beforeEach(() => settings.listFilters.clear());

function mount() {
  const body = document.createElement("div"), host = document.createElement("div");
  body.isConnected ??= true;
  host.append(body);
  document.body.append(host);
  return body;
}
async function list(rows, over = {}) {
  const body = mount();
  await browse.renderSearchableList(body, { tab: "home", path: ["browse", "new"] }, async () => rows, { order: "Newest", ...over });
  await settle();
  return { body, h: () => Number.parseInt(body.querySelector(".pkg-vlist").style.height, 10),
    note: () => body.querySelector(".empty"), clear: () => body.querySelector(".filters-clear"),
    button: () => body.querySelector(".scope-filter"), seg: (name) => body.querySelectorAll(".scope-segment").find((b) => b.textContent === name) };
}

test("the store keeps only the filters, over a restart", () => {
  const storage = memStorage();
  const s = createSettings({ storage, mode: "site" });
  const heard = [];
  s.onChange((key, value) => { if (key === "listFilters") heard.push(value); });
  s.listFilters.set({ price: "paid", source: "A", section: null, installed: "bogus", sort: "name" });
  s.listFilters.set({ price: "paid", source: "A" });
  assert.equal(heard.length, 1, "told only of a change");
  const again = createSettings({ storage, mode: "site" }).listFilters.get();
  assert.deepEqual(again, { section: null, source: "A", mine: null, installed: null, price: "paid", updated: null, platform: null, hideOutdated: null });
  const page = { ...emptyFilters(), sort: null };
  sharedFilters(page, createSettings({ storage, mode: "site" }).listFilters);
  assert.equal(page.source, "A", "a page drawn after a reload starts with them");
});

test("set on one list, heard by another open one and by Search", async () => {
  const a = await list(listed("x.zed", "x.ann", "x.net"));
  const b = await list(listed("x.zed", "x.ann"));
  a.seg("Tweaks").click();
  await settle();
  assert.deepEqual(settings.listFilters.get().section, "group:Tweaks");
  assert.equal(a.h(), 2 * ROW);
  settings.listFilters.set({ ...settings.listFilters.get(), price: "paid" });
  await settle();
  assert.equal(a.h(), ROW);
  assert.equal(b.h(), ROW);
  assert.ok(b.button().classList.contains("selected"));

  globalThis.location.hash = "#/search";
  const body = mount();
  search.render(body, { tab: "search", path: [] }, {});
  const input = body.querySelector("input");
  input.value = "pkg";
  settings.listFilters.set({ price: "free" });
  await settle();
  assert.equal(Number.parseInt(body.querySelector(".pkg-vlist").style.height, 10), 2 * ROW, "the free two");
  globalThis.location.hash = "#/home/browse/new";
});

test("Search drawn after a choice made elsewhere starts with it", async () => {
  settings.listFilters.set({ price: "paid" });
  globalThis.location.hash = "#/search";
  const body = mount();
  search.render(body, { tab: "search", path: [] }, {});
  await settle();
  assert.ok(body.querySelector(".scope-filter").classList.contains("selected"));
  globalThis.location.hash = "#/home/browse/new";
});

test("a Source or Section the list can't have is ignored there, and stays saved", async () => {
  settings.listFilters.set({ section: "Fonts", source: "gone" });
  const p = await list(listed("x.zed", "x.net"), { oneKind: true });
  assert.equal(p.h(), 2 * ROW);
  assert.equal(p.note().hidden, true);
  assert.ok(!p.button().classList.contains("selected"));
  assert.deepEqual(settings.listFilters.get(), { section: "Fonts", source: "gone", mine: null, installed: null, price: null, updated: null, platform: null, hideOutdated: null });
});

test("Search ignores a section no package is in and a source that is gone; Clear Filters when emptied", async () => {
  catalog.partial.sections = async () => real.sections("*");
  globalThis.location.hash = "#/search";
  const body = mount();
  search.render(body, { tab: "search", path: [] }, {});
  const h = () => Number.parseInt(body.querySelector(".pkg-vlist").style.height, 10);
  body.querySelector("input").value = "pkg";
  settings.listFilters.set({ section: "Fonts", source: "gone" });
  await settle();
  assert.equal(h(), 3 * ROW);
  assert.equal(body.querySelector(".filters-clear").hidden, true);
  settings.listFilters.set({ installed: "installed" });
  await settle();
  assert.equal(body.querySelector(".search-note").textContent, "No packages match your filters.");
  body.querySelector(".filters-clear").click();
  await settle();
  assert.equal(h(), 3 * ROW);
  assert.equal(body.querySelector(".filters-clear").hidden, true);
  globalThis.location.hash = "#/home/browse/new";
});

test("Search checks a value picked there again (the device type changed, the source went); a list keeps it", async () => {
  let saved = emptyFilters();
  const page = emptyFilters();
  const shared = sharedFilters(page, { get: () => saved, set: (f) => { saved = { ...f }; } });
  page.source = "A";
  shared.save();
  const gone = async () => false;
  assert.equal((await shared.applied(gone)).source, "A", "asked for on this list");
  assert.equal((await shared.applied(gone, { always: true })).source, null);
  shared.forget();
  assert.equal((await shared.applied(gone)).source, null);
  assert.equal(saved.source, "A", "stays saved");
});

test("a list the filters empty has Clear Filters under its note", async () => {
  settings.listFilters.set({ price: "paid" });
  const p = await list(listed("x.zed", "x.net"));
  assert.equal(p.note().textContent, "No packages match your filters.");
  assert.equal(p.clear().hidden, false);
  p.clear().click();
  await settle();
  assert.equal(p.h(), 2 * ROW);
  assert.equal(p.clear().hidden, true);
  assert.equal(settings.listFilters.get().price, null);
});
