// B657: Mark as Not Installed also clears the app's saved Add Tweaks list, when the held forget lands (not while Undo can bring it back).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toggleMarked, flushHeldForgets, cancelHeldForget, forgetHeld } from "./altstore-marks.js";
import { savedTweaks, saveTweaks } from "./tweaks.js";
import { memoryAppStore } from "../core/installed.js";
import { memoryIpaStore } from "../core/myipas.js";

const APP = { bundleIdentifier: "com.x.ish", name: "iSH", sourceUrl: "https://s/apps.json", sourceName: "S",
  versions: [{ version: "2.0", downloadURL: "https://s/a.ipa" }] };
const SIG = { bundleId: "com.x.ish.TEAM", originalBundleId: "com.x.ish", name: "iSH", version: "2.0", expires: null };
const kept = [{ name: "kbd_1.0.deb", data: new Uint8Array([1]) }];

async function setup() {
  const mem = memoryAppStore([{ id: "com.x.ish", version: "2.0", key: "alt:https://s/apps.json" }]);
  const tw = memoryIpaStore();
  const tweakStore = async () => tw;
  await saveTweaks("com.x.ish", kept, { store: tweakStore });
  await saveTweaks("com.x.ish.TEAM", kept, { store: tweakStore });
  const body = { isConnected: true };
  const opts = { store: async () => mem, signedOf: async () => SIG, native: {}, body, tweakStore,
    forget: async () => { await mem.remove("com.x.ish"); }, ask: async () => 0 };
  return { opts, body, tweakStore };
}

test("a flushed forget leaves the saved tweaks empty, under both IDs", async () => {
  const { opts, body, tweakStore } = await setup();
  assert.equal(await toggleMarked(APP, null, null, opts), false);
  assert.ok(forgetHeld(APP.bundleIdentifier));
  assert.equal((await savedTweaks("com.x.ish", { store: tweakStore })).length, 1, "kept while held");
  body.isConnected = false;
  await flushHeldForgets();
  assert.equal((await savedTweaks("com.x.ish", { store: tweakStore })).length, 0);
  assert.equal((await savedTweaks("com.x.ish.TEAM", { store: tweakStore })).length, 0);
});

test("an undone forget keeps the saved tweaks", async () => {
  const { opts, body, tweakStore } = await setup();
  await toggleMarked(APP, null, null, opts);
  assert.equal(cancelHeldForget(APP.bundleIdentifier), true);
  body.isConnected = false;
  await flushHeldForgets();
  assert.equal((await savedTweaks("com.x.ish", { store: tweakStore })).length, 1);
  assert.equal((await savedTweaks("com.x.ish.TEAM", { store: tweakStore })).length, 1);
});
