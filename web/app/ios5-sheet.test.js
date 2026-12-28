// F539, B767b: iOS 5 shares through iOS 6's icon grid (the share page), with ios5-sheet.css's action sheet colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./ios5-sheet.css", import.meta.url), "utf8");
const era = readFileSync(new URL("./era-css.js", import.meta.url), "utf8");
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

test("iOS 5 keeps the share grid: no action share layout, no icons hidden in action sheets", () => {
  assert.doesNotMatch(rules, /--share-layout/);
  assert.doesNotMatch(rules, /has-icon/);
});

test("the light action sheet runs #878a92 to #60656f", () => {
  assert.match(rules, /\.action-sheet \{ background: linear-gradient\(#878a92, #60656f\)/);
});

test("the apps load ios5-sheet.css", () => {
  assert.ok(era.includes('"ios5-sheet.css"'));
});
