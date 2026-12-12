// B639: a dark cover (the run page's console, a photo) puts .dark-covered on <html> so iOS 5's silver strip goes black.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverDark } from "./nav/statusbar.js";

test("coverDark toggles html.dark-covered, last cover out removes it", () => {
  const set = new Set();
  globalThis.document = { documentElement: { classList: { toggle: (c, on) => (on ? set.add(c) : set.delete(c)) } } };
  const a = coverDark(), b = coverDark();
  assert.ok(set.has("dark-covered"));
  a(false); assert.ok(set.has("dark-covered"));
  b(false); assert.ok(!set.has("dark-covered"));
  delete globalThis.document;
});

test("ios5.css paints the strip black under .dark-covered", () => {
  assert.match(readFileSync(new URL("./ios5.css", import.meta.url), "utf8"), /ios5"\]\.dark-covered \.navbar::before \{ background: #000/);
});
