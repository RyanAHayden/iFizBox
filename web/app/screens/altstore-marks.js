// C77: Change Installed Version, the held forgets and the Mark as (Not) Installed toggle, split out of altstore.js
// unchanged (altstore.js re-exports them, so every importer is as before). Sits on altstore-install.js.
import { grouped, placeholder, el, note } from "../nav/ui.js";
import { format } from "../router.js";
import { catalog, ALL } from "../catalog.js";
import { getBackend } from "../backend.js";
import { mediaUrl } from "./depiction.js";
import { installOptions } from "../core/altstore.js";
import { uniqueVersions } from "../core/appbuilds.js"; // B514b
import { appLinks, appGithub, altShots, loadPreviews, dedupeShots } from "../core/previews.js";
import { settings } from "../settings-store.js";
import { displayName, githubAvatarUrl } from "../core/sources.js";
import { compat } from "../core/compat.js";
import { currentDevice } from "../device.js";
import { detectMode } from "../core/settings.js";
import { apps, recordInstall, removeInstall, onAppsChange } from "../core/installed.js";
import { pageInstall } from "../core/installed.js"; // B358; B483: by the installed bundle ID, on its own source only
import { signAndInstall, isSelfIpa, originalWarning } from "../signing/install.js";
import { localSigning } from "../signing/common.js";
import { TOO_BIG_FOOTER } from "../signing/toobig.js";
import { overSiteLimit } from "../core/websign.js";
import { siteGateRows, markiFizBoxInstalled, websiteInstallsOn } from "../websign-gate.js";
import { showAlert } from "../nav/alert.js";
import { showActionSheet } from "../nav/actionsheet.js";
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
import { signedRecordOf } from "./altstore-install.js";

// ---- B232: the Installed section's Change Installed Version: install another of the source's versions ----------------
// An action sheet of the source's versions, newest first, the installed one marked and left alone (the nav bar's
// Reinstall covers it); a pick installs that version as Version History (browse.js renderVersions) and Modify's
// Downgrade do: the sideload app queues that version's job (appPageAction's `version`, then Confirm), the website signs
// it in the browser (siteInstallVersion). Recording a version installed some other way is Mark as Installed's picker.
export const INSTALL_WHICH_TITLE = "Install Which Version?";
export const MARK_WHICH_TITLE = "Which Version Did You Install?";

// -> { buttons, versions } : the sheet's labels and, at the same index, the version entry a tap installs (null for the
// installed one). As Version History greys them, versions that don't run on this iOS (`ios`; null: unknown, all run)
// or have nothing to install from are left out, and so are numberless ones; the order is newest first.
export function installWhichButtons(app, installed = "", ios = null) {
  // B514b: a version with several builds is listed once (which build is asked next)
  const list = uniqueVersions(altVersionList(app, ios).filter((x) => x?.version && ((x.runs && x.installable) || (installed && x.version === installed))));
  const sorted = list.map((x, i) => [x, i]).sort((a, b) => compareVersions(b[0].version, a[0].version) || a[1] - b[1]).map(([x]) => x);
  return {
    buttons: sorted.map((x) => (installed && x.version === installed ? `${x.version} (Installed)` : x.version)),
    versions: sorted.map((x) => (installed && x.version === installed ? null : x)),
  };
}

// The sheet and the install. -> the version entry installed (queued or signed), or null (Cancel, the installed row).
// Sideload: the version's job is queued (Confirm); when nothing could be queued, the install rows' first one runs, as
// Version History falls back to its rows (siteInstallVersion picks the same first row).
export async function installWhichVersion(app, pkg, source, { installed = "", ask = showActionSheet, mode = detectMode(), ios = currentDevice().ios ?? null,
  queueVersion = (v) => appPageAction(pkg, source, { version: v.version }), siteInstall = (v) => siteInstallVersion(pkg, v, source) } = {}) {
  const { buttons, versions } = installWhichButtons(app, installed, ios);
  if (!versions.some(Boolean)) return null;
  if (mode === "jailbreak") return null; // it knows what's installed: no Change Installed Version there
  const i = await ask({ title: INSTALL_WHICH_TITLE, buttons });
  const v = i >= 0 ? versions[i] : null;
  if (!v) return null;
  if (mode === "sideload") { if (!(await queueVersion(v))) await siteInstall(v); }
  else if (mode === "site") await siteInstall(v);
  else return null;
  return v;
}

// ---- B372: the app page's Mark as Not Installed waits until the page is left ----------------------------------------
// Forgetting an app iFizBox signed drops its signed record (signing.forget), and with it the signature's expiry; marking
// it installed again could only write a bare record. So on the app page (the nav bar's toggle, the Installed section's
// row, Modify's Mark as Not Installed) the forget is held: the page reads Not Installed at once, and the forget runs
// when the page leaves the document (popped), or the app or tab is hidden. Marking it installed again before that
// cancels the held forget, and the records stay as they were. Every reader on the page (the toggle, the Installed
// section, the nav label, Modify) treats a held app as not installed.
const heldForgets = new Map(); // bundle ID -> { run, body }
const heldListeners = new Set();
export const appPageBodies = new Map(); // bundle ID -> the latest app page's body (renderApp), for Modify's hold
const heldNotify = () => { for (const f of [...heldListeners]) { try { f(); } catch { /* a listener's page is gone */ } } };

export const forgetHeld = (id) => Boolean(id) && heldForgets.has(id);
export function onHeldForget(fn) { heldListeners.add(fn); return () => heldListeners.delete(fn); }

// B657: the app's saved Add Tweaks list goes when its forget runs (never while Undo can still cancel the hold), under
// its bundle ID and its signed record's original one. Wraps a forget's `run`.
export const tweakIdsOf = (app, signed, rec) => [...new Set([app?.bundleIdentifier, rec?.id, signed?.bundleId, signed?.originalBundleId].filter(Boolean))];
export function clearingTweaks(run, ids, { store } = {}) {
  return async () => {
    await run();
    try {
      const t = await import("./tweaks.js");
      for (const id of ids) await t.saveTweaks(id, [], store ? { store } : {});
    } catch { /* no tweak store */ }
  };
}

// `run` does the forget; `body` is the app page whose leaving runs it.
export function holdForget(id, run, body) {
  heldForgets.set(id, { run, body });
  watchLeaving();
  heldNotify();
}

// -> true when a held forget was cancelled (nothing was forgotten).
export function cancelHeldForget(id) {
  if (!heldForgets.delete(id)) return false;
  heldNotify();
  return true;
}

// F392: the version the Version page marks as installed: the record's (B358: by the installed bundle ID first), or what
// this app signed with no record; "" unknown, null not installed (a held forget too).
// B483: with `key` (the page's source), only that source's record or signature counts (pageInstall).
export async function appVersionInstalled(app, { store = apps, signedOf = (id) => signedRecordOf(id), key = null } = {}) {
  const id = app?.bundleIdentifier;
  if (!id || forgetHeld(id)) return null;
  let signed = await Promise.resolve().then(() => signedOf(id)).catch(() => null);
  let rec = null;
  let records = [];
  try { records = await (await store()).all(); } catch { /* no store */ }
  ({ rec, signed } = pageInstall(records, id, signed, key, app));
  return rec ? rec.version || "" : signed ? signed.version || "" : null;
}

// Runs the held forgets whose page is gone (`all`: every one, as the app or tab goes away).
export async function flushHeldForgets({ all = false } = {}) {
  const due = [...heldForgets].filter(([, h]) => all || h.body?.isConnected === false);
  for (const [id] of due) heldForgets.delete(id);
  if (due.length) heldNotify();
  for (const [, h] of due) { try { await h.run(); } catch { /* run reports its own failure */ } }
}

let leavingWatched = false;
function watchLeaving() {
  if (leavingWatched) return;
  const doc = globalThis.document, win = globalThis.window;
  if (!doc?.documentElement) return; // node tests: flushHeldForgets is called directly
  leavingWatched = true;
  // a popped page is taken out of the document (app.js drop)
  if (typeof globalThis.MutationObserver === "function") {
    new globalThis.MutationObserver(() => { if (heldForgets.size) flushHeldForgets(); })
      .observe(doc.documentElement, { childList: true, subtree: true });
  }
  win?.addEventListener?.("pagehide", () => flushHeldForgets({ all: true }));
  doc.addEventListener?.("visibilitychange", () => { if (doc.visibilityState === "hidden") flushHeldForgets({ all: true }); });
}

// The app page now up for `id`, when it is in the document.
export function appPageOf(id) {
  const b = appPageBodies.get(id);
  return b?.isConnected ? b : null;
}

// ---- F210: the nav bar's one-tap Installed toggle, left of Install / Modify ----------------------------------------
// Not installed: an outline circled checkmark; a tap marks the app installed at the source's latest version (the record
// trackingSection's Mark as Installed writes, no version picker). Installed (by iFizBox or marked): filled; a tap
// forgets it (removeInstall, as Mark as Not Installed). No sheet: a haptic tick and a HUD, and the Installed section,
// the nav label and Changes follow through onAppsChange. Hidden for iFizBox's own app and an app with nothing to mark.
// B338: an app iFizBox signed counts as installed too (its signing.installed record, with or without an installed
// record), and the off tap forgets both, as Installed's Remove from List does (installed.js forgetApp): a signature
// left behind brings the record back (restoreSourceRecords) and the nav button keeps reading Modify.
export const MARK_INSTALLED_LABEL = "Mark as Installed";
export const MARK_NOT_INSTALLED_LABEL = "Mark as Not Installed";
export const FORGET_SIGNED_TITLE = `${NAME} will stop tracking when this app expires.`;

const markRecordOf = (app, pkg, source, version) => ({ id: app.bundleIdentifier, name: app.name, version, key: pkg?.key ?? null,
  source: app.sourceUrl, sourceName: app.sourceName || (source ? displayName(source) : ""), icon: app.iconURL });

// F242: marking an app installed by hand is for builds that can't ask the phone (the site, the sideload app); the
// jailbreak app can (dpkg, the helper, apps.isInstalled-style calls), so it has no toggle and no Mark rows.
export const handMarking = (mode = detectMode()) => mode !== "jailbreak";

export function markToggleApplies(app, { mode = detectMode() } = {}) {
  if (!handMarking(mode)) return false;
  const id = String(app?.bundleIdentifier ?? "");
  if (!id || !app.versions?.some((x) => x?.version)) return false;
  if (id === BUNDLE_ID || id.startsWith(`${BUNDLE_ID}.`)) return false; // iFizBox itself: always listed as it is
  return !app.versions.some((x) => isSelfIpa(x?.downloadURL));
}

export async function markedRecord(app, store) {
  try { return (await (await store()).all()).find((r) => r.id === app.bundleIdentifier) ?? null; } catch { return null; }
}

// B338: Installed's Remove from List (installed.js forgetApp), loaded when first used (installed.js imports this file).
const forgetListed = async (r, native, remove) => (await import("./installed.js")).forgetApp(r, native, remove);
const signatureOf = async (app, signedOf) => {
  try { return (await signedOf(app.bundleIdentifier)) ?? null; } catch { return null; }
};

// The toggle's on/off: an installed record or a signature of iFizBox's.
// B483: only this source's (pageInstall): another source's app under the same bundle ID reads outline.
async function markedOrSigned(app, store, signedOf, key = null) {
  if (forgetHeld(app.bundleIdentifier)) return false; // B372
  const rec = await markedRecord(app, store);
  const signed = await signatureOf(app, signedOf);
  const found = pageInstall(rec ? [rec] : [], app.bundleIdentifier, signed, key, app);
  return Boolean(found.rec || found.signed);
}

// One tap's work: true when the app is now marked installed, false when it was forgotten.
// B372: with `body` (the app page), the forget is held until that page is left (holdForget); a tap while it is held
// cancels it, so the records (the signed one and its expiry too) stay. A held forget that fails shows `warn`.
export async function toggleMarked(app, pkg, source, { store = apps, signedOf = (id) => signedRecordOf(id), native = undefined,
  forget = forgetListed, body = null, warn = forgetWarning, ask = showActionSheet, tweakStore = undefined } = {}) {
  if (cancelHeldForget(app.bundleIdentifier)) return true;
  const s = await store();
  // B358: by the installed bundle ID first; B483: only this source's (another source's same ID: the tap marks this one)
  const { rec, signed } = pageInstall(await s.all(), app.bundleIdentifier, await signatureOf(app, signedOf), pkg?.key, app);
  if (rec || signed) {
    // F529: forgetting a signature iFizBox holds loses the expiry tracking: ask first; Cancel keeps it marked
    if (signed && (await ask({ title: FORGET_SIGNED_TITLE, buttons: [MARK_NOT_INSTALLED_LABEL], destructive: 0 })) !== 0) return "kept"; // truthy: still marked
    const run = clearingTweaks(() => forget({ id: rec?.id ?? app.bundleIdentifier, signed, signedOnly: !rec }, native ?? nativeBridge(), async (id) => removeInstall(s, id)),
      tweakIdsOf(app, signed, rec), { store: tweakStore }); // B657
    if (body) {
      holdForget(app.bundleIdentifier, () => Promise.resolve().then(run).catch(async (e) => { try { await warn(e); } catch { /* no alert here */ } }), body);
      return false;
    }
    try {
      await run();
    } catch (e) {
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { forgetFailed: true }); // markToggle says so
    }
    return false;
  }
  await recordInstall(s, markRecordOf(app, pkg, source, app.versions.map((x) => x.version).find(Boolean) ?? ""));
  return true;
}

// B373: the Installed section's Mark as Not Installed row: the toggle's off tap (toggleMarked), so iFizBox's signed
// record goes with the installed one (left behind, restoreSourceRecords brings the record back), and on the app page
// (`body`) both wait until the page is left. A forget already held is left as it is (the row is gone while held).
// -> true when a forget is held or done. A forget that fails at once shows `warn`.
export async function sectionMarkNotInstalled(app, pkg, source, { store = apps, signedOf = (id) => signedRecordOf(id), native = undefined,
  forget = forgetListed, body = null, warn = forgetWarning, ask = showActionSheet, tweakStore = undefined } = {}) {
  if (forgetHeld(app.bundleIdentifier)) return true;
  try {
    // nothing left to forget (gone since the row was drawn): never let the toggle mark it installed
    const found = pageInstall(await (await store()).all(), app.bundleIdentifier, await signatureOf(app, signedOf), pkg?.key, app); // B483
    if (!found.signed && !found.rec) return false;
    return !(await toggleMarked(app, pkg, source, { store, signedOf, native, forget, body, warn, ask, tweakStore }));
  } catch (e) {
    if (e?.forgetFailed) { try { await warn(e); } catch { /* no alert here */ } }
    return false;
  }
}

const markFeedback = (text) => showHUD("").done(text, 900);
const forgetWarning = (e) => showAlert({ title: "Error", message: deviceError(e).message, buttons: ["OK"] });

// The button. `refresh()` redraws it from the record (renderApp calls it on every onAppsChange).
// B338: `after()` runs once a tap's change is written (renderApp redraws the Installed section and the nav label).
export function markToggle(app, pkg, source, { store = apps, signedOf = (id) => signedRecordOf(id), native = undefined, forget = forgetListed,
  after = null, buzz = haptic, feedback = markFeedback, warn = forgetWarning, body = null, ask = showActionSheet } = {}) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "bar-button bar-icon mark-toggle";
  const show = (on) => {
    b.classList.toggle("is-marked", on);
    b.setAttribute("aria-label", on ? MARK_NOT_INSTALLED_LABEL : MARK_INSTALLED_LABEL);
  };
  show(false);
  let busy = false;
  b.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    try { buzz(); } catch { /* no haptics here */ }
    try {
      const on = await toggleMarked(app, pkg, source, { store, signedOf, native, forget, body, warn, ask }); // B372: held on the page
      show(Boolean(on));
      if (on !== "kept") feedback(on ? "Marked as Installed" : "Marked as Not Installed");
      try { await after?.(); } catch { /* the page is gone */ }
    } catch (e) {
      // B338: signing.forget failed: an alert, as Installed's Remove from List shows; no store: nothing changed
      if (e?.forgetFailed) { try { await warn(e); } catch { /* no alert here */ } }
    } finally { busy = false; }
  });
  b.refresh = async () => show(await markedOrSigned(app, store, signedOf, pkg?.key));
  b.refreshed = b.refresh();
  return b;
}


