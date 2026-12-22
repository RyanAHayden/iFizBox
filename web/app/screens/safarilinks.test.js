// F602: the Safari extension's Set Up page and its Settings row.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { linksOn, linksSteps, LINKS_ON_FOOTER, LINKS_SETUP_FOOTER } from "../core/safarilinks.js";
import { linksGroups, linksRowSlot, drawLinks } from "./safarilinks.js";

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
