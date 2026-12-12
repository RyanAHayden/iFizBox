// B646: sources.css hides `.source-row .cell-icon img:not(.loaded)` (opacity 0); the corner badge is never marked
// loaded, so altstore.css must out-rank that rule or Installed's badges stay invisible.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const spec = (sel) => {
  const n = (re) => (sel.match(re) ?? []).length;
  return [n(/#[\w-]+/g), n(/\.[\w-]+|:not\(\.[\w-]+\)|\[[^\]]+\]/g), n(/(^|[\s>+~])[a-z][\w-]*/g)];
};
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

test("the corner badge's visible rule out-ranks the fade-in rule of source rows", () => {
  const sources = readFileSync(new URL("./sources.css", import.meta.url), "utf8");
  const alt = readFileSync(new URL("./altstore.css", import.meta.url), "utf8");
  assert.match(sources, /\.source-row \.cell-icon img:not\(\.loaded\) \{ opacity: 0; \}/);
  const m = alt.match(/^(\.cell \.cell-icon > img\.app-corner-badge:not\(\.loaded\)) \{ opacity: 1; \}/m);
  assert.ok(m, "altstore.css keeps the badge visible while not .loaded");
  assert.ok(cmp(spec(m[1]), spec(".source-row .cell-icon img:not(.loaded)")) > 0);
});
