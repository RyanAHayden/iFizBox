// F611: a package from a source you haven't added, seen before adding it. A tap on a Search > Other Sources row pushes
// the package's Details page (browse.js renderPackage), made from the Canister row (core/canister.js mapResults): the
// row is kept as a preview package (shared-app-preview.js holdPreview) under a key of its own, so the page, its
// depiction and its header load as for an added package. The page says the package is in a repo you haven't added
// (canisterNotice), and the nav button, Add Source, does what the old sheet did (runCanisterAction).
//
//   canisterKey(repo)               -> the preview's source key ("cnstr-<hash of the repo's URL>")
//   canisterPackage(r)              -> the package, as catalog.package gives it, plus preview: { canister: r }
//   canisterHref(r, tab)            -> the route that opens its page
//   openCanisterPage(r, { go })     -> keeps the preview and pushes the page
//   canisterActions(r, opts)        -> the sheet's buttons: Add Source & Install / Add Source & Add to App / Add Source, View Repo
//   runCanisterAction(r, ctx, deps) -> the nav button's tap: the sheet, then the pick
//   canisterNotice(r)               -> "<name> is in <repo>, which you haven't added." (+ the Unknown-repo warning), a node
// SPDX-License-Identifier: GPL-3.0-or-later
import { holdPreview } from "../shared-app-preview.js";
import { format } from "../router.js";
import { go as navGo, goOver } from "../nav/go.js";
import { el, grouped } from "../nav/ui.js";
import { showActionSheet } from "../nav/actionsheet.js";
import { showAlert } from "../nav/alert.js";
import { showHUD } from "../nav/hud.js";
import { getBackend, getArch } from "../backend.js";
import { sourceWarning } from "../core/warnings.js";
import { settings } from "../settings-store.js";
import { detectMode } from "../core/settings.js";
import { tweakSourcesOn } from "../core/sources.js";
import { injectableWith, mapResults, normalRepo } from "../core/canister.js";
import { injectableFromFields } from "../core/tweakfields.js";
import { sectionName } from "../core/sections.js";
import { NAME } from "../brand.js";
import { canisterApi, ADD_SOURCE_AND_ADD, VIEW_REPO, addSourceAndInstall, addSourceAndAddToApp } from "./extras.js";

export const ADD_SOURCE = "Add Source";
export const ADD_SOURCE_AND_INSTALL = "Add Source & Install";
// An added source whose packages aren't loaded (the guides' OpenSSH link, screens/guides.js).
export const REFRESH_AND_INSTALL = "Refresh Source & Install";
export const GO_TO_SOURCES = "Go to Sources";
// What backend.addSource takes: a flat repo's URL, or a suite with its components. Null: no components known.
const inputOf = (repo) => (repo.flat ? repo.uri : repo.components?.length ? { uri: repo.uri, dist: repo.dist, components: repo.components } : null);
const where = (r) => (r.repo.added ? `${r.name} is in ${r.repo.name}, one of your sources, but ${r.missing
  ? "it isn't listed there for this device." : "its packages aren't loaded."}`
  : `${r.name} is in ${r.repo.name}, which you haven't added.`);

// A short stable key from the repo's URL, with no characters a route needs to escape.
export function canisterKey(repo) {
  let h = 5381;
  for (const c of normalRepo(repo.uri)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `cnstr-${h.toString(36)}`;
}

// The sideload app on a phone without a jailbreak, where tweaks go into apps.
const tweaksOn = () => tweakSourcesOn(settings.deviceType(), detectMode());

// The Details page's package for a Canister row: the stanza fields renderPackage reads, no .deb and no history.
// B731: there (`tweaks`) a tweak that can go into an app is marked `injectable`, by the list's check, as
// core/catalog.js marks an added source's, so Works On doesn't say "Jailbreak only".
export function canisterPackage(r, { tweaks = tweaksOn() } = {}) {
  const key = canisterKey(r.repo);
  const sileo = r.sileoDepiction || null;
  const html = r.htmlDepiction || null;
  const stanza = { package: r.id, name: r.name, version: r.version, author: r.author || undefined, section: r.section || undefined,
    description: r.description || undefined,
    tag: [r.tag, r.paid ? "cydia::commercial" : ""].filter(Boolean).join(", ") || undefined, // paid: the header says Paid
    architecture: r.arch || undefined, iconUrl: r.icon || undefined,
    ...(sileo ? { sileodepiction: sileo } : {}), ...(html ? { depiction: html } : {}) };
  if (tweaks && injectableWith(injectableFromFields, r).ok) stanza.injectable = true;
  const row = { id: r.id, name: r.name, short: r.description ?? "", version: r.version ?? "", section: sectionName(r.section),
    icon: r.icon ?? null, key, author: r.author ?? "", paid: r.paid === true };
  return { stanza, key, row, others: [], installedOnly: false, preview: { canister: r } };
}

// B821: a row of an added source's All Packages that its catalog left out (the sideload app loads injectable tweaks
// only). The same package from the row, under the source's key, with nothing to add or install.
export function listedPackage(r, key) {
  const pkg = canisterPackage(r, { tweaks: true });
  const injectable = pkg.stanza.injectable === true;
  delete pkg.stanza.injectable; // no .deb to put into an app
  return { ...pkg, key, row: { ...pkg.row, key }, preview: { listed: r, injectable } };
}

// The line under that page's header: why there is nothing to install. The row's own verdict can't tell (it has no
// Depends, which rules out many), so a source that loaded and left it out means a jailbreak; one that didn't load
// (`loaded` false) may still bring a row that looks injectable.
export function listedNotice({ listed: r, injectable }, { loaded = true } = {}) {
  return grouped([{ footer: injectable && !loaded ? `Refresh Sources, then open ${r.name} again to add it to an app.`
    : `${r.name} needs a jailbreak, so it can't be added to an app.` }]);
}

export const canisterHref =(r, tab = "search") => format({ tab, path: [`package:${r.id}@${canisterKey(r.repo)}`] });

export function openCanisterPage(r, { go = navGo, tab = "search" } = {}) {
  holdPreview(canisterKey(r.repo), r.id, canisterPackage(r));
  go(canisterHref(r, tab));
}

// B842: the preview once its source has been added from the page (`missing`: loaded, and it isn't listed there):
// kept in place of the old one, for the page to be drawn again from. -> the package.
export function addedPreview(r, { missing = false } = {}) {
  const now = { ...r, missing, repo: { ...r.repo, added: true } };
  return holdPreview(canisterKey(r.repo), r.id, canisterPackage(now));
}

// The page opened again after a reload, its kept preview gone: the row asked of Canister again; once its source is added
// and loaded, the package from there (`own()`: from any added source). -> the package, or null.
export async function reloadCanisterPage(id, key, { api = canisterApi(), backend = getBackend(), arch = getArch(), own = async () => null } = {}) {
  if (!String(key ?? "").startsWith("cnstr-")) return null;
  try {
    const [json, have] = await Promise.all([api.lookup(id), backend.sources()]);
    const r = mapResults(json, { have, arch }).find((x) => x.id === id && canisterKey(x.repo) === key && !sourceWarning(x.repo.uri));
    if (!r) return null;
    const loaded = r.repo.added ? await own() : null;
    if (loaded?.key && !loaded.installedOnly) return loaded;
    const pkg = canisterPackage(r);
    holdPreview(key, id, pkg);
    return pkg;
  } catch { return null; } // offline
}

// The sheet's buttons: the jailbreak app's flat source adds and installs, the sideload app's tweak adds and goes into an
// app, the site just adds; View Repo (Find More's page) where Canister knows the repo. A source with a suite but no
// known components can't be added here (Sources > Edit does), so it has View Repo only.
export function canisterActions(r, { mode = detectMode(), tweaks = false, canQueue = false } = {}) {
  if (r.repo.added) return [mode === "jailbreak" && canQueue ? REFRESH_AND_INSTALL : GO_TO_SOURCES];
  const out = [];
  if (tweaks) out.push(ADD_SOURCE_AND_ADD);
  else if (inputOf(r.repo)) out.push(mode === "jailbreak" && canQueue ? ADD_SOURCE_AND_INSTALL : ADD_SOURCE);
  if (r.repo.slug) out.push(VIEW_REPO);
  return out;
}

// The nav bar button that opens those: what its sheet can do.
export function canisterLabel(r, { mode = detectMode(), queue = canQueue(getBackend()) } = {}) {
  if (!r.repo.added) return ADD_SOURCE;
  return mode === "jailbreak" && queue ? "Install" : "Sources";
}

// The line under the header: where the package is, that it isn't added, and Unknown repos' warning.
export function canisterNotice(r, { kind = null } = {}) {
  const draw = (k) => {
    const unknown = k === "unknown" && !r.repo.added ? ` ${NAME} hasn't checked this repo.` : "";
    const suite = r.repo.added || inputOf(r.repo) ? "" : ` It uses suite "${r.repo.dist}": add it from Sources > Edit.`;
    const arch = r.archOk === false ? ` Built for ${r.arch}, not this device.` : "";
    return grouped([{ footer: `${where(r)}${unknown}${suite}${arch}` }]);
  };
  const slot = el("div", "canister-notice-slot");
  slot.append(draw(kind));
  // the repo's trust (screens/findmore.js labelOf), once that module is in: an Unknown repo's warning joins the line
  if (!kind) import("./findmore.js").then(({ labelOf }) => {
    if (labelOf(r.repo).kind === "unknown") slot.replaceChildren(draw("unknown"));
  }, () => {});
  return slot;
}

const canQueue = (b) => typeof b?.queue === "function";

// The nav button's tap on a preview page. `redraw(pkg)` draws that page again (B842), the other `deps` are seams for the
// tests. Resolves like offerTweak: "cancel" | "view" | ...
export async function runCanisterAction(r, ctx, { sheet = showActionSheet, go = navGo, backend = getBackend(), tweaks = null,
  add = null, kind = null, catalog: seam = null, open = goOver, redraw = () => {}, alert = showAlert, addToApp: toApp = null,
  changed = null } = {}) {
  const isTweaks = tweaks ?? tweaksOn();
  const buttons = canisterActions(r, { tweaks: isTweaks, canQueue: canQueue(backend) });
  const findmore = await import("./findmore.js");
  const trust = kind ?? findmore.labelOf(r.repo).kind;
  const unknown = trust === "unknown" && !r.repo.added ? ` ${NAME} hasn't checked this repo.` : "";
  if (!buttons.length) {
    await showAlert({ title: r.name, message: `${r.repo.uri}\nThis source uses suite "${r.repo.dist}": add it from Sources > Edit.`, buttons: ["OK"] });
    return "cancel";
  }
  const i = await sheet({ title: `${where(r)}${unknown}`, buttons });
  const pick = buttons[i];
  if (pick === GO_TO_SOURCES) { go(format({ tab: "sources" })); return "sources"; }
  if (pick === VIEW_REPO) { go(findmore.repoHref({ ...r.repo, count: null })); return "view"; }
  if (!pick) return "cancel";
  if (add) return add(r, pick);
  const hud = ctx?.showHUD ?? showHUD;
  if (pick === ADD_SOURCE_AND_ADD || pick === ADD_SOURCE_AND_INSTALL || pick === REFRESH_AND_INSTALL) {
    // B842: the package's own page takes the preview's place; with none to open, a source that was added all the same
    // has the preview drawn again.
    let opened = false;
    const deps = { backend, showHUD: hud, showAlert: alert, go, open: (href) => { opened = true; open(href); } };
    deps.catalog = seam ?? (await import("../catalog.js")).catalog;
    let got;
    if (pick === ADD_SOURCE_AND_ADD) {
      deps.addToApp = toApp ?? (await import("./tweaks.js")).addToApp;
      const sourcesChanged = changed ?? (await import("./manage.js")).sourcesChanged;
      got = await addSourceAndAddToApp(r, { ...deps, changed: () => sourcesChanged(ctx) });
    } else got = await addSourceAndInstall(r, deps);
    const want = normalRepo(r.repo.uri);
    if (!opened && !r.repo.added && (await backend.sources()).some((s) => normalRepo(s.uri) === want)) {
      redraw(addedPreview(r, { missing: got === "missing" }));
    }
    return got;
  }
  const done = hud("Verifying URL");
  let error = null;
  try { await backend.addSource(inputOf(r.repo)); } catch (e) { error = e; } finally { done(); }
  if (error) await alert({ title: error.title || "Verification Error", message: error.message, buttons: ["OK"] });
  else {
    redraw(addedPreview(r)); // B842
    await alert({ title: "Source Added", message: `${r.repo.name} is in your sources. Refresh Sources to list ${r.name}.`, buttons: ["OK"] });
  }
  return error ? "error" : "added";
}
