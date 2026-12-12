// F529: Mark as Not Installed asks first when iFizBox holds the app's signature (signing record).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toggleMarked, sectionMarkNotInstalled, FORGET_SIGNED_TITLE, MARK_NOT_INSTALLED_LABEL } from "./altstore-marks.js";
import { memoryAppStore } from "../core/installed.js";

const APP = { bundleIdentifier: "com.x.a", name: "A", sourceUrl: "https://s/apps.json", sourceName: "S",
  versions: [{ version: "2.0", downloadURL: "https://s/a.ipa" }] };
const PKG = { key: "alt:https://s/apps.json" };
const SIG = { bundleId: "com.x.a", name: "A", version: "2.0", expires: null };

const setup = (sig) => {
  const mem = memoryAppStore([{ id: "com.x.a", version: "2.0", key: PKG.key }]);
  const sheets = [];
  const forgot = [];
  return { mem, sheets, forgot,
    opts: (answer) => ({ store: async () => mem, signedOf: async () => sig, native: {},
      forget: async (r) => { forgot.push(r); await mem.remove("com.x.a"); },
      ask: async (o) => { sheets.push(o); return answer; } }) };
};

test("signed: a sheet with the short title and a red Mark as Not Installed; choosing it forgets", async () => {
  const t = setup(SIG);
  assert.equal(await toggleMarked(APP, PKG, null, t.opts(0)), false);
  assert.equal(t.sheets.length, 1);
  assert.equal(t.sheets[0].title, FORGET_SIGNED_TITLE);
  assert.deepEqual(t.sheets[0].buttons, [MARK_NOT_INSTALLED_LABEL]);
  assert.equal(t.sheets[0].destructive, 0);
  assert.equal(t.forgot.length, 1);
});

test("signed: Cancel keeps it marked, nothing forgotten", async () => {
  const t = setup(SIG);
  assert.ok(await toggleMarked(APP, PKG, null, t.opts(-1)));
  assert.equal(t.forgot.length, 0);
  assert.equal((await t.mem.all()).length, 1);
});

test("unsigned: no sheet", async () => {
  const t = setup(null);
  assert.equal(await toggleMarked(APP, PKG, null, t.opts(0)), false);
  assert.equal(t.sheets.length, 0);
  assert.equal(t.forgot.length, 1);
});

test("Modify's Mark as Not Installed row: signed asks, Cancel keeps it", async () => {
  const t = setup(SIG);
  assert.equal(await sectionMarkNotInstalled(APP, PKG, null, t.opts(-1)), false);
  assert.equal(t.sheets.length, 1);
  assert.equal(t.forgot.length, 0);
  const u = setup(null);
  assert.equal(await sectionMarkNotInstalled(APP, PKG, null, u.opts(-1)), true);
  assert.equal(u.sheets.length, 0);
});
