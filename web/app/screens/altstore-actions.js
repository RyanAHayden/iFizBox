// C77: the app page's Install / Queue / Modify actions, split out of altstore.js unchanged (altstore.js re-exports
// them, so every importer is as before). What they share with the page (installRows, the held forgets, the
// signed record) is imported back from altstore.js: used only inside functions, so the cycle is harmless.
import { installRows, appBundleId, signedRecordOf } from "./altstore-install.js";
import { clearingTweaks, tweakIdsOf, forgetHeld, holdForget, cancelHeldForget, appPageOf, markedRecord, FORGET_SIGNED_TITLE, MARK_NOT_INSTALLED_LABEL } from "./altstore-marks.js";
import { grouped, placeholder, el, note } from "../nav/ui.js";
import { format } from "../router.js";
import { catalog, ALL } from "../catalog.js";
import { getBackend } from "../backend.js";
import { mediaUrl } from "./depiction.js";
import { installOptions } from "../core/altstore.js";
import { sameBuilds, pickBuild, uniqueVersions } from "../core/appbuilds.js"; // B514b
import { appLinks, appGithub, altShots, loadPreviews, dedupeShots } from "../core/previews.js";
import { settings } from "../settings-store.js";
import { displayName, githubAvatarUrl } from "../core/sources.js";
import { compat } from "../core/compat.js";
import { currentDevice } from "../device.js";
import { detectMode } from "../core/settings.js";
import { apps, recordInstall, removeInstall, onAppsChange } from "../core/installed.js";
import { pageInstall } from "../core/installed.js"; // B358; B483: by the installed bundle ID, on its own source only
import { entryRecord } from "../core/altstore.js"; // B562
import { signAndInstall, isSelfIpa, originalWarning } from "../signing/install.js";
import { localSigning } from "../signing/common.js";
import { TOO_BIG_FOOTER } from "../signing/toobig.js";
import { overSiteLimit } from "../core/websign.js";
import { siteGateRows, markiFizBoxInstalled, websiteInstallsOn } from "../websign-gate.js";
import { showAlert } from "../nav/alert.js";
import { showActionSheet, upgradeIndex } from "../nav/actionsheet.js";
import { guarded } from "../nav/tapguard.js";
import { setSourceShare, headerShareButton } from "./handoff.js";
import { sourceErrorGroup } from "./sourceerror.js"; // B177
import { openIpaInstall, markIpaNeeds } from "./ipa-install.js";
import { ipaInstallAvailable } from "../ipa-install.js";
import { IPA_FOOTER } from "../core/ipainstall.js";
import { appQueue } from "../app-queue.js";
import { appJob, listedOf, appNavLabel, modifyActions, resignJob, MARK_NOT_INSTALLED, destructiveOf, sizeText as formatSize } from "../core/appqueue.js";
import { markedVersionOnSource, markedResignJob } from "../core/appqueue.js"; // F221
import { signatureState, signedIndex, resignWindow } from "../core/signing.js";
import { deviceError } from "../core/signing.js"; // B338
import { compareVersions } from "../core/apt.js";
import { altVersionList } from "../core/catalog.js"; // B232: Install Which Version? offers what Version History does
import { ignoreVersionLabel, withVersionButton, versionToStore, IGNORE_VERSION } from "../core/appupdates.js"; // F281
import { queueApp } from "./queue.js";
import { keepSource } from "../shared-app-preview.js"; // B823
import { descriptionGroup } from "./description.js";
import { infoGroup, sourceHeader } from "./sourcepage.js"; // F384: one source page
import { storeHeader, headerLine, storeTabs, whatsNewGroup } from "./storepage.js";
import { appRows, moreInfoShown, detailRows, descGroup, tileCells, footerGroup, detailsFooter, MORE_INFO_LABEL,
  PREVIEW_HEADER } from "./details.js"; // F350
import { rowIcon } from "../icons/rowicons.js";
import { reviewsTab } from "./reviews.js";
import { reviewsApi, reviewsBase, pageRating } from "../core/reviews.js";
import { needsCheck, savedInfo, withIpaInfo, checkIpa, ipaInfoUrl, ipaOverrides } from "../core/ipainfo.js";
import { PUBLIC_SITE } from "../core/handoff.js";
import { lookupApp, lookupNeed, mergeDetails, pageLinks, lookupUrl, workerLookupUrl, regionOf, ownPageLinks,
  storeTrackId, storeReviews, reviewsFeedUrl, workerReviewsUrl } from "../core/applookup.js";
import { NAME, BUNDLE_ID } from "../brand.js";
import { addNavIcon } from "../nav/navbar.js";
import { haptic } from "../nav/haptic.js";
import { showHUD } from "../nav/hud.js";
import { showUndoBar } from "../nav/undobar.js"; // F242a
import { slideChange, isWatched } from "../nav/slide.js"; // B191
import { handleOf } from "../nav/go.js";
import { APP_MODE_LABEL } from "../core/appqueue.js"; // F242a
import { installedOnPhone } from "../core/appqueue.js"; // B136
import { whereFromGroup, reportBanner, reports, reportMalicious } from "./safety.js"; // F291
import { addTweaksGroup } from "./tweaks.js"; // F302a
import { EASE, DURATION } from "../nav/motion.js";
import { coverDark } from "../nav/statusbar.js"; // B401
import { nativeBridge } from "../native.js";

// ---- F242a: the jailbreak app page's queue toggle, where F210's mark toggle sits in the other builds ----------------
// A + bar button left of Install / Modify: a tap puts the app in the jailbreak app queue (B71a, app-queue.js, run by
// the helper from Confirm) quietly, as a row's swipe does (no Confirm sheet), with a haptic tick and F193's undo bar.
// The job is the one the nav button's Install / Upgrade / Reinstall queues (core/appqueue.js appJob at the newest
// version; its mode says which). While the app is queued (by this, a row's swipe, Modify or Confirm) it shows an x
// that takes it back out; it follows the queue live. Hidden for iFizBox's own app and an app with no IPA to install.
export const QUEUE_ADD_LABEL = "Add to Queue";
export const QUEUE_REMOVE_LABEL = "Remove from Queue";

export function queueToggleApplies(app, { mode = detectMode(), available = ipaInstallAvailable(mode) } = {}) {
  if (mode !== "jailbreak" || !available) return false;
  const id = String(app?.bundleIdentifier ?? "");
  if (!id || id === BUNDLE_ID || id.startsWith(`${BUNDLE_ID}.`)) return false;
  return !app.versions?.some((x) => isSelfIpa(x?.downloadURL));
}

// What a + tap queues: the newest version's job, its mode from the installed record (Install, Upgrade, Reinstall).
export async function queueToggleJob(pkg, source, { store = apps } = {}) {
  const app = pkg?.stanza?.ipa;
  const rec = app ? await markedRecord(app, store) : null;
  const job = appJob(pkg, { installed: rec ? rec.version || null : null, source: source ? displayName(source) : null });
  return job ? { app: "install", ...job } : null;
}

// The undo bar's line, as a row's swipe words it (browse.js swipeMessage): "Install Foo queued", "Upgrade Foo cancelled".
export function queueToggleMessage(job, name, added) {
  const label = job?.mode === "remove" ? "Remove" : APP_MODE_LABEL[job?.mode] ?? "Install";
  return `${label} ${name} ${added ? "queued" : "cancelled"}`;
}

const queueUndo = (opts) => showUndoBar(opts);

// The button. `refresh()` redraws it from the queue; the page's subscription calls it on every change.
export function queueToggle(pkg, source, { queue = appQueue, store = apps, buzz = haptic, undo = queueUndo } = {}) {
  const app = pkg?.stanza?.ipa;
  const id = app?.bundleIdentifier;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "bar-button bar-icon queue-toggle";
  const show = () => {
    const on = Boolean(queue.get(id));
    b.classList.toggle("is-queued", on);
    b.setAttribute("aria-label", on ? QUEUE_REMOVE_LABEL : QUEUE_ADD_LABEL);
    return on;
  };
  show();
  let busy = false;
  b.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    try {
      const prev = queue.get(id);
      let job = null;
      if (!prev) {
        job = await queueToggleJob(pkg, source, { store });
        if (!job) return; // nothing to install: leave the queue as it is
      }
      try { buzz(); } catch { /* no haptics here */ }
      const name = prev?.name || job?.name || app?.name || id;
      if (prev) queue.clear(id);
      else { queue.add(job, { quiet: true }); import("./kept-tweaks-job.js").then((m) => m.keepTweaksOnJob(job, { queue })).catch(() => {}); } // B654
      show();
      undo({ message: queueToggleMessage(prev ?? queue.get(id) ?? job, name, !prev), onUndo: () => {
        if (!prev) queue.clear(id);
        else { try { queue.add(prev, { quiet: true }); } catch { /* it can't be queued again */ } }
      } });
    } catch { /* the queue refused it: nothing changed */ } finally { busy = false; show(); }
  });
  b.refresh = show;
  return b;
}

// F80: the app page's nav button (browse.js packageActions) and its Install row, where the phone signs (the sideload
// app): Install / Upgrade / Reinstall queue the app and open Confirm (screens/queue.js); while it is queued the
// button reads Modify and offers Clear, as Cydia's does. False when the queue doesn't apply (the jailbreak build, the
// website, a source-signed link, no IPA): the caller
// does what it did before. F85: `version` (Version History's row) queues that version instead of the newest, with no
// Modify sheet: queuing it replaces whatever version of the app was queued.
// F94: an installed app's sheet ends with Mark as Not Installed (red), which forgets its record (`forget`); on the
// website (no queue) the sheet is siteModify's.
export async function appPageAction(pkg, source, { queue = appQueue, ask = showActionSheet, add = queueApp,
  mode = detectMode(), ready = async () => true, store = apps, version = null, url = null, signedOf = (id) => signedRecordOf(id, { mode }),
  forget = async (id) => removeInstall(await store(), id), siteInstall = siteInstallVersion, warn = originalWarning,
  iv = settings.ignoredVersions,
  forgetSigned = (s) => nativeBridge()?.call?.("signing.forget", { bundleId: s.bundleId }), body = null } = {}) {
  const app = pkg?.stanza?.ipa;
  // B372: an app whose forget is held reads as not installed; installing it again cancels the held forget first, so the
  // page being left doesn't forget the new install
  const held = forgetHeld(app?.bundleIdentifier);
  if (mode === "site" && app && !version) {
    if (held) { cancelHeldForget(app.bundleIdentifier); return false; } // Install: signed in the browser, as before
    return siteModify(pkg, source, { ask, store, forget, siteInstall, iv });
  }
  if (mode !== "sideload" || !app) return false; // F89: the website queues nothing
  let rec = null;
  let signed = held ? null : await Promise.resolve().then(() => signedOf(app.bundleIdentifier)).catch(() => null); // F91: Modify offers Re-sign
  // B358; B483: only this source's: another source's app under the same bundle ID gets a fresh Install, not Modify
  if (!held) {
    let records = [];
    try { records = await (await store()).all(); } catch { /* no store */ }
    ({ rec, signed } = pageInstall(records, app.bundleIdentifier, signed, pkg?.key, app));
  }
  const job = appJob(pkg, { installed: rec ? rec.version || null : null, version, url, source: source ? displayName(source) : null });
  if (!job || !(await ready())) return false;
  const chosen = (j) => (url ? j : buildJob(pkg, j, { ask, source })); // B514b: a row's url names the build already
  // F246: a fresh install (no record) asks F243's once-per-app question before it is queued; Cancel queues nothing.
  const addFresh = async () => {
    const picked = await chosen(job);
    if (!picked) return true;
    const j = rec ? picked : await queueOriginalCheck(picked, warn);
    if (j && held) cancelHeldForget(app.bundleIdentifier); // B372
    if (j) add(j, { queue });
    return true;
  };
  if (version) return addFresh();
  const newest = app.versions[0]?.version ?? null;
  // B358: signed by iFizBox with no record matching the source's entry: installed all the same
  const installed = rec ? rec.version || "" : signed ? signed.version || "" : null;
  const older = installed ? uniqueVersions(app.versions).map((x) => x.version).filter((v) => compareVersions(v, installed) < 0) : [];
  // F221: marked as installed (no signature of iFizBox's): Re-sign while the source still has the installed version
  const onSource = !signed && Boolean(markedVersionOnSource(pkg, installed));
  // B358: a Re-sign is queued under the installed bundle ID, which a custom one makes another than the source's
  const queuedId = queue.get(job.id) ? job.id : signed?.bundleId && queue.get(signed.bundleId) ? signed.bundleId : null;
  const state = { queued: Boolean(queuedId), installed, newest, older: older.length > 0, signed: Boolean(signed), onSource, build: "sideload" };
  if (!state.queued && installed == null && !state.signed) return addFresh();
  // Modify (installed or queued), as Cydia's: Upgrade/Reinstall, Downgrade (then which version), or Clear.
  const ver = versionButtonOf(modifyActions(state), { id: job.id, installed, newest, iv: state.queued ? null : iv });
  const { buttons } = ver;
  const i = await ask({ title: app.name, buttons, destructive: redWith(buttons, destructiveOf(buttons)), primary: upgradeIndex(buttons) });
  if (i < 0) return true;
  if (ver.run(buttons[i])) return true;
  if (buttons[i] === "Clear") queue.clear(queuedId ?? job.id);
  else if (buttons[i] === MARK_NOT_INSTALLED) {
    // F529: forgetting iFizBox's signature loses the expiry tracking: ask first; Cancel keeps it marked
    if (signed && (await ask({ title: FORGET_SIGNED_TITLE, buttons: [MARK_NOT_INSTALLED_LABEL], destructive: 0 })) !== 0) return true;
    // B358: iFizBox's signature goes too, or the app still reads as installed (Installed's Remove from List does both)
    const run = clearingTweaks(async () => {
      if (signed) await Promise.resolve().then(() => forgetSigned(signed)).catch(() => {});
      await Promise.resolve().then(() => forget(rec?.id ?? app.bundleIdentifier)).catch(() => {});
    }, tweakIdsOf(app, signed, rec)); // B657
    // B372: from the app page, held until the page is left (Mark as Installed meanwhile keeps the signature's expiry)
    const page = body ?? appPageOf(app.bundleIdentifier);
    if (page) holdForget(app.bundleIdentifier, run, page);
    else await run();
  }
  // B358: signing.resign finds the app by the bundle ID it is installed under (a custom one too), not the source's
  else if (buttons[i] === "Re-sign" && signed) add({ ...resignJob(signed), id: signed.bundleId || job.id, icon: job.icon }, { queue });
  else if (buttons[i] === "Re-sign") { // F221
    const r = markedResignJob(pkg, installed, { source: source ? displayName(source) : null });
    if (r) add(r, { queue });
  }
  else if (buttons[i] === "Downgrade") {
    const j = await ask({ title: "Downgrade to", buttons: older });
    const pick = j >= 0 ? appJob(pkg, { installed, version: older[j], source: source ? displayName(source) : null }) : null;
    const build = pick ? await buildJob(pkg, pick, { ask, source }) : null;
    if (build) add(build, { queue });
  } else {
    const build = await chosen(job);
    if (build) add(build, { queue });
  }
  return true;
}

// B514b: the job for the build picked of `job`'s version (core/appbuilds.js): `job` itself when it has one build, null
// for Cancel.
async function buildJob(pkg, job, { ask = showActionSheet, source = null } = {}) {
  const versions = pkg.stanza.ipa.versions;
  const v = versions.find((x) => x.downloadURL && installOptions(x, null).download === job.url);
  const b = v ? await pickBuild(versions, v, ask) : null;
  if (v && !b) return null;
  if (!b || b === v) return job;
  return appJob(pkg, { installed: job.installed, url: b.downloadURL, source: source ? displayName(source) : null });
}

// F246: F243's original-app warning (signing-client.js originalWarning) for a job the app page is about to queue.
// -> the job as it goes in (Install a Copy: options.edits.keepBundleId false, the old way, a copy beside the
// original), or null for Cancel. A failing check queues the job as it was.
export async function queueOriginalCheck(job, warn = originalWarning) {
  if (!job) return job;
  const choice = await Promise.resolve().then(() => warn({ bundleId: job.id, name: job.name || "" })).catch(() => "install");
  if (choice === "cancel") return null;
  if (choice !== "copy") return job;
  const edits = { ...(job.options?.edits ?? {}), keepBundleId: false };
  return { ...job, options: { ...(job.options ?? {}), edits } };
}

// F401: the job the app page's Install / Upgrade / Reinstall queues for an app not signed here, without queuing it
// (appPageAction's, F243's question included: Cancel gives null). null: nothing to queue.
export async function appPageJob(pkg, source, { mode = detectMode(), store = apps, warn = originalWarning } = {}) {
  const app = pkg?.stanza?.ipa;
  if (mode !== "sideload" || !app) return null;
  const held = forgetHeld(app.bundleIdentifier);
  let rec = null;
  if (!held) try { rec = pageInstall(await (await store()).all(), app.bundleIdentifier, null, pkg?.key, app).rec; } catch { /* no store */ } // B483
  const job = appJob(pkg, { installed: rec ? rec.version || null : null, source: source ? displayName(source) : null });
  if (!job) return null;
  const j = rec ? job : await queueOriginalCheck(job, warn);
  if (j && held) cancelHeldForget(app.bundleIdentifier); // B372
  return j;
}

// B69: the jailbreak app's Modify for an installed app (a record in core/installed.js, as the nav label reads it):
// Cydia's sheet instead of installing at once. Upgrade or Reinstall, Ignore Upgrades (Settings' Ignored Upgrades,
// kept on the device: no dpkg hold for an app) while a newer version is out or once it's ignored, Remove (red: the
// Installed tab's Delete, which asks again), Downgrade (then which version) and Version. `install(version)`
// installs one of the app's versions (browse.js: the helper's Install row), `history()` opens the Version page (null:
// no row). Resolves false when the app isn't installed (Install keeps its one tap), true once the sheet took over.
export const IGNORE_UPGRADES = "Ignore Upgrades";
export const STOP_IGNORING = "Stop Ignoring Upgrades";
export function jailbreakModifyButtons({ installed = "", newest = null, held = false, older = false, history = false } = {}) {
  const upgrade = Boolean(newest && installed && compareVersions(newest, installed) > 0);
  return [...modifyActions({ installed, newest, build: "jailbreak" }).filter((b) => b !== "Remove"),
    ...(held ? [STOP_IGNORING] : upgrade ? [IGNORE_UPGRADES] : []), "Remove",
    ...(older ? ["Downgrade"] : []), ...(history ? ["Version"] : [])];
}

// F281: Ignore This Version / Stop Ignoring This Version (core/appupdates.js) on an app's sheet, after Upgrade.
// -> { buttons, run(label) -> true when it was that button }. `iv`: core/settings.js ignoredVersions.
export function versionButtonOf(buttons, { id, installed, newest, held = false, iv = settings.ignoredVersions } = {}) {
  const label = id && iv ? ignoreVersionLabel({ installed, newest, ignored: iv?.get?.(id, { dpkg: false }) ?? null, held }) : null;
  return {
    buttons: withVersionButton(buttons, label),
    run(b) {
      if (!label || b !== label) return false;
      iv.set(id, versionToStore(label, newest), { dpkg: false });
      return true;
    },
  };
}
const redWith = (buttons, more) => (buttons.includes(IGNORE_VERSION)
  ? [...[].concat(more), buttons.indexOf(IGNORE_VERSION)].filter((i) => i >= 0) : more);

export async function jailbreakModify(pkg, { install, history = null, ask = showActionSheet, store = apps, holds = settings.holds,
  remove = removeAppFromPhone, iv = settings.ignoredVersions } = {}) {
  const app = pkg?.stanza?.ipa;
  if (!app) return false;
  let rec = null;
  try { rec = entryRecord(await (await store()).all(), app); } catch { /* no store */ } // B562
  if (!rec) return false;
  const installed = rec.version || "";
  const versions = app.versions.filter((x) => x?.version);
  const newest = versions[0]?.version ?? null;
  const older = installed ? uniqueVersions(versions).filter((x) => compareVersions(x.version, installed) < 0) : []; // B514b
  const held = holds.has(app.bundleIdentifier);
  const ver = versionButtonOf(jailbreakModifyButtons({ installed, newest, held, older: older.length > 0, history: Boolean(history) && versions.length > 1 }),
    { id: app.bundleIdentifier, installed, newest, held, iv });
  const { buttons } = ver;
  const i = await ask({ title: app.name, buttons, destructive: redWith(buttons, [buttons.indexOf(IGNORE_UPGRADES), buttons.indexOf("Remove")]), primary: upgradeIndex(buttons) });
  if (i < 0) return true;
  const b = buttons[i];
  if (ver.run(b)) return true;
  if (b === "Upgrade" || b === "Install") await install(versions[0]);
  else if (b === "Reinstall") await install(versions.find((x) => x.version === installed) ?? versions[0]);
  else if (b === IGNORE_UPGRADES || b === STOP_IGNORING) await holds.set(app.bundleIdentifier, b === IGNORE_UPGRADES, { dpkg: false });
  else if (b === "Remove") await remove({ id: app.bundleIdentifier, name: app.name || rec.name || app.bundleIdentifier });
  else if (b === "Downgrade") {
    const j = await ask({ title: "Downgrade to", buttons: older.map((x) => x.version) });
    if (j >= 0) await install(older[j]);
  } else if (b === "Version") history();
  return true;
}

// B69: Remove from the Modify sheet: the Installed tab's Delete (B46: the helper uninstalls the app behind a HUD once the
// sheet is confirmed; a record of an app that is gone is only forgotten).
async function removeAppFromPhone({ id, name }) {
  const [{ rememberedApps }, { confirmDelete }] = await Promise.all([import("../app-updates.js"), import("./installed.js")]);
  let r = null;
  try { r = (await rememberedApps({ mode: "jailbreak" })).find((x) => x?.id === id) ?? null; } catch { /* no records */ }
  await confirmDelete(r ?? { id, name }, { mode: "jailbreak" });
}

// F94: the website's Modify, for an app marked installed (core/installed.js's record): Upgrade or Reinstall resolve
// false, so the caller installs the newest as before (browse.js packageActions: the browser signs it); Downgrade asks
// which version and installs that one (`siteInstall`); Mark as Not Installed forgets the record. Not installed: false.
async function siteModify(pkg, source, { ask, store, forget, siteInstall, iv = settings.ignoredVersions }) {
  const app = pkg.stanza.ipa;
  let rec = null;
  try { rec = entryRecord(await (await store()).all(), app); } catch { /* no store */ } // B562
  if (!rec) return false;
  const installed = rec.version || "";
  const newest = app.versions[0]?.version ?? null;
  const older = installed ? uniqueVersions(app.versions).filter((x) => compareVersions(x.version, installed) < 0) : []; // B514b
  const same = markedVersionOnSource(pkg, installed); // F221: Re-sign signs the installed version again in the browser
  const ver = versionButtonOf(modifyActions({ installed, newest, older: older.length > 0, onSource: Boolean(same), build: "site" }),
    { id: app.bundleIdentifier, installed, newest, iv });
  const { buttons } = ver;
  const i = await ask({ title: app.name, buttons, destructive: redWith(buttons, destructiveOf(buttons)), primary: upgradeIndex(buttons) });
  if (i < 0) return true;
  if (ver.run(buttons[i])) return true;
  if (buttons[i] === MARK_NOT_INSTALLED) { await Promise.resolve().then(() => forget(app.bundleIdentifier)).catch(() => {}); return true; }
  if (buttons[i] === "Re-sign") { await siteInstall(pkg, same, source); return true; }
  if (buttons[i] === "Downgrade") {
    const j = await ask({ title: "Downgrade to", buttons: older.map((x) => x.version) });
    if (j >= 0) await siteInstall(pkg, older[j], source);
    return true;
  }
  return false;
}

// The website's Install of one version (installRows' first row: signed in the browser, or the source's own link),
// recorded once it installs, as browse.js recordApp does.
export async function siteInstallVersion(pkg, v, source) {
  const app = pkg.stanza.ipa;
  const record = () => apps().then((store) => recordInstall(store, { id: app.bundleIdentifier, name: app.name, version: v.version, key: pkg.key,
    source: app.sourceUrl, sourceName: app.sourceName || (source ? displayName(source) : ""), icon: app.iconURL })).catch(() => {})
    .then(() => keepSource(pkg.preview?.answer)); // B823
  const { rows, gated } = installRows(v, app.sourceUrl, undefined, record, null, app.name, { appId: pkg.row?.id ?? pkg.stanza.package,
    bundleId: appBundleId(app, pkg.row?.id), iconUrl: app.iconURL, builds: sameBuilds(app.versions, v) });
  // F96: once website installs are accepted the downgrade signs here; until then it's Install in iFizBox.
  const first = gated && websiteInstallsOn() ? rows.find((r) => r.label === "Install on the Website") : rows[0];
  if (first && first.label !== "Download IPA") return first.onClick();
}

// F84: the app page's Custom Install, where the phone signs: the options sheet (signing-sheet.js customInstall), whose
// Install queues the app with those options (kept on the job) and opens Confirm, as Install does. Elsewhere (no job:
// a source-signed link; not the sideload app) it signs straight away as F81's did. `opts` is installRows' { url,
// name, onInstalled }. -> what customInstall resolved. F85: `version` (Version History's row) queues that version.
export async function appPageCustom(pkg, source, opts, { queue = appQueue, add = queueApp, mode = detectMode(), store = apps, version = null,
  custom = async (o) => (await import("../signing-sheet.js")).customInstall(o) } = {}) {
  const app = pkg?.stanza?.ipa;
  let job = null;
  if (app && mode === "sideload") {
    let rec = null;
    try { rec = entryRecord(await (await store()).all(), app); } catch { /* no store */ } // B562
    // B514b: opts.url is the build the row (or its sheet) picked
    job = appJob(pkg, { installed: rec ? rec.version || null : null, version, url: opts?.url ?? null, source: source ? displayName(source) : null });
  }
  if (!job) return custom(opts);
  return custom({ url: job.url, name: opts?.name || job.name || "", ...listedOf(job), queue: (options) => add({ ...job, options }, { queue }) });
}
