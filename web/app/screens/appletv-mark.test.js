// F659: Mark as Installed on Apple TV.
import { test } from "node:test";
import assert from "node:assert/strict";
import { markGroup, markOnTv, markState, MARK_LABEL, tvVersions, UNMARK_LABEL, unmarkOnTv } from "./appletv-mark.js";
import { dueToResign, installedOn, installOnTv,readState, resignable, sendApp, tvUpgrades, writeState } from "./appletv.js";
import { tvReminders } from "../core/tvreminders.js";

const rows = [{ id: "stremio", bundle: "com.stremio.tv", name: "Stremio", version: "2.2.0", tvos: true, tv: "2.2.0" }];
const versions = [{ version: "3", downloadURL: "https://x/ios.ipa" }, { version: "2.1.2", platform: "tvos", downloadURL: "https://x/a.ipa" },
  { version: "2.2.0", platform: "tvos", downloadURL: "https://x/b.ipa" }];
const app = { name: "Stremio", bundleId: "com.stremio.tv", row: { id: "stremio", key: "k" }, versions: async () => versions };
const DEN = { id: "a", name: "Den" }, BED = { id: "b", name: "Bedroom" };

function setup({ tvs = [DEN], apps = {}, pick = 1, tap = 0 } = {}) {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  writeState((s) => { s.tvs = tvs; s.apps = apps; }, storage);
  const asked = [];
  const deps = { storage, rows: async () => rows,
    alert: async (o) => { asked.push(o.buttons); return { index: tap }; },
    sheet: async (o) => { asked.push(o.buttons); return pick; } };
  return { storage, deps, asked };
}
const on = (storage, id = "a") => installedOn(readState(storage).apps[id], readState(storage).installs[id], rows);

test("the version is the one the TV reports, with no question", async () => {
  const { storage, deps, asked } = setup({ apps: { a: [{ bundleID: "com.stremio.tv", version: "2.1.0" }] } });
  const record = await markOnTv(app, deps);
  assert.deepEqual(record, { originalBundleId: "com.stremio.tv", name: "Stremio", version: "2.1.0", expires: null,
    id: "stremio", key: "k", marked: true });
  assert.deepEqual(asked, []);
  assert.deepEqual(on(storage).map((a) => [a.version, a.update, a.unseen]), [["2.1.0", true, false]]);
});

test("else the version is picked from the tvOS ones; Cancel marks nothing", async () => {
  assert.deepEqual(tvVersions(versions), ["2.2.0", "2.1.2"]);
  const cancel = setup({ pick: -1 });
  assert.equal(await markOnTv(app, cancel.deps), null);
  assert.deepEqual(readState(cancel.storage).installs, {});
  const { storage, deps, asked } = setup();
  assert.equal((await markOnTv(app, deps)).version, "2.1.2");
  assert.deepEqual(asked, [["2.2.0", "2.1.2"]]);
});

test("a marked app the TV doesn't report is on its page, in Home's count and in Changes, and never re-signed", async () => {
  const { storage, deps } = setup({ apps: { a: [] } });
  await markOnTv(app, deps);
  const state = readState(storage);
  assert.deepEqual(on(storage).map((a) => [a.name, a.version, a.update, a.unseen]), [["Stremio", "2.1.2", true, true]]);
  assert.equal(state.updates.a, 1);
  assert.deepEqual(tvUpgrades(state, rows).map((t) => [t.name, t.rows.map((r) => r.short)]), [["Den", ["2.1.2 installed on Den"]]]);
  assert.deepEqual(resignable(state.apps.a, state.installs.a), []);
  assert.deepEqual(resignable(undefined, state.installs.a), []);
  assert.deepEqual(dueToResign(undefined, { x: { marked: true, expires: "2000-01-01T00:00:00Z" } }), []);
  assert.deepEqual(tvReminders(state, { days: 2, href: () => "" }), []);
});

test("unmark takes it off again", async () => {
  const { storage, deps } = setup();
  await markOnTv(app, deps);
  assert.deepEqual(await unmarkOnTv(app, deps), DEN);
  assert.deepEqual(on(storage), []);
  assert.equal(readState(storage).updates.a, 0);
});

test("several TVs: it asks which, and offers both rows once one is marked", async () => {
  const { storage, deps, asked } = setup({ tvs: [DEN, BED], tap: 1 });
  await markOnTv(app, deps);
  assert.deepEqual(asked[0], ["Den", "Bedroom", "Cancel"]);
  assert.deepEqual(Object.keys(readState(storage).installs), ["b"]);
  const group = markGroup(readState(storage), app.bundleId, {});
  assert.deepEqual(group.rows.map((r) => r.label), [MARK_LABEL, UNMARK_LABEL]);
  assert.equal(group.footer, "Its updates are offered on Bedroom.");
});

test("a TV-only app's unlabelled older versions can be picked", () => {
  const older = [...versions.slice(1), { version: "2.0", downloadURL: "https://x/old.ipa" }];
  assert.deepEqual(tvVersions(older), ["2.2.0", "2.1.2"]);
  assert.deepEqual(tvVersions(older, true), ["2.2.0", "2.1.2", "2.0"]);
});

test("Install over a marked copy at the same version installs, not Up to Date", async () => {
  const { storage, deps } = setup({ apps: { a: [{ bundleID: "com.stremio.tv", version: "2.2.0" }] } });
  await markOnTv(app, deps);
  const calls = [];
  const send = { storage, native: { call: async () => ({ identity: {} }) },
    library: async (method) => (method === "add" ? { file: "new.ipa" } : {}),
    history: async () => ({ versions }), alert: async () => assert.fail("asked"),
    tvs: { list: async () => [DEN], apps: async () => [{ bundleID: "com.stremio.tv", version: "2.2.0" }],
      sign: async () => ({ path: "/s.ipa" }), install: async () => { calls.push("install"); } } };
  assert.ok(await installOnTv({ ...app, version: "2.2.0" }, send, (_, [a], done, one) => one(DEN, a, () => {})));
  assert.deepEqual(calls, ["install"]);
  assert.equal(readState(storage).installs.a["com.stremio.tv"].marked, undefined);
});

test("the row: none with no TV or a copy iFizBox installed that the TV has; a deleted copy can be marked", async () => {
  assert.equal(markGroup(readState(setup({ tvs: [] }).storage), app.bundleId, {}), null);
  const { storage, deps } = setup({ apps: { a: [{ bundleID: "com.stremio.tv.T", version: "2.2.0" }] } });
  writeState((s) => { s.installs.a = { "com.stremio.tv.T": { originalBundleId: "com.stremio.tv", file: "f.ipa" } }; }, storage);
  assert.equal(markGroup(readState(storage), app.bundleId, {}), null);
  writeState((s) => { s.apps.a = []; }, storage);
  assert.deepEqual(markState(readState(storage), app.bundleId).markable, [DEN]);
  await markOnTv(app, deps);
  assert.deepEqual(Object.keys(readState(storage).installs.a), ["com.stremio.tv"]);
});

test("installing from the app replaces the mark with a normal record", async () => {
  const { storage, deps } = setup();
  await markOnTv(app, deps);
  const send = { storage, native: { call: async () => ({ identity: {} }) },
    library: async (method) => (method === "add" ? { file: "new.ipa" } : {}),
    history: async () => ({ versions }),
    tvs: { sign: async () => ({ path: "/s.ipa", bundleId: "com.stremio.tv.TEAM", originalBundleId: "com.stremio.tv",
      version: "2.2.0", expires: "2027-01-04T00:00:00Z" }), install: async () => {} } };
  await sendApp(DEN, { ...app, version: "2.2.0" }, undefined, send);
  const installs = readState(storage).installs.a;
  assert.deepEqual(Object.keys(installs), ["com.stremio.tv.TEAM"]);
  assert.equal(installs["com.stremio.tv.TEAM"].marked, undefined);
});
