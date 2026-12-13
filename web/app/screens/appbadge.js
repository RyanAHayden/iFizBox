// F556: the corner category badge on an app's icon, where the icon is not a package row (those draw it through
// core/sectionicons.js packageIcon): the app page's header and the Installed list's rows. The category is the first
// hit of core/appbadge.js badgeCategory: the source the app came from, other added sources listing the bundle ID, then
// the App Store's genre (core/applookup.js batch lookup, kept a day, so a list asks once). Badges may come in late.
import { catalog, ALL, storeInfo } from "../catalog.js";
import { badgeCategory, badgeUrl, listedSections } from "../core/appbadge.js";
import { sectionIconName, restyleIconUrl } from "../core/sectionicons.js";
import { appIndex, startIndex } from "./appindex-feed.js"; // F582: the one app index keeps what the lists learn

let listed = null; // the added sources' apps by bundle ID, read once per page load
const sourcesListing = () => (listed ??= Promise.resolve()
  .then(() => catalog.ensure())
  .then(() => catalog.list(ALL, ALL))
  .then((rows) => { startIndex({ rows }); return listedSections(rows); }) // F584: the index learns every source's apps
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
  img.dataset.badge = name; // B652: kept so a theme switch can redraw the badge with the new art
  if (img.getAttribute("src") !== url) img.src = url;
  watchTheme();
}

// B652: the art's folder and format follow the style (core/sectionicons.js dir()/ext()), so badges already drawn
// are repainted when <html data-style> changes.
export function refreshCornerBadges(doc = globalThis.document) {
  for (const img of doc?.querySelectorAll?.(".app-corner-badge") ?? []) {
    const url = img.dataset?.badge ? badgeUrl(img.dataset.badge) : null;
    if (url && img.getAttribute("src") !== url) img.src = url;
  }
  // B656: a package-list row's badge (screens/browse.js paintArt) keeps its url in data-url and draws it once.
  for (const img of doc?.querySelectorAll?.(".pkg-badge") ?? []) {
    const was = img.dataset?.url;
    const url = was ? restyleIconUrl(was) : null;
    if (url && url !== was) { img.dataset.url = url; img.src = url; }
  }
}
let watching = false;
function watchTheme() {
  if (watching || typeof MutationObserver === "undefined" || !globalThis.document?.documentElement) return;
  watching = true;
  new MutationObserver(() => refreshCornerBadges()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-style"] });
}

watchTheme(); // B656: package rows draw badges without paintCornerBadge, and a theme switch still has to repaint them

// -> Map(lower-case bundle ID -> category name) for [{ bundleId, source (the source's category, or null) }].
export async function badgeCategories(items, { sources = sourcesListing, store = storeInfo } = {}) {
  const want = (items ?? []).filter((i) => i?.bundleId);
  const out = new Map();
  const other = want.some((i) => !badgeCategory({ source: i.source })) ? await sources().catch(() => new Map()) : new Map();
  const pending = [];
  for (const i of want) {
    const id = i.bundleId.toLowerCase();
    const hit = badgeCategory({ source: i.source, listed: other.get(id) }) ?? appIndex().category(id);
    if (hit) out.set(id, hit); else pending.push(id);
  }
  if (pending.length) {
    const got = await Promise.resolve(store(pending)).catch(() => ({}));
    appIndex().addStore(got); // F582: the same answer serves the icon's last resort and every other list's badge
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

// B643: what a package-list row (browse.js packageList) asks the category for: an app (an IPA's catalog row, a re-sign
// row, a record with a bundle ID) whose own section maps to no section icon. null for anything else (tweaks and the
// apps that already show their section's badge).
export function appBadgeItem(item) {
  if (!item || sectionIconName(item.section)) return null;
  const bundleId = item.bundleId ?? (item.kind === "ipa" || item.change === "resign" ? (item.bundle ?? item.id) : null);
  return bundleId ? { bundleId: String(bundleId).replace(/~.*$/, ""), source: item.category ?? null } : null;
}

// B643: the rows of a list of cells (nav/ui.js plain or grouped) or lists drawn by hand: each item is
// { host (the icon's positioned box), bundleId, source }; every host gets its badge once the categories are in.
export async function badgeCells(items, { categories = badgeCategories, paint = paintCornerBadge } = {}) {
  const want = (items ?? []).filter((i) => i?.host && i.bundleId);
  if (!want.length) return;
  const got = await categories(want.map((i) => ({ bundleId: i.bundleId, source: i.source ?? null })));
  for (const i of want) paint(i.host, got.get(i.bundleId.toLowerCase()) ?? null);
}
