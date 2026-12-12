// F556: the small corner category badge an app's icon wears (the same Cydia section icon tweak rows with their own
// icon show, core/sectionicons.js packageIcon). Pure JS, no DOM.
//
//   badgeCategory({ source, listed, genre })  -> "Games" | null   the section icon name, first hit wins:
//     source  the category of the AltStore source the app came from (its own, "games", "photo-video"...)
//     listed  the categories other added sources give the same bundle ID
//     genre   the App Store's primaryGenreName
//   A category that no section icon maps to (Lifestyle, Finance, News...) is no hit: the next one is tried.
//   badgeUrl(name)                             -> "icons/sections/Games.png" | null
import { sectionIconName, sectionIconUrl } from "./sectionicons.js";

const known = (c) => (typeof c === "string" && c.trim() ? sectionIconName(c) : null);

export function badgeCategory({ source = null, listed = [], genre = null } = {}) {
  for (const c of [source, ...(listed ?? []), genre]) {
    const n = known(c);
    if (n) return n;
  }
  return null;
}

export const badgeUrl = (name) => (name ? sectionIconUrl(name) : null);

// The bundle IDs' (lower case) section names from catalog rows (core/catalog.js slim: kind "ipa", section "Apps (Games)").
export function listedSections(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    const id = String(r?.bundle ?? r?.id ?? "").toLowerCase();
    if (r?.kind !== "ipa" || !id || !r.section) continue;
    out.set(id, [...(out.get(id) ?? []), r.section]);
  }
  return out;
}
