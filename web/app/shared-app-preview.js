// F495: an app from a shared link's source that is not in the list: read from the source's URL, its page opens as it
// does for a listed source. Install asks Source Warning and Unknown Source first, and B823: saves nothing: the answer
// goes with the queued app, and the source is added (and trusted, if chosen) when the app is recorded as installed.
// screens/browse.js asks previewOf for a page the catalog does not have.
// SPDX-License-Identifier: GPL-3.0-or-later
import { createCatalog } from "./core/catalog.js";
import { altKey } from "./core/altstore.js";
import { appQueue } from "./app-queue.js";

const held = new Map(); // "<id>@<key>" -> the package, as catalog.package gives it, plus `preview: { url }`
let adder = null; // (url) -> Add Source's alert and add, for a link-only preview (app.js hands it in)
const askSource = async (url, preview) => (await import("./screens/manage.js")).askSource(url, { insecure: !preview.found });
const saveSource = async (answer) => (await import("./screens/manage.js")).saveKeptSource(answer);

export const setPreviewAdder = (fn) => { adder = fn; };

// F611: a package from a source not added (Search > Other Sources), kept for its page; `pkg.preview.canister` is its row.
export const holdPreview = (key, id, pkg) => { held.set(`${id}@${key}`, pkg); return pkg; };
export const previewOf =(id, key) => held.get(`${id}@${key}`) ?? null;

// Reads the source at `url` through `text(url)` -> the app's package, kept for its page, or null (no such app, or the
// source did not answer): the caller then falls back to offering the source.
export async function readPreviewApp({ id, source }, { text }) {
  try {
    const key = altKey(source);
    const cat = createCatalog();
    cat.loadAlt(key, await text(source));
    const pkg = cat.package(id, key);
    if (!pkg?.stanza?.ipa) return null;
    const kept = { ...pkg, preview: { url: source } };
    held.set(`${id}@${key}`, kept);
    return kept;
  } catch {
    return null;
  }
}

// Every Install of a previewed app starts here. -> true to go on, false on Cancel. `preview.answer` ({ url, trust }) is
// what was agreed to; a queued app's own answer is not asked for again (Modify). A source added meanwhile makes the
// page an ordinary one.
export async function settlePreview(pkg, add = adder, { ask = askSource, queue = appQueue } = {}) {
  const preview = pkg?.preview;
  if (!preview || preview.listed || preview.canister) return true;
  if (preview.linkOnly) { // B680a: nothing to download here; the source is added, the app's real page is in it
    await add?.(preview.url);
    return false;
  }
  const queued = queue.get(pkg.stanza?.ipa?.bundleIdentifier ?? pkg.row?.id)?.addSource;
  const answer = queued?.url === preview.url ? queued : await ask(preview.url, preview);
  if (!answer) return false;
  if (answer.added) delete pkg.preview;
  else preview.answer = answer;
  return true;
}

// A job built before the question was asked (a row's swipe or menu) takes the answer with it.
export const withSource = (job, pkg) => (job && pkg?.preview?.answer ? { ...job, addSource: pkg.preview.answer } : job);

// The app is recorded as installed: now its source is saved, one at a time (two apps of one source add it once).
let saving = Promise.resolve();
export function keepSource(answer, save = saveSource) {
  if (answer) saving = saving.then(() => save(answer)).then(() => {}, () => {});
  return saving;
}

// B680a: a source the site can't read (fastsign.dev answers 403 to the proxy): the page is made of what the link carries,
// its &name= and &icon= (core/handoff.js parseAppLink), else the App Store's name for the bundle ID (`lookup(id)` ->
// { trackName } or null), else the bundle ID itself, with the source's host as the author and the placeholder icon when
// the link has none. It has no download, and Install only offers to add the source (settlePreview). -> the package.
export async function linkPreviewApp({ id, source, name, icon }, { lookup = async () => null } = {}) {
  let host = "";
  try { host = new URL(source).hostname.replace(/^www\./, ""); } catch { return null; }
  let store = null;
  try { store = await lookup(id); } catch { /* no App Store entry */ }
  const key = altKey(source);
  const cat = createCatalog();
  cat.loadAlt(key, { name: host, apps: [{ bundleIdentifier: id, name: name || store?.trackName || id, developerName: host,
    ...(icon ? { iconURL: icon } : {}), versions: [{ version: "0" }] }] });
  const pkg = cat.package(id, key);
  if (!pkg?.stanza?.ipa) return null;
  const kept = { ...pkg, preview: { url: source, linkOnly: true } };
  held.set(`${id}@${key}`, kept);
  return kept;
}
