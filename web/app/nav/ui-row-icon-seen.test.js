// B637: a list row's picture (nav/ui.js grouped(), e.g. the AltStore source page's apps) counts as seen once it
// loads, so the app page opened from the row starts with that picture at once (icon-fade.js), no placeholder pop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "./fakedom.test-helper.js";

globalThis.document = fakeDocument();
const { grouped } = await import("./ui.js");
const { iconSeen, forgetIcons } = await import("../icon-fade.js");

function rowImg(src) {
  const frag = grouped([{ rows: [{ label: "Delta", icon: { cls: "alt-app-icon", src } }] }]);
  const found = [];
  const walk = (n) => { if (n.tagName?.toLowerCase() === "img") found.push(n); (n.children ?? n.childNodes ?? []).forEach(walk); };
  walk(frag);
  return found[0];
}

test("a row's picture that loaded counts as seen", async () => {
  forgetIcons();
  const src = "https://x.test/delta.png";
  const img = rowImg(src);
  assert.ok(img, "the row has its picture");
  assert.equal(iconSeen(src), false, "not before it loads");
  img.onload();
  await import("../icon-fade.js"); await new Promise((r) => setImmediate(r)); // the row marks it through a lazy import
  assert.equal(iconSeen(src), true);
});
