import { test } from "node:test";
import assert from "node:assert/strict";
import { stray } from "./nav/noselect.js";

const el = (closestHit) => ({ nodeType: 1, closest: () => closestHit });
const sel = (a, f, collapsed = false) => ({ rangeCount: 1, isCollapsed: collapsed, anchorNode: a, focusNode: f });

test("a range selection on chrome is stray", () => {
  assert.equal(stray(sel(el(null), el(null)), null), true);
});
test("a collapsed or empty selection is left alone", () => {
  assert.equal(stray(sel(el(null), el(null), true), null), false);
  assert.equal(stray({ rangeCount: 0 }, null), false);
});
test("a selection inside a text field is left alone", () => {
  assert.equal(stray(sel(el({}), el({})), null), false);
  assert.equal(stray(sel(el(null), el(null)), { tagName: "INPUT" }), false);
});
test("a selection reaching from a field into chrome is stray", () => {
  assert.equal(stray(sel(el({}), el(null)), null), true);
});
