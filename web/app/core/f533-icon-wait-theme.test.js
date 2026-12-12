// F533: while Settings > Theme's pages are open, picks send no app.icon; leaving them sends the final state once.
import test from "node:test";
import assert from "node:assert/strict";

test("icon picks on the Theme pages wait until Theme is left", async () => {
  const calls = [];
  globalThis.ifizboxNative = { mode: "jailbreak", call: (m, p) => { if (m === "app.icon") calls.push(p); return Promise.resolve({}); } };
  try {
    const { applyTheme, settings } = await import("../screens/settings.js");
    const { resetTold } = await import("../appicon.js");
    resetTold();
    const doc = { documentElement: { dataset: {} }, querySelectorAll: () => [] };
    const win = { matchMedia: () => ({ matches: false }), location: { hash: "" } };
    applyTheme(doc, win); // launch: told
    assert.equal(calls.length, 1);
    win.location.hash = "#/home/settings/theme";
    const pick = (k, v) => { settings.set(k, v); applyTheme(doc, win); };
    pick("iconMatch", false);
    pick("lightIcon", "glass");
    win.location.hash = "#/home/settings/theme/appIcon";
    pick("lightIcon", "ios13");
    pick("darkIcon", "clear");
    assert.equal(calls.length, 1, "no sends on the Theme pages");
    win.location.hash = "#/home/settings";
    applyTheme(doc, win);
    assert.equal(calls.length, 2, "one send on leaving");
    assert.equal(calls[1].light, "ios13");
    applyTheme(doc, win);
    assert.equal(calls.length, 2);
    // in and out with nothing changed: none
    win.location.hash = "#/home/settings/theme";
    applyTheme(doc, win);
    win.location.hash = "#/home/settings";
    applyTheme(doc, win);
    assert.equal(calls.length, 2);
    // back from the background on a Theme page: forced
    win.location.hash = "#/home/settings/theme";
    pick("lightIcon", "classic");
    assert.equal(calls.length, 2);
    applyTheme(doc, win, true);
    assert.equal(calls.length, 3);
    resetTold();
  } finally {
    delete globalThis.ifizboxNative;
  }
});
