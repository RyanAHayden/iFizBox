// node --test web/app/altstore-css.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./altstore.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// B746: the badge's z-index (2) beat the sticky section header's (1). Every icon that wears one is its own stacking
// context, so the badge only stacks against that icon's own picture.
test("an icon with a corner badge keeps the badge's stacking to itself", () => {
  const isolated = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => /isolation:\s*isolate/.test(m[2]))
    .flatMap((m) => m[1].split(",").map((s) => s.trim()));
  assert.ok(isolated.includes(".cell-icon:has(> .app-corner-badge)"), "list row icons");
  assert.ok(isolated.includes(".store-icon:has(> .app-corner-badge)"), "app page header icon");
});
