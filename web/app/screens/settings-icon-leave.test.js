// F579: leaving an icon choice page (Theme > App Icon > Light/Dark) sends app.icon once with the final pick; the theme
// lists keep holding it. Own file: the settings store takes its mode (sideload build) when it is first imported.
import { test } from "node:test";
import assert from "node:assert/strict";

const calls = [];
globalThis.ifizboxNative = { mode: "sideload", call: (method, params) => { calls.push([method, params]); return Promise.resolve(null); } };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: (() => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
})() });
const { applyTheme, onIconChoicePage } = await import("./settings.js");
const { settings } = await import("../settings-store.js");

test("onIconChoicePage: only theme/lightIcon and theme/darkIcon", () => {
  const r = (...path) => ({ tab: "home", path: ["settings", ...path] });
  assert.equal(onIconChoicePage(r("theme", "lightIcon")), true);
  assert.equal(onIconChoicePage(r("theme", "darkIcon")), true);
  assert.equal(onIconChoicePage(r("theme", "appicon")), false);
  assert.equal(onIconChoicePage(r("theme", "lightTheme")), false);
  assert.equal(onIconChoicePage(r("general")), false);
});

test("leaving an icon choice page sends app.icon once; the theme lists do not", () => {
  const win = { matchMedia: () => ({ matches: false }), location: { hash: "#/home/settings" } };
  const doc = { documentElement: { dataset: {} }, querySelectorAll: () => [] };
  settings.set("appearance", "light");
  applyTheme(doc, win); // launch tells whatever is open
  const icons = () => calls.filter(([m]) => m === "app.icon").length;
  const at = (hash) => { win.location.hash = hash; applyTheme(doc, win); return icons(); };
  const base = at("#/home/settings/theme");
  assert.ok(base >= 1, "launch sent");
  settings.set("iconMatch", false);
  settings.set("lightIcon", "sepia");
  assert.equal(at("#/home/settings/theme/lightIcon"), base); // on the page: held
  assert.equal(at("#/home/settings/theme/lightIcon"), base);
  assert.equal(at("#/home/settings/theme/appicon"), base + 1); // left it: sent once
  assert.equal(at("#/home/settings/theme"), base + 1); // nothing changed since
  settings.set("darkTheme", "oled");
  assert.equal(at("#/home/settings/theme/darkTheme"), base + 1); // a list: held
  assert.equal(at("#/home/settings/theme"), base + 1);
});
