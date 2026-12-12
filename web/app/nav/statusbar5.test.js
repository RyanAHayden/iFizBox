// B619: with iOS's status bar hidden in the iOS 5 era, UIKit sends no status bar tap, so the app's own silver bar
// takes it: a tap on #sb5 scrolls the page on top to the top, as iOS's bar does in the other eras.
import test from "node:test";
import assert from "node:assert/strict";
import { barTap } from "./statusbar5.js";

test("a tap on the silver bar runs the scroll to top once", () => {
  const listeners = {};
  const bar = { addEventListener: (type, fn) => { listeners[type] = fn; } };
  let n = 0;
  barTap(bar, () => { n++; });
  assert.equal(typeof listeners.click, "function");
  listeners.click({ preventDefault() {} });
  assert.equal(n, 1);
});

test("no handler given: the bar takes no tap", () => {
  const bar = { addEventListener: () => assert.fail("listened") };
  barTap(bar, undefined);
});
