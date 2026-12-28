// B747: the Filter button is blue while filters are on (.scope-filter.selected), the blue its panel's Done has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// [selectors, body] of every rule, comments stripped.
const rules = (file) => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
  .split("}").map((r) => r.split("{")).filter((r) => r.length === 2)
  .map(([s, body]) => [s.split(/,(?![^(]*\))/).map((x) => x.trim()), body]);
const bodies = (file, selector) => rules(file).filter(([s]) => s.includes(selector)).map(([, b]) => b).join(" ");

const DARK = 'html[data-theme="dark"] ';

test("iOS 6 and 5: a Filter that is on wears Done's blue, light and dark, resting and held", () => {
  for (const theme of ["", DARK]) {
    assert.match(bodies("./packages.css", `${theme}.scope-filter.selected`), /background: var\(--scope-done\);/, theme);
    assert.match(bodies("./packages.css", `${theme}.scope-filter.selected:active`), /background: var\(--scope-done-pressed\);/, theme);
  }
  // No later rule gives it the pressed segments' grey-blue back.
  for (const [sels, body] of rules("./packages.css")) {
    if (sels.some((s) => /\.scope-filter\.selected(:active)?$/.test(s))) assert.doesNotMatch(body, /--scope-seg-selected|--dk-btn/, sels.join());
  }
});

test("iOS 5 dark: its gloss leaves the blue Filter and Done alone", () => {
  for (const [sels] of rules("./ios5-buttons.css")) {
    for (const s of sels.filter((x) => x.includes(".scope-filter"))) {
      for (const cls of [".done", ".selected"]) assert.ok(s.includes(`:not(${cls})`), `${s} paints over ${cls}`);
    }
  }
});

test("iOS 7, 13, 26: a Filter that is on is filled with the era's blue", () => {
  for (const [era, n] of [["ios7", 7], ["ios13", 13], ["ios26", 26]]) {
    const body = bodies(`./${era}.css`, `html[data-style="${era}"][data-theme] .scope-filter.selected`);
    const background = [...body.matchAll(/background: ([^;]+);/g)].at(-1)?.[1];
    assert.equal(background, `var(--i${n}-tint)`, era);
  }
});

test("Metal's dark button text does not land on the blue Filter", () => {
  const css = readFileSync(new URL("./palettes.css", import.meta.url), "utf8");
  assert.match(css, /data-palette="metal"\] :is\([^{]*\.scope-filter:not\(\.done\):not\(\.selected\)/);
});
