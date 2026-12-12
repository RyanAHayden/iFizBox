// B632a: iOS 5 in a dark theme keeps iOS 5's hard-split gloss on its buttons (a stop pair at the same 50% place),
// recoloured only by the dark palette; the light styles' own hard-split gradients stay.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("./ios5-buttons.css", import.meta.url), "utf8");

function rule(sel) {
  const i = css.indexOf(sel);
  assert.ok(i >= 0, sel);
  return css.slice(i, css.indexOf("}", i));
}

test("iOS 5 gradient tokens are hard-split (two stops at 50%)", () => {
  for (const t of ["i5-light", "i5-dark", "i5-red", "i5-blue", "i5-pressed", "i5-dk-gloss", "i5-dk-gloss-pressed"]) {
    const m = new RegExp(`--${t}: (linear-gradient\\([^;]*\\));`).exec(css);
    assert.ok(m, t);
    assert.equal((m[1].match(/ 50%/g) || []).length, 2, t); // a stop pair at the same place is the hard split
  }
});

test("dark iOS 5: bar buttons, segments, Cancel and row buttons lay the gloss over the palette's fill", () => {
  const sel = 'html[data-style="ios5"][data-theme="dark"]';
  for (const s of [".bar-button:not(.back):not(.done),", ".store-segment:not(.selected) {", ".rec-add {"]) {
    assert.match(rule(`${sel} ${s}`), /var\(--i5-dk-gloss\), var\(--dk-(btn|seg)\)/, s);
  }
  assert.match(rule(`${sel} .bar-button:not(.back):not(.done):active,`), /var\(--i5-dk-gloss-pressed\), var\(--dk-btn-pressed\)/);
  assert.match(rule(`${sel} .store-segment:active:not(.selected)`), /var\(--i5-dk-gloss-pressed\), var\(--dk-seg-pressed\)/);
});

test("dark iOS 5 action sheet and row buttons keep the hard-split fills", () => {
  assert.match(css, /\[data-theme="dark"\] \.action-button\.cancel:not\(:active\):not\(\.is-pressed\) \{\s*background: var\(--i5-dark\)/);
  assert.match(css, /\[data-theme="dark"\] \.action-button:not\(\.cancel\)[^{]*\{\s*background: var\(--i5-light\)/);
  assert.match(css, /\.price-btn:not\(:disabled\):not\(\.added\) \{[^}]*var\(--i5-blue\)/);
});
