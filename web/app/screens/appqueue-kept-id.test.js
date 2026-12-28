// SPDX-License-Identifier: GPL-3.0-or-later
// B754: a queued Install of a My IPAs file whose Sign Options change its bundle ID keeps the tweaks added with Add to
// App, which are kept under the file's own ID: Confirm lists them and the run signs them in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addToApp } from "./tweaks.js";
import { keepTweaksOnJob } from "./kept-tweaks-job.js";
import { createAppQueue, libraryJob } from "../core/appqueue.js";
import { memoryIpaStore } from "../core/myipas.js";
import { prepareParams } from "../signing/queue.js";
import { keptTweakParams } from "./tweaks.js";

const fx = (n) => new Uint8Array(readFileSync(new URL(`../core/fixtures/tweaks/${n}`, import.meta.url)));
const ENTRY = { file: "Fixture.ipa", bundleId: "com.me.fixture", name: "Fixture", version: "2.0", options: { bundleId: "com.me.moved" } };

test("Add to App, then a queued Install under another bundle ID: Confirm lists the tweak and the run signs it", async () => {
  const mem = memoryIpaStore(), m = new Map(), records = async () => [];
  const store = async () => mem;
  await addToApp({ package: "com.me.fixture", name: "Fixture", version: "9", debUrl: "https://repo.x/fixture.deb", depends: "mobilesubstrate" }, {
    hud: () => () => {}, pick: async (o) => o.made[0], alert: async () => 0, records, store,
    apps: async () => [{ bundleId: ENTRY.bundleId, name: ENTRY.name }], fetchDeb: async () => fx("tweak-xz.deb"),
    storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) },
  });

  const queue = createAppQueue();
  const job = queue.add(libraryJob(ENTRY));
  await keepTweaksOnJob(job, { queue, records, store, signs: () => true });
  assert.equal(job.id, "com.me.moved");
  assert.deepEqual(job.tweaks?.map((t) => t.id), ["com.me.fixture"], "Confirm lists it under the app");

  const params = await keptTweakParams(prepareParams(job), job,
    { store, records, ellekit: async () => fx("ellekit.deb"), toBase64: () => "b64" });
  assert.deepEqual(params.tweaks?.names, ["com.me.fixture_9.deb"]);
  assert.equal(params.bundleId, "com.me.moved", "it still signs as the new ID");
});
