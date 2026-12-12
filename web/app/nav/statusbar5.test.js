// B619: with iOS's status bar hidden in the iOS 5 era, UIKit sends no status bar tap, so the app's own silver bar
// takes it: a tap on #sb5 scrolls the page on top to the top, as iOS's bar does in the other eras.
import test from "node:test";
import assert from "node:assert/strict";
import { barTap, batteryLook } from "./statusbar5.js";

test("F564: battery level scales the fill and the text; the plug follows the state", () => {
  assert.deepEqual(batteryLook(1, "full"), { text: "100%", width: 18, plug: true });
  assert.deepEqual(batteryLook(0.5, "unplugged"), { text: "50%", width: 9, plug: false });
  assert.deepEqual(batteryLook(0.2, "charging"), { text: "20%", width: 3.6, plug: true });
  assert.equal(batteryLook(0.004, "unplugged").width, 0);
  assert.equal(batteryLook(0.01, "unplugged").width, 1);
});

test("F564: unknown level (simulator, -1) keeps the fixed 100 % charging look", () => {
  assert.deepEqual(batteryLook(-1, "unknown"), { text: "100%", width: 18, plug: true });
});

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
