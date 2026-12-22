// F600b: Open Links in This App on an installed app's page (screens/openlinks.js).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { openLinksSection, openLinksSlot } from "./openlinks.js";
import { NAME } from "../brand.js";

let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = fakeDocument(); });
afterEach(() => { globalThis.document = saved; });

const YT = "com.google.ios.youtube";
const STATUS = { available: true, apps: { [YT]: ["youtube.com", "youtu.be"] } };
const bridge = (status = STATUS) => {
  const calls = [];
  return { calls, call: async (m, p) => { calls.push([m, p]); return m === "links.status" ? status : {}; } };
};

test("the group: one row, a footer naming the extension and the app's first domain", () => {
  const s = openLinksSection([YT], STATUS, bridge());
  assert.equal(s.header, "Open Links in This App");
  assert.deepEqual(s.rows.map((r) => r.label), ["Set Up Safari Extension"]);
  assert.equal(s.footer, `Turn on the ${NAME} extension in Safari's settings, and youtube.com links open here.`);
  assert.doesNotMatch(s.footer, /is on|turned on\b/);
  // a free Apple ID's suffixed bundle ID, with the original after it
  assert.ok(openLinksSection([`${YT}.ABCDE12345`, YT], STATUS, bridge()));
  assert.equal(openLinksSection(["com.example.app"], STATUS, bridge()), null);
  assert.equal(openLinksSection([YT], { ...STATUS, available: false }, bridge()), null);
  assert.equal(openLinksSection([YT], null, bridge()), null);
  assert.equal(openLinksSection([YT], { available: true, apps: { [YT]: [] } }, bridge()), null);
});

test("the row opens the Set Up page, its detail On once Safari asked", () => {
  const off = openLinksSection([YT], STATUS, bridge()).rows[0];
  assert.match(off.href, /installation\/links/);
  assert.equal(off.detail, "Off");
  assert.equal(openLinksSection([YT], { ...STATUS, seen: "2026-12-21T10:00:00Z" }, bridge()).rows[0].detail, "On");
});

test("the slot: only in the sideload app with a bridge, while the app is installed", async () => {
  const slot = openLinksSlot([YT], { mode: "sideload", native: bridge() });
  slot.show(true);
  assert.equal(slot.children.length, 0); // status not back yet
  await slot.ready;
  assert.equal(slot.children.length, 1);
  slot.show(false);
  assert.equal(slot.children.length, 0);
  slot.show(true);
  assert.equal(slot.children.length, 1);
  for (const [mode, native] of [["jailbreak", bridge()], ["site", bridge()], ["sideload", undefined]]) {
    const s = openLinksSlot([YT], { mode, native });
    s.show(true);
    await s.ready;
    assert.equal(s.children.length, 0, mode);
  }
  const off = openLinksSlot([YT], { mode: "sideload", native: bridge({ available: false }) });
  off.show(true);
  await off.ready;
  assert.equal(off.children.length, 0);
  const failing = openLinksSlot([YT], { mode: "sideload", native: { call: async () => { throw new Error("no links.status"); } } });
  failing.show(true);
  await failing.ready;
  assert.equal(failing.children.length, 0);
});

test("both app pages carry it", () => {
  const src = readFileSync(new URL("./altstore.js", import.meta.url), "utf8");
  assert.match(src, /box\.onDraw\?\.\(box\.installed\)/);
  assert.match(src, /details\.append\(tracking\);\n[^\n]*\n\s*const linkSlot = openLinksSlot\(/);
  assert.match(src, /const linkSlot = openLinksSlot\(\[bundleId, /);
});
