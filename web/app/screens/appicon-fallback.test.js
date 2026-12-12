// B595: an app icon with no picture (or one not loaded, or failed) shows the section icon, never a letter tile.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { header, libraryGroup } from "./myipas.js";
import { appIconFallback } from "../core/sectionicons.js";
import { withDocument } from "../fakes.test-helper.js";

const ENTRY = { file: "Delta 1.5.ipa", name: "Delta", version: "1.5", bundleId: "com.x.delta", size: 1024 };

test("B595: appIconFallback: the category's section icon, else unknown.png", () => {
  assert.equal(appIconFallback("Games"), "icons/sections/Games.png");
  assert.equal(appIconFallback(""), "icons/sections/unknown.png");
  assert.equal(appIconFallback("Nothing Cydia Knows"), "icons/sections/unknown.png");
});

test("B595: the My IPAs header icon has no letter and draws the unknown section icon under the picture", () => withDocument(() => {
  const icon = header(ENTRY, { isSite: false }).querySelector(".alt-app-icon");
  assert.equal(icon.querySelector(".pkg-letter"), null, "no letter tile");
  assert.match(icon.style.backgroundImage ?? "", /icons\/sections\/unknown\.png/);
}));

test("B595: a My IPAs list cell has no letter, the unknown section icon instead", () => withDocument(() => {
  const g = libraryGroup([{ file: "Delta.ipa", name: "Delta", bundleId: "com.x.delta", version: "1.5", size: 1, signed: null }],
    { site: false, jailbreak: false, installed: {} });
  const cell = g.el.querySelectorAll(".cell-icon")[0];
  assert.equal(cell.textContent, "", "no letter");
  // the fake style drops custom properties: the row's data is read from the source
  const src = readFileSync(new URL("./myipas.js", import.meta.url), "utf8");
  assert.match(src, /icon: \{ text: "", color: appIconBackground\(\) \}/);
}));

test("B595: AltStore app page headers draw no pkg-letter", () => {
  const alt = readFileSync(new URL("./altstore.js", import.meta.url), "utf8");
  assert.equal(alt.includes('"pkg-letter"'), false);
});
