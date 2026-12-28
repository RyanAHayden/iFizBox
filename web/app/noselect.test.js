import { test } from "node:test";
import assert from "node:assert/strict";
import { stray, installNoSelect } from "./nav/noselect.js";

const el = (closestHit) => ({ nodeType: 1, closest: () => closestHit });

// B748: iOS's magnifier and callout come from the web view's text gestures, which page CSS can't stop on a
// tap-and-hold; the app's shell has them on only while the finger is on a field or selectable text.
test("the app's text gestures are off except on a field or selectable text", () => {
  const on = {}, sent = [];
  const doc = { addEventListener: (type, f) => { on[type] = f; } };
  installNoSelect(doc, { postMessage: (m) => { sent.push([m.method, m.params.on]); } });
  const touch = (target) => on.touchstart({ target });
  const calls = () => sent.splice(0);
  assert.deepEqual(calls(), [["text.gestures", false]], "off from the start, also after a reload");
  touch(el(null)); // a tab, a row
  assert.deepEqual(calls(), []);
  touch(el({})); // a text field
  assert.deepEqual(calls(), [["text.gestures", true]]);
  touch(el({}));
  assert.deepEqual(calls(), [], "only changes are sent");
  touch(el(null)); // a tab while the field still has focus
  assert.deepEqual(calls(), [["text.gestures", false]]);
  on.focusin({ target: el({}) }); // a field focused from script (Search's reselect)
  assert.deepEqual(calls(), [["text.gestures", true]]);
});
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
