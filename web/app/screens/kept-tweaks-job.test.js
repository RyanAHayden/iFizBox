// SPDX-License-Identifier: GPL-3.0-or-later
// B654: a reinstall of an app signed with kept tweaks lists them on its queued job (Confirm shows them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppQueue } from "../core/appqueue.js";
import { memoryIpaStore } from "../core/myipas.js";
import { saveTweaks } from "./tweaks.js";
import { queueApp } from "./queue.js";

const BID = "com.me.app";
const REC = { bundleId: `${BID}.TEAM`, originalBundleId: BID, name: "My App", version: "2.0", tweaks: ["dev.x.One_1.0.deb"] };
const JOB = { id: BID, name: "My App", version: "2.0", installed: "2.0", url: "https://x/a.ipa", mode: "reinstall" };
const later = () => new Promise((r) => setTimeout(r, 20));

async function run(records, kept) {
  const store = async () => mem;
  const mem = memoryIpaStore();
  if (kept) await saveTweaks(BID, kept, { store });
  const queue = createAppQueue();
  queueApp(JOB, { queue, open: () => {}, keep: { records: async () => records, store } });
  await later();
  return queue.get(BID);
}

test("reinstall of a signed app with kept tweaks queues them", async () => {
  const job = await run([REC], [{ name: "dev.x.One_1.0.deb", data: new Uint8Array([1]), title: "One" }]);
  assert.deepEqual(job.tweaks, [{ id: "dev.x.One", name: "One" }]);
  assert.equal(job.tweaksOf, BID);
});

test("no kept tweaks, or not signed here: none listed", async () => {
  assert.equal((await run([REC], null)).tweaks, undefined);
  assert.equal((await run([], [{ name: "dev.x.One_1.0.deb", data: new Uint8Array([1]) }])).tweaks, undefined);
});
