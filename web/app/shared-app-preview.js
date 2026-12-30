// F495: an app from a shared link's source that is not in the list: read from the source's URL, its page opens as it
// does for a listed source, and the source is added only when Install is tapped (with Add Source's alert, warnings
// included). Nothing is saved before that. screens/browse.js asks previewOf for a page the catalog does not have.
// SPDX-License-Identifier: GPL-3.0-or-later
import { createCatalog } from "./core/catalog.js";
import { altKey } from "./core/altstore.js";

const held = new Map(); // "<id>@<key>" -> the package, as catalog.package gives it, plus `preview: { url }`
let adder = null; // (url) -> the saved record or null (Add Source's alert and add; app.js hands it in)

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

// Install on a previewed page: the source is added first. -> true to go on (nothing to add, or added), false on
// Cancel or a failed add. After an add the page is an ordinary one.
export async function settlePreview(pkg, add = adder) {
  if (!pkg?.preview) return true;
  const saved = await (pkg.preview.add ?? add)?.(pkg.preview.url); // its own adder: catalog.js's unadded sources
  if (!saved) return false;
  if (pkg.preview.linkOnly) return false; // B680a: nothing to download here; the source is added, the app's real page is in it
  delete pkg.preview;
  return true;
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
