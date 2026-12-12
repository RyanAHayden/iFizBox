// F556: the corner category badge on an app's icon, where the icon is not a package row (those draw it through
// core/sectionicons.js packageIcon): the app page's header and the Installed list's rows. The category is the first
// hit of core/appbadge.js badgeCategory: the source the app came from, other added sources listing the bundle ID, then
// the App Store's genre (core/applookup.js batch lookup, kept a day, so a list asks once). Badges may come in late.
import { catalog, ALL, storeInfo } from "../catalog.js";
import { badgeCategory, badgeUrl, listedSections } from "../core/appbadge.js";

let listed = null; // the added sources' apps by bundle ID, read once per page load
const sourcesListing = () => (listed ??= Promise.resolve()
  .then(() => catalog.ensure())
  .then(() => catalog.list(ALL, ALL))
  .then(listedSections)
  .catch(() => { listed = null; return new Map(); }));

// Draws (or clears) the badge on `host` (a positioned box holding the icon).
export function paintCornerBadge(host, name) {
  if (!host) return;
  let img = host.querySelector(":scope > .app-corner-badge");
  const url = badgeUrl(name);
  if (!url) { img?.remove(); return; }
  if (!img) {
    img = document.createElement("img");
    img.className = "app-corner-badge";
    img.alt = "";
    host.append(img);
  }
  if (img.getAttribute("src") !== url) img.src = url;
}

// -> Map(lower-case bundle ID -> category name) for [{ bundleId, source (the source's category, or null) }].
export async function badgeCategories(items, { sources = sourcesListing, store = storeInfo } = {}) {
  const want = (items ?? []).filter((i) => i?.bundleId);
  const out = new Map();
  const other = want.some((i) => !badgeCategory({ source: i.source })) ? await sources().catch(() => new Map()) : new Map();
  const pending = [];
  for (const i of want) {
    const id = i.bundleId.toLowerCase();
    const hit = badgeCategory({ source: i.source, listed: other.get(id) });
    if (hit) out.set(id, hit); else pending.push(id);
  }
  if (pending.length) {
    const got = await Promise.resolve(store(pending)).catch(() => ({}));
    for (const id of pending) { const n = badgeCategory({ genre: got?.[id]?.[4] }); if (n) out.set(id, n); }
  }
  return out;
}

// One app: paints `host` now from the source's category when it maps, and again when the rest is known.
export async function showAppBadge(host, { bundleId, source = null }) {
  const first = badgeCategory({ source });
  if (first) { paintCornerBadge(host, first); return; }
  if (!bundleId) return;
  const got = await badgeCategories([{ bundleId, source }]);
  if (host.isConnected !== false) paintCornerBadge(host, got.get(bundleId.toLowerCase()) ?? null);
}
