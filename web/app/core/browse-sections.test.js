// B629: Browse's sections follow the section icons; an app with no category takes the App Store's genre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appSection } from "./altparse.js";
import { browseSection, mergeSections } from "./catalog.js";
import { SECTION_ICONS, sectionIconUrl, UNKNOWN_ICON, packageIcon } from "./sectionicons.js";

test("appSection: the source's category wins, then the App Store genre, then No Section", () => {
  assert.equal(appSection("games", "Utilities"), "Apps (Games)");
  assert.equal(appSection(null, "Photo & Video"), "Apps (Photo & Video)");
  assert.equal(appSection("", "Social Networking"), "Apps (Social Networking)");
  assert.equal(appSection(null, null), "Apps (No Section)");
  assert.equal(appSection(null, "  "), "Apps (No Section)");
});

test("browseSection: a section icon's name; emulators are Games; unknown names stay as they are", () => {
  const s = (section, extra = {}) => browseSection({ section, name: "x", short: "", ...extra });
  assert.equal(s("Apps (Games)"), "Games");
  assert.equal(s("Apps (photo-video)"), "Multimedia");
  assert.equal(s("Apps (Social Networking)"), "Social");
  assert.equal(s("Apps (Health & Fitness)"), "Health and Fitness");
  assert.equal(s("Apps (Developer Tools)"), "Development");
  assert.equal(s("Themes (SpringBoard)"), "Themes");
  assert.equal(s("Addons (SBSettings)"), "Addons");
  assert.equal(s("Emulators"), "Games");
  assert.equal(s("Apps (Utilities)", { name: "UTM", short: "Virtual machines and emulation" }), "Games");
  assert.equal(s("Libraries"), "Libraries", "a section with no icon still shows");
  assert.equal(s("Apps (Finance)"), "Finance");
  assert.equal(s("Apps (No Section)"), "(No Section)");
});

test("browseSection: a No Section app takes its App Store genre, by bundle ID", () => {
  const row = { section: "Apps (No Section)", name: "Snap", short: "", bundle: "com.Example.Snap" };
  assert.equal(browseSection(row, { "com.example.snap": "Photo & Video" }), "Multimedia");
  assert.equal(browseSection(row, { "com.example.snap": "Games" }), "Games");
  assert.equal(browseSection(row, {}), "(No Section)");
  assert.equal(browseSection({ ...row, section: "Apps (Social)" }, { "com.example.snap": "Games" }), "Social", "the source wins");
});

test("mergeSections: icon order, then the rest, No Section last; every section has an icon", () => {
  const rows = [{ section: "Tweaks" }, { section: "Apps (Games)" }, { section: "Libraries" }, { section: "Apps (No Section)" },
    { section: "Books" }, { section: "Apps (Finance)" }, { section: "Emulators" }];
  const got = mergeSections(rows);
  assert.deepEqual(got.map((c) => c.name), ["Books", "Games", "Tweaks", "Finance", "Libraries", "(No Section)"]);
  assert.equal(got.find((c) => c.name === "Games").count, 2);
  assert.deepEqual(mergeSections(rows, { jailbroken: false }).map((c) => c.name), ["Books", "Games", "Finance", "Libraries", "(No Section)"]);
  for (const c of got) assert.ok(sectionIconUrl(c.name) || packageIcon({ section: c.name }).fallback === UNKNOWN_ICON, c.name);
  assert.ok(SECTION_ICONS.includes("Games"));
});

test("catalog: Browse puts a No Section app in its App Store genre's section; noSectionBundles asks for it", async () => {
  const { createCatalog } = await import("./catalog.js");
  const c = createCatalog();
  c.loadAlt("alt:https://s.example/a.json", JSON.stringify({ name: "S", apps: [
    { bundleIdentifier: "com.ex.snap", name: "Snap", versions: [{ version: "1", downloadURL: "https://s.example/a.ipa", date: "2026-01-01" }] },
    { bundleIdentifier: "com.ex.chat", name: "Chat", category: "social", versions: [{ version: "1", downloadURL: "https://s.example/b.ipa", date: "2026-01-01" }] },
  ] }), "16.5");
  assert.deepEqual(c.noSectionBundles(), ["com.ex.snap"]);
  assert.deepEqual(c.categories().map((x) => x.name), ["Social", "(No Section)"]);
  const genres = { "com.ex.snap": "Photo & Video" };
  assert.deepEqual(c.categories(genres).map((x) => x.name), ["Multimedia", "Social"]);
  assert.deepEqual(c.browse("Multimedia", genres).map((r) => r.id), ["com.ex.snap"]);
  assert.deepEqual(c.browse("(No Section)", genres), []);
});
