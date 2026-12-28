// F241: My IPAs' Install through the IPA queue's run: an entry becomes a library job (core/appqueue.js libraryJob,
// add({ library })), the run signs it with signing.prepare {library, ...its Sign Options}, and the IPA page's Install
// queues it while the Signing Server answers; offline it falls back to today's sign-and-keep (installFromLibrary).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAppQueue, libraryJob, appPlan } from "../core/appqueue.js";
import { prepareParams, prepareOnDevice, installFromLibrary } from "../signing-client.js";
import { queueLibraryInstall, signMany } from "./myipas.js";
import { saveTweaks } from "./tweaks.js";
import { fakeNative } from "../fakes.test-helper.js";

const DELTA = { file: "Delta.ipa", name: "Delta", bundleId: "com.x.delta", version: "1.5", size: 1000, icon: "iVBOR", signed: null };
const ALPHA = { file: "Alpha.ipa", name: "Alpha", bundleId: "com.x.alpha", version: "2.0", size: 2000, icon: null,
  options: { name: "My Alpha", bundleId: "com.me.alpha", icon: "", removeExtensions: ["PlugIns/W.appex"], fixArm64e: true } };

test("libraryJob: the file, the bundle ID it installs as, its Sign Options as edits, My IPAs as the source", () => {
  const d = libraryJob(DELTA);
  assert.equal(d.id, "com.x.delta");
  assert.equal(d.library, "Delta.ipa");
  assert.equal(d.name, "Delta");
  assert.equal(d.installed, null);
  assert.equal(d.icon, "data:image/png;base64,iVBOR");
  assert.equal(d.sourceName, "My IPAs");
  assert.equal(d.options, null);
  const a = libraryJob(ALPHA, { installed: true });
  assert.equal(a.id, "com.me.alpha");
  assert.equal(a.name, "My Alpha");
  assert.equal(a.installed, "2.0");
  assert.deepEqual(a.options.edits, { name: "My Alpha", bundleId: "com.me.alpha", removeExtensions: ["PlugIns/W.appex"], fixArm64e: true });
  assert.equal(libraryJob({ file: "Broken.ipa", error: "not a zip" }), null);
  assert.equal(libraryJob(null), null);
  assert.equal(libraryJob({ file: "NoId.ipa" }).id, "library:NoId.ipa");
});

test("add({ library }): an install job with no url; Confirm groups it as Install or Reinstall", () => {
  const q = createAppQueue();
  const d = q.add(libraryJob(DELTA));
  assert.equal(d.op, "install");
  assert.equal(d.url, null);
  assert.equal(d.library, "Delta.ipa");
  assert.equal(d.mode, "install");
  assert.equal(q.add(libraryJob(ALPHA, { installed: true })).mode, "reinstall");
  const plan = appPlan(q.list());
  assert.deepEqual(plan.installs.map((x) => x.id), ["com.x.delta"]);
  assert.deepEqual(plan.reinstalls.map((x) => x.id), ["com.me.alpha"]);
  assert.equal(plan.download, null); // B282: My IPAs files are on the phone already: nothing to download
  assert.throws(() => q.add({ id: "x" }), /no IPA/);
  assert.equal(q.add({ id: "y", url: "https://a/y.ipa" }).library, undefined);
});

test("the run signs a library job from its file: signing.prepare {library, edits, tag}", async () => {
  assert.deepEqual(prepareParams(libraryJob(DELTA)), { library: "Delta.ipa" });
  assert.deepEqual(prepareParams(createAppQueue().add(libraryJob(ALPHA))),
    { library: "Alpha.ipa", name: "My Alpha", bundleId: "com.me.alpha", removeExtensions: ["PlugIns/W.appex"], fixArm64e: true });
  const calls = [];
  const native = { call: async (method, params, onEvent) => {
    calls.push({ method, params });
    onEvent?.({ phase: "signing", progress: 0.5 });
    return { token: "t1", bundleId: "com.me.alpha", name: "My Alpha" };
  } };
  const seen = [];
  const r = await prepareOnDevice(libraryJob(ALPHA), { tag: "com.me.alpha#1", native, progress: (p, f) => seen.push([p, f]) });
  assert.equal(r.token, "t1");
  while (calls[0]?.method === "signing.status") calls.shift(); // B735, B740: a free Apple ID is looked for first
  assert.equal(calls[0].method, "signing.prepare");
  assert.equal(calls[0].params.library, "Alpha.ipa");
  assert.equal(calls[0].params.url, undefined);
  assert.equal(calls[0].params.tag, "com.me.alpha#1");
  assert.deepEqual(seen, [["signing", 0.5]]);
});

test("the IPA page's Install queues the entry while the Signing Server answers, and not offline", async () => {
  const added = [];
  assert.equal(await queueLibraryInstall(DELTA, { reachable: async () => true, add: (j) => added.push(j), installed: {} }), true);
  assert.equal(added[0].library, "Delta.ipa");
  assert.equal(added[0].installed, null);
  assert.equal(await queueLibraryInstall(ALPHA, { reachable: async () => true, add: (j) => added.push(j), installed: { "com.me.alpha": true } }), true);
  assert.equal(added[1].installed, "2.0");
  // offline: nothing queued, Install signs and keeps the copy with the No Connection message (installFromLibrary)
  assert.equal(await queueLibraryInstall(DELTA, { reachable: async () => false, add: () => assert.fail("queued offline") }), false);
  assert.equal(await queueLibraryInstall(DELTA, { reachable: async () => { throw new Error("x"); }, add: () => assert.fail("queued") }), false);
  // an unknown or unreadable entry isn't queued
  assert.equal(await queueLibraryInstall(undefined, { reachable: async () => true, add: () => assert.fail("queued") }), false);
  assert.equal(await queueLibraryInstall({ file: "B.ipa", error: "bad" }, { reachable: async () => true, add: () => assert.fail("queued") }), false);
});

test("B80: queueing an IPA that replaces another app with its bundle ID asks first; the job keys the record by its file", async () => {
  const PLAIN = { file: "RyukGram.ipa", name: "RyukGram", bundleId: "com.burbn.instagram", version: "1.0", size: 1, signed: null };
  const NOPLUG = { ...PLAIN, file: "RyukGram No Plugins.ipa", options: { name: "RyukGram No Plugins" } };
  const shared = { "com.burbn.instagram": { file: "RyukGram.ipa", name: "RyukGram" } };
  const installed = { "com.burbn.instagram": true };
  const added = [];
  const add = (j) => added.push(j);
  const asked = [];
  const cancel = async (a) => { asked.push(a.message); return { index: 0 }; };
  assert.equal(await queueLibraryInstall(NOPLUG, { reachable: async () => true, add, installed, shared, alert: cancel }), "cancelled");
  assert.deepEqual(added, [], "Cancel queues nothing");
  assert.deepEqual(asked, ["RyukGram is already on this iPhone with the same ID. Installing RyukGram No Plugins will replace it."]);
  assert.equal(await queueLibraryInstall(NOPLUG, { reachable: async () => true, add, installed, shared, alert: async () => ({ index: 1 }) }), true);
  assert.equal(added[0].installed, "1.0", "queued as a reinstall over what's on the phone");
  assert.equal(added[0].key, "library:RyukGram No Plugins.ipa");
  // the one on the phone, and a lone ID, queue without asking
  const never = () => assert.fail("asked");
  assert.equal(await queueLibraryInstall(PLAIN, { reachable: async () => true, add, installed, shared, alert: never }), true);
  assert.equal(await queueLibraryInstall(DELTA, { reachable: async () => true, add, installed: {}, shared: {}, alert: never }), true);
  assert.equal(added.length, 3);
});

// B753: a tweak kept for an app (its IPA's page, Add to App) but not saved in the IPA's Sign Options
const DYLIB = new Uint8Array(readFileSync(new URL("../core/fixtures/tweaks/Plain.dylib", import.meta.url)));
function offline(entry) {
  const native = fakeNative({ "library.list": { ipas: [entry] }, "library.options": entry, "library.sign": {} });
  const deps = { native, reachable: async () => false, check: async () => null, alert: async () => ({ index: 0 }),
    hud: () => ({ set() {}, hide() {} }) };
  return { native, deps, sent: (m) => native.calls.find((c) => c.method === `library.${m}`)?.params };
}

test("B753: offline, Install saves the app's kept tweaks in the IPA's Sign Options before signing, under any bundle ID", async () => {
  const entry = { ...ALPHA, bundleId: "com.x.kept", options: { name: "My Kept", bundleId: "com.me.kept", icon: "aWNvbg==",
    removeExtensions: [], fixArm64e: false, keepBundleId: true, tweaks: [] } };
  await saveTweaks("com.x.kept", [{ name: "Plain.dylib", data: DYLIB }]);
  const o = offline(entry);
  assert.equal(await installFromLibrary({ file: entry.file, name: "My Kept", bundleId: entry.bundleId }, o.deps), "offline");
  const methods = o.native.calls.map((c) => c.method);
  assert.ok(methods.includes("library.options"), `signed without the tweak: ${methods}`);
  assert.ok(methods.indexOf("library.options") < methods.indexOf("library.sign"));
  const p = o.sent("options");
  assert.equal(p.tweaks.files.length, 1);
  assert.match(p.tweaks.files[0].path, /Plain\.dylib$/);
  // the rest of its Sign Options goes back as it was
  assert.deepEqual([p.file, p.name, p.bundleId, p.icon, p.fixArm64e, p.keepBundleId],
    ["Alpha.ipa", "My Kept", "com.me.kept", "aWNvbg==", false, true]);
});

test("B753: offline Sign (n) passes each IPA's bundle ID on, and an app with no kept tweaks is signed as before", async () => {
  const kept = { ...DELTA, file: "Kept.ipa", bundleId: "com.x.many", options: null };
  await saveTweaks("com.x.many", [{ name: "Plain.dylib", data: DYLIB }]);
  const o = offline(kept);
  const run = (e, deps) => signMany([e], { isSite: false, reachable: async () => false, confirm: async () => true,
    hudFor: () => deps.hud, install: (a, more) => installFromLibrary(a, { ...deps, ...more }) });
  assert.deepEqual(await run(kept, o.deps), ["offline"]);
  assert.equal(o.sent("options")?.tweaks.files.length, 1);
  const plain = offline({ ...DELTA, bundleId: "com.x.none" });
  await run({ ...DELTA, bundleId: "com.x.none" }, plain.deps);
  assert.deepEqual(plain.native.calls.map((c) => c.method), ["library.sign"]);
});
