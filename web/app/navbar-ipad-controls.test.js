// B757: iPadOS's window controls sit over the top left of an app in a window. The app says how much room they take
// (native/Sources/App.swift, --window-controls on <html>); the left column of the nav bar and of a sheet's bar starts
// past it. Checked on the simulator with tools/sim-sweep.sh --presets ipad-pro-13; this keeps the two ends agreeing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("./style.css").replace(/\/\*[\s\S]*?\*\//g, "");
const swift = read("../../native/Sources/App.swift");

test("the nav bar's and a sheet bar's left buttons start past the window controls", () => {
  const rule = css.match(/\.nav-left,\s*\.sheet-left\s*\{([^}]*)\}/);
  assert.ok(rule, "a rule for .nav-left and .sheet-left");
  assert.match(rule[1], /padding-left:\s*var\(--controls-pad\)/);
  // the bar's own left padding already covers part of the way; 0 where there are no controls (--window-controls unset)
  assert.match(css, /--controls-pad:\s*max\(0px,\s*var\(--window-controls,\s*0px\)\s*-\s*max\(5px,\s*env\(safe-area-inset-left\)\)\)/);
});

test("a long title leaves the shifted button its room", () => {
  const caps = [...css.matchAll(/\.nav-title\s*\{[^}]*max-width:\s*([^;]+);/g)].map((m) => m[1]);
  assert.equal(caps.length, 3);
  for (const cap of caps) assert.ok(cap.includes("2 * var(--controls-pad)"), cap);
});

test("the app reports the controls' room from UIKit's corner-adapted safe area, on every layout", () => {
  assert.ok(swift.includes("setProperty('--window-controls'"));
  assert.match(swift, /edgeInsets\(for: \.safeArea\(cornerAdaptation: \.horizontal\)\)/);
  assert.match(swift, /override func viewDidLayoutSubviews\(\)\s*\{[^}]*sendControls\(\)/);
});
