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
import { go as navGo } from "../nav/go.js";
import { el, grouped } from "../nav/ui.js";
import { showActionSheet } from "../nav/actionsheet.js";
import { showAlert } from "../nav/alert.js";
import { showHUD } from "../nav/hud.js";
import { getBackend } from "../backend.js";
import { settings } from "../settings-store.js";
import { detectMode } from "../core/settings.js";
import { tweakSourcesOn } from "../core/sources.js";
import { injectableWith, normalRepo } from "../core/canister.js";
import { injectableFromFields } from "../core/tweakfields.js";
import { sectionName } from "../core/sections.js";
import { NAME } from "../brand.js";
import { ADD_SOURCE_AND_ADD, VIEW_REPO, addSourceAndInstall, addSourceAndAddToApp } from "./extras.js";

export const ADD_SOURCE = "Add Source";
export const ADD_SOURCE_AND_INSTALL = "Add Source & Install";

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

// The sheet's buttons: the jailbreak app's flat source adds and installs, the sideload app's tweak adds and goes into an
// app, the site just adds; View Repo (Find More's page) where Canister knows the repo. A source with a suite can't be
// added here (Sources > Edit does), so it has View Repo only.
export function canisterActions(r, { mode = detectMode(), tweaks = false, canQueue = false } = {}) {
  const out = [];
  if (tweaks) out.push(ADD_SOURCE_AND_ADD);
  else if (r.repo.flat) out.push(mode === "jailbreak" && canQueue ? ADD_SOURCE_AND_INSTALL : ADD_SOURCE);
  if (r.repo.slug) out.push(VIEW_REPO);
  return out;
}

// The line under the header: where the package is, that it isn't added, and Unknown repos' warning.
export function canisterNotice(r, { kind = null } = {}) {
  const draw = (k) => {
    const unknown = k === "unknown" ? ` ${NAME} hasn't checked this repo.` : "";
    const suite = r.repo.flat ? "" : ` It uses suite "${r.repo.dist}": add it from Sources > Edit.`;
    const arch = r.archOk === false ? ` Built for ${r.arch}, not this device.` : "";
    return grouped([{ footer: `${r.name} is in ${r.repo.name}, which you haven't added.${unknown}${suite}${arch}` }]);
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

// The nav button's tap on a preview page. `deps` are seams for the tests. Resolves like offerTweak: "cancel" | "view" | ...
export async function runCanisterAction(r, ctx, { sheet = showActionSheet, go = navGo, backend = getBackend(), tweaks = null,
  add = null, kind = null } = {}) {
  const isTweaks = tweaks ?? tweaksOn();
  const buttons = canisterActions(r, { tweaks: isTweaks, canQueue: canQueue(backend) });
  const findmore = await import("./findmore.js");
  const trust = kind ?? findmore.labelOf(r.repo).kind;
  const unknown = trust === "unknown" ? ` ${NAME} hasn't checked this repo.` : "";
  if (!buttons.length) {
    await showAlert({ title: r.name, message: `${r.repo.uri}\nThis source uses suite "${r.repo.dist}": add it from Sources > Edit.`, buttons: ["OK"] });
    return "cancel";
  }
  const i = await sheet({ title: `${r.name} is in ${r.repo.name}, which you haven't added.${unknown}`, buttons });
  const pick = buttons[i];
  if (pick === VIEW_REPO) { go(findmore.repoHref({ ...r.repo, count: null })); return "view"; }
  if (!pick) return "cancel";
  if (add) return add(r, pick);
  const hud = ctx?.showHUD ?? showHUD;
  if (pick === ADD_SOURCE_AND_ADD) {
    const [{ catalog }, { addToApp }, { sourcesChanged }] = await Promise.all([import("../catalog.js"), import("./tweaks.js"), import("./manage.js")]);
    return addSourceAndAddToApp(r, { backend, catalog, showHUD: hud, showAlert, addToApp, changed: () => sourcesChanged(ctx) });
  }
  if (pick === ADD_SOURCE_AND_INSTALL) {
    const { catalog } = await import("../catalog.js");
    return addSourceAndInstall(r, { backend, catalog, showHUD: hud, showAlert, go });
  }
  const done = hud("Verifying URL");
  let error = null;
  try { await backend.addSource(r.repo.uri); } catch (e) { error = e; } finally { done(); }
  if (error) await showAlert({ title: error.title || "Verification Error", message: error.message, buttons: ["OK"] });
  else await showAlert({ title: "Source Added", message: `${r.repo.name} is in your sources. Refresh Sources to list ${r.name}.`, buttons: ["OK"] });
  return error ? "error" : "added";
}
