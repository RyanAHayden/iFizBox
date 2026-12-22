// B705: the scroll indicator is white on dark scrollers (the console, the dark theme), black on light ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { indicatorTone } from "./scroller.js";

const el = (inConsole) => ({ closest: (s) => (s === ".console" && inConsole ? {} : null) });
const root = (theme) => ({ getAttribute: (n) => (n === "data-theme" ? theme : null) });

test("a scroller inside the console is white, even in the light theme", () => {
  assert.equal(indicatorTone(el(true), root("light")), "white");
});

test("every scroller is white in the dark theme", () => {
  assert.equal(indicatorTone(el(false), root("dark")), "white");
});

test("a light page keeps UIScrollerIndicatorDefault", () => {
  assert.equal(indicatorTone(el(false), root("light")), "default");
  assert.equal(indicatorTone(null, root(null)), "default");
});

test("ios6.css: .white is white at 50% with no ring; the install log is a scroller we draw", () => {
  const css = readFileSync(new URL("../ios6.css", import.meta.url), "utf8");
  assert.match(css, /\.scroll-indicator\.white\s*\{[^}]*--scroll-thumb:\s*rgba\(255,255,255,\.5\)/);
  const js = readFileSync(new URL("./progress.js", import.meta.url), "utf8");
  assert.match(js, /progress-scroll"\);\s*scroll\.setAttribute\("data-scroller"/);
});
