// F624a: Browse's tvOS category and the Apple TV page hold every app with a tvOS build, one with iPhone builds too.
import test from "node:test";
import assert from "node:assert/strict";
import { createCatalog, collection, ALL } from "./catalog.js";
import { filterRows } from "./changes.js";
import { installedOn, tvRows } from "../screens/appletv.js";
import { browseGroups } from "../screens/home.js";

const build = (version, platform, name = version) => ({ version, ...(platform ? { platform } : {}), downloadURL: `https://x.example/${name}.ipa` });
const app = (bundleIdentifier, name, versions) => ({ bundleIdentifier, name, versions });
const SOURCE = { name: "S", apps: [
  app("a.mixed", "Mixed", [build("3.0", null, "mixed"), build("2.0", "tvOS", "mixed-tv")]),
  app("a.tv", "Only TV", [build("1.5", "tvOS", "only")]),
  app("a.phone", "Phone (tvOS)", [build("1.0", null, "phone-tvOS")]),
] };
const load = () => {
  const c = createCatalog();
  c.loadAlt("alt:https://x.example/repo.json", SOURCE, "18.0");
  return c;
};

test("the category holds the mixed and the tvOS-only app, never one by its name", () => {
  const rows = load().collection("tvos");
  assert.deepEqual(rows.map((r) => [r.id, r.tv, r.version, r.tvos]),
    [["a.mixed", "2.0", "3.0", undefined], ["a.tv", "1.5", "1.5", true]]);
  assert.equal(collection("tvos").title, "tvOS");
});

test("the Apple TV page lists both, with the tvOS build's version", () => {
  const rows = load().list(ALL, ALL);
  assert.deepEqual(tvRows(rows).map((r) => [r.id, r.version]), [["a.mixed", "2.0"], ["a.tv", "1.5"]]);
  // the TV has the newest tvOS build: the iPhone's higher version is no update
  const [on] = installedOn([{ bundleID: "a.mixed", name: "Mixed", version: "2.0" }], {}, rows);
  assert.equal(on.update, false);
});

test("a tvOS copy behind a newer iPhone app of the same bundle ID is listed, from its own source", () => {
  const c = load();
  c.loadAlt("alt:https://y.example/repo.json", { name: "T", apps: [app("a.phone", "Phone for TV", [build("0.5", "tvOS", "ptv")])] }, "18.0");
  const row = c.collection("tvos").find((r) => r.id === "a.phone");
  assert.deepEqual([row.name, row.tv, row.ownSource, row.key], ["Phone for TV", "0.5", true, "alt:https://y.example/repo.json"]);
  assert.equal(c.collection("tvos").find((r) => r.id === "a.mixed").ownSource, undefined);
  // the list's search and filters keep it (`own` rows are left out of All)
  assert.ok(filterRows(c.collection("tvos")).some((r) => r.id === "a.phone"));
});

test("an IPA read on the phone as tvOS marks its app", () => {
  const c = load();
  c.setIpaInfo({ "https://x.example/phone-tvOS.ipa": { platform: "tvos" } });
  assert.ok(c.collection("tvos").some((r) => r.id === "a.phone"));
});

// B799: the sideload build counts tvOS (browse.js), so it lists the row even at 0, as no default source has a tvOS app.
// The jailbreak app and the site count none.
test("Browse ends its Categories with tvOS in the sideload build, with no tvOS app too", () => {
  const cats = [{ name: "Games", count: 2 }];
  const rows = (counts, jailbroken = false) => browseGroups(cats, { jailbroken, counts })[0].rows;
  const labels = (counts) => rows(counts).map((r) => r.label);
  assert.deepEqual(labels({ tvos: 2 }), ["Games", "All Packages", "tvOS"]);
  assert.deepEqual(labels({ tvos: 0 }), ["Games", "All Packages", "tvOS"]);
  assert.equal(rows({ tvos: 0 }).at(-1).detail, "0");
  assert.deepEqual(labels({}), ["Games", "All Packages"]); // not the sideload build
  assert.ok(!rows({}, true).some((r) => r.label === "tvOS"));
});
