// F602: the Safari extension's Set Up page and its Settings row.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { linksOn, linksSteps, LINKS_ON_FOOTER, LINKS_SETUP_FOOTER } from "../core/safarilinks.js";
import { linksGroups, linksRowSlot, drawLinks, askOpenLinks } from "./safarilinks.js";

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
  for (const [st, mode, want] of [[OFF, "sideload", 1], [ON, "sideload", 1], [{ available: false, apps: {} }, "sideload", 0], [OFF, "jailbreak", 0]]) {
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
