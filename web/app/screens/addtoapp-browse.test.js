// F665b: Add to App's Browse IPAs, Choose from Files and Download from URL: which source apps fit, what a pick queues
// and keeps, what is refused, and that a tweak kept for an app that leaves the queue uninstalled is taken out again.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browsePath, fittingApps, browseActions, keepTweak, watchQueued, dropLeftovers, addGroup, PENDING_KEY, BROWSE_IPAS } from "./addtoapp-browse.js";
import { openAddToApp } from "./addtoapp.js";
import { nav, render, pageKind } from "./installed.js";
import { savedTweaks, saveTweaks, debName } from "./tweaks.js";
import { createAppQueue } from "../core/appqueue.js";
import { memoryIpaStore } from "../core/myipas.js";
import { parse, format, mountLink } from "../router.js";
import { fakePage, fakeDocument, tick, withDocument } from "../fakes.test-helper.js";

const ST = { package: "com.x.tweak", version: "1.1", name: "Tweak" };
const DATA = new Uint8Array([1, 2, 3]);
const INFO = { ok: true, anyApp: false, bundles: ["com.example.app"] };
const ANY = { ok: true, anyApp: true, bundles: [] };

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

function setup({ info = INFO, ...deps } = {}) {
  const queue = createAppQueue();
  const mem = memoryIpaStore();
  const store = async () => mem;
  const storage = memStorage();
  const alerts = [];
  const actions = browseActions({ name: "Tweak", works: "Example", tweak: { st: ST, info, data: DATA } }, {
    queue, store, storage,
    add: (job, { queue: q }) => q.add(job),
    alert: async (o) => { alerts.push(o); return 1; },
    installed: async () => ({}), shared: async () => ({}),
    ...deps,
  });
  return { queue, store, storage, alerts, actions, kept: (id) => savedTweaks(id, { store }).then((l) => l.map((x) => x.name)) };
}

const row = (id, extra = {}) => ({ kind: "ipa", id, name: id, key: "alt:x", ...extra });
const sourceJob = (id = "com.example.app") => async () => ({ id, name: "Example", version: "1.0", url: "https://x.test/a.ipa" });
const entry = (o = {}) => ({ file: "a.ipa", name: "Example", bundleId: "com.example.app", version: "1.0", options: {}, encrypted: false, ...o });
const queueIpa = async (e, { add }) => { add({ id: e.bundleId, name: e.name, library: e.file }); return true; };

test("F665b1: the A–Z index starts below a list's bare search bar, as Browse IPAs' All Apps has", () => {
  const css = readFileSync(new URL("../packages.css", import.meta.url), "utf8");
  assert.match(css, /\n\.search-root:has\(> \.search-bar \+ \.search-results\) > \.section-index \{ top: calc\(var\(--nav-h\) \+ var\(--strip-room, 0px\) \+ 44px \+ 6px\); \}/);
});

test("Browse lists only the apps the tweak fits, all for an Any App tweak, and no Apple TV builds or packages",() => {
  const rows = [row("com.example.app"), row("com.other"), row("com.example.app~Beta"), row("com.z", { bundle: "com.example.app" }),
    row("com.example.app", { tvos: true }), { id: "com.example.app" }];
  assert.deepEqual(fittingApps(rows, INFO).map((r) => r.id), ["com.example.app", "com.example.app~Beta", "com.z"]);
  assert.deepEqual(fittingApps(rows, ANY).map((r) => r.id), ["com.example.app", "com.other", "com.example.app~Beta", "com.z"]);
});

test("the Browse pages' routes", () => {
  assert.equal(browsePath(["addtoapp:1"]), null);
  assert.deepEqual(browsePath(["addtoapp:1", "browse"]), { page: "browse" });
  assert.deepEqual(browsePath(["addtoapp:1", "browse", "all"]), { page: "all" });
  assert.deepEqual(browsePath(["addtoapp:1", "browse", "category:Games"]), { page: "category", value: "Games" });
  assert.equal(pageKind({ tab: "installed", path: ["addtoapp:1", "browse", "all"] }), "addtoapp");
});

test("a source app picked is queued with the tweak in, which is kept for it", async () => {
  const s = setup({ pkg: async () => ({}), rowJob: sourceJob() });
  await s.actions.pickRow(row("com.example.app"));
  const job = s.queue.get("com.example.app");
  assert.equal(job.url, "https://x.test/a.ipa");
  assert.deepEqual(job.tweaks, [{ id: "com.x.tweak", name: "Tweak" }]);
  assert.equal(job.tweaksOf, "com.example.app");
  assert.deepEqual(await s.kept("com.example.app"), [debName(ST)]);
});

test("a source app with nothing to sign: an alert, nothing queued or kept", async () => {
  const s = setup({ pkg: async () => ({}), rowJob: async () => null });
  await s.actions.pickRow(row("com.example.app", { name: "Example" }));
  assert.equal(s.alerts[0].title, "Can't Install");
  assert.equal(s.queue.size, 0);
  assert.deepEqual(await s.kept("com.example.app"), []);
});

test("an IPA from Files or a URL is queued from My IPAs with the tweak", async () => {
  const s = setup({ queueIpa });
  await s.actions.pickIpa("a.ipa", [entry()]);
  assert.equal(s.queue.get("com.example.app").library, "a.ipa");
  assert.deepEqual(s.queue.get("com.example.app").tweaks, [{ id: "com.x.tweak", name: "Tweak" }]);
  assert.deepEqual(await s.kept("com.example.app"), [debName(ST)]);
});

test("an encrypted IPA, or one the tweak isn't made for, gets the alert and nothing is queued", async () => {
  for (const [e, title] of [
    [entry({ encrypted: true }), "Example Is Locked"],
    [entry({ bundleId: "com.other" }), "Can't Add This Tweak"],
    [entry({ platform: "tvos" }), "Can't Add This Tweak"],
    [entry({ error: "That isn't an IPA." }), "Couldn't Add"],
  ]) {
    const s = setup({ queueIpa: async () => assert.fail("queued") });
    await s.actions.pickIpa("a.ipa", [e]);
    assert.equal(s.alerts[0].title, title);
    assert.equal(s.queue.size, 0);
    assert.deepEqual(await s.kept(e.bundleId), []);
  }
});

test("Cancel on Replace App? keeps and queues nothing", async () => {
  const s = setup({ queueIpa: async () => "cancelled" });
  await s.actions.pickIpa("a.ipa", [entry()]);
  assert.equal(s.queue.size, 0);
  assert.deepEqual(await s.kept("com.example.app"), []);
});

test("Cancel on Confirm, or Clear, takes the tweak out again; a run that installed the app leaves it", async () => {
  for (const drop of [(q) => q.clearAll(), (q) => q.clear("com.example.app")]) {
    const s = setup({ queueIpa });
    await s.actions.pickIpa("a.ipa", [entry()]);
    drop(s.queue);
    await settle();
    assert.deepEqual(await s.kept("com.example.app"), []);
    assert.equal(s.storage.getItem(PENDING_KEY), "[]");
  }
  const s = setup({ queueIpa });
  await s.actions.pickIpa("a.ipa", [entry()]);
  s.queue.clear("com.example.app", { installed: true }); // the run clears what it installed
  await settle();
  assert.deepEqual(await s.kept("com.example.app"), [debName(ST)]);
  assert.equal(s.storage.getItem(PENDING_KEY), "[]");
});

test("two tweaks queued for one app both go on Cancel", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  const storage = memStorage();
  const queue = createAppQueue();
  queue.add({ id: "a", name: "A", url: "https://x.test/a.ipa" });
  for (const st of [ST, { package: "com.y.other", version: "1" }]) {
    watchQueued("a", await keepTweak("a", st, DATA, { store, storage }), { queue });
  }
  queue.clearAll();
  await settle();
  assert.deepEqual(await savedTweaks("a", { store }), []);
});

test("the undo gives back the version that was there, and takes nothing that was already kept", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  const storage = memStorage();
  await saveTweaks("a", [{ name: "com.x.tweak_1.0.deb", data: DATA }], { store });
  const kept = await keepTweak("a", ST, DATA, { store, storage });
  await kept.undo();
  assert.deepEqual((await savedTweaks("a", { store })).map((x) => x.name), ["com.x.tweak_1.0.deb"]);
  await keepTweak("a", ST, DATA, { store, storage });
  assert.equal(await keepTweak("a", ST, DATA, { store, storage }), null);
  assert.equal(watchQueued("a", null)(), undefined);
});

test("after a restart, a tweak still pending goes unless the app was signed with it", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  const storage = memStorage();
  await keepTweak("signed", ST, DATA, { store, storage });
  await keepTweak("left", ST, DATA, { store, storage });
  const queue = createAppQueue();
  await dropLeftovers({ store, storage, queue, records: async () => { throw new Error("no shell"); } });
  assert.equal((await savedTweaks("left", { store })).length, 1);
  await dropLeftovers({ store, storage, queue, records: async () => [{ bundleId: "signed", tweaks: [debName(ST)] }] });
  assert.equal((await savedTweaks("signed", { store })).length, 1);
  assert.equal((await savedTweaks("left", { store })).length, 0);
  assert.equal(storage.getItem(PENDING_KEY), "[]");
});

test("the group: Browse IPAs (pushed below the page), Choose from Files, Download from URL", () => withDocument(() => {
  const went = [];
  const g = addGroup({}, { tab: "installed", path: ["addtoapp:1"] }, { go: (to) => went.push(to) });
  const cells = g.querySelectorAll(".cell");
  assert.deepEqual(cells.map((c) => c.querySelector(".cell-label").textContent), [BROWSE_IPAS, "Choose from Files", "Download from URL"]);
  cells[0].querySelector(".cell-inner").click();
  assert.deepEqual(went, [{ tab: "installed", path: ["addtoapp:1", "browse"] }]);
}, Object.assign(fakeDocument(), { head: { append() {} } })));

test("the page shows the group in the sideload app only", () => withDocument(() => {
  for (const [mode, shown] of [["sideload", true], ["site", false]]) {
    const heard = new Set();
    const win = { location: { hash: "#/installed" }, addEventListener: (_, f) => heard.add(f), removeEventListener: (_, f) => heard.delete(f) };
    const go = (to) => { win.location.hash = format(mountLink(parse(win.location.hash), to) ?? to); };
    openAddToApp({ name: "Tweak", works: "Example", made: [], tweak: { st: ST, info: INFO, data: DATA } }, { win, go, mode, icons: async () => new Map() });
    const route = { tab: "installed", path: [parse(win.location.hash).path.at(-1)] };
    const body = fakePage();
    body.className = "page-body plain";
    nav(route);
    render(body, route, {});
    assert.equal(body.querySelectorAll(".cell-label").some((c) => c.textContent === BROWSE_IPAS), shown);
    assert.equal(nav({ tab: "installed", path: [route.path[0], "browse"] }).title, BROWSE_IPAS);
  }
}, Object.assign(fakeDocument(), { head: { append() {} } })));
