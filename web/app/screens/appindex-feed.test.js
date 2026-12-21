// B625: Needs Re-sign rows and Installed's signed-only rows wear their source's icon.
import { test } from "node:test";
import assert from "node:assert/strict";
import { signedIcons, withSignedIcons } from "./appindex-feed.js";

const SRC = "alt:https://fastsign.dev/repo.json";
const pkg = (name, icon, key = SRC) => ({ key, stanza: { name, ipa: { name, iconURL: icon } } });
const catalogOf = (byId) => async (id) => byId[id] ?? [];

test("a record's icon comes first, by installed or original ID", async () => {
  const icons = await signedIcons([{ bundleId: "a.copy", originalBundleId: "a" }, { bundleId: "b" }], {
    records: [{ id: "a", icon: "https://x/a.png" }, { id: "b", icon: "https://x/b.png" }], pkgsOf: catalogOf({}) });
  assert.equal(icons.get("a.copy"), "https://x/a.png");
  assert.equal(icons.get("b"), "https://x/b.png");
});

test("no record: the source entry by original ID (a copy under another ID), the credited one by name first", async () => {
  const pkgsOf = catalogOf({
    "com.devolverdigital.ballxpit": [pkg("BALL x PIT", "https://m/ball.png")],
    "com.eu.eud3": [pkg("ATHENA: Blood Twins", "https://m/old.png", "alt:https://other/x.json"), pkg("ATHENA:Blood Twins", "https://m/athena.png")],
  });
  const icons = await signedIcons([
    { bundleId: "com.devolverdigital.ballxpit.X7K3Q9", originalBundleId: "com.devolverdigital.ballxpit", name: "BALL x PIT" },
    { bundleId: "com.eu.eud3", originalBundleId: "com.eu.eud3", name: "x", credit: { name: "ATHENA:Blood Twins", key: SRC } },
    { bundleId: "none.here" },
  ], { records: [], pkgsOf });
  assert.equal(icons.get("com.devolverdigital.ballxpit.X7K3Q9"), "https://m/ball.png");
  assert.equal(icons.get("com.eu.eud3"), "https://m/athena.png");
  assert.equal(icons.has("none.here"), false);
});

test("withSignedIcons fills rows by id from signing.installed, keeping rows that have one", async () => {
  const rows = [{ id: "com.anloft.eramerge", name: "Era Merge", change: "resign" }, { id: "k", icon: "https://keep.png" }];
  const out = await withSignedIcons(rows, { installed: { apps: [{ bundleId: "com.anloft.eramerge", name: "Era Merge" }, { bundleId: "k" }] },
    records: [], pkgsOf: catalogOf({ "com.anloft.eramerge": [pkg("Era Merge", "https://m/era.png")], k: [pkg("K", "https://other.png")] }) });
  assert.equal(out[0].icon, "https://m/era.png");
  assert.equal(out[0].change, "resign");
  assert.equal(out[1].icon, "https://keep.png");
});

test("F584: feedAll files records, every source's apps and the store's answers in one index", async () => {
  const { feedAll, appIndex, iconUrls, iconFailed } = await import("./appindex-feed.js");
  await feedAll({
    records: [{ id: "com.a.one", icon: "https://x/one.png" }],
    rows: [{ kind: "ipa", id: "com.b.two", key: "k", section: "Apps (Games)" }],
    store: async (ids) => ({ "com.a.one": [0, 0, "One", "1", "Games", "https://x/store.png"] }),
  });
  assert.equal(appIndex().category("com.b.two"), "Games");
  assert.deepEqual(iconUrls("com.a.one", "https://x/src.png"), ["https://x/src.png", "https://x/one.png", "https://x/store.png"]);
  iconFailed("https://x/one.png");
  assert.deepEqual(iconUrls("com.a.one"), ["https://x/store.png"]);
});

test("B687: feedAll stores each merged row's icon and every source's copy of an app", async () => {
  const { feedAll, appIndex } = await import("./appindex-feed.js");
  const copy = (key, icon) => ({ key, id: "com.two.src", stanza: { name: "Two", iconUrl: icon }, row: {} });
  await feedAll({
    records: [],
    rows: [{ kind: "ipa", id: "com.two.src", key: "a", icon: "https://x/a.png", section: "Apps" }],
    pkgsOf: async () => [copy("a", "https://x/a.png"), copy("b", "https://x/b.png")],
    store: async () => ({}),
  });
  assert.deepEqual(appIndex().icons("com.two.src").sort(), ["https://x/a.png", "https://x/b.png"]);
  await feedAll({ records: [], rows: [{ kind: "ipa", id: "com.one.row", key: "a", icon: "https://x/row.png" }], store: async () => ({}) });
  assert.equal(appIndex().icon("com.one.row"), "https://x/row.png");
});
