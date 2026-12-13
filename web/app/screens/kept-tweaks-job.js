// SPDX-License-Identifier: GPL-3.0-or-later
// B654: an app signed here with tweaks, queued again (Reinstall, Install again, Upgrade), signs them in again (the run
// reads the kept tweaks: screens/tweaks.js keptTweakParams) and Confirm lists them under it like F401's job.tweaks.
//   keepTweaksOnJob(job, { queue, records, store }) -> true when the queued job got its tweaks (queue.setTweaks)
import { debOf, tweakTitle } from "../core/tweaks.js";
import { savedTweaks, signedRecordFor, tweakStore } from "./tweaks.js";

export async function keepTweaksOnJob(job, { queue, records, store = tweakStore } = {}) {
  if (!job?.id || job.op === "remove" || job.library || job.tweaks?.length || job.options?.edits?.tweaks !== undefined) return false;
  const rec = await signedRecordFor(job.id, records);
  if (!rec) return false; // not signed on this phone: nothing was kept for it
  const of = rec.originalBundleId || rec.bundleId;
  const items = await savedTweaks(of, { store });
  if (!items.length) return false;
  const now = queue.get(job.id);
  if (!now || now.tweaks?.length) return false; // cleared, or its tweaks were queued while this read
  queue.setTweaks(job.id, { tweaks: items.map((x) => ({ id: debOf(x.name)?.package ?? x.name, name: tweakTitle(x) })), tweaksOf: of });
  return true;
}
