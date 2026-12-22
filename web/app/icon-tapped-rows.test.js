// B699: a package list row (All Packages, a source's list, Changes, Search) hands its picture to the page it opens,
// like nav/ui.js grouped() rows do (B691), so the loading skeleton's big icon box has the icon in its first frame.
import { test } from "node:test";
import assert from "node:assert/strict";

function fakeEl(tag) {
  const listeners = {};
  const e = {
    tag, children: [], dataset: {}, style: { setProperty() {} }, listeners,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    append(...k) { e.children.push(...k); }, prepend(...k) { e.children.unshift(...k); },
    before() {}, after() {}, remove() {}, setAttribute() {}, removeAttribute() {},
    addEventListener(t, f) { (listeners[t] ||= []).push(f); },
    get firstChild() { return e.children[0] ?? null; }, get lastChild() { return e.children.at(-1) ?? null; },
  };
  return e;
}
globalThis.document = { createElement: fakeEl, createTextNode: (t) => ({ textContent: t }) };

const { createRow } = await import("./screens/browse.js");
const { markIconSeen, forgetIcons, tappedIcon, rememberTappedIcon } = await import("./icon-fade.js");

test("tapping a package row remembers its loaded icon for the page it opens", async () => {
  forgetIcons();
  rememberTappedIcon(null);
  const row = createRow();
  const src = "https://x.test/clip.png";
  row._.img.currentSrc = src;
  markIconSeen(src);
  assert.equal(tappedIcon(), null);
  for (const f of row._.a.listeners.click ?? []) f({});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(tappedIcon(), src);
});
