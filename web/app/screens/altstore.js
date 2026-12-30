// AltStore sources (F9): a source's own page and an app's page. The parsing and the rules (which versions this
// phone runs, how an app installs) are core/altstore.js; the apps are catalog rows (core/catalog.js loadAlt), so
// lists, Search and Changes draw them with screens/browse.js like any package. browse.js hands this file:
//   the Sources tab's `alt:<url>` page  -> renderAltSource: header in the source's tint, All Apps, news,
//                                         featured apps, Website; Share in the nav bar (F76)
//   a package page whose stanza is an app (kind "ipa") -> renderApp
// Styles: altstore.css. Every remote image goes through mediaUrl (http ones through the proxy on the site).
import { grouped, placeholder, el, note } from "../nav/ui.js";
import { sourcePull } from "./detailspull.js"; // F607
import { shownSection } from "../core/altparse.js";
import { format } from "../router.js";
import { catalog, ALL } from "../catalog.js";
import { getBackend } from "../backend.js";
import { mediaUrl } from "./depiction.js";
import { installOptions } from "../core/altstore.js";
import { appLinks, appGithub, altShots, loadPreviews, dedupeShots } from "../core/previews.js";
import { settings } from "../settings-store.js";
import { displayName, sourceIcons } from "../core/sources.js";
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
import { showActionSheet } from "../nav/actionsheet.js";
import { guarded } from "../nav/tapguard.js";
import { setSourceShare, headerShareButton, urlRow, sourceUrlRow, urlHold } from "./handoff.js";
import { sourceErrorGroup } from "./sourceerror.js"; // B177
import { openIpaInstall, markIpaNeeds } from "./ipa-install.js";
import { ipaInstallAvailable } from "../ipa-install.js";
import { IPA_FOOTER } from "../core/ipainstall.js";
import { appQueue } from "../app-queue.js";
import { appJob, listedOf, appNavLabel, appUpgradeShown, modifyActions, resignJob, MARK_NOT_INSTALLED, destructiveOf, sizeText as formatSize } from "../core/appqueue.js";
import { markedVersionOnSource, markedResignJob } from "../core/appqueue.js"; // F221
import { signatureState, signedIndex, resignWindow } from "../core/signing.js";
import { deviceError } from "../core/signing.js"; // B338
import { compareVersions } from "../core/apt.js";
import { altVersionList } from "../core/catalog.js"; // B232: Install Which Version? offers what Version History does
import { ignoreVersionLabel, withVersionButton, versionToStore, IGNORE_VERSION } from "../core/appupdates.js"; // F281
import { queueApp } from "./queue.js";
import { keepSource, settlePreview } from "../shared-app-preview.js"; // B823
import { descriptionGroup } from "./description.js";
import { countText, hiddenCopiesNote } from "./source-count.js"; // B676
import { infoGroup, sourceHeader, reportSlot } from "./sourcepage.js"; // F384: one source page
import { storeHeader, headerLine, storeTabs, whatsNewGroup } from "./storepage.js";
import { appRows, moreInfoShown, detailRows, descGroup, tileCells, footerGroup, detailsFooter, MORE_INFO_LABEL,
  PREVIEW_HEADER } from "./details.js"; // F350
import { rowIcon } from "../icons/rowicons.js";
import { reviewsTab } from "./reviews.js";
import { reviewsApi, reviewsBase, pageRating, sourceReviewKey } from "../core/reviews.js"; // B518b: sourceReviewKey
import { needsCheck, savedInfo, withIpaInfo, checkIpa, ipaInfoUrl, ipaOverrides } from "../core/ipainfo.js";
import { PUBLIC_SITE } from "../core/handoff.js";
import { lookupApp, lookupNeed, mergeDetails, pageLinks, lookupUrl, workerLookupUrl, regionOf, ownPageLinks,
  storeTrackId, storeReviews, reviewsFeedUrl, workerReviewsUrl, majorsBehind, OLDER_COPY_FOOTER } from "../core/applookup.js";
import { NAME, BUNDLE_ID } from "../brand.js";
import { addNavIcon } from "../nav/navbar.js";
import { haptic } from "../nav/haptic.js";
import { showHUD } from "../nav/hud.js";
import { showUndoBar } from "../nav/undobar.js"; // F242a
import { slideChange, isWatched } from "../nav/slide.js"; // B191
import { handleOf } from "../nav/go.js";
import { APP_MODE_LABEL } from "../core/appqueue.js"; // F242a
import { installedOnPhone } from "../core/appqueue.js"; // B136
import { appGithubIsGuess, appCodeIsPublic } from "../core/appcode.js"; // B603
import { whereFromGroup, reportBanner, reports, reportMalicious } from "./safety.js"; // F291
import { addTweaksGroup } from "./tweaks.js"; // F302a
import { EASE, DURATION } from "../nav/motion.js";
import { coverDark } from "../nav/statusbar.js"; // B401
import { nativeBridge } from "../native.js";

// C77: the Install / Queue / Modify actions live in altstore-actions.js; re-exported so importers are unchanged.
import { sameBuilds } from "../core/appbuilds.js"; // B514b
import { siteInstallVersion, appPageAction, appPageCustom, queueToggleApplies, queueToggle } from "./altstore-actions.js";
export * from "./altstore-actions.js";
// C77: the install rows (altstore-install.js) and the marks / held forgets (altstore-marks.js), likewise.
import { installRows, siteTooBigApp, appBundleId, signedRecordOf, installSections, infoSections } from "./altstore-install.js";
import { MARK_WHICH_TITLE, installWhichButtons, installWhichVersion, appPageBodies, forgetHeld, onHeldForget, cancelHeldForget,
  MARK_INSTALLED_LABEL, MARK_NOT_INSTALLED_LABEL, handMarking, markToggleApplies, sectionMarkNotInstalled, markToggle } from "./altstore-marks.js";
export * from "./altstore-install.js";
export * from "./altstore-marks.js";

import { setAppIconBackground } from "../core/sectionicons.js"; // B595
import { showAppBadge, badgeCells } from "./appbadge.js"; // F556, B643
import { revealIcon, bigIconInstant } from "../icon-fade.js"; // F566
import { iconUrls, iconFailed } from "./appindex-feed.js"; // F584
import { openLinksSlot } from "./openlinks.js"; // F600b

function img(url, cls) {
  const src = mediaUrl(url);
  if (!src) return null;
  const i = el("img", cls);
  i.alt = "";
  i.decoding = "async";
  i.loading = "lazy";
  i.referrerPolicy = "no-referrer";
  i.onerror = () => { iconFailed(url); i.remove(); };
  i.src = src;
  return i;
}

// F501: img() over several places, the next one tried when one fails to load.
function firstImg([url, ...rest], cls) {
  const i = img(url, cls);
  if (i && rest.length) i.onerror = () => { iconFailed(url); const next = firstImg(rest, cls); if (next) i.replaceWith(next); else i.remove(); };
  return i;
}

const deeper = (route, seg) => format({ tab: route.tab, path: [...route.path, seg] });

// "com.apple.developer.kernel.increased-memory-limit" -> "Increased Memory Limit" (the full name goes below).
const entitlementLabel = (name) => (String(name).split(".").pop() || String(name)).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const formatDate = (t, locale) => (t ? new Date(t).toLocaleDateString(locale, { dateStyle: "medium" }) : null);

// "iOS 15.0 or later", "iOS 14.0 – 16", or null. B514a: a tvOS build's range is tvOS's: "tvOS 17.0 or later", or "tvOS".
export function osRange(v) {
  const tv = v.platform === "tvos", os = tv ? "tvOS" : "iOS";
  if (v.minOSVersion && v.maxOSVersion) return `${os} ${v.minOSVersion} – ${v.maxOSVersion}`;
  if (v.minOSVersion) return `${os} ${v.minOSVersion} or later`;
  if (v.maxOSVersion) return `${os} ${v.maxOSVersion} or earlier`;
  return tv ? os : null;
}

function card(children, cls = "") {
  const g = el("div", "group");
  const t = el("div", `table grouped ${cls}`.trim());
  t.append(...children.filter(Boolean));
  g.append(t);
  return g;
}
// Whether white text on `hex` (#rrggbb) has under 3.5:1 contrast (WCAG relative luminance over .25).
export function isLightTint(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.25;
}

// ---- the source page -------------------------------------------------------------------------------------------

export async function renderAltSource(body, route, key, ctx = null, { report = true } = {}) {
  const again = () => renderAltSource(body, route, key, ctx, { report });
  // B177: a source whose refresh failed: the whole error and what to do, at the top; drawn again after Refresh
  const failedGroup = (source, status) => sourceErrorGroup(source, { status, ctx,
    onChange: () => { if (body.isConnected) { body.replaceChildren(); again(); } } });
  // F656: an added source Find Sources lists keeps its report warning and Report This Source. One box, moved into each
  // redraw; `report: false` is the page before adding (manage.js), which has its own.
  let reportBox = null;
  const addReport = (source) => {
    if (!report || !source) return;
    const manage = () => import("./manage.js"); // not a static import: it imports this file's screens
    reportBox ??= reportSlot(key, { rows: async () => (await manage()).directoryRows(),
      report: async (row) => (await manage()).reportSource(row) });
    body.append(reportBox);
  };
  // F607: pulling the page down refetches this source alone and draws the page again
  sourcePull(body, key, again, ctx);
  body.append(placeholder("page"));
  // B571: the page from the sources loaded so far, drawn again as more land (not after the slowest source)
  const read = async () => {
    const [meta, source] = await Promise.all([catalog.partial.altSource(key), getBackend().sources().then((l) => l.find((s) => s.key === key))]);
    const [all, older] = meta ? await Promise.all([catalog.partial.list(key, ALL).catch(() => null), catalog.partial.sections(key).then((s) => s?.older ?? 0, () => 0)]) : [null, 0];
    return { meta, source, all: all || null, older };
  };
  try {
    await catalog.live(read, (got) => drawAltSource(body, route, key, ctx, got, failedGroup, addReport),{ has: (got) => Boolean(got.meta || got.source?.unsupported || catalog.status(key)?.error), alive: () => body.isConnected });
  } catch (e) {
    body.replaceChildren(note(e.message));
  }
}

function drawAltSource(body, route, key, ctx, { meta, source, all, older = 0 }, failedGroup, addReport) {
  const status = catalog.status(key);
  // F16a: a source in a format only its own app reads (an encrypted GBox source): the reason, and Open in (F8).
  if (source?.unsupported) {
    body.replaceChildren(grouped([{ header: displayName(source), rows: [{ label: "Can't List Apps", subtitle: source.uri }],
      footer: source.unsupported }]));
    addReport(source);
    setSourceShare(body, source); // F76: Share in the nav bar (screens/handoff.js)
    return;
  }
  if (!meta) {
    const failed = source && failedGroup(source, status);
    body.replaceChildren(failed || note(status?.error || source?.error || "This source could not be loaded. Tap Refresh on Sources."));
    addReport(source);
    if (failed) setSourceShare(body, source);
    return;
  }
  const page = el("div", "alt-source");
  if (meta.tintColor) {
    page.style.setProperty("--alt-tint", meta.tintColor);
    page.classList.toggle("tint-light", isLightTint(meta.tintColor)); // dark text on it, white can't be read
  }

  // Header: the source's banner (headerURL) on its tint, with its icon, name and subtitle (screens/sourcepage.js, the
  // same card an APT repo's page draws).
  page.append(sourceHeader({ name: meta.name || (source ? displayName(source) : key), subtitle: meta.subtitle || "",
    banner: img(meta.headerURL, "alt-banner"),
    // F44, F501: the source's own icon, else the GitHub avatar, else its first app's icon, as its row in Sources.
    iconEl: firstImg(sourceIcons({ ...source, key, iconURL: meta.iconURL }), "alt-icon") }));
  body.replaceChildren(page);
  // F384: what's in it first. Up to 5 apps right on the page (featured ones first), so a one-app source is never
  // an empty page with a lone All Apps row; All Apps only when there are more than fit. Only apps the source's list
  // shows (the ones that run on this iPhone), so the rows, the All Apps count and the footer agree; the featured
  // rows alone if the list can't be read.
  const appRow = (r) => ({ label: r.name, subtitle: r.short, detail: r.version, href: deeper(route, `package:${r.id}`),
    icon: { cls: "alt-app-icon", src: r.icon ? mediaUrl(r.icon) : "" } });
  const runs = all ? new Set(all.map((r) => r.id)) : null;
  const seen = new Set();
  const listed = [...meta.featured.filter((r) => r && (!runs || runs.has(r.id))), ...(all ?? [])]
    .filter((r) => r && !seen.has(r.id) && seen.add(r.id));
  const shown = listed.slice(0, 5).map(appRow);
  const total = all ? all.length : meta.count;
  if (total > shown.length) shown.push({ label: "All Apps", detail: countText(total), href: deeper(route, `section:${ALL}`) });
  // B676: Newest Copy Only hides the apps another source has newer: the footer says how many (the Sources badge counts what's listed).
  const appsGroup = grouped([{ header: total === 1 ? "App" : "Apps", rows: shown,
    footer: total ? hiddenCopiesNote(older) : "No app on this source runs on this iPhone's iOS version." }]);
  const rowCells = appsGroup.querySelectorAll(".cell"); // B643: the rows' corner badges, as Browse's rows have them
  body.append(appsGroup);
  badgeCells(listed.slice(0, 5).map((r, i) => ({ host: rowCells[i]?.querySelector(".cell-icon"), bundleId: r.bundle ?? r.id, source: r.category ?? null }))).catch(() => {});

  if (meta.description) body.append(descriptionGroup(meta.description)); // F165: own group, long ones fold behind More

  // News, newest first: a card each; one about an app opens that app, one with a url opens it.
  if (meta.news.length) {
    const g = el("div", "group");
    g.append(el("h2", "group-header", "News"));
    for (const n of meta.news.slice(0, 3)) {
      const a = el(n.appID || n.url ? "a" : "div", "alt-news table grouped");
      if (n.appID) a.href = deeper(route, `package:${n.appID}`);
      else if (n.url) { a.href = n.url; a.target = "_blank"; a.rel = "noopener"; }
      if (n.tintColor) a.style.setProperty("--alt-tint", n.tintColor);
      const pic = img(n.imageURL, "alt-news-image");
      if (pic) a.append(pic);
      const t = el("div", "alt-news-text");
      t.append(el("span", "alt-news-title", n.title));
      if (n.caption) t.append(el("span", "alt-news-caption", n.caption));
      if (n.date) t.append(el("span", "alt-news-date", formatDate(n.date)));
      a.append(t);
      g.append(a);
    }
    body.append(g);
  }

  setSourceShare(body, source ?? { key });
  // F384: Trust, Website and when it was last reached in one Information group at the bottom (screens/sourcepage.js).
  // F76: Share in the nav bar (screens/handoff.js) above.
  body.append(infoGroup(source ?? { key, uri: key.slice(4) }, { website: meta.website }));
  addReport(source);
  const failed = source && failedGroup(source, status);
  if (failed) page.after(failed); // B177: under the header, above All Apps
  else if (status?.error) body.append(note(status.error));
}

// ---- the app page ----------------------------------------------------------------------------------------------
// F134: null too while Show Expiry Dates is off (`show`), unless the signature expired.
export function signatureRow(record, { now = new Date(), window = resignWindow((k) => settings.get(k)), show = settings.get("showExpiry") } = {}) {
  const sig = record ? signatureState(record.expires, { now, window }) : null;
  return sig && (show || sig.state === "expired") ? { label: "Signature", detail: sig.long, cls: `sig-row-${sig.state}` } : null;
}

// F507: the Re-sign job for a signed record whose signature is expired or inside the re-sign window, else null.
export function resignDueJob(signed, { now = new Date(), window = resignWindow((k) => settings.get(k)) } = {}) {
  const sig = signed ? signatureState(signed.expires, { now, window }) : null;
  return sig && sig.state !== "ok" ? resignJob(signed) : null;
}

// F505: the app pages whose nav bar shows Upgrade, and browse.js's way to draw it (it imports this file, not the reverse).
const upgradeBodies = new WeakSet();
export const appUpgradeOn = (body) => upgradeBodies.has(body);
// F507: the app pages whose signature has expired or expires soon (no update out): the nav bar shows a blue Re-sign,
// and its tap queues this job (browse.js installHold).
const resignBodies = new WeakMap();
export const appResignJob = (body) => resignBodies.get(body) ?? null;
export const setAppResign = (body, job) => { if (job) resignBodies.set(body, job); else resignBodies.delete(body); };
export const navHooks = { decorate: null, gear: null }; // gear(body, button): the gear of a page drawn from a record (installed.js)

// B835: the section a page shows now: a refresh draws the page again (B561) while an older section may still be reading.
const trackingBoxes = new WeakMap();

// B338: `box.redraw()` draws it again (the nav bar's mark toggle calls it after a tap); `box.drawn` is the first draw.
// `store` and `signedOf` are where the section reads the record and the signature (tests hand in fakes).
export function trackingSection(app, pkg, source, body = null, { store = apps, signedOf = (id) => signedRecordOf(id) } = {}) {
  const box = el("div");
  const mark = (version) => apps().then((store) => recordInstall(store, { id: app.bundleIdentifier, name: app.name, version, key: pkg.key,
    source: app.sourceUrl, sourceName: app.sourceName || (source ? displayName(source) : ""), icon: app.iconURL })).then(draw, () => {});
  // B372: while the toggle or Modify holds a forget, the section reads Not Installed, and Mark as Installed cancels it
  // (the records as they were, the signature's expiry too)
  const held = () => forgetHeld(app.bundleIdentifier);
  const remark = () => { cancelHeldForget(app.bundleIdentifier); return draw(); };
  // B835: only the last draw asked, of the page's newest section, writes to the page: a slower one says nothing
  let draws = 0;
  if (body) trackingBoxes.set(body, box);
  const stale = (n) => n !== draws || Boolean(body && trackingBoxes.get(body) !== box);
  async function draw() {
    const n = ++draws;
    let rec = null;
    let signed = held() ? null : await Promise.resolve().then(() => signedOf(app.bundleIdentifier)).catch(() => null);
    // B358: a custom bundle ID's record is under the installed ID, not the source's
    // B483: only this source's: another source's app under the same bundle ID leaves the page reading Install
    if (!held()) {
      let records = [];
      try { records = await (await store()).all(); } catch { /* no store */ }
      ({ rec, signed } = pageInstall(records, app.bundleIdentifier, signed, pkg?.key, app));
    }
    if (stale(n)) return;
    box.installed = Boolean(rec || signed); // F600b: what the Open Links group follows
    box.onDraw?.(box.installed);
    const sigRow = signatureRow(signed); // F91
    const versions = app.versions.map((x) => x.version).filter(Boolean);
    const byHand = handMarking(); // F242: the jailbreak app knows what's installed: no marking rows there
    const rows = rec
      ? [{ label: "Installed Version", detail: rec.version || "Unknown" },
        // B232: installs another of the source's versions (Install Which Version?), as Version History does
        ...(byHand && installWhichButtons(app, rec.version || "", currentDevice().ios ?? null).versions.some(Boolean) ? [{ label: "Change Installed Version", onClick: () => installWhichVersion(app, pkg, source, { installed: rec.version || "" }).catch(() => {}) }] : []),
        // B373: as the nav bar's toggle: both records, held until the page is left
        ...(byHand ? [{ label: MARK_NOT_INSTALLED_LABEL, onClick: () => sectionMarkNotInstalled(app, pkg, source, { store, signedOf, body }).then(draw, () => {}) }] : [])]
      : byHand ? [{ label: MARK_INSTALLED_LABEL, onClick: () => (held() ? remark() : versions.length > 1 ? pick() : mark(versions[0] ?? "")) }] : [];
    // The nav bar's button says what it will do, as Cydia's does: Upgrade when a newer version is out than the one
    // installed, Reinstall when it's the same, Install when it isn't installed.
    // F80: Modify while the app is queued, as Cydia's does (core/appqueue.js appNavLabel).
    // B358: an app iFizBox signed is installed even with no record matching the source's entry: Modify stays
    const queuedNow = Boolean(appQueue.get(app.bundleIdentifier) || (signed?.bundleId && appQueue.get(signed.bundleId)));
    const label = appNavLabel({ queued: queuedNow,
      installed: rec ? rec.version || "" : signed ? signed.version || "" : null, newest: versions[0] });
    // (the Share icon sits beside it in the same corner: find the button by its label, on this page's own nav item)
    // F505: installed with an update out: browse.js draws the blue Upgrade and the gear (navHooks.decorate)
    const upgrade = Boolean(body) && detectMode() !== "site" && appUpgradeShown({ queued: queuedNow, installed: rec ? rec.version || "" : signed ? signed.version || "" : null, newest: versions[0] });
    if (body) { if (upgrade) upgradeBodies.add(body); else upgradeBodies.delete(body); }
    // F507: a signed app whose signature is due (an update out wins: Upgrade signs again too)
    const job = body && !upgrade && !queuedNow && detectMode() === "sideload" ? resignDueJob(signed) : null;
    if (body) { if (job) resignBodies.set(body, job); else resignBodies.delete(body); }
    const relabel = () => {
      if (stale(n)) return true;
      const b = handleOf(body)?.rightButton((x) => /^(Install|Upgrade|Re-sign|Reinstall|Modify)$/.test(x.textContent));
      if (b) { b.textContent = label; navHooks.decorate?.(body, b); }
      return Boolean(b);
    };
    if (!relabel()) setTimeout(relabel, 0);
    if (sigRow) rows.splice(1, 0, sigRow);
    if (!rows.length) { box.replaceChildren(); return; } // F242: the jailbreak app, not installed: no section
    box.replaceChildren(grouped([{ header: "Installed", rows,
      footer: rec ? `${NAME} follows this app for updates: they show in Changes.` : `Installed it another way? Mark it, and ${NAME} follows it for updates.` }]));
  }
  async function pick() {
    const versions = app.versions.map((x) => x.version).filter(Boolean);
    const i = await showActionSheet({ title: MARK_WHICH_TITLE, buttons: versions });
    if (i >= 0) mark(versions[i]);
  }
  box.redraw = draw;
  box.drawn = draw();
  // F88: an install's record lands when the helper's install ends: redraw, and stop once the page is gone.
  const offApps = onAppsChange(() => { if (box.isConnected) draw(); else offApps(); });
  // B372: a forget held or cancelled from the toggle or Modify: redraw; the page gone, stop
  const offHeld = onHeldForget(() => { if (box.isConnected) draw(); else if (!body?.isConnected) offHeld(); });
  // F80: queuing or clearing this app relabels the nav button (Modify); the page gone, it stops listening.
  let shown = false;
  const off = appQueue.subscribe((e) => {
    if (!box.isConnected) { if (shown) off(); return; }
    shown = true;
    if (e.type === "clearAll" || e.id === app.bundleIdentifier || e.job?.id === app.bundleIdentifier) draw();
  });
  return box;
}


// F181: the iOS 6 App Store's page (screens/storepage.js): the header, then Details / Reviews / Related. `related`
// fills the Related tab (browse.js relatedPane); the Details pane is returned for what the caller adds to it.
// F350: Details in Cydia's style (screens/details.js): Add Tweaks with its tile, Preview, the description's dashed box,
// More Information (a long text, What's New, Permissions), Version (its row opens the Version page), Information with tiles, the install groups, Links with globe tiles, then `tail` (the caller's
// Wish List and Installed App) and the centred footer. -> { details, tabs, tail }
// F612d: `tv` (the sideload build, an app with a tvOS build): { only, version, install() }. `only`: nothing here is for
// the iPhone, so no iPhone install rows, record or tweaks; else Install on Apple TV is a row of its own.
// B823: on a previewed app the page's own Install rows ask what the nav bar's Install asks first.
const previewRows = (pkg, rows) => (!pkg.preview || pkg.preview.linkOnly ? rows : rows.map((r) => (r.onClick && /Install(?! in )/.test(r.label)
  ? { ...r, onClick: async (e) => { if (await settlePreview(pkg)) return r.onClick(e); } } : r)));
export function renderApp(body, route, pkg, source, { related = null, tv = null } = {}) {
  const st = pkg.stanza;
  const app = st.ipa;
  const v = app.versions[0];
  const page = el("div", "alt-app");
  if (app.tintColor) page.style.setProperty("--alt-tint", app.tintColor);

  // Header: the large glossy icon, name, developer, the App Store's stars once known, "Version · size · Free".
  const icon = el("span", "pkg-icon large alt-app-icon");
  setAppIconBackground(icon, app.category); // B595: the section icon under the picture, no letter
  const i = firstImg(iconUrls(appBundleId(app, pkg.row?.id), app.iconURL)); // F584: the index's icons after the source's own
  if (i) { bigIconInstant(i); revealIcon(i); icon.append(i); } // B637
  // F160: no iOS range from the source: what the IPA itself said, kept on this device, else asked below (once).
  const ipaStore = localStore();
  // B74: the source's range is used too, unless the IPA's own MinimumOSVersion (read before) is higher.
  const keptAny = savedInfo(ipaStore, v.downloadURL);
  const keptInfo = needsCheck(v) || ipaOverrides(v, keptAny) ? keptAny : null; // B514c: its platform too
  let raised = ipaOverrides(v, keptInfo);
  const fit = compat(keptInfo ? withIpaInfo(st, keptInfo) : st, currentDevice());
  const size = formatSize(v.size);
  const tooBig = siteTooBigApp(v); // F257: the website can't sign it (its listed size is over the cap)
  const sourceName = app.sourceName || (source ? displayName(source) : "") || app.sourceUrl;
  // F194: Share sits on the header, where the App Store's install button was (the nav bar keeps Install / Modify).
  // F473: a tvOS badge when the source's field or the IPA's own DTPlatformName says so; no data, no badge.
  const tvBadge = el("span", "tv-badge", "tvOS");
  tvBadge.hidden = keptAny?.platform ? keptAny.platform !== "tvos" : v.platform !== "tvos"; // the IPA's word wins
  const header = storeHeader({ art: icon, name: app.name, author: app.developerName || null, mark: tvBadge,
    action: headerShareButton(source ?? { key: pkg.key }, { app: true, appId: pkg.row?.id ?? pkg.stanza.package, appName: app.name, appIcon: app.iconURL, downloadURL: tvBadge.hidden ? v.downloadURL : null }), // F642: LiveContainer installs this IPA (not a tvOS one)
    line: headerLine({ version: `${v.version}${v.buildVersion ? ` (${v.buildVersion})` : ""}`, size, price: "Free" }) });
  page.append(header.head);

  const reviewApi = getBackend().reviews ?? reviewsApi({ base: reviewsBase(detectMode()) }); // F182
  const reviewId = sourceReviewKey(app.sourceUrl ?? pkg.key, pkg.row?.id ?? app.bundleIdentifier); // B518b: per source, not per bundle ID
  const oursFirst = reviewApi.list(reviewId, 0).catch(() => null);
  let storeRating = null; // F161: the App Store's average and count (core/applookup.js), once looked up
  let ratingKnown;
  const ratingReady = new Promise((res) => { ratingKnown = res; });
  const tabs = storeTabs({
    // F182: reviews written here (screens/reviews.js). B82: This Build | App Store, never averaged; the App Store's
    // written reviews are asked for only when its view first opens.
    reviews: (pane) => reviewsTab(pane, { id: reviewId, version: v.version ?? "", build: true, appStore: appStoreTab(ratingReady, looked), first: oursFirst, api: reviewApi,
      malicious: () => reportMalicious({ id: reviewId, version: v.version ?? "", name: app.name }), // F291
      onRating: (r) => header.setRating(r) }),
    related,
  });
  const details = tabs.panes.details;
  body.replaceChildren(page, ...tabs.nodes);
  tabs.attach(body); // F390

  // F161: the App Store's details by bundle ID (core/applookup.js), only now that the page is open; none when the
  // source already gives screenshots, developer and the app's own page.
  const ownLinks = ownPageLinks(app, appLinks(app));
  const need = lookupNeed(app, ownLinks);
  // B37: asked whatever `need` is, for the App Store's rating and reviews (need only gates the other details).
  showAppBadge(header.head.querySelector(".store-icon"), { bundleId: appBundleId(app, pkg.row?.id), source: app.category }); // F556
  const looked = storeLookup(appBundleId(app, pkg.row?.id));
  const merged = looked.then((store) => mergeDetails(app, store, need));
  merged.then((m) => {
    if (m.developer && !app.developerName) header.setAuthor(m.developer); // F161: the App Store's, when the source names none
    if (m.rating != null) storeRating = { average: m.rating, count: m.ratingCount ?? null, noun: "Ratings" };
    ratingKnown(storeRating);
  }, () => ratingKnown(null));
  // B82: the header stars: this build's when anyone rated it here, else the App Store's (marked "on the App Store");
  // never the two averaged. Drawn once both are known, so they don't flip from one to the other.
  Promise.all([ratingReady, oursFirst]).then(([store, ours]) => header.setRating(pageRating({ ours, appStore: store })));

  // F122: the source's screenshots, or (when it lists none) its GitHub repo's README and release pictures.
  // F161: when the source lists none, the App Store's screenshots come before the GitHub ones.
  // F302a: Add Tweaks, directly under the header's Install and above the screenshots (the sideload build)
  // (imported up front, so the row is there with the page and doesn't pop in; its count fills in when known)
  // F350: with its tile, and no footer naming every tweak (user 2026-11-21): the row's own detail says how many.
  const rowsPlan = appRows({ sideload: detectMode() === "sideload", bundleId: app.bundleIdentifier,
    version: `${v.version}${v.buildVersion ? ` (${v.buildVersion})` : ""}` });
  // F376: an update is out for this app: What's New in the newest version at the very top of Details.
  details.append(updateNewsSlot(app, { href: deeper(route, `versions:${pkg.row.id}`) }, { alive: () => body.isConnected }));
  if (rowsPlan.addTweaks && !tv?.only && !installOptions(v, app.sourceUrl).livecontainer) { // F643: tweaks would need signing
    const tw = addTweaksGroup({ bundleId: app.bundleIdentifier, name: app.name }).el;
    tw.querySelector(".group-footer")?.remove();
    details.append(tileCells(tw, "pkgTweaks"));
  }
  if (tv && !tv.only) { // F612d: the nav bar's Install is the iPhone's
    details.append(grouped([{ rows: [{ label: "Install on Apple TV", onClick: tv.install }], footer: `Version ${tv.version} for tvOS.` }]));
  }
  if (tv?.mark) details.append(tv.mark(resizeSlot)); // F659

  const previewKey = `app:${pkg.key}:${pkg.row?.id ?? app.bundleIdentifier}`;
  const shots = altShots(app);
  if (shots.length || need !== "full") details.append(previewSlot(previewKey, { shots, gh: appGithub(app) }));
  else { // B54: the loading strip while the App Store answers, not an empty slot swapped later
    details.append(previewSlot(previewKey, merged.then((m) => ({ shots: m.screenshots.map((url) => ({ url, from: "appstore" })), gh: appGithub(app) }))));
  }

  // F350: the description in Cydia's dashed box, its first lines (the App Store's when the source has none, F161);
  // More Information has the whole text, What's New and Permissions.
  const perm = app.permissions ?? { privacy: [], entitlements: [] };
  const nPerm = perm.privacy.length + perm.entitlements.length;
  const descSlot = el("div");
  const moreSlot = el("div");
  details.append(descSlot, moreSlot);
  const showMore = () => moreSlot.replaceChildren(grouped([{ rows: [{ label: MORE_INFO_LABEL, icon: rowIcon("pkgMore"),
    href: deeper(route, `info:${pkg.row.id}`) }] }]));
  const drawText = (text) => { // F616: the source's subtitle heads the box, with or without a description
    descSlot.replaceChildren(...(text || app.subtitle ? [descGroup(text, { subtitle: app.subtitle,
      onOverflow: () => { if (!moreSlot.firstChild) showMore(); } })] : []));
    if (moreInfoShown({ text, whatsNew: Boolean(v.localizedDescription), permissions: nPerm })) showMore();
    else moreSlot.replaceChildren();
  };
  drawText(app.localizedDescription || "");
  if (!app.localizedDescription) merged.then((m) => {
    if (!m.description || !body.isConnected) return;
    if (app.subtitle) resizeSlot(descSlot, () => drawText(m.description)); // F616: the box is up already: it slides
    else drawText(m.description);
  });

  // Version: its row opens the Version page (F29, browse.js renderVersions: every versions[] entry, older ones installable).
  // F512: once the App Store's version is known it joins the group; a whole major version behind it, the source's
  // version is red and the footer warns instead of "Updated <date>".
  const versionHolder = el("div");
  const drawVersion = (storeVersion = null) => {
    const older = majorsBehind(v.version, storeVersion);
    const plan = appRows({ bundleId: app.bundleIdentifier, version: rowsPlan.version[0].detail, storeVersion, older });
    versionHolder.replaceChildren(grouped([{ header: "Version", rows: detailRows(plan.version, {
      version: { href: deeper(route, `versions:${pkg.row.id}`) } }),
      footer: older ? OLDER_COPY_FOOTER : v.date ? `Updated ${formatDate(v.date)}` : null }]).firstElementChild);
  };
  drawVersion();
  details.append(versionHolder);
  merged.then((m) => { if (body.isConnected) drawVersion(m.version || null); });

  // F161: Information is drawn again once the App Store's facts are in (developer, category, its version and iOS).
  // F160: and once the IPA has been read (Compatibility: what it says, and where that came from).
  const detailsBox = el("div");
  let lastStore = {};
  let lastFit = fit;
  let ipaRow = keptInfo ? ipaCompatText(withIpaInfo(v, keptInfo), keptInfo) : needsCheck(v) ? "Checking…" : null;
  const drawDetails = (m = lastStore) => {
    lastStore = m;
    // F350: each row with its tile. Works On: B74's IPA range when the IPA needs more than the source says.
    const worksOn = (raised && ipaRow) || osRange(v) || ipaRow || lastFit.range || "";
    const info = detailRows(appRows({ bundleId: app.bundleIdentifier, source: sourceName, category: shownSection(pkg.row.section, m.category), // B541: where the app is listed, so the row and its tap agree
      worksOn, size, tooBig,
      storeRequires: m.minimumOs ? `iOS ${m.minimumOs} or later` : null }).info, { // F257: Size red past the website's cap
      source: route.tab === "sources" && route.path[0] === pkg.key ? {} : { href: format({ tab: "sources", path: [pkg.key] }) } });
    // F612d: nothing about iOS versions under an app that is only for Apple TV
    detailsBox.replaceChildren(grouped(infoSections(info, { fitDetail: tv?.only ? null : lastFit.detail, tooBig })));
  };
  drawDetails();
  details.append(detailsBox);
  merged.then(drawDetails);
  const drawFit = (f) => {
    lastFit = f;
    drawDetails();
  };

  // F30: without a jailbreak (the site, the sideload build) nothing can ask the phone what it has, so tapping an
  // install row records the app on the device for the Installed tab. F88: the jailbreak app records it too, once the
  // helper's install succeeds (dpkg doesn't list IPAs); I4's real version (backend.installedApps) then corrects it.
  const record = () => {
    apps().then((store) => recordInstall(store, { id: app.bundleIdentifier, name: app.name, version: v.version, key: pkg.key,
      source: app.sourceUrl, sourceName: app.sourceName || (source ? displayName(source) : ""), icon: app.iconURL })).catch(() => {});
    keepSource(pkg.preview?.answer); // B823
  };
  // F291: Where It Comes From (the source's trust label, public source code, reports), right above Install; a version
  // enough devices reported as malicious gets the red card at the top of Details.
  const guessed = appGithubIsGuess(app);
  const where = whereFromGroup({ source, sourceName: app.sourceName || (source ? displayName(source) : ""), sourceUrl: app.sourceUrl,
    github: guessed ? null : appGithub(app) });
  details.append(where.node);
  // B603: a repo only guessed from the source's repo or a release counts as code once GitHub says it has some.
  if (guessed) appCodeIsPublic(getBackend(), appGithub(app)).then((yes) => { if (yes && body.isConnected) where.setCode(appGithub(app)); }, () => {});
  reports().summary(reviewId, v.version ?? "").then((s) => {
    if (!body.isConnected) return;
    where.setReports(s);
    const card = reportBanner(s);
    if (card) details.prepend(card);
  }, () => {});
  const queued = detectMode() !== "jailbreak"; // the app queue (F80) and Custom Install (F84) aren't in the jailbreak build
  const { rows, options, gated } = installRows(v, app.sourceUrl, undefined, record, queued ? () => appPageAction(pkg, source) : null, app.name,
    { ...(queued ? { customize: (o) => appPageCustom(pkg, source, o) } : {}), appId: pkg.row?.id ?? st.package ?? app.bundleIdentifier,
      bundleId: appBundleId(app, pkg.row?.id), iconUrl: app.iconURL, builds: sameBuilds(app.versions, v),
      handedOff: () => keepSource(pkg.preview?.answer) });
  const installGroup = grouped(installSections(previewRows(pkg, rows), { gated, itms: Boolean(options.itms),
    jailbreak: Boolean(options.download && ipaInstallAvailable()), local: localSigning(), download: Boolean(options.download), livecontainer: Boolean(options.livecontainer) }));
  const installBox = installGroup.firstElementChild; // grouped() gives a fragment, empty once appended
  const phone = !tv?.only; // F612d: an app for Apple TV only gets none of the iPhone's rows below
  if (phone) details.append(installGroup);
  // B72: the IPA's own MinimumOSVersion (the source's can be wrong) on the jailbreak Install row
  if (phone && options.download && ipaInstallAvailable()) markIpaNeeds(installBox, options.download);

  // Mark as Installed: an app installed some other way (Feather, AltStore, another device's backup) can be put on
  // the Installed list by hand, so Changes and the update checks follow it; Mark as Not Installed takes it off.
  // F242: not in the jailbreak app, which can tell what's installed: there the section only shows the installed version.
  appPageBodies.set(app.bundleIdentifier, body); // B372: Modify's Mark as Not Installed holds its forget on this page
  const tracking = phone ? trackingSection(app, pkg, source, body) : null;
  if (tracking) {
    details.append(tracking);
    // F600b: an app whose site links stopped opening in it once re-signed: Open Links in This App, while it's installed
    const linkSlot = openLinksSlot([app.bundleIdentifier, appBundleId(app, pkg.row?.id)]);
    tracking.onDraw = linkSlot.show;
    if ("installed" in tracking) linkSlot.show(tracking.installed); // a draw that ended before onDraw was set
    details.append(linkSlot);
  }
  // F210: and the same in one tap from the nav bar (sideload and site only, F242).
  let toggle = null;
  if (phone && markToggleApplies(app)) {
    // B338: the page follows at once; B372: the forget waits until the page is left
    toggle = markToggle(app, pkg, source, { after: () => tracking.redraw(), body });
    if (!addNavIcon(body, toggle, "mark")) setTimeout(() => addNavIcon(body, toggle, "mark"), 0);
    const offMark = onAppsChange(() => { if (body.isConnected && toggle.isConnected) toggle.refresh(); else offMark(); });
    const offHeld = onHeldForget(() => { if (body.isConnected && toggle.isConnected) toggle.refresh(); else if (!body.isConnected) offHeld(); });
  }
  // F242a: the jailbreak build puts a queue toggle there instead, following the app queue while the page is up.
  if (queueToggleApplies(app) && appJob(pkg)) {
    const toggle = queueToggle(pkg, source);
    if (!addNavIcon(body, toggle, "queue")) setTimeout(() => addNavIcon(body, toggle, "queue"), 0);
    let placed = false;
    const offQueue = appQueue.subscribe(() => {
      if (toggle.isConnected) { placed = true; toggle.refresh(); } else if (placed) offQueue(); // the page is gone
    });
  }

  if (needsCheck(v) && !keptInfo) {
    const bundleId = appBundleId(app, pkg.row?.id);
    ipaCheck(v.downloadURL, { store: ipaStore, text: [app.subtitle, app.localizedDescription, v.localizedDescription].filter(Boolean).join("\n"),
      fallback: () => (need === "none" ? storeLookup(bundleId) : looked).then((m) => m?.minimumOs ?? null) })
      .then((info) => {
        if (!body.isConnected) return;
        if (!info) { ipaRow = null; drawDetails(); return; }
        if (info.platform) tvBadge.hidden = info.platform !== "tvos";
        ipaRow = ipaCompatText(withIpaInfo(v, info), info);
        drawDetails();
        drawFit(compat(withIpaInfo(st, info), currentDevice()));
        catalog.setIpaInfo({ [v.downloadURL]: info }); // the rows follow (core/catalog.js setIpaInfo)
      }, () => {});
  } else if (!needsCheck(v) && !keptAny && ipaInfoUrl(v.downloadURL)) {
    // B74: the source gives a range, but it can be too low: the IPA itself is asked (only its own answer counts, no
    // App Store or description guess; the same question as the jailbreak Install row's, asked once per IPA).
    ipaCheck(v.downloadURL, { store: ipaStore })
      .then((info) => {
        if (!body.isConnected || !ipaOverrides(v, info)) return;
        if (info.platform) tvBadge.hidden = info.platform !== "tvos";
        raised = true;
        ipaRow = ipaCompatText(withIpaInfo(v, info), info);
        drawFit(compat(withIpaInfo(st, info), currentDevice()));
        catalog.setIpaInfo({ [v.downloadURL]: info });
      }, () => {});
  }

  // Links (F161, after F122): this app's own page (its GitHub or website, else the App Store), then the source's page
  // in iFizBox, then the source's website when it is another page. Never two rows to one page (core/applookup.js).
  const sourceRow = { label: sourceName, subtitle: app.sourceUrl, icon: rowIcon("sources"),
    href: route.tab === "sources" && route.path[0] === pkg.key ? null : format({ tab: "sources", path: [pkg.key] }) };
  const linksBox = el("div");
  const drawLinks = (store, sourceWebsite) => linksBox.replaceChildren(appLinksGroup(pageLinks({ ownLinks, store, source: sourceRow,
    sourceWebsite, appUrls: [app.sourceUrl] }), source ?? { key: pkg.key, uri: app.sourceUrl }));
  urlHold(linksBox);
  drawLinks(null, null);
  details.append(linksBox);
  Promise.all([looked, catalog.altSource(pkg.key).then((m) => m?.website ?? null, () => null)])
    .then(([store, site]) => drawLinks(store, site), () => {});
  // F350: the caller's rows (Wish List, Installed App) go in `tail`, above the centred footer.
  const tail = el("div", "alt-app-tail");
  details.append(tail, footerGroup(detailsFooter(app.bundleIdentifier, sourceName, pkg.row.section)));
  return { details, tabs, tail, refresh: () => { tracking?.redraw(); toggle?.refresh(); } }; // B417: the records changed
}

// B417: Details for an app on the Installed list with no source's data to draw (not loaded yet, or no source lists
// it), filled from its record and signed data (screens/installed.js recordSections): renderApp's header and tabs, then
// Add Tweaks, Version, Information, the Installed section and its actions.
//   r: the list's row { id, name, version, icon, signed }   icon: its picture's URL, or null
//   sections: { source, sourceHref, installed, actions, remove, infoFooter }   loading: the source is still coming
export function renderRecordApp(body, r, { icon: src = null, sections, loading = false } = {}) {
  const page = el("div", "alt-app");
  const icon = el("span", "pkg-icon large alt-app-icon");
  setAppIconBackground(icon, r.category); // B595
  const i = img(src);
  if (i) { bigIconInstant(i); revealIcon(i); icon.append(i); } // B637
  const header = storeHeader({ art: icon, name: r.name, line: headerLine({ version: r.version || null }) });
  showAppBadge(header.head.querySelector(".store-icon"), { bundleId: r.id, source: r.category }); // F556
  page.append(header.head);
  const api = getBackend().reviews ?? reviewsApi({ base: reviewsBase(detectMode()) });
  const first = loading ? null : api.list(r.id, 0).catch(() => null);
  first?.then((ours) => header.setRating(pageRating({ ours, appStore: null })));
  const tabs = storeTabs({
    reviews: (pane) => reviewsTab(pane, { id: r.id, version: r.version ?? "", build: true, api, first, onRating: (x) => header.setRating(x) }),
    related: (pane) => { pane.replaceChildren(el("p", "empty", loading ? "The source is still loading." : "No related packages.")); },
  });
  const details = tabs.panes.details;
  body.classList.replace("plain", "grouped");
  body.replaceChildren(page, ...tabs.nodes);
  tabs.attach(body);
  const bundleId = r.signed?.bundleId || r.id;
  const plan = appRows({ sideload: detectMode() === "sideload" && !r.self, bundleId, version: r.version || "Unknown", source: sections.source || "None" });
  if (plan.addTweaks) {
    const tw = addTweaksGroup({ bundleId: r.signed?.originalBundleId || r.id, name: r.name }).el;
    tw.querySelector(".group-footer")?.remove();
    details.append(tileCells(tw, "pkgTweaks"));
  }
  const info = plan.info.filter((x) => x.key === "source" || x.key === "bundleId");
  if (bundleId !== r.id) info.push({ key: "originalId", label: "Original ID", detail: r.id, icon: "pkgBundle", cls: "store-info-long" });
  details.append(grouped([{ header: "Version", rows: detailRows(plan.version) },
    { header: "Information", rows: detailRows(info, { source: sections.sourceHref ? { href: sections.sourceHref } : {} }), footer: sections.infoFooter || null },
    sections.installed]));
  const linkSlot = openLinksSlot([bundleId, r.signed?.originalBundleId, r.id]); // F600b
  linkSlot.show(true);
  details.append(linkSlot, grouped([...(sections.actions ? [sections.actions] : []), ...(sections.remove ? [sections.remove] : [])]));
  details.append(footerGroup(detailsFooter(bundleId, sections.source || "")));
}

// F350: an app's More Information: the whole description in the dashed box (the App Store's when the source has
// none, F161), What's New in the newest version with its date, and every Permission the source lists.
export const PERMISSIONS_FOOTER = "What this app asks for, as its source lists it.";
export function permissionRows(app) {
  const perm = app.permissions ?? { privacy: [], entitlements: [] };
  return [...perm.privacy.map((p) => ({ label: p.name, subtitle: p.description || null })),
    ...perm.entitlements.map((e) => ({ label: entitlementLabel(e.name), subtitle: e.description || e.name }))];
}
export function appInfoNodes(app, { lookup = (id) => storeLookup(id) } = {}) {
  const v = app.versions[0] ?? {};
  const out = [];
  const box = (text) => descGroup(text, { full: true, subtitle: app.subtitle }); // F616
  if (app.localizedDescription) out.push(box(app.localizedDescription));
  else if (app.bundleIdentifier) {
    const slot = el("div");
    if (app.subtitle) slot.append(box(""));
    out.push(slot);
    Promise.resolve(lookup(app.bundleIdentifier)).then((m) => {
      if (!m?.description) return;
      if (app.subtitle) resizeSlot(slot, () => slot.replaceChildren(box(m.description)));
      else slot.replaceChildren(box(m.description));
    }, () => {});
  } else if (app.subtitle) out.push(box(""));
  const news = v.localizedDescription ? whatsNewGroup({ version: v.version, date: formatDate(v.date), notes: v.localizedDescription }) : null;
  if (news) out.push(news);
  const rows = permissionRows(app);
  if (rows.length) out.push(grouped([{ header: "Permissions", rows, footer: PERMISSIONS_FOOTER }]).firstElementChild);
  return out;
}

// F376: the update's What's New on top of an app's Details. Shown only when the app's installed record (core/installed.js
// apps()) is older than the newest version on the source and that version has notes; More Information keeps its own.
export function updateNewsShown(app, installedVersion) {
  const v = app?.versions?.[0];
  const have = installedVersion == null ? "" : String(installedVersion);
  return Boolean(v?.version && String(v.localizedDescription ?? "").trim() && have.trim() && compareVersions(String(v.version), have) > 0);
}
export function updateNewsGroup(app, record, history = null) {
  if (!record || record.id !== app?.bundleIdentifier || !updateNewsShown(app, record.version)) return null;
  const v = app.versions[0];
  return whatsNewGroup({ version: v.version, date: formatDate(v.date), notes: v.localizedDescription,
    history: history ? { label: "Version", ...history } : null });
}
// The slot, filled once the installed list is read and again whenever it changes (Mark as Installed, an install).
export function updateNewsSlot(app, history = null, { store = apps, onChange = onAppsChange, alive = () => true } = {}) {
  const slot = el("div", "alt-update-news");
  const draw = () => Promise.resolve().then(store).then((s) => s.all()).then((list) => {
    const card = updateNewsGroup(app, entryRecord(list, app), history); // B562
    if (!card && !slot.firstChild) return;
    slideChange(slot, () => slot.replaceChildren(...(card ? [card] : [])));
  }, () => {});
  slot.drawn = draw();
  const off = onChange?.(() => { if (alive()) slot.drawn = draw(); else off?.(); });
  return slot;
}

// F161: an app's App Store details on this device: the website asks the Worker (/api/applookup, cached at the edge),
// the app asks Apple itself; cached a week per bundle ID (core/applookup.js lookupApp). Null when it fails.
export function storeLookup(bundleId, { backend = getBackend(), fetchFn = globalThis.fetch,
  locale = globalThis.navigator?.language, store = globalThis.localStorage ?? null } = {}) {
  const get = backend.kind === "http"
    ? (id, c) => fetchFn(workerLookupUrl(id, c)).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
    : (id, c) => backend.text(lookupUrl(id, c));
  return lookupApp(bundleId, { country: regionOf(locale), get, store }).catch(() => null);
}

// B37: the App Store's recent written reviews for a looked-up app: the website asks the Worker (/api/appreviews,
// cached at the edge a day), the app asks Apple itself (core/applookup.js storeReviews). [] when it fails.
export function appStoreReviews(store, { backend = getBackend(), fetchFn = globalThis.fetch, locale = globalThis.navigator?.language } = {}) {
  const id = storeTrackId(store);
  if (!id) return Promise.resolve([]);
  const get = backend.kind === "http"
    ? (t, c) => fetchFn(workerReviewsUrl(t, c)).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
    : (t, c) => backend.text(reviewsFeedUrl(t, c));
  return storeReviews(id, { country: regionOf(locale), get }).catch(() => []);
}

// B37: the Reviews tab's appStore: the App Store's rating (ratingReady) with its written reviews, or null.
export function withStoreReviews(ratingReady, looked, opts = {}) {
  const list = Promise.resolve(looked).then((s) => (s ? appStoreReviews(s, opts) : []), () => []);
  return Promise.all([Promise.resolve(ratingReady).catch(() => null), list])
    .then(([r, reviews]) => (r || reviews.length ? { ...(r ?? {}), reviews } : null));
}

// B82: the Reviews tab's App Store view: Apple's rating (ratingReady), the app's App Store name and seller, and its
// written reviews as a function, asked only when the view first opens. Null when the App Store doesn't have the app
// (the tab then shows This Build alone, no toggle).
export function appStoreTab(ratingReady, looked, opts = {}) {
  return Promise.all([Promise.resolve(ratingReady).catch(() => null), Promise.resolve(looked).catch(() => null)])
    .then(([r, s]) => (s ? { ...(r ?? {}), name: s.trackName || null, seller: s.developer || null, reviews: () => appStoreReviews(s, opts) } : null));
}

// F160: localStorage, or null where it's blocked.
function localStore() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// F160: read an IPA's Info.plist through the Worker's /api/ipainfo (core/ipainfo.js checkIpa): the website asks its
// own origin, the app asks PUBLIC_SITE (the Worker answers any origin). The answer's JSON, error codes included.
export function ipaCheck(url, { backend = getBackend(), fetchFn = globalThis.fetch, store = null, text = "", fallback = null } = {}) {
  const get = (u) => fetchFn(ipaInfoUrl(u, backend.kind === "http" ? "" : PUBLIC_SITE)).then((r) => r.json());
  return checkIpa(url, { get, store, text, fallback }).catch(() => null);
}

// F160: the Details row for a range the IPA (or a fallback) gave: "iOS 15.0 or later (from the app)", "iPad only".
function ipaCompatText(v, info) {
  const where = { ipa: "from the app", appstore: "App Store", text: "from its description" }[info.from];
  const fam = Array.isArray(info.deviceFamily) && info.deviceFamily.length && !info.deviceFamily.includes(1) ? "iPad only" : null;
  const range = osRange(v);
  if (!range && !fam) return "Not known";
  return [fam, range].filter(Boolean).join(", ") + (where && range ? ` (${where})` : "");
}

// F161: core/applookup.js pageLinks' rows as the Links group: a link row opens out, the source row opens its page.
// F350: the source isn't repeated here: it is Information's Source row on the Details page.
// The source's website and address come last, whole (handoff.js urlRow).
function appLinksGroup(links, source) {
  const rows = links.filter((l) => l.kind !== "source")
    .map((l) => (l.label === "Source Website" ? { ...urlRow(l.label, l.url, () => openOut(l.url)), chevron: true }
      : { label: l.label, subtitle: l.detail || l.url, icon: rowIcon("pkgLink"), onClick: () => openOut(l.url), chevron: true }));
  const address = sourceUrlRow(source);
  if (address) rows.push(address);
  if (!rows.length) return document.createDocumentFragment();
  const g = grouped([{ header: "Links", rows }]);
  g.firstElementChild?.classList.add("links-group");
  return g;
}

// ---- Links and the screenshots gallery (F122), shared with browse.js's package pages ---------------------------

// A link out opens in its own app or Safari (app.js's window.open in the Home Screen app, LinkOut in the shell).
const openOut = (url) => window.open(url, "_blank", "noopener");

// The Links group: `source` (a row opening the source's page, or null) and core/previews.js's links, in that order.
export function linksGroup(source, links) {
  const rows = [];
  if (source) rows.push({ ...source, chevron: true });
  for (const l of links) rows.push({ label: l.label, subtitle: l.detail || l.url, onClick: () => openOut(l.url), chevron: true });
  const g = grouped([{ header: "Links", rows }]);
  g.firstElementChild?.classList.add("links-group");
  return g;
}

// One picture of the gallery: sized by the source's width/height or, failing that, the picture's own; an https
// picture its host won't serve to us (hotlink rules) tries once more through the site's proxy.
// B54: it loads off the page (eager: a lazy picture outside the document never loads) and `i.ready` settles true
// once it has loaded and decoded, false when it failed for good or was an icon: only ready ones go on the page.
export function galleryImage(s, { backend = getBackend } = {}) {
  const src = mediaUrl(s.url);
  if (!src) return null;
  const i = el("img", "alt-shot");
  i.alt = "";
  i.decoding = "async";
  i.loading = "eager";
  i.referrerPolicy = "no-referrer";
  let settle;
  i.ready = new Promise((r) => { settle = r; });
  const ratio = (w, h) => {
    i.style.aspectRatio = `${w} / ${h}`;
    i.classList.toggle("wide", w > h);
  };
  if (s.width && s.height) ratio(s.width, s.height);
  i.onload = () => {
    if (i.naturalWidth && i.naturalWidth < 120 && i.naturalHeight < 120) { settle(false); return gone(i); } // an icon after all
    if (!(s.width && s.height) && i.naturalWidth && i.naturalHeight) ratio(i.naturalWidth, i.naturalHeight);
    const d = typeof i.decode === "function" ? i.decode() : null;
    if (d && typeof d.then === "function") d.then(() => settle(true), () => { settle(false); gone(i); });
    else settle(true);
  };
  let retried = false;
  i.onerror = () => {
    const b = backend();
    if (!retried && b.kind === "http" && b.assetUrl && /^https:/i.test(s.url)) { retried = true; i.src = b.assetUrl(s.url); return; }
    settle(false);
    gone(i);
  };
  i.src = src;
  return i;
}

function gone(i) {
  const group = i.closest(".shots-group");
  i.remove();
  if (group && !group.querySelector(".alt-shot")) group.remove();
}

// F181: the strip scrolls sideways, snapping one picture at a time, with page dots under it (one per picture; the
// one in view dark) and a tap on a picture zooms it to the full screen.
// B54: `pics0` are pictures already loaded (galleryImage's ready).
function galleryGroup(pics0) {
  const strip = el("div", "alt-shots");
  strip.append(...pics0);
  if (!strip.childElementCount) return null;
  const g = el("div", "group shots-group");
  const dots = el("div", "shot-dots");
  dots.setAttribute("aria-hidden", "true");
  g.append(el("h2", "group-header", PREVIEW_HEADER), strip, dots); // F350: not always screenshots
  const pics = () => [...strip.querySelectorAll(".alt-shot")];
  const drawDots = () => {
    const n = pics().length;
    if (dots.childElementCount !== n) dots.replaceChildren(...Array.from({ length: n }, () => el("span", "shot-dot")));
    dots.hidden = n < 2;
    markDot();
  };
  // The picture whose left edge is nearest the strip's: transform/opacity aren't touched, only a class on a 7px dot.
  let frame = 0;
  const markDot = () => {
    frame = 0;
    const list = pics();
    const x = strip.scrollLeft;
    let at = 0;
    list.forEach((p, i) => { if (Math.abs(p.offsetLeft - strip.offsetLeft - x) < Math.abs(list[at].offsetLeft - strip.offsetLeft - x)) at = i; });
    // The last one, at the end. B107: not while the strip is still detached (no width yet: 0 + 0 >= 0 - 2 would
    // light the last dot at open, and no scroll event follows to fix it).
    if (strip.clientWidth > 0 && strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2) at = list.length - 1;
    [...dots.children].forEach((d, i) => d.classList.toggle("on", i === at));
  };
  strip.addEventListener("scroll", () => { if (!frame && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(markDot); }, { passive: true });
  strip.addEventListener("click", (e) => {
    const pic = e.target?.closest?.(".alt-shot");
    if (pic) zoomShots(pics(), pics().indexOf(pic));
  });
  // Pictures that fail drop out (gone()): the dots follow.
  if (typeof MutationObserver === "function") new MutationObserver(drawDots).observe(strip, { childList: true });
  drawDots();
  return g;
}

// F181: tap-to-zoom. A black full-screen layer with the pictures at full size, sideways and snapping like the strip,
// opened on the one tapped: it grows out of the thumbnail (transform from its box) and fades in; a tap closes it the
// same way back. Transform and opacity only (120 Hz).
export function zoomShots(list, index = 0) {
  if (!list.length || typeof document === "undefined" || !document.body) return null;
  const layer = el("div", "shot-zoom");
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-label", PREVIEW_HEADER);
  const track = el("div", "shot-zoom-track");
  for (const p of list) {
    const page = el("div", "shot-zoom-page");
    const big = el("img", "shot-zoom-img");
    big.alt = "";
    big.decoding = "async";
    big.referrerPolicy = "no-referrer";
    big.src = p.currentSrc || p.src;
    page.append(big);
    track.append(page);
  }
  layer.append(track);
  document.body.append(layer);
  const cover = coverDark(); // B401: light status-bar text on the black layer
  track.scrollLeft = index * track.clientWidth;
  const from = list[index]?.getBoundingClientRect?.();
  const to = track.children[index]?.firstElementChild?.getBoundingClientRect?.();
  const grow = from && to && to.width ? [
    { transform: `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px, ${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${from.width / to.width})` },
    { transform: "none" }] : [{ transform: "scale(.9)" }, { transform: "none" }];
  const img = track.children[index]?.firstElementChild;
  const ease = { duration: DURATION, easing: EASE };
  layer.animate?.([{ opacity: 0 }, { opacity: 1 }], ease);
  img?.animate?.(grow, ease);
  const close = () => {
    layer.removeEventListener("click", close);
    cover(false);
    const fade = layer.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...ease, fill: "forwards" });
    if (fade) fade.onfinish = () => layer.remove(); else layer.remove();
  };
  layer.addEventListener("click", close);
  return { layer, close };
}

// Text for core/previews.js: GitHub's raw and API hosts answer with CORS, so on the site the browser asks them
// itself (its own rate limit, not the proxy's shared one) and goes through the proxy only when that fails to connect.
export function previewText(url, { backend = getBackend(), fetchFn = globalThis.fetch } = {}) {
  if (backend.kind === "http" && fetchFn && /^https:\/\/(raw\.githubusercontent\.com|api\.github\.com)\//.test(url)) {
    return fetchFn(url, { headers: /api\.github/.test(url) ? { Accept: "application/vnd.github+json" } : {} }).then(
      (r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))),
      () => backend.text(url));
  }
  return backend.text(url);
}

// The gallery's place on a page, filled once the pictures are known (at once for a source's own; after a fetch for
// a depiction page's or a GitHub repo's, cached per app by core/previews.js).
// B54: it starts as a short loading strip (iOS 6's grey spinner, 44px: altstore.css .shots-loading) and never shows
// a blank picture frame: only pictures that loaded and decoded go in. Once the first is ready and the rest have
// settled (or settleMs passed), the slot grows once to the gallery's height (one height transition on the slot) and
// the gallery fades in; a picture that loads later joins the strip sideways. When none load the strip shrinks to
// nothing. `sources` may be a promise of them (an app page waiting for the App Store's screenshots), or null.
// slot.gallery settles when every picture has: { shown, grows } (pictures on the page, height changes made).
export function previewSlot(key, sources, { load = loadPreviews, text = previewText, image = galleryImage, settleMs = 1200 } = {}) {
  const slot = el("div", "preview-slot");
  const pending = typeof sources?.then === "function";
  if (!pending && !sources?.shots?.length && !sources?.html && !sources?.gh) {
    slot.gallery = Promise.resolve({ shown: 0, grows: 0 });
    return slot; // nothing to look in: no strip at all
  }
  const spin = el("div", "shots-loading");
  spin.setAttribute("role", "progressbar");
  spin.setAttribute("aria-label", `Loading ${PREVIEW_HEADER}`);
  spin.append(el("span", "shots-spinner"));
  slot.classList.add("shots-pending");
  slot.append(spin);
  const shots = pending
    ? Promise.resolve(sources).then((s) => (s ? load(key, s, { text: (u) => text(u) }) : []))
    : sources.shots?.length ? Promise.resolve(dedupeShots(sources.shots)) : load(key, sources, { text: (u) => text(u) });
  slot.gallery = shots.catch(() => []).then((list) => fillGallery(slot, list ?? [], { image, settleMs }));
  return slot;
}

// B54: make the pictures off the page, put in only the ready ones, grow (or collapse) the slot. -> { shown, grows }
function fillGallery(slot, shots, { image, settleMs }) {
  const pics = shots.map((s) => image(s)).filter(Boolean);
  const ready = new Set();
  let group = null;
  let strip = null;
  let grows = 0;
  let timer = null;
  const resize = (change) => { if (resizeSlot(slot, change)) grows++; };
  const show = () => {
    if (group || !ready.size) return;
    clearTimeout(timer);
    group = galleryGroup(pics.filter((p) => ready.has(p)));
    strip = group.querySelector(".alt-shots");
    resize(() => { slot.classList.remove("shots-pending"); slot.replaceChildren(group); });
    fadeIn(group);
  };
  const join = (p) => { // a late one: into its place in the strip, faded in; the slot follows if the strip got taller
    const next = pics.slice(pics.indexOf(p) + 1).find((q) => q.parentNode === strip);
    resize(() => strip.insertBefore(p, next ?? null));
    fadeIn(p);
  };
  return new Promise((resolve) => {
    let left = pics.length;
    const settled = () => {
      if (--left > 0) return;
      if (group) return resolve({ shown: ready.size, grows });
      if (ready.size) show();
      else resize(() => { slot.classList.remove("shots-pending"); slot.replaceChildren(); });
      resolve({ shown: ready.size, grows });
    };
    if (!left) { left = 1; settled(); return; }
    for (const p of pics) {
      Promise.resolve(p.ready ?? true).then((ok) => {
        if (ok) {
          ready.add(p);
          if (group) join(p);
          else if (!timer) timer = setTimeout(show, settleMs); // the first is in: wait a little for the rest
        }
        settled();
      });
    }
  });
}

// B54: change what's in the slot in one step, so the page below slides once instead of jumping. B191: the slot takes
// its new height at once and nav/slide.js slides what's below it from its old place (a transform: 120 Hz never
// animates height); slideChange measures before and after, so the slide starts in the same frame. -> whether the
// height changed.
function resizeSlot(slot, change) {
  const from = slot.offsetHeight || 0;
  const watched = isWatched(slot);
  slideChange(slot, change);
  const to = slot.offsetHeight || 0;
  if (watched && to > from) revealSlot(slot, to - from);
  return to !== from;
}

// B195: the slot grew by `by` px at once while the rows below start `by` px up and slide down (nav/slide.js); left
// alone the full-height gallery shows under and over them as they go. So the slot clips its content and its box
// slides down from `by` px up while its content slides the other way: the content stays put and only the clip's
// bottom edge moves, in step with the rows below (the same .3s curve, started in the same frame). It reads as the
// gallery opening downward with nothing overlapping. Transform only (120 Hz).
const revealing = new WeakMap(); // slot -> its running reveal (the last one clears the clip)
export function revealSlot(slot, by) {
  if (typeof slot.animate !== "function" || !(by > 0)) return null;
  if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return null;
  // The slot itself sliding too (something above it changed in the same step): a second transform would replace
  // slide.js's, so it opens as before (still in step, unclipped) rather than out of step.
  if (slot.getAnimations?.().some((a) => a.playState === "running" && !revealing.has(slot))) return null;
  const timing = { duration: DURATION, easing: EASE };
  const box = slot.animate([{ transform: `translateY(${-by}px)` }, { transform: "none" }], timing);
  const inner = [...slot.children].map((c) => c.animate?.([{ transform: `translateY(${by}px)` }, { transform: "none" }], timing));
  // not `clip`: iOS 15's WebKit lacks it; the slot is already a flow-root, so no reflow. The empty band the box
  // holds above the slot while it opens lets taps through to the rows there; the gallery itself stays tappable.
  Object.assign(slot.style, { overflow: "hidden", pointerEvents: "none" });
  for (const c of slot.children) c.style && (c.style.pointerEvents = "auto");
  revealing.set(slot, box);
  const done = () => {
    if (revealing.get(slot) !== box) return;
    revealing.delete(slot);
    Object.assign(slot.style, { overflow: "", pointerEvents: "" });
    for (const c of slot.children) c.style && (c.style.pointerEvents = "");
  };
  box.onfinish = done;
  box.oncancel = done;
  return { box, inner };
}

function fadeIn(node) {
  node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
}

// ---- F213: a list row's swipe and hold menu queue an app in the sideload build -------------------------------------
// The job the app page's Install would queue (appPageAction: appJob with the installed record from the apps store),
// for browse.js's row swipe and hold menu. -> { job, installed, newest } (job null: nothing to sign here: no IPA, a
// source-signed link), or null when it isn't an app or this isn't the sideload build (F89: the website queues nothing).
// B136: a record is checked against the phone's own app list (`onPhone(bundleId)` -> true | false | null, apps.isInstalled
// asked fresh): a record left by an install iOS never finished doesn't count (core/appqueue.js installedOnPhone).
export async function rowAppJob(pkg, source, { store = apps, mode = detectMode(), onPhone = appOnPhone } = {}) {
  const app = pkg?.stanza?.ipa;
  if (mode !== "sideload" || !app) return null;
  let rec = null;
  try { rec = entryRecord(await (await store()).all(), app); } catch { /* no store */ } // B562
  let phone;
  if (rec && !rec.self) { try { phone = await onPhone(app.bundleIdentifier); } catch { phone = null; } }
  const installed = installedOnPhone(rec, phone);
  const job = appJob(pkg, { installed: installed || null, source: source ? displayName(source) : null });
  return { job, installed, newest: app.versions?.[0]?.version ?? null };
}

// B136: whether iOS has the app now (the shell's apps.isInstalled, not backend-native's session cache: an install
// can land or fail within a session). null where it can't be asked (the website, an older shell).
export async function appOnPhone(bundleId, native = nativeBridge()) {
  if (!native?.call || !bundleId) return null;
  const v = (await native.call("apps.isInstalled", { bundleIds: [bundleId] }))?.installed?.[bundleId];
  return typeof v === "boolean" ? v : null;
}
