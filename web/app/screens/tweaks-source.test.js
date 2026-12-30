// F302: the sideload build's tweaks from APT sources, screens/tweaks.js side: the .deb check cached per package and
// version, Add to App's choice of apps (the filter's apps offered, the rest named as not targeted), and the .deb kept
// with that app's tweaks so its next sign injects it.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tweakInfo, cachedTweakInfo, addDebTo, addToApp, splitApps, signableApps, savedTweaks, INFO_KEY } from "./tweaks.js";
import { memoryIpaStore } from "../core/myipas.js";

const fx = (n) => new Uint8Array(readFileSync(new URL(`../core/fixtures/tweaks/${n}`, import.meta.url)));
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const st = (o = {}) => ({ package: "com.me.fixture", name: "Fixture", version: "1.0", debUrl: "https://repo.x/fixture.deb", depends: "mobilesubstrate", ...o });

test("tweakInfo reads the .deb once per package and version, and keeps the answer on the device", async () => {
  const s = storage();
  let fetched = 0;
  const fetchDeb = async () => { fetched++; return fx("tweak-xz.deb"); };
  const info = await tweakInfo(st({ version: "1.0-a" }), { fetchDeb, storage: s });
  assert.equal(info.ok, true, info.why);
  assert.deepEqual(info.bundles, ["com.me.fixture"]);
  await tweakInfo(st({ version: "1.0-a" }), { fetchDeb, storage: s });
  assert.equal(fetched, 1);
  assert.ok(JSON.parse(s.m.get(INFO_KEY))["com.me.fixture@1.0-a"]);
  assert.deepEqual(cachedTweakInfo(st({ version: "1.0-a" }), { storage: s }).bundles, ["com.me.fixture"]);
  assert.equal(cachedTweakInfo(st({ version: "2.0" }), { storage: s }), null, "another version is checked again");
  // a damaged .deb: kept as can't-take; something that isn't a .deb at all (B744) or a failed download isn't kept
  const bad = await tweakInfo(st({ version: "bad" }), { fetchDeb: async () => new TextEncoder().encode("!<arch>\n".padEnd(68, "x")), storage: s });
  assert.equal(bad.ok, false);
  await assert.rejects(tweakInfo(st({ version: "page" }), { fetchDeb: async () => new Uint8Array([1, 2, 3]), storage: s }), /something else instead/);
  assert.equal(cachedTweakInfo(st({ version: "page" }), { storage: s }), null);
  await assert.rejects(tweakInfo(st({ version: "down" }), { fetchDeb: async () => { throw new Error("offline"); }, storage: s }), /couldn't be downloaded/);
  assert.equal(cachedTweakInfo(st({ version: "down" }), { storage: s }), null);
});

test("addDebTo keeps the .deb with the app's tweaks, replacing an older version of the same package", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  await addDebTo("com.me.fixture", st({ version: "1.0" }), new Uint8Array([1]), { store });
  await addDebTo("com.me.fixture", st({ version: "1.1" }), new Uint8Array([2]), { store });
  await addDebTo("com.me.fixture", st({ package: "com.other", version: "3" }), new Uint8Array([3]), { store });
  assert.deepEqual((await savedTweaks("com.me.fixture", { store })).map((x) => x.name), ["com.me.fixture_1.1.deb", "com.other_3.deb"]);
});

test("splitApps and signableApps: the filter's apps are made for it; My IPAs and signed apps listed once each", async () => {
  const apps = await signableApps({
    library: async () => [{ bundleId: "com.me.fixture", name: "Fixture.ipa", options: { name: "Fixture" } }, { bundleId: "com.x.other", name: "Other" }],
    records: async () => [{ id: "com.me.fixture", name: "dupe" }, { id: "com.y.signed", name: "Signed App" }, { id: "self", self: true }],
  });
  assert.deepEqual(apps.map((a) => a.bundleId), ["com.me.fixture", "com.x.other", "com.y.signed"]);
  const { made, not } = splitApps({ ok: true, bundles: ["com.me.fixture"] }, apps);
  assert.deepEqual(made.map((a) => a.name), ["Fixture"]);
  assert.deepEqual(not.map((a) => a.name), ["Other", "Signed App"]);
  assert.equal(splitApps({ ok: true, anyApp: true, bundles: [] }, apps).made.length, 3);
});

// B834: the Works In row says which apps a tweak fits; the footer under the group is only for a problem.
test("worksInGroup: no footer when apps fit, any-app or named; one when none does", async () => {
  const { worksInGroup } = await import("./tweaks.js");
  const node = (tag) => ({ tag, children: [], classList: { add() {} }, className: "", textContent: "", dataset: {},
    append(...k) { this.children.push(...k); }, replaceChildren(...k) { this.children = k; }, addEventListener() {} });
  const saved = globalThis.document;
  globalThis.document = { createElement: node };
  const apps = async () => ["com.me.fixture", "com.x.other", "com.y.third"].map((bundleId) => ({ bundleId, name: bundleId }));
  const footer = async (version, info) => {
    const s = storage();
    s.setItem(INFO_KEY, JSON.stringify({ [`com.me.fixture@${version}`]: { v: 3, ...info } }));
    const g = worksInGroup(st({ version }), { apps, storage: s, fetchDeb: async () => { throw new Error("offline"); } });
    await g.ready;
    return g.el.children.find((c) => c.className === "group-footer").textContent;
  };
  try {
    assert.equal(await footer("any", { ok: true, anyApp: true, bundles: [] }), "");
    assert.equal(await footer("named", { ok: true, bundles: ["com.me.fixture", "com.x.other"] }), "");
    assert.equal(await footer("none", { ok: true, bundles: ["com.nobody.app"] }), "None of your apps is one it's made for yet.");
  } finally { globalThis.document = saved; }
});

test("addToApp: checks under a HUD, offers the apps it's made for, names the rest, and keeps the .deb for the chosen one", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  const seen = { huds: 0, sheets: [], alerts: [] };
  const app = await addToApp(st({ version: "9" }), {
    hud: () => { seen.huds++; return () => {}; },
    pick: async (o) => { seen.sheets.push(o); return o.made[0]; }, // F302a: Made For / Can't Take Tweaks / Not Targeted
    alert: async (o) => { seen.alerts.push(o); return 0; },
    apps: async () => [{ bundleId: "com.me.fixture", name: "Fixture" }, { bundleId: "com.x.other", name: "Other" }],
    fetchDeb: async () => fx("tweak-xz.deb"), storage: storage(), store,
  });
  assert.equal(app.bundleId, "com.me.fixture");
  assert.equal(seen.huds, 1);
  assert.deepEqual(seen.sheets[0].made.map((a) => a.name), ["Fixture"]);
  assert.deepEqual(seen.sheets[0].not.map((a) => a.name), ["Other"]);
  assert.equal(seen.alerts.at(-1).title, "Tweak Added");
  assert.deepEqual((await savedTweaks("com.me.fixture", { store })).map((x) => x.name), ["com.me.fixture_9.deb"]);
  // nobody's app (F665a): the page still opens, with nothing to pick, and nothing is added
  const none = [];
  assert.equal(await addToApp(st({ version: "9" }), { hud: () => () => {}, pick: async (o) => { none.push(o); return null; },
    alert: async () => assert.fail("no popup"),
    apps: async () => [{ bundleId: "com.x.other", name: "Other" }], fetchDeb: async () => fx("tweak-xz.deb"), storage: storage(), store }), null);
  assert.deepEqual(none[0].made, []);
  assert.deepEqual(none[0].not.map((a) => a.name), ["Other"]);
});

test("signableApps: each app's version, date, icon and source for Add to App's rows, the record's over the file's", async () => {
  const [a, b] = await signableApps({
    library: async () => [{ bundleId: "com.a", name: "A", version: "1", added: "2026-01-02T00:00:00.000Z", icon: "data:image/png;base64,AA" }],
    records: async () => [{ id: "com.a", version: "2", date: 5, source: "Repo" }, { id: "com.b", name: "B", version: "3", date: 7 }],
  });
  assert.deepEqual(a, { bundleId: "com.a", name: "A", from: "My IPAs", version: "2", date: 5, icon: "data:image/png;base64,AA", sourceName: "Repo" });
  assert.deepEqual(b, { bundleId: "com.b", name: "B", from: "Signed", version: "3", date: 7 });
});
