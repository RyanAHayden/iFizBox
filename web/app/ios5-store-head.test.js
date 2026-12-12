// B627: iOS 5's package page header is dark (the kit's dark grey), in light and dark themes; only for the ios5 style.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("./ios5-store-head.css", import.meta.url), "utf8");

test("iOS 5 store header: dark grey, light text, scoped to ios5", () => {
  assert.match(css, /html\[data-style="ios5"\] \.store-head \{[^}]*linear-gradient\(#454b53, #2b313b\)/);
  assert.match(css, /--i5-dk-store-head: linear-gradient\(#2b313b, #000\)/);
  assert.match(css, /html\[data-style="ios5"\]\[data-theme="dark"\] \.store-head \{ background: var\(--i5-dk-store-head\)/);
  assert.match(css, /\.store-head \{[^}]*--text: #fff/);
});
