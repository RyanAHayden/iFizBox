// F599: the link Shortcut's group on an installed app's page (screens/linkshortcut.js).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { linkShortcutSection, linkShortcutSlot } from "./linkshortcut.js";

let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = fakeDocument(); });
afterEach(() => { globalThis.document = saved; });

const YT = "com.google.ios.youtube";
const bridge = (answer) => {
  const calls = [];
  return { calls, call: async (m, p) => { calls.push([m, p]); if (answer instanceof Error) throw answer; return answer; } };
};

test("only YouTube, only in the sideload app with a bridge", () => {
  const native = bridge({ opened: true });
  const s = linkShortcutSection([YT], { mode: "sideload", native });
  assert.deepEqual(s.rows.map((r) => r.label), ["Open YouTube Links in This App"]);
  assert.match(s.footer, /Share menu/);
  assert.equal(s.header, undefined);
  assert.equal(linkShortcutSection(["com.example.app"], { mode: "sideload", native }), null);
  assert.equal(linkShortcutSection([YT], { mode: "jailbreak", native }), null);
  assert.equal(linkShortcutSection([YT], { mode: "site", native }), null);
  assert.equal(linkShortcutSection([YT], { mode: "sideload", native: undefined }), null);
  // a free Apple ID's suffixed bundle ID, with the original after it
  assert.ok(linkShortcutSection([`${YT}.ABCDE12345`, YT], { mode: "sideload", native }));
});

test("the row opens the share sheet; a refusal says so", async () => {
  const native = bridge({ opened: true });
  await linkShortcutSection([YT], { mode: "sideload", native }).rows[0].onClick();
  assert.deepEqual(native.calls, [["linkshortcut.add", { key: "open-in-youtube" }]]);
  const shown = [];
  const failing = bridge(new Error("missing: Open in YouTube isn't in this build"));
  await linkShortcutSection([YT], { mode: "sideload", native: failing, alert: async (a) => { shown.push(a); } }).rows[0].onClick();
  assert.equal(shown[0].title, "Couldn't Add Shortcut");
  assert.match(shown[0].message, /isn't in this build/);
});

test("the slot shows the group while the app is installed", () => {
  const slot = linkShortcutSlot([YT], { mode: "sideload", native: bridge({}) });
  assert.equal(slot.children.length, 0);
  slot.show(false);
  assert.equal(slot.children.length, 0);
  slot.show(true);
  assert.equal(slot.children.length, 1);
  slot.show(false);
  assert.equal(slot.children.length, 0);
  const other = linkShortcutSlot(["com.example.app"], { mode: "sideload", native: bridge({}) });
  other.show(true);
  assert.equal(other.children.length, 0);
});

test("both app pages carry it: the source's under Installed, the record's after its Installed section", () => {
  const src = readFileSync(new URL("./altstore.js", import.meta.url), "utf8");
  assert.match(src, /box\.onDraw\?\.\(box\.installed\)/);
  assert.match(src, /details\.append\(tracking\);\n[^\n]*\n\s*const linkSlot = linkShortcutSlot\(/);
  assert.match(src, /sections\.installed, \.\.\.\[linkShortcutSection\(/);
});
