// B691: the picture of the row just tapped (already loaded) is what a loading skeleton's big icon box shows.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.document = { createElement: () => ({}) };
const { markIconSeen, forgetIcons, rememberTappedIcon, tappedIcon } = await import("./icon-fade.js");

test("a tapped row's seen picture is offered for 2 s, an unseen or stale one is not", () => {
  forgetIcons();
  const src = "https://x.test/delta.png";
  rememberTappedIcon(src, 1000);
  assert.equal(tappedIcon(1500), null, "not seen yet: no picture to show");
  markIconSeen(src);
  assert.equal(tappedIcon(1500), src);
  assert.equal(tappedIcon(3500), null, "a stale tap is not this page's row");
  rememberTappedIcon(null);
  assert.equal(tappedIcon(), null);
});
