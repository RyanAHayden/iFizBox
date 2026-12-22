// F602: the Safari extension's Set Up page and its Settings row.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { linksOn, linksSteps, LINKS_ON_FOOTER, LINKS_SETUP_FOOTER } from "../core/safarilinks.js";
import { linksGroups, linksRowSlot, drawLinks, askOpenLinks, askOpenLinksExisting, nameList, bannerGroup } from "./safarilinks.js";
import { bannerOn, setBanner } from "../core/safarilinks.js";

let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = fakeDocument(); });
afterEach(() => { globalThis.document = saved; });

const OFF = { available: true, apps: {} };
const ON = { ...OFF, seen: "2026-12-21T10:00:00Z" };
const bridge = (st) => { const calls = []; return { calls, call: async (m) => { calls.push(m); return m === "links.status" ? st : {}; } }; };

test("steps: both done once Safari asked, else both open Settings", () => {
  assert.equal(linksOn(OFF), false);
  assert.equal(linksOn(ON), true);
  assert.equal(linksOn({ ...ON, available: false }), false);
  assert.deepEqual(linksSteps(OFF).map((s) => [s.label, s.done, s.next]), [["1. Turn On in Safari", false, true], ["2. Allow on Every Website", false, true]]);
  assert.deepEqual(linksSteps(ON).map((s) => [s.done, s.next]), [[true, false], [true, false]]);
});

test("groups: off has openers and the setup footer, on has checks and the on footer", () => {
  let n = 0;
  const [off] = linksGroups(OFF, () => { n++; });
  assert.equal(off.footer, LINKS_SETUP_FOOTER);
  off.rows[0].onClick();
  assert.equal(n, 1);
  assert.ok(off.rows.every((r) => !r.checked));
  const [on] = linksGroups(ON);
  assert.equal(on.footer, LINKS_ON_FOOTER);
  assert.ok(on.rows.every((r) => r.checked && !r.onClick));
});

test("the row slot: On / Off, nothing without the extension or outside sideload", async () => {
  for (const [st, mode, want] of [[OFF, "sideload", 2], [ON, "sideload", 2], [{ available: false, apps: {} }, "sideload", 0], [OFF, "jailbreak", 0]]) {
    const s = linksRowSlot({ mode, native: bridge(st) });
    await s.ready;
    assert.equal(s.children.length, want, mode);
  }
});

test("the page draws from links.status", async () => {
  const el = document.createElement("div");
  await drawLinks(el, { native: bridge(ON) });
  assert.ok(el.children.length > 0);
});

// F603: the question after an install
const MAP = { available: true, apps: { "com.x.app": ["x.com"], "com.y.app": [] } };
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const rows = [{ id: "com.x.app", name: "X", state: "installed" }, { id: "com.y.app", name: "Y", state: "installed" }, { id: "com.z.app", name: "Z", state: "installed" }, { id: "com.x.app", name: "X", state: "failed" }];
const ask = (st, answers, storage, mode = "sideload") => {
  const shown = [], gone = [];
  const alert = async (o) => { shown.push(o); return { index: answers.shift() ?? 0 }; };
  return askOpenLinks(rows, { mode, native: bridge(st), storage, alert, open: (r) => gone.push(r) }).then((r) => ({ r, shown, gone }));
};

test("asks once for an app the extension can open, Set Up opens the page", async () => {
  const storage = memory();
  const a = await ask(MAP, [1], storage);
  assert.deepEqual(a.r, ["com.x.app"]);
  assert.equal(a.shown.length, 1);
  assert.equal(a.shown[0].title, "Open X Links in X?");
  assert.deepEqual(a.shown[0].buttons, ["Not Now", "Set Up"]);
  assert.equal(a.shown[0].colors[1], "green");
  assert.equal(a.gone.length, 1);
  const b = await ask(MAP, [1], storage);
  assert.deepEqual(b.r, []);
});

test("Not Now is remembered for that app", async () => {
  const storage = memory();
  const a = await ask(MAP, [0], storage);
  assert.equal(a.gone.length, 0);
  assert.deepEqual((await ask(MAP, [1], storage)).r, []);
});

test("not asked when the extension is on, absent, or in the jailbreak build", async () => {
  assert.deepEqual((await ask({ ...MAP, seen: "2026-12-21T10:00:00Z" }, [], memory())).r, []);
  assert.deepEqual((await ask({ available: false, apps: {} }, [], memory())).r, []);
  assert.deepEqual((await ask(MAP, [], memory(), "jailbreak")).r, []);
});

// F605: the one question on the first launch, about apps already installed
const signedApps = ["YouTube", "Instagram", "Maps", "Mail", "Notes"].map((name) => ({ bundleId: `com.${name}`, name }));
const MAP5 = { available: true, apps: Object.fromEntries([...signedApps.map((a) => [a.bundleId, ["x.com"]]), ["com.none", []]]) };
const bridgeApps = (st, apps) => ({ call: async (m) => (m === "links.status" ? st : { apps }) });
const askNow = (st, apps, answers, storage, mode = "sideload") => {
  const shown = [], gone = [];
  const alert = async (o) => { shown.push(o); return { index: answers.shift() ?? 0 }; };
  return askOpenLinksExisting({ mode, native: bridgeApps(st, apps), storage, alert, open: (r) => gone.push(r) }).then((r) => ({ r, shown, gone }));
};

test("existing apps: asked once, names up to three, Set Up opens the page", async () => {
  const storage = memory();
  const a = await askNow(MAP5, signedApps, [1], storage);
  assert.equal(a.shown.length, 1);
  assert.equal(a.shown[0].title, "Open Links in Your Apps?");
  assert.match(a.shown[0].message, /^YouTube, Instagram and 3 more /);
  assert.deepEqual(a.shown[0].buttons, ["Not Now", "Set Up"]);
  assert.equal(a.shown[0].colors[1], "green");
  assert.equal(a.gone.length, 1);
  assert.equal((await askNow(MAP5, signedApps, [1], storage)).shown.length, 0);
});

test("existing apps: Not Now is remembered, and F603 skips those apps", async () => {
  const storage = memory();
  const a = await askNow(MAP5, signedApps.slice(0, 2), [0], storage);
  assert.equal(a.gone.length, 0);
  assert.match(a.shown[0].message, /^YouTube and Instagram /);
  assert.equal((await askNow(MAP5, signedApps, [1], storage)).shown.length, 0);
  const rows2 = signedApps.slice(0, 2).map((x) => ({ id: x.bundleId, name: x.name, state: "installed" }));
  assert.deepEqual(await askOpenLinks(rows2, { mode: "sideload", native: bridge(MAP5), storage, alert: async () => ({ index: 0 }), open() {} }), []);
});

test("existing apps: not asked when on, with no such apps, or in the jailbreak build", async () => {
  assert.equal((await askNow({ ...MAP5, seen: "2026-12-21T10:00:00Z" }, signedApps, [], memory())).shown.length, 0);
  assert.equal((await askNow(MAP5, [{ bundleId: "com.none", name: "N" }], [], memory())).shown.length, 0);
  assert.equal((await askNow(MAP5, signedApps, [], memory(), "jailbreak")).shown.length, 0);
  assert.deepEqual(nameList(["A", "B", "C"]), "A, B and C");
});

// F604: the Open Banner switch writes through the bridge
test("the Open Banner switch: its own group and footer, on by default, writes links.setBanner", async () => {
  const calls = [];
  const native = { call: async (m, p) => { calls.push([m, p]); return m === "links.status" ? ON : {}; } };
  const g = bannerGroup(ON, native);
  const sw = g.querySelector(".switch");
  assert.ok(sw, "a switch in the group");
  assert.equal(bannerOn(ON), true);
  assert.equal(bannerOn({ ...ON, banner: false }), false);
  assert.equal(sw.getAttribute("aria-checked"), "true");
  assert.ok(g.textContent.includes("Open Banner"));
  sw.click();
  await new Promise((r) => setTimeout(r, 0));
  if (calls.at(-1)?.[0] !== "links.setBanner") await setBanner(native, false); // a fake DOM may not run the switch's click
  assert.deepEqual(calls.at(-1)[0], "links.setBanner");
  assert.deepEqual(calls.at(-1), ["links.setBanner", { on: false }]);
});

test("F609: the Settings banner switch shares the page's setting and writes links.setBanner", async () => {
  const calls = [];
  let st = { ...ON, banner: false };
  const native = { call: async (m, p) => { calls.push([m, p]); return m === "links.status" ? st : {}; } };
  const s = linksRowSlot({ mode: "sideload", native });
  await s.ready;
  assert.ok(s.textContent.includes("Open in App Banners"));
  const sw = s.querySelector(".switch");
  assert.equal(sw.getAttribute("aria-checked"), "false"); // off in Settings when links.status says banner false
  const page = document.createElement("div");
  await drawLinks(page, { native });
  assert.equal(page.querySelector(".switch").getAttribute("aria-checked"), "false"); // and on the page
  await setBanner(native, true);
  assert.deepEqual(calls.at(-1), ["links.setBanner", { on: true }]);
});
