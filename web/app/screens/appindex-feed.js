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

// `from`: catalog (waits for a load under way) or catalog.partial (B694: what the worker has now).
export async function catalogPkgs(id, from = catalog) {
  const first = await from.package(id, ALL);
  if (!first?.stanza) return [];
  const others = await Promise.all((first.others ?? []).filter((o) => o.key !== first.key).map((o) => from.package(id, o.key).catch(() => null)));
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

// F584: at start, everything the page already has goes in: install records, every added source's apps (their
// sections, so a category is known without a second lookup) and, for the ids asked, the App Store's answers.
let started = null;
// B687: a merged row has no stanza, only `icon`: it is kept as the entry's iconUrl, and every source's copy of each app
// is fed too (`pkgsOf`, the catalog's by default when the rows are the catalog's own).
export function feedAll({ records = null, rows = null, ids = [], store = storeInfo, pkgsOf = rows ? null : catalogPkgs } = {}) {
  return (async () => {
    let recs = records;
    if (!recs) try { recs = await (await appStore()).all(); } catch { recs = []; }
    index.addRecords(recs ?? []);
    let list = rows;
    if (!list) try { await catalog.ensure(); list = await catalog.list(ALL, ALL); } catch { list = []; }
    index.addEntries((list ?? []).filter((r) => r?.kind === "ipa" && (r.bundle ?? r.id))
      .map((r) => ({ ...r, bundle: r.bundle ?? r.id, key: `${r.key ?? ""}:${r.id}`, stanza: r.stanza ?? (r.icon ? { iconUrl: r.icon } : {}) })));
    if (pkgsOf) {
      const apps = [...new Set((list ?? []).filter((r) => r?.kind === "ipa" && r.id).map((r) => r.id))];
      await Promise.all(apps.map(async (id) => {
        const got = await Promise.resolve(pkgsOf(id)).catch(() => []);
        index.addEntries(got.map((p) => ({ ...p, bundle: id, id: p.id ?? id })));
      }));
    }
    const want = [...new Set([...(ids ?? []), ...(recs ?? []).map((r) => r?.id)].filter(Boolean))];
    if (want.length) try { index.addStore(await store(want.map((i) => String(i).toLowerCase()))); } catch { /* no answer */ }
    return index;
  })();
}
export const startIndex = (opts) => (started ??= feedAll(opts).catch(() => { started = null; return index; }));

// F584: an <img> over the index's icons for `bundleId` after `first` (the entry's own URL): a failed one is marked in
// the index (so every list skips it for a while) and the next one is tried; none left -> `onNone`.
export function iconUrls(bundleId, first = null) {
  const urls = [first, ...(bundleId ? index.icons(bundleId) : [])].filter((u) => u && !index.failed(u));
  return [...new Set(urls)];
}
export const iconFailed = (url) => { if (url) index.markFailed(url); };
