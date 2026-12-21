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
import { displayName, tweakSourcesFor } from "../core/sources.js";
import { isGithubSource } from "../core/github.js";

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

export async function offerRemoval(saved, { removed = () => {}, backend = getBackend(), cat = catalog, prefs = settings,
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
  if (!source || source.error) return null;
  if ((await alert(emptyAlert(source))).index !== 1) {
    try { storage?.setItem(KEYS.keptEmptySources, JSON.stringify([...kept(storage), key])); } catch { /* asked again if re-added */ }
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
