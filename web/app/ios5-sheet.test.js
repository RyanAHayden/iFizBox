// F539: iOS 5 shares through the action sheet (ios5-sheet.css), not iOS 6's icon grid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./ios5-sheet.css", import.meta.url), "utf8");
const era = readFileSync(new URL("./era-css.js", import.meta.url), "utf8");

test("iOS 5 asks for the action share layout", () => {
  assert.match(css, /html\[data-style="ios5"\] \{ --share-layout: action; \}/);
});

test("the light sheet runs #878a92 to #60656f and the items show labels only", () => {
  assert.match(css, /\.action-sheet \{ background: linear-gradient\(#878a92, #60656f\)/);
  assert.match(css, /\.action-icon \{ display: none; \}/);
});

test("the apps load ios5-sheet.css", () => {
  assert.ok(era.includes('"ios5-sheet.css"'));
});
