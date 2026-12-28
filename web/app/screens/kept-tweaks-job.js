// SPDX-License-Identifier: GPL-3.0-or-later
// B654, B743b: a queued job gets job.tweaks, every tweak its run will sign in, for Confirm to list under the app. It
// goes by what the run does (screens/tweaks.js keptTweakParams): kept tweaks go into any app, signed here before or
// not (a source's, a My IPAs file); a Custom Install has its own list; a record's re-sign keeps what it had.
//   keepTweaksOnJob(job, { queue, records, store, signs }) -> true when the queued job's list changed (queue.setTweaks)
//   signs(): whether this build signs apps with tweaks itself (the sideload app)
import { detectMode } from "../core/settings.js";
import { debOf, tweakTitle } from "../core/tweaks.js";
import { keptIdOf, savedTweaks, signedRecordFor, tweakStore } from "./tweaks.js";

const sideload = () => detectMode() === "sideload";
// A tweak's id on a job: its package, else its file name (as addtweaks-queue.js, so Remove finds it)
const entry = (item) => ({ id: debOf(item.name)?.package ?? `file:${item.name}`, name: tweakTitle(item) });
const sameIds = (a, b) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));

async function signedIn(job, { records, store }) {
  const own = job.options?.edits?.tweaks;
  if (own !== undefined) return { tweaks: (own?.names ?? []).map((name) => entry({ name })), own: true };
  let of = keptIdOf(job), had = [];
  if (job.mode === "resign" && !job.url && !job.library) {
    const rec = await signedRecordFor(job.id, records);
    if (!rec) return null;
    of = rec.originalBundleId || rec.bundleId;
    had = Array.isArray(rec.tweaks) ? rec.tweaks : [];
  }
  if (!of) return null;
  let items = await savedTweaks(of, { store });
  if (!items.length && !job.noTweaks) items = had.map((name) => ({ name }));
  return items.length ? { tweaks: items.map(entry), of } : null;
}

export async function keepTweaksOnJob({ id } = {}, { queue, records, store = tweakStore, signs = sideload } = {}) {
  const job = id ? queue.get(id) : null; // as queued: a caller may hand in what it queued it from
  if (!job || job.op === "remove" || !signs()) return false;
  const found = await signedIn(job, { records, store });
  if (!found) return false;
  const now = queue.get(id);
  // cleared, or queued again while this read (that add asks for itself)
  if (now !== job || sameIds(found.tweaks, now.tweaks ?? [])) return false;
  queue.setTweaks(job.id, { tweaks: found.tweaks, tweaksOf: found.of, noTweaks: now.noTweaks, own: found.own });
  return true;
}
