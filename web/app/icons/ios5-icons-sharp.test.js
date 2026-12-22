// B706: WebKit draws an SVG <img> that uses an SVG <filter> at 1x and stretches it (blurry badges at 3x), so no shipped
// iOS 5 section icon may use one; tools/flatten-ios5-icons.py turns the filtered sources into a picture-holding SVG.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dirs = ["sections/ios5", "sections/ios5/purposes"].map((d) => new URL(`./${d}/`, import.meta.url));

test("no iOS 5 section or purpose icon uses an SVG filter", () => {
  let n = 0;
  for (const dir of dirs) for (const f of readdirSync(dir).filter((x) => x.endsWith(".svg"))) {
    n++;
    assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /<filter|filter=/, f);
  }
  assert.ok(n > 40);
});
