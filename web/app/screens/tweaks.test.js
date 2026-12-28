// SPDX-License-Identifier: GPL-3.0-or-later
// B342: Add to App queues a re-sign of the picked app with the tweak in it (the queue signs and installs it, as
// Installed's Re-sign does); an app this phone didn't sign keeps the tweak for its next sign and says why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addToApp, signedRecordFor, savedTweaks, keptTweakParams, cachedTweakInfo, INFO_KEY } from "./tweaks.js";
import { createAppQueue, libraryJob, resignJob, savedResignJob } from "../core/appqueue.js";
import { memoryIpaStore, savedIpa } from "../core/myipas.js";
import { prepareParams } from "../signing/queue.js";

const fx = (n) => new Uint8Array(readFileSync(new URL(`../core/fixtures/tweaks/${n}`, import.meta.url)));
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const st = (o = {}) => ({ package: "com.me.fixture", name: "Fixture", version: "9", debUrl: "https://repo.x/fixture.deb", depends: "mobilesubstrate", ...o });
const APP = { bundleId: "com.me.fixture", name: "Fixture" };

function run(records, extra = {}, tweak = st()) {
  const mem = memoryIpaStore();
  const store = async () => mem;
  const seen = { alerts: [], queued: [] };
  const p = addToApp(tweak, {
    hud: () => () => {}, pick: async (o) => o.made[0], alert: async (o) => { seen.alerts.push(o); return 0; },
    apps: async () => [APP], fetchDeb: async () => fx("tweak-xz.deb"), storage: storage(), store,
    records: async () => records, queue: async (j) => { seen.queued.push(j); return j; }, ...extra,
  });
  return { p, seen, store };
}

test("Add to App queues a resign job for the picked app, and that re-sign sends the tweak", async () => {
  const rec = { bundleId: "com.me.fixture.ABCDE", originalBundleId: "com.me.fixture", name: "Fixture", version: "2.0", tweaks: [] };
  const { p, seen, store } = run([{ bundleId: "com.x.other", name: "Other" }, rec]);
  assert.equal((await p).bundleId, "com.me.fixture");
  assert.deepEqual(seen.queued, [resignJob(rec)]);
  assert.equal(seen.queued[0].mode, "resign");
  assert.equal(seen.queued[0].id, "com.me.fixture.ABCDE");
  assert.deepEqual(seen.alerts, [], "the queue's own flow, no Tweak Added alert");
  assert.deepEqual((await savedTweaks("com.me.fixture", { store })).map((x) => x.name), ["com.me.fixture_9.deb"]);
  // the queued re-sign's params (signing/queue.js: { record: job.id }) carry the kept tweak: the record had none
  const params = await keptTweakParams({ record: seen.queued[0].id }, seen.queued[0],
    { store, records: async () => [rec], ellekit: async () => fx("ellekit.deb"), toBase64: () => "b64" });
  assert.deepEqual(params.tweaks.names, ["com.me.fixture_9.deb"], "the tweak is in the re-sign's options");
});

test("Add to App on a copy picked by its own ID: the tweak is kept under the ID it was signed from", async () => {
  const rec = { bundleId: "com.me.fixture.ABCDE", originalBundleId: "com.me.fixture", name: "Fixture", tweaks: [] };
  // a bare .dylib (F304) goes into any app, so the copy's own ID is offered
  const { p, seen, store } = run([rec], { apps: async () => [{ bundleId: "com.me.fixture.ABCDE", name: "Fixture" }] },
    st({ package: "dev.x.any", "x-github-asset": "dylib" }));
  assert.equal((await p)?.bundleId, "com.me.fixture.ABCDE");
  assert.equal(seen.queued[0].id, "com.me.fixture.ABCDE");
  assert.deepEqual((await savedTweaks("com.me.fixture", { store })).map((x) => x.name), ["dev.x.any_9.dylib"]);
  assert.deepEqual(await savedTweaks("com.me.fixture.ABCDE", { store }), []);
});

test("Add to App on an app not signed here: says why, keeps the tweak for its next sign, queues nothing", async () => {
  const { p, seen, store } = run([]);
  assert.equal((await p).bundleId, "com.me.fixture");
  assert.deepEqual(seen.queued, []);
  assert.equal(seen.alerts.length, 1);
  assert.equal(seen.alerts[0].title, "Tweak Added");
  assert.match(seen.alerts[0].message, /wasn't signed on this phone/);
  assert.doesNotMatch(seen.alerts[0].message, /next time/);
  assert.deepEqual((await savedTweaks("com.me.fixture", { store })).map((x) => x.name), ["com.me.fixture_9.deb"]);
});

// B744: a network's own page (HTTP 200) in place of the .deb, as the phone got for every BigBoss address
const PAGE = () => new TextEncoder().encode("<!DOCTYPE html><html><title>Blocked</title></html>");
const HTTP_ST = (version = "744") => st({ version, debUrl: "http://apt.example/clearpipbg.deb" }); // its own: .debs are kept per session

test("Add to App when the source sends something else than the .deb: plain words, and nothing kept against the tweak", async () => {
  const kept = storage();
  const bad = run([], { fetchDeb: async () => PAGE(), storage: kept }, HTTP_ST());
  assert.equal(await bad.p, null);
  assert.equal(bad.seen.alerts.length, 1);
  assert.equal(bad.seen.alerts[0].title, "Can't Add This Tweak");
  assert.match(bad.seen.alerts[0].message, /sent something else instead of this tweak/);
  assert.match(bad.seen.alerts[0].message, /network/);
  assert.doesNotMatch(bad.seen.alerts[0].message, /ar header/);
  assert.equal(cachedTweakInfo(HTTP_ST(), { storage: kept }), null, "not remembered as a tweak that can't go in");
  // back on a network that passes the file through, the same tweak adds
  const good = run([], { storage: kept }, HTTP_ST());
  assert.equal((await good.p)?.bundleId, "com.me.fixture");
  assert.deepEqual((await savedTweaks("com.me.fixture", { store: good.store })).map((x) => x.name), ["com.me.fixture_744.deb"]);
});

test("a refusal an earlier build kept for a page that wasn't a .deb is checked again", async () => {
  const kept = storage();
  kept.setItem(INFO_KEY, JSON.stringify({ "com.me.fixture@745": { v: 3, ok: false, why: "That isn't a .deb (no ar header).", bundles: [], anyApp: false } }));
  assert.equal(cachedTweakInfo(HTTP_ST("745"), { storage: kept }), null);
  const { p } = run([], { storage: kept }, HTTP_ST("745"));
  assert.equal((await p)?.bundleId, "com.me.fixture");
});

// B751: Sign Options give the file another bundle ID; its tweaks stay kept under its own, and the run must find them
const MOVED = { file: "Fixture.ipa", bundleId: "com.me.fixture", name: "Fixture", version: "2.0", options: { bundleId: "com.me.moved" } };
const SEND = { ellekit: async () => fx("ellekit.deb"), toBase64: () => "b64", records: async () => [] };

test("a My IPAs file with another bundle ID in Sign Options is signed with the tweaks kept for it", async () => {
  const { p, store } = run([]); // Add to App on the file, never signed here
  await p;
  const job = createAppQueue().add(libraryJob(MOVED));
  assert.equal(job.id, "com.me.moved");
  const params = await keptTweakParams(prepareParams(job), job, { store, ...SEND });
  assert.deepEqual(params.tweaks?.names, ["com.me.fixture_9.deb"]);
  assert.equal(params.bundleId, "com.me.moved", "it still signs as the new ID");
});

test("Re-sign from the saved IPA under the changed bundle ID keeps the file's tweaks too", async () => {
  const { p, store } = run([]);
  await p;
  const rec = { bundleId: "com.me.moved", originalBundleId: "com.me.fixture", name: "Fixture", version: "2.0" };
  const job = createAppQueue().add(savedResignJob(resignJob(rec), [MOVED], { match: savedIpa }));
  assert.equal(job.library, "Fixture.ipa");
  const params = await keptTweakParams(prepareParams(job), job, { store, ...SEND });
  assert.deepEqual(params.tweaks?.names, ["com.me.fixture_9.deb"]);
});

test("signedRecordFor: by the record's bundle ID or the one it was signed from; none off the sideload app", async () => {
  const recs = [{ bundleId: "a.b" }, { bundleId: "c.d.X", originalBundleId: "c.d" }];
  assert.equal((await signedRecordFor("a.b", async () => recs)).bundleId, "a.b");
  assert.equal((await signedRecordFor("c.d", async () => recs)).bundleId, "c.d.X");
  assert.equal(await signedRecordFor("e.f", async () => recs), null);
  // the app's own record wins over a copy signed from it
  const both = [{ bundleId: "c.d.X", originalBundleId: "c.d" }, { bundleId: "c.d", originalBundleId: "c.d" }];
  assert.equal((await signedRecordFor("c.d", async () => both)).bundleId, "c.d");
  assert.equal(await signedRecordFor("a.b", async () => { throw new Error("no bridge"); }), null);
  assert.equal(await signedRecordFor("a.b"), null); // node: no native bridge
});
