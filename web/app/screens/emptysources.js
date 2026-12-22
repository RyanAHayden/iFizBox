// F597: a source just added in Lite with nothing Lite can use (a jailbreak source) says so once and offers to
// remove it. Keep is remembered per source; its row stays as the Sources tab draws it.
//
//   await offerRemoval(saved, { removed })   `saved`: the record Add Source saved. Waits for the catalog to hold it.
//                                            removed(key): told after Remove. -> "removed" | "kept" | null (not asked)
import { showAlert } from "../nav/alert.js";
import { getBackend } from "../backend.js";
import { catalog } from "../catalog.js";
import { settings } from "../settings-store.js";
import { detectMode } from "../core/settings.js";
import { KEYS } from "../core/storagekeys.js";
import { displayName, tweakSourcesFor, tweakSourcesOn } from "../core/sources.js";
import { isGithubSource } from "../core/github.js";
import { isAltKey } from "../core/altstore.js";
import { isBuiltin, SELF_APT_URI } from "../core/essential.js";

export const emptyAlert = (source) => ({
  title: displayName(source),
  message: "This source only has jailbreak tweaks. Nothing in it works in Lite.",
  buttons: ["Keep", "Remove"],
  cancel: 0,
});

function kept(storage) {
  try {
    const v = JSON.parse(storage?.getItem(KEYS.keptEmptySources) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function keep(storage, keys) {
  try { storage?.setItem(KEYS.keptEmptySources, JSON.stringify([...new Set([...kept(storage), ...keys])])); } catch { /* asked again */ }
}

// Keys an alert is up for, so Add Source's offer and the list's never ask about one source twice at once.
const asking = new Set();
let offering = false;

// F598: the sources already in the list with nothing usable in Lite, in one alert.
//
//   await offerEmptyRemoval({ still, removed })   `still()`: false once the alert must not show (a load under way,
//                                                 Sources left). removed(keys): told after Remove.
//                                                 -> "removed" | "kept" | null (not asked)
export const NAMED = 3;
export function emptyListAlert(sources) {
  const names = sources.map(displayName);
  if (names.length === 1) {
    return { title: names[0], message: "Nothing in this source works in Lite.", buttons: ["Keep", "Remove"], cancel: 0 };
  }
  const more = names.length - NAMED;
  const listed = more > 0 ? `${names.slice(0, NAMED).join(", ")} and ${more} more`
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return { title: "Empty Sources", message: `Nothing in ${listed} works in Lite.`, buttons: ["Keep", "Remove"], cancel: 0 };
}

const isApp = (s) => isAltKey(s.key);
// What the record alone says: added by the user, loaded fine, and for an app source a file that lists no apps.
// iFizBox's own APT repo counts as built in here too, though only the jailbreak build marks it so.
const mayBeEmpty = (s, prefs) => Boolean(s?.key) && !isBuiltin(s) && s.uri !== SELF_APT_URI && !s.error && !s.unsupported && (isApp(s)
  ? s.updated != null // B700: the file's count is not what the page lists (the catalog is asked below)
  : prefs.sourceFilters.isOn(s.key, "appTweaks")); // B700: GitHub Tweak Sources too

export async function offerEmptyRemoval({ still = () => true, removed = () => {}, backend = getBackend(), cat = catalog,
  prefs = settings, mode = detectMode(), alert = showAlert, storage = globalThis.localStorage,
  online = () => globalThis.navigator?.onLine !== false } = {}) {
  // Lite only: the jailbreak build and the website offer nothing.
  if (offering || !tweakSourcesOn(prefs.deviceType(), mode) || !online() || !still()) return null;
  offering = true;
  let keys = [];
  try {
    const skip = new Set(kept(storage));
    const candidates = (await backend.sources()).filter((s) => !skip.has(s?.key) && mayBeEmpty(s, prefs));
    if (!candidates.length) return null;
    await cat.ensure();
    const found = new Set();
    for (const s of candidates) {
      const status = cat.status(s.key);
      if (status?.error) continue;
      // liteUsable counts every tweak whatever hides them (filters, Newest Copy Only), so only a truly empty one is 0.
      if (isApp(s)) {
        // B700: what the Sources badge shows is the catalog's count (not the file's); not loaded yet: the file's.
        if (!status) { if (s.count === 0) found.add(s.key); continue; }
        const { total, older } = await cat.sections(s.key);
        if (total === 0 && !older) found.add(s.key); // Newest Copy Only leaving none is not an empty source
      } else if (status && !(await cat.liteUsable(s.key))) found.add(s.key);
    }
    if (!found.size) return null;
    // Read again: one may have been removed, failed a refresh or been asked about meanwhile.
    const answered = new Set(kept(storage));
    const empty = (await backend.sources())
      .filter((s) => found.has(s.key) && !asking.has(s.key) && !answered.has(s.key) && mayBeEmpty(s, prefs));
    if (!empty.length || !online() || !still()) return null;
    keys = empty.map((s) => s.key);
    for (const k of keys) asking.add(k);
    if ((await alert(emptyListAlert(empty))).index !== 1) {
      keep(storage, keys);
      return "kept";
    }
    const gone = [];
    let failure = null;
    for (const k of keys) {
      try { await backend.removeSource(k); gone.push(k); } catch (e) { failure = e; }
    }
    if (gone.length) removed(gone);
    if (failure) await alert({ title: "Error", message: failure.message, buttons: ["OK"] });
    return gone.length ? "removed" : null;
  } finally {
    for (const k of keys) asking.delete(k);
    offering = false;
  }
}

export async function offerRemoval(saved,{ removed = () => {}, backend = getBackend(), cat = catalog, prefs = settings,
  mode = detectMode(), alert = showAlert, storage = globalThis.localStorage } = {}) {
  const key = saved?.key;
  // APT sources in Lite only: the jailbreak build and app sources have no Tweak Sources (nor do GitHub releases).
  if (!key || !tweakSourcesFor([saved], prefs.deviceType(), mode).length || isGithubSource(saved)) return null;
  if (kept(storage).includes(key)) return null;
  await cat.ensure();
  const status = cat.status(key);
  if (!status || status.error || !prefs.sourceFilters.isOn(key, "appTweaks")) return null;
  if (await cat.liteUsable(key)) return null;
  // Removed meanwhile, or its refresh failed (the catalog then holds an old copy, or nothing).
  const source = (await backend.sources()).find((s) => s.key === key);
  if (!source || source.error || asking.has(key)) return null;
  asking.add(key);
  let index;
  try { ({ index } = await alert(emptyAlert(source))); } finally { asking.delete(key); }
  if (index !== 1) {
    keep(storage, [key]);
    return "kept";
  }
  try {
    await backend.removeSource(key);
  } catch (e) {
    await alert({ title: "Error", message: e.message, buttons: ["OK"] });
    return null;
  }
  removed(key);
  return "removed";
}
