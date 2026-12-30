// C77: the app page's install rows, the signed record and the Install group's footers, split out of altstore.js unchanged
// (altstore.js re-exports them, so every importer is as before). The lowest layer: it imports nothing from the page.
import { grouped, placeholder, el, note } from "../nav/ui.js";
import { format } from "../router.js";
import { catalog, ALL } from "../catalog.js";
import { getBackend } from "../backend.js";
import { mediaUrl } from "./depiction.js";
import { installOptions, livecontainerInstallUrl } from "../core/altstore.js";
import { pickBuild, offeredBuilds } from "../core/appbuilds.js"; // B514b
import { readBuilds } from "./which-build.js"; // F649a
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
import { siteGateRows, markiFizBoxInstalled, websiteInstallsOn, sharedOpenLink, OPEN_IN_APP } from "../websign-gate.js";
import { showAlert } from "../nav/alert.js";
import { showActionSheet } from "../nav/actionsheet.js";
import { guarded, oneAtATime } from "../nav/tapguard.js";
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
import { inLiveContainer } from "../guest.js"; // B797


// The install rows for a version (user 2026-11-17: iFizBox's own signing is the way in the app):
//   - jailbreak build: Install through the helper (F67, screens/ipa-install.js), the console titled with `name`
//   - a source's own signed link (itms-services): Install, signed by the source
//   - the sideload app: Install, signed with the user's certificate on the phone (signing-client signAndInstall;
//     without one it opens the Signing walkthrough)
//   - the website: F93's Install, signed in the browser with the user's certificate (signing-client signAndInstall).
//     F92 (user 2026-11-18): no hand-offs to iFizBox / AltStore / SideStore / Feather here; Share keeps those.
//   - always: Download IPA, to keep the file
// `opener` opens a URL outside the app (window.open on the site). `onInstall` runs once an install succeeds (F30: the
// Installed tab's record; never for the source's signed link, B830). F80: `queue`, when given, is what "Signed with your certificate" does instead (the app page
// queues the app and opens Confirm: appPageAction); it resolves false to sign and install straight away as before.
// F81: where the phone signs (the sideload app), any version with an IPA also gets "Custom Install": the look-first
// sheet (signing-sheet.js customInstall) to change the bundle ID, name or icon, or leave extensions out. `custom`
// overrides whether it shows, `customize` what it runs (tests; F84: the app page's appPageCustom, which queues).
// F96: on the website any app but iFizBox gets websign-gate.js's rows instead (Install in iFizBox, Download IPA, then
// Install on the Website behind its warning); `appId` is the app's package id for the ifizbox:// link (else the page's
// hash), `gate` makes the rows (tests).
// F129: `bundleId` is the app's own bundle ID (appBundleId), handed to signAndInstall so a wildcard profile's website
// install opens iOS's prompt from the Install tap (signing-client.js expectedBundleId); null where it isn't known.
// `sign` is what signs and installs (signing-client.js signAndInstall; tests pass a fake).
export function installRows(version, sourceUrl, opener = (u) => window.open(u, "_blank", "noopener"), onInstall = () => {},
  queue = null, name = "", { custom = localSigning() && !ipaInstallAvailable(), customize = null, jailbreak = ipaInstallAvailable(),
    ipaInstall = openIpaInstall, site = detectMode() === "site", needsCertificate = siteCertificateAlert, appId = null,
    gate = siteGateRows, bundleId = null, sign = signAndInstall, iconUrl = null, builds = [], ask = showActionSheet,
    win = globalThis, storage, open = (u) => { location.href = u; }, guest = inLiveContainer(), warn = showAlert,
    handedOff = () => {} } = {}) { // B823: the app went to LiveContainer, which records nothing here
  // F452: a successful install counts once for Popular (best effort; the App Store hand-off below isn't counted)
  const counted = onInstall;
  onInstall = () => { try { (getBackend().installs ?? null)?.count(appId || bundleId)?.catch?.(() => {}); } catch { /* best effort */ } counted(); };
  const o = installOptions(version, sourceUrl);
  // F257: the listed size (and the icon, for Install IPAs' row) go to the website's Install, which checks the size first
  const own = { bundleId: bundleId || null, version: version?.version ?? "", size: Number(version?.size) || null, iconUrl: iconUrl || null };
  const rows = [];
  // B514b: `run(url, size)` on the version's IPA, or on the build picked first
  const choosing = builds.length > 1;
  // F649a: what each IPA says is read ahead of the tap (kept on the device); the rows count the ones this iOS runs
  const count = choosing ? offeredBuilds(builds).length : builds.length;
  if (choosing) readBuilds(builds.map((b) => b.downloadURL), { show: 1e9 }).catch(() => {});
  const withBuild = (run) => (choosing
    ? async () => {
      const b = await pickBuild(builds, version, ask);
      if (b) return run(installOptions(b, sourceUrl).download, Number(b.size) || null);
    }
    : () => run(o.download, own.size));
  const listed = (url, size) => listedOf({ url, version: own.version, size });
  // B514b: Download IPA names its file, or how many there are to pick from
  const download = () => {
    const row = downloadRow(o.download, opener);
    return choosing ? { ...row, ...(count > 1 ? { subtitle: `${count} builds` } : {}), onClick: withBuild((url) => opener(url)) } : row;
  };
  if (o.livecontainer && !jailbreak && guest) {
    // B797: LiveContainer refuses an install asked by its own guest ("Please restart LiveContainer…") and drops the link,
    // so nothing opens. The footer says what to do; the tap (also the nav bar's Install and Version History) repeats it.
    rows.push({ label: "Install", subtitle: GUEST_SUBTITLE, onClick: () => warn({ title: "Can't Install Here", message: GUEST_FOOTER, buttons: ["OK"], cancel: 0 }) });
  } else if (o.livecontainer && !jailbreak) {
    // F643: meant for LiveContainer only: its own link installs it, in both builds that would sign it. Not signed, and
    // not recorded as installed: it is a guest there, not an app on the phone that could be re-signed or updated.
    rows.push({ label: "Install", subtitle: LIVECONTAINER_SUBTITLE, onClick: withBuild((url) => { open(livecontainerInstallUrl(url)); handedOff(); }) });
  } else if (o.download && jailbreak) {
    // F88: the helper says whether it installed, so the record waits for its success (openIpaInstall's onInstalled)
    rows.push({ label: o.itms ? "Install IPA" : "Install", subtitle: "With the jailbreak",
      onClick: withBuild((url, size) => ipaInstall({ url, name, ...listed(url, size), onInstalled: () => onInstall() })) });
  } else if (o.itms) {
    // B830: iOS reports no outcome (Cancel on its prompt looks the same as an install), so nothing is recorded and no
    // source saved; Mark as Installed is there for one that landed.
    rows.push({ label: "Install", subtitle: "Signed by the source", onClick: () => { location.href = o.itms; } });
  } else if (o.download && site && !isSelfIpa(o.download)) {
    // F96: other apps go to iFizBox first; Install on the Website (F93's browser signing) waits for the warning.
    const install = withBuild((url, size) => sign({ url, name, ...own, size, onInstalled: () => onInstall() }));
    return { rows: tapOnly(gate({ id: appId, install, download: download(), win }), o.download), options: o, gated: true };
  } else if (site && !o.download && !o.itms && sharedOpenLink(appId, { win, storage })) {
    // B680b: a shared link's source the site couldn't read (B680a's preview has no download): only the way into the app
    const link = sharedOpenLink(appId, { win, storage });
    return { rows: tapOnly([{ label: OPEN_IN_APP, subtitle: "Signed and installed on the iPhone: faster", onClick: () => open(link) }], link), options: o, gated: true };
  } else if (o.download && site) {
    // F93: Install signs in the browser with the certificate in Settings > Signing (signing-client.js
    // signInBrowser). F92: no hand-offs follow it. F96: iFizBox itself always installs from the website.
    rows.push({ label: "Install", subtitle: SITE_INSTALL_SUBTITLE,
      onClick: withBuild((url, size) => sign({ url, name, ...own, size, onInstalled: () => { markiFizBoxInstalled(); onInstall(); } })) });
  } else if (o.download) {
    const direct = withBuild((url, size) => sign({ url, name, ...own, size, onInstalled: () => onInstall() }));
    rows.push({ label: "Install", subtitle: "Signed with your certificate",
      onClick: queue ? async () => { if (!(await queue())) await direct(); } : direct });
  }
  if (o.download && custom && !o.livecontainer) { // F643: a signed copy on its own would not work
    const run = customize ?? (async (opts) => (await import("../signing-sheet.js")).customInstall(opts));
    rows.push({ label: "Custom Install", subtitle: "Bundle ID, name, icon, extensions",
      onClick: withBuild((url, size) => run({ url, name, ...listed(url, size), onInstalled: () => onInstall() })) });
  }
  if (o.download) rows.push(download());
  return { rows: tapOnly(rows, o.download), options: o };
}

// B48: the install rows run on a tap only: a click that ends a drag or a scroll (a scroll that started on Install)
// does nothing (nav/tapguard.js). B807c: and one run at a time per row and IPA (`of`), the row drawn again included.
const tapOnly = (rows, of) => rows.map((r) => (r.onClick
  ? { ...r, onClick: guarded((e) => oneAtATime(`${r.label}|${of}`, async () => r.onClick(e))) } : r));

// F129: an app's own bundle ID: its AltStore bundleIdentifier, else its package row's id without the `~name` suffix
// a source adds when two apps share one ID (core/altstore.js). null when neither is there.
// F257: on the website, a version whose listed size (versions[].size) is over what the website signs (core/websign.js
// IPA_MAX): its Size shows red with a footer, and Install opens the Too Big alert (signing-client.js tooBigAlert).
// The apps sign on the phone and have no such cap; a source's own signed link isn't signed here either.
export const siteTooBigApp = (v, { site = detectMode() === "site" } = {}) =>
  Boolean(site && v && !installOptions(v, null).itms && !installOptions(v, null).livecontainer && overSiteLimit(v.size));

export const appBundleId = (app, rowId = null) => app?.bundleIdentifier || String(rowId ?? "").split("~")[0] || null;

const downloadRow = (url, opener) => ({ label: "Download IPA", subtitle: decodeURIComponent(url.split("/").pop() || ""), onClick: () => opener(url) });


// F91: iFizBox's signing.installed record of this app (by installed or original bundle ID), in the sideload app; null
// anywhere else, for an app iFizBox didn't sign, or when the call fails.
export async function signedRecordOf(id, { mode = detectMode(), native = nativeBridge() } = {}) {
  if (mode !== "sideload" || !id || typeof native?.call !== "function") return null;
  try { return signedIndex(await native.call("signing.installed", {})).get(id) ?? null; } catch { return null; }
}

// F91: the Installed section's "Signature" row: the days left as the Installed tab's pill. Null without a date.

// The website's Install group (F93: it signs in the browser; F92: only Install and Download IPA).
export const SITE_INSTALL_SUBTITLE = "Signed in the browser with your certificate";
export const SITE_INSTALL_FOOTER = "Install signs the app here in the browser with your certificate (Settings > Signing).";

// F314: the app page's Install rows in the iOS 6 hint style (AGENTS.md, Hints): one or two short sentences under the
// rows they explain, never joined. The install rows (Install, Custom Install) get one footer, Download IPA a group of
// its own with none; on the website's gate (websign-gate.js siteGateRows: Install in NAME, Download IPA, Install on
// the Website) Install on the Website gets its own group too, with the slow note that only the site has.
export const LOCAL_INSTALL_FOOTER = "Signed with your certificate on this iPhone.";
export const ITMS_FOOTER = "Installs over the air with the source's signed link.";
export const LIVECONTAINER_SUBTITLE = "In LiveContainer"; // F643
export const LIVECONTAINER_FOOTER = "Installs in LiveContainer, which must be on your iPhone first, signed with a development certificate.";
export const GUEST_SUBTITLE = "Not from inside LiveContainer"; // B797
export const GUEST_FOOTER = `Add it in LiveContainer itself, or with ${NAME} from the Home Screen.`;
export const GATE_FOOTER =`Opens in the ${NAME} app, which signs and installs it.`;
export const SITE_SLOW_FOOTER = "Signs here in the browser: slower, and can fail on big apps.";
export function installSections(rows, { gated = false, itms = false, jailbreak = false, local = false, download = true, livecontainer = false, guest = inLiveContainer() } = {}) {
  const isDownload = (r) => r.label === "Download IPA";
  if (gated) {
    return rows.map((r, i) => (i === 0 ? { header: "Install", rows: [r], footer: GATE_FOOTER }
      : isDownload(r) ? { rows: [r] } : { rows: [r], footer: SITE_SLOW_FOOTER }));
  }
  const footer = jailbreak ? IPA_FOOTER : livecontainer ? (guest ? GUEST_FOOTER : LIVECONTAINER_FOOTER) : itms ? ITMS_FOOTER : local ? LOCAL_INSTALL_FOOTER : download ? SITE_INSTALL_FOOTER : null;
  const keep = rows.filter(isDownload);
  return [{ header: "Install", rows: rows.filter((r) => !isDownload(r)), footer }, ...(keep.length ? [{ rows: keep }] : [])];
}

// F314: Information's hints, each under the rows it explains: past the website's size cap (F257) the rows through
// Size form the first group with TOO_BIG_FOOTER, the rest (Compatibility among them) the next with the fit detail.
export function infoSections(info, { fitDetail = null, tooBig = false } = {}) {
  const cut = tooBig ? info.findIndex((r) => r.label === "Size") + 1 : 0;
  if (!cut) return [{ header: "Information", rows: info, footer: fitDetail || null }];
  return [{ header: "Information", rows: info.slice(0, cut), footer: TOO_BIG_FOOTER },
    ...(info.length > cut ? [{ rows: info.slice(cut), footer: fitDetail || null }] : [])];
}
// F95: My IPAs' website Install (screens/myipas.js siteInstallSheet) still says the certificate is needed, with
// Download IPA beside OK.
export const SITE_CERT_TITLE = "Certificate Needed";
const SITE_CERT_MESSAGE = "Installing from the website signs the app with your own certificate in the browser. "
  + "That isn't here yet: Download IPA keeps the file for now.";

// The certificate alert, with Download IPA beside OK. -> whether it downloaded.
export async function siteCertificateAlert({ download = () => {}, alert = showAlert } = {}) {
  const { index } = await alert({ title: SITE_CERT_TITLE, message: SITE_CERT_MESSAGE, buttons: ["OK", "Download IPA"], cancel: 0 });
  if (index !== 1) return false;
  download();
  return true;
}
