// F506: the gear sheet on a My IPAs page with Upgrade / Replace, and Install a Copy's job.
import test from "node:test";
import assert from "node:assert/strict";
import { gearSheet, COPY_SHEET, queueLibraryInstall } from "./myipas.js";

test("F506: the gear sheet offers Custom Install and Install a Copy", async () => {
  const seen = [];
  await gearSheet("a.ipa", { sheet: async (o) => { seen.push(o.buttons); return 0; }, options: (f) => seen.push(`opts:${f}`), copy: () => seen.push("copy") });
  await gearSheet("a.ipa", { sheet: async () => 1, options: () => seen.push("opts"), copy: (f) => seen.push(`copy:${f}`) });
  assert.deepEqual(seen, [COPY_SHEET, "opts:a.ipa", "copy:a.ipa"]);
});

test("F506: Install a Copy queues the job with Keep Bundle ID off and no Replace App? question", async () => {
  let job = null;
  const entry = { file: "a.ipa", name: "A", bundleId: "com.x.a", version: "1.0", size: 1 };
  const ok = await queueLibraryInstall(entry, { reachable: () => true, add: (j) => { job = j; }, installed: { "com.x.a": true },
    shared: {}, alert: async () => { throw new Error("asked"); }, versionOf: async () => "1.0", copy: true });
  assert.equal(ok, true);
  assert.equal(job.options.edits.keepBundleId, false);
  assert.equal(job.installed, null);
});

test("F591: installed, the gear sheet offers Custom Reinstall and Install a Copy", async () => {
  const { REINSTALL_SHEET } = await import("./myipas.js");
  const seen = [];
  await gearSheet("a.ipa", { installed: true, sheet: async (o) => { seen.push(o.buttons); return 0; }, options: (f) => seen.push(`opts:${f}`), copy: () => seen.push("copy") });
  await gearSheet("a.ipa", { installed: true, sheet: async () => 1, options: () => seen.push("opts"), copy: (f) => seen.push(`copy:${f}`) });
  assert.deepEqual(seen, [REINSTALL_SHEET, "opts:a.ipa", "copy:a.ipa"]);
  assert.deepEqual(REINSTALL_SHEET, ["Custom Reinstall", "Install a Copy"]);
});
