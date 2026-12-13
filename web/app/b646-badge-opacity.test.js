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

// B651: row rules (`.source-row .cell-icon img { background: #fff }` and kin) must not paint a white square behind the badge.
test("the corner badge has no background, out-ranking every row rule that fills icon images", () => {
  const alt = readFileSync(new URL("./altstore.css", import.meta.url), "utf8");
  const m = alt.match(/^(\.cell \.cell-icon > img\.app-corner-badge) \{ background: none; \}/m);
  assert.ok(m, "altstore.css clears the badge background");
  let found = 0;
  for (const f of ["sources", "myipas", "tweaks", "home", "packages"]) {
    const css = readFileSync(new URL(`./${f}.css`, import.meta.url), "utf8");
    for (const r of css.matchAll(/^([^{}\n]*\.cell-icon img)\s*\{([^}]*)\}/gm)) {
      if (!/background:\s*#fff/.test(r[2])) continue;
      found++;
      assert.ok(cmp(spec(m[1]), spec(r[1].trim())) > 0, `${f}.css: ${r[1]}`);
    }
  }
  assert.ok(found > 0);
});

test("the corner badge's visible rule out-ranks the fade-in rule of source rows", () => {
  const sources = readFileSync(new URL("./sources.css", import.meta.url), "utf8");
  const alt = readFileSync(new URL("./altstore.css", import.meta.url), "utf8");
  assert.match(sources, /\.source-row \.cell-icon img:not\(\.loaded\) \{ opacity: 0; \}/);
  const m = alt.match(/^(\.cell \.cell-icon > img\.app-corner-badge:not\(\.loaded\)) \{ opacity: 1; \}/m);
  assert.ok(m, "altstore.css keeps the badge visible while not .loaded");
  assert.ok(cmp(spec(m[1]), spec(".source-row .cell-icon img:not(.loaded)")) > 0);
});
