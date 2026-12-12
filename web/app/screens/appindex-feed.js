// SPDX-License-Identifier: GPL-3.0-or-later
// F582: feeds the one app identity index (core/appindex.js) from what the page has: install records, signed apps, the
// added sources' entries and the App Store's answers. Every list asks `appIndex()` for an app's icons and category.
// B625 (kept): Changes' Needs Re-sign rows and Installed's signed-only rows know only a signing.installed record, so
//   signedIcons(apps, { records, pkgsOf })  -> Map(installed bundle ID -> icon URL), for signing.installed's `apps`
//   withSignedIcons(rows, opts)              -> `rows` (by `id`, the installed bundle ID) with `icon` filled in where known
import { catalog, ALL, storeInfo } from "../catalog.js";
import { apps as appStore } from "../core/installed.js";
import { signedAppsNamed } from "../core/installed.js";
import { nativeBridge } from "../native.js";
import { detectMode } from "../core/settings.js";
import { createAppIndex } from "../core/appindex.js";

const index = createAppIndex(); // one per page load: icon failures (B648) and answers are shared by every list
globalThis.addEventListener?.("online", () => index.clearFailed()); // B648: the network is back: retry at once
export const appIndex = () => index;

async function catalogPkgs(id) {
  const first = await catalog.package(id, ALL);
  if (!first?.stanza) return [];
  const others = await Promise.all((first.others ?? []).filter((o) => o.key !== first.key).map((o) => catalog.package(id, o.key).catch(() => null)));
  return [first, ...others.filter((p) => p?.stanza)];
}

// Asks the sources (and, by `store`, the App Store) for these bundle IDs and files the answers in the index.
export async function feedIds(ids, { pkgsOf = catalogPkgs, store = storeInfo } = {}) {
  const list = [...new Set((ids ?? []).filter(Boolean))];
  await Promise.all(list.map(async (id) => {
    const got = await Promise.resolve(pkgsOf(id)).catch(() => []);
    index.addEntries(got.map((p) => ({ ...p, bundle: id, id: p.id ?? id })));
  }));
  try { index.addStore(await store(list.map((i) => i.toLowerCase()))); } catch { /* no App Store answer */ }
  return index;
}

export async function signedIcons(apps, { records = null, pkgsOf = catalogPkgs, store = null } = {}) {
  const out = new Map();
  const list = (Array.isArray(apps) ? apps : []).filter((a) => a?.bundleId);
  if (!list.length) return out;
  let recs = records;
  if (!recs) try { recs = await (await appStore()).all(); } catch { recs = []; }
  index.addRecords(recs ?? []).addSigned(list);
  await feedIds([...new Set(list.flatMap((a) => [a.originalBundleId, a.bundleId]).filter(Boolean))], { pkgsOf, store: store ?? (async () => ({})) });
  for (const a of list) {
    const url = index.icon(a.bundleId);
    if (url) out.set(a.bundleId, url);
  }
  return out;
}

export async function withSignedIcons(rows, { installed, native = nativeBridge(), mode = detectMode(), ...opts } = {}) {
  if (!Array.isArray(rows) || !rows.length || rows.every((r) => r?.icon)) return rows;
  let apps = installed?.apps;
  if (!apps) {
    if (mode === "sideload" && typeof native?.call === "function") {
      try { apps = (await signedAppsNamed(native))?.apps; } catch { apps = null; }
    }
    apps ??= rows.map((r) => ({ bundleId: r.id, name: r.name })); // the website's rows are its records' IDs
  }
  let icons;
  try { icons = await signedIcons(apps, opts); } catch { return rows; }
  return rows.map((r) => (r?.icon || !icons.get(r?.id) ? r : { ...r, icon: icons.get(r.id) }));
}
