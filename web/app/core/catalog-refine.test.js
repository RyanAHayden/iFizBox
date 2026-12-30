// F426b: refine(), the filters and sorts of a list, over a real catalog, through the worker's entry point.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog, runCatalog } from "./catalog.js";
import { cleanListFilters } from "./settings.js";
import { sheetActive, emptyFilters, searchFilters } from "../screens/searchscope.js";

const packages = (...list) => list.map((f) => Object.entries(f).map(([k, v]) => `${k}: ${v}`).join("\n")).join("\n\n") + "\n";
const deb = (id, section, extra = {}) => ({ Package: id, Name: id, Version: "1", Architecture: "iphoneos-arm64", Section: section, ...extra });
const app = (name, date, extra = {}) => ({ name, bundleIdentifier: `app.${name.toLowerCase()}`, developerName: "R", category: "games",
  localizedDescription: "an app", versions: [{ version: "1", date, downloadURL: `https://apps.example/${name}.ipa`, size: 1 }], ...extra });
const alt = (...apps) => JSON.stringify({ name: "Apps", identifier: "com.example.apps", apps });
const ALT1 = "alt:https://one.example/s.json", ALT2 = "alt:https://two.example/s.json";
const names = (rows) => rows.map((r) => r.name);
const refine = (c, rows, opts) => runCatalog(c, "refine", opts === undefined ? [rows] : [rows, opts]);

function loaded() {
  const c = createCatalog();
  c.load("A", packages(
    deb("x.zed", "Tweaks"), deb("x.Both", "Tweaks"), deb("x.paid", "Tweaks", { Tag: "cydia::commercial" }),
    deb("x.theme", "Themes_(SpringBoard)")), "https://a.example/");
  c.load("B", packages(deb("x.both", "Tweaks", { Version: "2" }), deb("x.abc", "Utilities")), "https://b.example/");
  c.loadAlt(ALT1, alt(app("Old", "2025-01-01"), app("New", "2026-06-01"), app("Alpha", "2025-01-01")), "16.5");
  c.loadAlt(ALT2, alt(app("New", "2026-06-01")), "16.5");
  c.setInstalled("Package: x.zed\nName: x.zed\nStatus: install ok installed\nVersion: 1\nArchitecture: iphoneos-arm64\n");
  return c;
}
// a list with an order of its own: by name, backwards
const own = (c) => c.list().reverse();

test("no options: the same rows in the list's own order, every field kept, the list not changed", () => {
  const c = loaded();
  const rows = own(c).map((r) => ({ ...r, change: "new", seen: 5 }));
  const before = structuredClone(rows);
  for (const o of [undefined, {}, { sort: null }, { sort: "odd" }, { section: "*" }]) assert.deepEqual(refine(c, rows, o), before);
  refine(c, rows, { sort: "name" });
  assert.deepEqual(rows, before);
  assert.deepEqual(refine(c, null), []);
});

test("section, installed and price filter, in the list's own order", () => {
  const c = loaded();
  const rows = own(c);
  assert.deepEqual(names(refine(c, rows, { section: "Tweaks" })), ["x.zed", "x.paid", "x.both"]);
  assert.deepEqual(names(refine(c, rows, { section: "group:Themes" })), ["x.theme"]);
  assert.deepEqual(names(refine(c, rows, { installed: "installed" })), ["x.zed"]);
  assert.equal(refine(c, rows, { installed: "not" }).length, rows.length - 1);
  assert.deepEqual(names(refine(c, rows, { price: "paid" })), ["x.paid"]);
  assert.equal(refine(c, rows, { price: "free" }).length, rows.length - 1);
  assert.deepEqual(names(refine(c, rows, { section: "Tweaks", installed: "not", price: "free" })), ["x.both"]);
});

test("the filters mean what Search's do", () => {
  const c = loaded();
  for (const o of [{ section: "Tweaks" }, { section: "group:Tweaks" }, { installed: "installed" }, { installed: "not" }, { price: "paid" },
    { price: "free" }, { source: "A" }, { source: "B", section: "Tweaks" }, { source: "gone" }]) {
    const found = c.search("x.", o).map((r) => r.id.toLowerCase()).sort();
    const kept = refine(c, c.list().filter((r) => r.id.startsWith("x.")), o).map((r) => r.id.toLowerCase()).sort();
    assert.deepEqual(kept, found, JSON.stringify(o));
  }
});

test("source: what that source lists, also where another source's copy is the row shown", () => {
  const c = loaded();
  const rows = refine(c, c.list(), { source: "A" });
  assert.deepEqual(names(rows), ["x.both", "x.paid", "x.theme", "x.zed"]);
  assert.equal(rows[0].key, "B", "the newer copy stays the row, its name spelled another way");
  assert.deepEqual(names(refine(c, c.list(), { source: ALT2 })), ["New"]);
  assert.deepEqual(refine(c, c.list(), { source: "gone" }), []);
});

test("source: a copy that source's own list hides doesn't count", () => {
  const c = createCatalog();
  c.load("A", packages(deb("x.both", "Toys")), "https://a.example/");
  c.load("B", packages(deb("x.both", "Tweaks", { Version: "2" })), "https://b.example/");
  c.setHidden(["Toys"]);
  assert.deepEqual(refine(c, c.list(), { source: "A" }), []);
  assert.equal(refine(c, c.list(), { source: "B" }).length, 1);
});

test("source: Newest Copy Only (on by default) keeps a package whose newer copy is another source's", () => {
  const c = loaded();
  c.setFilters({});
  assert.ok(!names(c.list("A")).includes("x.Both"), "A's own list leaves its older copy out");
  assert.deepEqual(names(refine(c, c.list(), { source: "A" })), ["x.both", "x.paid", "x.theme", "x.zed"]);
});

test("source: section and price test the row shown", () => {
  const c = createCatalog();
  c.load("A", packages(deb("x.both", "Toys", { Tag: "cydia::commercial" })), "https://a.example/");
  c.load("B", packages(deb("x.both", "Tweaks", { Version: "2" })), "https://b.example/");
  assert.equal(refine(c, c.list(), { source: "A", section: "Tweaks", price: "free" }).length, 1);
  assert.deepEqual(refine(c, c.list(), { source: "A", section: "Toys" }), []);
});

test("sort name", () => {
  const c = loaded();
  assert.deepEqual(refine(c, own(c), { sort: "name" }), c.list());
});

test("sort newest: undated last, ties by name", () => {
  const c = loaded();
  assert.deepEqual(names(refine(c, own(c), { sort: "newest" })),
    ["New", "Alpha", "Old", "x.abc", "x.both", "x.paid", "x.theme", "x.zed"]);
});

test("sort popular: most sources first, ties by newest then name, as popular()", () => {
  const c = loaded();
  const got = refine(c, own(c), { sort: "popular" });
  assert.deepEqual(names(got), ["New", "x.both", "Alpha", "Old", "x.abc", "x.paid", "x.theme", "x.zed"]);
  assert.deepEqual(names(got), names(c.popular()));
});

test("a filter and a sort together", () => {
  const c = loaded();
  assert.deepEqual(names(refine(c, own(c), { source: ALT1, sort: "newest" })), ["New", "Alpha", "Old"]);
});

test("sideload build: App Tweaks and All Tweaks keep the Tweak Sources' rows, none while that section is hidden", () => {
  const c = createCatalog();
  c.load("T", packages(deb("x.tweak", "Tweaks", { Depends: "mobilesubstrate" })), "https://t.example/", undefined, { tweaks: true });
  c.loadAlt(ALT1, alt(app("Old", "2025-01-01")), "16.5");
  c.setDevice({ ios: "16.5", jailbreak: "none" });
  c.setTweakVerdicts({ "x.tweak@1": false });
  const rows = c.featured([{ key: "T", id: "x.tweak" }, { key: ALT1, id: c.list()[0].id }]);
  assert.equal(rows.length, 2);
  for (const section of ["App Tweaks", "group:Tweaks"]) assert.deepEqual(names(refine(c, rows, { section })), ["x.tweak"]);
  assert.deepEqual(names(refine(c, rows, { source: "T" })), ["x.tweak"]);
  c.setHidden(["App Tweaks"]);
  assert.deepEqual(refine(c, rows, { section: "App Tweaks" }), []);
});

test("Updated: apps with a version from the last days, in Search and a list alike; no date fails it", () => {
  const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
  const c = createCatalog();
  c.load("A", packages(deb("x.tweak", "Tweaks")), "https://a.example/");
  c.loadAlt(ALT1, alt(app("Fresh", ago(2)), app("Month", ago(20)), app("Year", ago(200)), app("Stale", ago(500))), "16.5");
  for (const [updated, want] of [["7", ["Fresh"]], ["30", ["Fresh", "Month"]], ["365", ["Fresh", "Month", "Year"]]]) {
    assert.deepEqual(names(refine(c, c.list(), { updated })), want, updated);
    assert.deepEqual(names(c.search("app", { updated })).sort(), want, updated);
  }
  assert.equal(refine(c, c.list(), { updated: null }).length, 5);
});

test("the stored filters keep Updated and Search's only-my-sources; Updated presses the Filter button", () => {
  assert.equal(cleanListFilters({ updated: "30", mine: true }).updated, "30");
  assert.equal(cleanListFilters({ mine: true }).mine, true);
  for (const bad of [{ updated: "8", mine: "yes" }, { updated: 30, mine: false }, null]) {
    assert.deepEqual([cleanListFilters(bad).updated, cleanListFilters(bad).mine], [null, null]);
  }
  assert.equal(sheetActive({ updated: "7" }), true);
  assert.deepEqual(searchFilters({ ...emptyFilters(), updated: "7", mine: true }), { updated: "7" }); // mine is not the catalog's
});

// F624b: the Platform filter: only apps with a tvOS build, in Search and in a list alike.
test("tvOS: a list and Search keep the apps with a tvOS build, another source's copy included", () => {
  const tvos = (version, file) => ({ version, platform: "tvOS", downloadURL: `https://apps.example/${file}.ipa` });
  const ios = (version, file) => ({ version, minOSVersion: "14.0", downloadURL: `https://apps.example/${file}.ipa` });
  const one = (name, ...versions) => app(name, "2025-01-01", { versions });
  const c = createCatalog();
  c.loadAlt(ALT1, alt(one("Phone", ios("1", "p")), one("Both", ios("1", "b"), tvos("1", "bt")), one("Telly", tvos("1", "t")),
    one("Split", ios("2", "s"))), "16.5");
  c.loadAlt(ALT2, alt(one("Split", tvos("1", "st"))), "16.5");
  c.setDevice({ ios: "16.5", jailbreak: "none" });
  const rows = c.list().map((r) => ({ ...r, change: "new" }));
  const kept = refine(c, rows, { platform: "tvos" });
  assert.deepEqual(names(kept), ["Both", "Split", "Telly"]);
  // Split's iPhone copy is All Sources' row: the tvOS copy reads in its place and opens in its source
  assert.deepEqual(kept.map((r) => [r.key, Boolean(r.ownSource), r.change]), [[ALT1, false, "new"], [ALT2, true, "new"], [ALT1, false, "new"]]);
  assert.deepEqual(names(c.search("l", { platform: "tvos" })), ["Split", "Telly"]);
  assert.equal(c.search("split", { platform: "tvos" })[0].ownSource, true);
  // one source: its own builds only
  assert.deepEqual(names(refine(c, rows, { platform: "tvos", source: ALT1 })), ["Both", "Telly"]);
  assert.deepEqual(refine(c, rows, { platform: "tvos", source: ALT2 }).map((r) => [r.name, r.key]), [["Split", ALT2]]);
  assert.deepEqual(names(c.search("l", { platform: "tvos", source: ALT1 })), ["Telly"]);
  assert.equal(refine(c, rows).length, rows.length, "off: the list as it came");
});
