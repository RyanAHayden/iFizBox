// SPDX-License-Identifier: GPL-3.0-or-later
// B625: the source icon of an app iFizBox signed, for rows that only know its signing.installed record: Changes'
// Needs Re-sign rows (core/signing.js needsResign carries no icon) and Installed's signed-only rows (no install record,
// so no candidate either). Found on the Simulator with Alan's Gigantic Repo: those rows showed the grey "?" or a letter.
//   signedIcons(apps, { records, pkgsOf })  -> Map(installed bundle ID -> icon URL), for signing.installed's `apps`
//   withSignedIcons(rows, opts)              -> `rows` (by `id`, the installed bundle ID) with `icon` filled in where known
// Where an icon comes from, in order: the app's install record (by installed or original ID); the source entry it was
// signed from (its credit's key); any source's entry for its original or installed ID, the one named as it is first.
import { catalog, ALL } from "../catalog.js";
import { apps as appStore } from "../core/installed.js";
import { signedAppsNamed } from "../core/installed.js";
import { nativeBridge } from "../native.js";
import { detectMode } from "../core/settings.js";

const iconOf = (p) => p?.stanza?.ipa?.iconURL || p?.stanza?.iconUrl || null;

async function catalogPkgs(id) {
  const first = await catalog.package(id, ALL);
  if (!first?.stanza) return [];
  const others = await Promise.all((first.others ?? []).filter((o) => o.key !== first.key).map((o) => catalog.package(id, o.key).catch(() => null)));
  return [first, ...others.filter((p) => p?.stanza)];
}

export async function signedIcons(apps, { records = null, pkgsOf = catalogPkgs } = {}) {
  const out = new Map();
  const list = (Array.isArray(apps) ? apps : []).filter((a) => a?.bundleId);
  if (!list.length) return out;
  let recs = records;
  if (!recs) try { recs = await (await appStore()).all(); } catch { recs = []; }
  const byId = new Map((recs ?? []).filter((r) => r?.id && r.icon && !r.self).map((r) => [r.id, r.icon]));
  await Promise.all(list.map(async (a) => {
    const own = byId.get(a.bundleId) ?? (a.originalBundleId ? byId.get(a.originalBundleId) : null);
    if (own) { out.set(a.bundleId, own); return; }
    const ids = [...new Set([a.originalBundleId, a.bundleId].filter(Boolean))];
    const pkgs = (await Promise.all(ids.map((id) => pkgsOf(id).catch(() => [])))).flat().filter((p) => iconOf(p));
    if (!pkgs.length) return;
    const key = a.credit?.key ?? null;
    const name = String(a.credit?.name ?? a.name ?? "").trim().toLowerCase();
    const pick = (key && pkgs.find((p) => p.key === key && (!name || String(p.stanza?.name ?? "").trim().toLowerCase() === name)))
      ?? (key && pkgs.find((p) => p.key === key))
      ?? pkgs.find((p) => name && String(p.stanza?.name ?? "").trim().toLowerCase() === name)
      ?? pkgs[0];
    out.set(a.bundleId, iconOf(pick));
  }));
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
