// B669: Installed drew each row's category badge over the app's whole icon. Theme's preview linked sources.css a second
// time, after altstore.css, and its full-size row image rule then tied with the badge's 15px rule and won by order.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadStyle } from "./nav/motion.js";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const spec = (sel) => {
  const n = (re) => (sel.match(re) ?? []).length;
  return [n(/#[\w-]+/g), n(/\.[\w-]+|\[[^\]]+\]/g), n(/(^|[\s>+~])[a-z][\w-]*/g)];
};
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

test("B669: the small badge rule out-ranks every full-size row image rule, whichever sheet comes last", () => {
  const rules = [...read("./altstore.css").matchAll(/([^{}]+)\{([^}]*width: 15px; height: 15px[^}]*)\}/g)];
  const best = rules.flatMap((r) => r[1].split(",")).map((s) => s.trim()).filter((s) => s.endsWith("img.app-corner-badge"))
    .map(spec).sort(cmp).at(-1);
  assert.ok(best, "altstore.css sizes the badge");
  let found = 0;
  for (const f of ["sources", "packages", "home"]) {
    for (const r of read(`./${f}.css`).matchAll(/^(\.[\w-]+ \.cell-icon img)\s*\{[^}]*width: 100%[^}]*\}/gm)) {
      found++;
      assert.ok(cmp(best, spec(r[1])) > 0, `${f}.css: ${r[1]}`);
    }
  }
  assert.ok(found > 0);
});

test("B669: loadStyle does not link a sheet the page already links", () => {
  const added = [];
  const linked = [{ href: new URL("./sources.css", import.meta.url).href }];
  globalThis.document = { head: { append: (n) => added.push(n) }, createElement: () => ({}), querySelectorAll: () => linked };
  try {
    loadStyle("sources.css");
    loadStyle("appicon.css");
    assert.deepEqual(added.map((n) => n.href.split("/").pop()), ["appicon.css"]);
  } finally { delete globalThis.document; }
});
