// SPDX-License-Identifier: GPL-3.0-or-later
// F582: the one app identity index. Keyed by bundle ID (lower case); built once from every source: install records,
// signed apps, source entries (catalog packages) and the App Store lookup answers (B644's batch cache). Every list
// asks it for an app's icon URL(s), category and badge instead of keeping lookups of its own. Pure JS, no DOM.
//
//   const ix = createAppIndex({ now, ttl })
//   ix.addRecords(records)      install records { id, icon, category, self, originalId? }
//   ix.addSigned(apps)          signing.installed apps { bundleId, originalBundleId, name, credit: { key, name } }
//   ix.addEntries(pkgs)         catalog packages { key, stanza: { name, ipa: { iconURL }, iconUrl }, section }; `id` names the bundle ID
//   ix.addStore(answers)        applookup parseBatch answers { id: [avg, count, name, version, genre, artworkUrl512] }
//   ix.icons(id, { key, name }) -> [url, ...] best first, those that failed lately left out
//   ix.category(id, { source }) -> "Games" | null      ix.badge(id, { source }) -> { name, url } | null
//   ix.markFailed(url) / ix.failed(url) / ix.clearFailed()   an icon that did not load is skipped for `ttl` ms (B648)
//   ix.package(packageId)       a tweak's entry, by its package ID
// Icon order: the install record's, the source entry it was signed from (its credit's key), any source's entry for the
// original or installed ID (the one named as the app first), the App Store's artworkUrl512 last.
import { badgeCategory, badgeUrl } from "./appbadge.js";

export const ICON_RETRY_MS = 60000;
const lower = (s) => String(s ?? "").trim().toLowerCase();
const entryIcon = (p) => p?.stanza?.ipa?.iconURL || p?.stanza?.iconUrl || null;

export function createAppIndex({ now = () => Date.now(), ttl = ICON_RETRY_MS } = {}) {
  const apps = new Map(); // id -> { record, original (original bundle ID), credit, name, entries: [pkg], store, sections: [] }
  const pkgs = new Map(); // package ID -> pkg
  const bad = new Map(); // url -> when it failed
  const slot = (id) => {
    const k = lower(id);
    if (!k) return null;
    if (!apps.has(k)) apps.set(k, { record: null, originals: new Set(), credit: null, name: null, entries: [], store: null, sections: [], category: null });
    return apps.get(k);
  };
  const failed = (url) => {
    const at = bad.get(url);
    if (at === undefined) return false;
    if (now() - at >= ttl) { bad.delete(url); return false; }
    return true;
  };
  const named = (p, name) => name && lower(p?.stanza?.name) === name;
  const ix = {
    addRecords(records) {
      for (const r of records ?? []) {
        const s = r?.id && !r.self ? slot(r.id) : null;
        if (!s) continue;
        s.record = r;
        if (r.category) s.category = r.category;
        if (r.originalId) slot(r.originalId).record ??= r; // a re-signed app: its original ID shares the picture
      }
      return ix;
    },
    addSigned(list) {
      for (const a of list ?? []) {
        const s = slot(a?.bundleId);
        if (!s) continue;
        s.name = a.name ?? s.name;
        s.credit = a.credit ?? s.credit;
        if (a.originalBundleId) s.originals.add(lower(a.originalBundleId));
      }
      return ix;
    },
    addEntries(list) {
      for (const p of list ?? []) {
        const id = p?.bundle ?? p?.bundleId ?? p?.id;
        if (p?.id) pkgs.set(p.id, p);
        const s = slot(id);
        if (!s || !p?.stanza) continue;
        const at = s.entries.findIndex((e) => e.key === p.key);
        if (at < 0) { s.entries.push(p); if (p.section) s.sections.push(p.section); } else s.entries[at] = p;
      }
      return ix;
    },
    addStore(answers) {
      for (const [id, v] of Object.entries(answers ?? {})) {
        const s = slot(id);
        if (s && Array.isArray(v)) s.store = v;
      }
      return ix;
    },
    has: (id) => apps.has(lower(id)),
    package: (id) => pkgs.get(id) ?? null,
    icons(id, { key = null, name = null } = {}) {
      const s = apps.get(lower(id));
      if (!s) return [];
      const urls = [];
      const own = s.record?.icon;
      if (own) urls.push(own);
      for (const o of s.originals) { const r = apps.get(o)?.record?.icon; if (r) urls.push(r); }
      const want = lower(name ?? s.credit?.name ?? s.name);
      const k = key ?? s.credit?.key ?? null;
      const entries = [...s.entries];
      for (const o of s.originals) entries.push(...(apps.get(o)?.entries ?? []));
      const usable = entries.filter(entryIcon);
      const order = [
        ...(k ? usable.filter((p) => p.key === k && (!want || named(p, want))) : []),
        ...(k ? usable.filter((p) => p.key === k) : []),
        ...(want ? usable.filter((p) => named(p, want)) : []),
        ...usable,
      ];
      for (const p of order) urls.push(entryIcon(p));
      if (s.store?.[5]) urls.push(s.store[5]);
      return [...new Set(urls)].filter((u) => !failed(u));
    },
    icon: (id, opts) => ix.icons(id, opts)[0] ?? null,
    category(id, { source = null } = {}) {
      const s = apps.get(lower(id));
      return badgeCategory({ source: source ?? s?.category ?? null, listed: s?.sections ?? [], genre: s?.store?.[4] ?? null });
    },
    badge(id, opts) {
      const name = ix.category(id, opts);
      return name ? { name, url: badgeUrl(name) } : null;
    },
    markFailed: (url) => { bad.set(url, now()); },
    failed,
    clearFailed: () => bad.clear(),
  };
  return ix;
}

// F583: where an icon kept on the phone lives. The native shell stores every app/package/source icon it fetches on disk
// (native/Sources/IconCache.swift) under a key made from the icon's network URL, and serves it as
// ifizbox://app/icon/<key>. This is the key, the same function as IconCache.key in Swift (two FNV-1a 32-bit hashes of the
// URL's UTF-8 bytes, one per seed, as 16 hex digits). Pure; the vectors in appindex.test.js pin both sides.
const SEEDS = [0x811c9dc5, 0x01000193 ^ 0x9e3779b9];

function fnv(bytes, seed) {
  let h = seed >>> 0;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function iconKey(url) {
  const bytes = new TextEncoder().encode(String(url ?? ""));
  return SEEDS.map((s) => fnv(bytes, s)).join("");
}

// The shell's URL for a kept icon (it answers 404 when it has none).
export function keptIconUrl(url, origin = "ifizbox://app") {
  return `${origin}/icon/${iconKey(url)}`;
}
