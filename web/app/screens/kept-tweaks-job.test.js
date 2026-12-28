// SPDX-License-Identifier: GPL-3.0-or-later
// B654: a reinstall of an app signed with kept tweaks lists them on its queued job (Confirm shows them).
// B743b: every tweak the run will sign in is listed, signed here before or not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppQueue } from "../core/appqueue.js";
import { memoryIpaStore } from "../core/myipas.js";
import { saveTweaks } from "./tweaks.js";
import { queueApp } from "./queue.js";
import { keepTweaksOnJob } from "./kept-tweaks-job.js";

const BID = "com.me.app";
const REC = { bundleId: `${BID}.TEAM`, originalBundleId: BID, name: "My App", version: "2.0", tweaks: ["dev.x.One_1.0.deb"] };
const JOB = { id: BID, name: "My App", version: "2.0", installed: "2.0", url: "https://x/a.ipa", mode: "reinstall" };
const later = () => new Promise((r) => setTimeout(r, 20));
const item = (name, title) => ({ name, data: new Uint8Array([1]), ...(title ? { title } : {}) });
const ONE = item("dev.x.One_1.0.deb", "One");
const DYLIB = item("DisconnectAppNetwork.dylib");
const listed = (job) => (job.tweaks ?? []).map((t) => t.name);

async function run(records, kept, { job = JOB, signs = () => true } = {}) {
  const mem = memoryIpaStore();
  const store = async () => mem;
  if (kept) await saveTweaks(BID, kept, { store });
  const queue = createAppQueue();
  queueApp(job, { queue, open: () => {}, keep: { records: async () => records, store, signs } });
  await later();
  return queue.get(job.id);
}

test("reinstall of a signed app with kept tweaks queues them", async () => {
  const job = await run([REC], [ONE]);
  assert.deepEqual(job.tweaks, [{ id: "dev.x.One", name: "One" }]);
  assert.equal(job.tweaksOf, BID);
});

test("no kept tweaks: none listed", async () => {
  assert.equal((await run([REC], null)).tweaks, undefined);
});

test("an app never signed here lists the tweak added from Files: the run signs it in", async () => {
  const job = await run([], [DYLIB]);
  assert.deepEqual(job.tweaks, [{ id: "file:DisconnectAppNetwork.dylib", name: "DisconnectAppNetwork" }]);
  assert.equal(job.tweaksOf, BID);
});

test("a My IPAs file lists its kept tweaks", async () => {
  const job = await run([], [DYLIB], { job: { id: BID, name: "My App", library: "app.ipa" } });
  assert.deepEqual(listed(job), ["DisconnectAppNetwork"]);
});

test("queued for a new tweak: those kept from before are listed too", async () => {
  const job = await run([], [DYLIB, ONE], { job: { ...JOB, tweaks: [{ id: "dev.x.One", name: "One" }], tweaksOf: BID } });
  assert.deepEqual(listed(job), ["DisconnectAppNetwork", "One"]);
});

test("a Custom Install lists its own tweaks, not the kept ones, and keeps them on the job", async () => {
  const tweaks = { files: [{ path: "a" }], inject: ["a"], names: ["Mine.dylib"] };
  const job = await run([], [DYLIB], { job: { ...JOB, options: { edits: { tweaks } } } });
  assert.deepEqual(listed(job), ["Mine"]);
  assert.deepEqual(job.options.edits.tweaks, tweaks);
});

test("a record's re-sign lists the tweaks it was signed with when none are kept any more", async () => {
  const resign = { id: REC.bundleId, name: "My App", mode: "resign", installed: "2.0" };
  assert.deepEqual(listed(await run([REC], null, { job: resign })), ["One"]);
});

test("where no tweak is signed in (website, jailbreak app): none listed", async () => {
  assert.equal((await run([REC], [ONE], { signs: () => false })).tweaks, undefined);
});

test("asked again, the queue isn't told of a change", async () => {
  const mem = memoryIpaStore();
  const store = async () => mem;
  await saveTweaks(BID, [DYLIB], { store });
  const queue = createAppQueue();
  const job = queue.add(JOB);
  const keep = { queue, records: async () => [], store, signs: () => true };
  assert.equal(await keepTweaksOnJob(job, keep), true);
  assert.equal(await keepTweaksOnJob(job, keep), false);
});
