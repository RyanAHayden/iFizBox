// The package pages the Sources and Search tabs share: a source's Sections, a package list, a package's page and
// an author's packages. Not a tab of its own: sources.js and search.js hand it the routes below them.
//
// Routes. In the Sources tab the first segment is a source key (`deb:<URI>:<dist>`, or `*` for All Sources) and
// opens its Sections; every segment after that (and every segment in the Search tab) is a token:
//   section:<name>   the packages in that section ("section:*" = All Packages)
//   package:<id>     a package's page, in the source of the route (the newest version for All Sources/Search)
//   author:<name>    every package whose Author or Maintainer is <name>
//   depends:<id>, conflicts:<id>  the packages it depends on / conflicts with (F402)
//   versions:<id>    a package's Version page (F29): every version the sources offer, or an app's versions[]
// e.g. #/sources/deb%3Ahttps%3A%2F%2Frepo.chariz.com%2F%3A.%2F/section%3ATweaks/package%3Acom.example.tweak
//
// Lists come from the catalog in the parse worker (catalog.js); long ones are virtualised (nav/vlist.js).
import { grouped, placeholder, el, segments, note, buttonZone } from "../nav/ui.js";
import { createVList, withLetterHeaders } from "../nav/vlist.js";
import { createSectionIndex } from "../nav/sectionindex.js";
import { KEYS } from "../core/storagekeys.js";
import { shownSection } from "../core/altparse.js";
import { onPageOpen, onPageShow } from "../nav/pagestate.js";
import { searchBar, pinned } from "../nav/searchbar.js"; // F426c
import { listScope, refineOptions, byName, listNote, clearFiltersButton, FILTERED_NOTE } from "./listfilter.js";
import { emptyFilters } from "./searchscope.js"; // F617
import { newRows, topRows, slideBar } from "./browsescope.js"; // F426d
import { showSheet } from "../nav/sheet.js";
import { format, settingsRoute } from "../router.js";
import { getBackend } from "../backend.js";
import { aptHeader, infoGroup } from "./sourcepage.js"; // F384: one source page
import { catalog, ALL } from "../catalog.js";
import { olderWatcher, olderLine, outdated, storeAsk } from "./storeage.js"; // F514, F618, B760
import { pagePull, sourcePull } from "./detailspull.js"; // F499
import { canisterLabel, canisterNotice, listedNotice, reloadCanisterPage, runCanisterAction } from "./canisterpage.js"; // F611
import { normalRepo } from "../core/canister.js"; // B843
import { previewOf, settlePreview, withSource, keepSource } from "../shared-app-preview.js"; // F495, B823
import { sharedOpenLink, OPEN_IN_APP } from "../websign-gate.js"; // B680b
import { NO_SECTION, indexLetter, parseAuthor } from "../core/catalog.js";
import { showIcon, showBigIcon, rememberTappedIcon } from "../icon-fade.js"; // F566, B628
import { localIconSrc, localIconFor } from "./localicon.js"; // F567
import { packageIcon, sectionIconUrl, UNKNOWN_ICON } from "../core/sectionicons.js";
import { appBadgeItem, badgeCategories } from "./appbadge.js"; // B643
import { badgeUrl } from "../core/appbadge.js";
import { description, parseRelations, compareVersions, sameId } from "../core/apt.js";
import { displayName, releaseDepiction } from "../core/sources.js";
import { insecureNote } from "../core/sources.js"; // F220
import { renderSileo, mediaUrl, reviewBody } from "./depiction.js";
import { piracyBanner } from "./depiction.js";
import { packageWarning } from "../core/warnings.js";
import { settings } from "../settings-store.js";
import { createSwitch } from "../nav/switch.js";
import { initDevice, filterRow, compatBadge, currentDevice } from "../device.js";
import { compat, markOf, isIncompatible } from "../core/compat.js";
import { isAltKey } from "../core/altstore.js";
import { renderAltSource, renderApp, installRows, appBundleId, formatDate, osRange, appPageAction, appPageCustom } from "./altstore.js";
import { previewSlot } from "./altstore.js";
import { previewText } from "./altstore.js"; // B328: the depiction page's fetch, shared with the gallery's
import { loadDepictionDescription, betterDescription } from "../core/previews.js"; // B328
import { slideChange } from "../nav/slide.js"; // B328: the longer description slides in
import { jailbreakModify } from "./altstore.js"; // B69
import { descriptionGroup, estimateLines, growOpen, endGrow } from "./description.js";
import { packageLinks, packageGithub, aptShots, sileoShots, sileoRatings, sileoWhatsNew } from "../core/previews.js";
import { storeHeader, headerLine, storeTabs, whatsNewGroup } from "./storepage.js";
import { reviewsTab } from "./reviews.js";
import { reviewsApi, reviewsBase, mergeReviews } from "../core/reviews.js";
import { showActionSheet, upgradeIndex } from "../nav/actionsheet.js";
import { showAlert } from "../nav/alert.js"; // B71a
import { signAndInstall } from "../signing/install.js";
import { localSigning } from "../signing/common.js";
import { installOptions } from "../core/altstore.js";
import { ipaInstallAvailable } from "../ipa-install.js";
import { IPA_FOOTER } from "../core/ipainstall.js";
import { detectMode } from "../core/settings.js";
import { apps, recordInstall, notifyAppsChange } from "../core/installed.js";
import { rememberedApps } from "../app-updates.js";
import { ignoreVersionLabel, versionToStore, IGNORE_VERSION } from "../core/appupdates.js"; // F281
import { openInGroup, setSourceShare, shareHeadButton, showShareFor, sourceUrlRow, urlHold } from "./handoff.js";
import { sourceErrorGroup } from "./sourceerror.js"; // B177
import { load as loadLazy } from "../lazy.js"; // C38: Add Source from manage.js, loaded on the tap (manage.js imports browse.js)
import { featuredStrip, paymentGroup, paidStateOf, soldByVendor } from "./extras.js";
import { installQueue } from "../queue.js";
import { queuedFor, MODE_LABEL } from "../core/queue.js";
import { hasRollback, rollbackSlot } from "./rollback.js";
import { autoMarkShown, AUTO_MARK_LABEL } from "../core/automark.js";
import { createWishlist, wishLabel, wishRows, WISH_EMPTY } from "../core/wishlist.js";
import { filterRows } from "../core/changes.js";
import { sizeText as formatSize } from "../core/appqueue.js";
import { dailyPick, browseKind, subCollectionsFor, dayKey } from "../core/catalog.js";
import { readSpins, currentStreak, rouletteRow } from "./roulette-row.js"; // C38: not roulette.js, which imports browse.js
import { NAME } from "../brand.js";
import { PACKAGE } from "../brand.js"; // B71: iFizBox's own row never queues its Remove
import { appJob, listedOf } from "../core/appqueue.js"; // B71
import { showMenu, longPress, copyText } from "../nav/menu.js";
const showRowMenu = (...a) => showMenu(...a); // B358: attachRowMenu adds a list's own items
import { showShareSheet } from "../nav/sharesheet.js";
import { showHUD } from "../nav/hud.js";
import { packageLinks as managerLinks, siteOrigin, formatOf } from "../core/handoff.js";
import { APP_TILES, installedManagers } from "./handoff.js";
import { appIcon, loadAppIcons } from "../app-icons.js";
import { attachRowSwipe, playHint, fullSwipeEra } from "../nav/rowswipe.js";
import { showUndoBar } from "../nav/undobar.js";
import { go as navGo, handleOf } from "../nav/go.js";
import { addNavIcon } from "../nav/navbar.js";
import { oneAtATime, tapBusy } from "../nav/tapguard.js"; // B807c
import { runLogs } from "../queue.js";
import { appQueue } from "../app-queue.js"; // F213: the sideload build's rows queue apps
import { APP_MODE_LABEL } from "../core/appqueue.js";
import { rowAppJob, queueOriginalCheck, appUpgradeOn, appResignJob, navHooks } from "./altstore.js"; // F505: appUpgradeOn, navHooks
import { sameBuilds, pickBuild, tvBuilds, versionBuildLabels } from "../core/appbuilds.js"; // B514b
import { githubDownload } from "../core/github.js"; // F650
import { phoneBuilds, deviceInfo } from "../core/ipainfo.js"; // F612d
import { readBuilds } from "./which-build.js"; // F649a
import { signedRecordOf, forgetHeld, cancelHeldForget, appVersionInstalled } from "./altstore.js"; // F392
import { queueApp, openAppConfirm, appQueueRunning, appRunHolds, onAppRunChange } from "./queue.js";
import { fileOfToken } from "../core/myipas.js"; // F401
import { worksInGroup, addToApp, addTweaksAppName, appsWith, savedTweaks } from "./tweaks.js"; // F302, F401
import { DETAILS_TITLE, packageRows, moreInfoShown, detailRows, descGroup, footerGroup,
  detailsFooter, MORE_INFO_LABEL, installsLine } from "./details.js"; // F350
import { rowIcon } from "../icons/rowicons.js";
import { appInfoNodes } from "./altstore.js"; // F350: an app's More Information
import { appIndex, iconUrls, startIndex, feedIds } from "./appindex-feed.js"; // F582: the one app index holds the failed icons (B648)
import { loadStyle, SHEET_IN } from "../nav/motion.js"; // F352: Add Tweaks' price button (myipas.css)


const ROW_HEIGHT = 58;
// F348: Cydia's tall package cell (Installed and a source's section lists): name, 'from <Author> (<Section>)', then the
// description across the whole row. One height for every wide row, so the virtualised list keeps placing by index.
export const WIDE_ROW_HEIGHT = 73;

// F348: a wide row's second line. Cydia says "Unknown" when it has no name to give; the section is left out when it
// says the same as the name (Cydia's rule for its source label).
export function fromLine({ author = "", section = "" } = {}) {
  const who = `from ${String(author || "").trim() || "Unknown"}`;
  const s = String(section || "").trim();
  return s && s !== String(author || "").trim() ? `${who} (${s})` : who;
}

// Section Visibility (F24): the hidden sections live on the device (core/settings.js hiddenSections) and reach
// the worker's catalog before its next answer, so every list, Search and Changes leave them out.
catalog.setHidden(settings.hiddenSections.list());
settings.onChange((key, value) => { if (key === "hiddenSections") catalog.setHidden(value); });
// Hide by Author (F104): the same, for authors hidden from their page (core/settings.js hiddenAuthors).
catalog.setHiddenAuthors(settings.hiddenAuthors.list());
settings.onChange((key, value) => { if (key === "hiddenAuthors") catalog.setHiddenAuthors(value); });
// Works on My Phone (F17): the device and the filter reach the worker the same way.
initDevice();

// Block (F226): blocked packages reach the worker's catalog the same way (core/settings.js blocked); blocked
// authors are F104's hidden authors, above.
catalog.setBlocked(settings.blocked.list());
settings.onChange((key, value) => { if (key === "blockedPackages") catalog.setBlocked(value); });
// F281: Ignore This Version ({ id: version }) reaches catalog.upgrades and app-updates.js; entries a newer version or
// the installed one passed are dropped from the setting (settle).
catalog.setIgnoredVersions(settings.ignoredVersions.all(), { onSettle: (next) => settings.ignoredVersions.replace(next) });
settings.onChange((key, value) => { if (key === "ignoredVersions") catalog.setIgnoredVersions(value); });

// Compatibility marks (F35): Settings > Show Compatibility Marks hides them all with one attribute, so rows bound
// while scrolling never read the setting.
function applyMarks() {
  if (globalThis.document?.documentElement) document.documentElement.dataset.compatMarks = settings.get("compatMarks") ? "on" : "off";
}
applyMarks();
settings.onChange((key) => { if (key === "compatMarks") applyMarks(); });

const MARK_LABEL = { works: "Works on this iPhone", no: "Doesn't work on this iPhone", unknown: "Compatibility unknown",
  unchecked: "Not checked yet: open the app to check" }; // F160

// The mark for a row's compat code: data-mark works | no | unknown (packages.css draws it); none when unjudged.
function setMark(span, code) {
  const m = markOf(code);
  if (m) { span.dataset.mark = m; span.setAttribute("aria-label", MARK_LABEL[m]); span.setAttribute("role", "img"); }
  else { delete span.dataset.mark; span.removeAttribute("aria-label"); span.removeAttribute("role"); }
}

export function parseToken(seg) {
  const s = String(seg ?? "");
  const i = s.indexOf(":");
  const kind = i > 0 ? s.slice(0, i) : "";
  return ["section", "package", "author", "versions", "info", "pkgsettings", "files", "addtweaks", "depends", "conflicts"].includes(kind) ? { kind, value: s.slice(i + 1) } : { kind: "unknown", value: s };
}

export const token = (kind, value) => `${kind}:${value}`;
// B305: a package page in one source outside the Sources tab ("package:<id>@<key>"): Installed's row for RyukGram
// opens RyukGram's entry, not the newest app on any source under com.burbn.instagram (Instagram). IDs have no "@".
export const keyedToken = (id, key) => token("package", key && key !== ALL ? `${id}@${key}` : id);

// Names seen in lists, so a package page's title (and the next page's back button) is ready before the worker
// answers. A deep link falls back to the id.
const names = new Map();
export const rememberNames = (rows) => { for (const r of rows) names.set(r.id, r.name); };

// F402: the pages whose token may name the source ("package:<id>@<key>", "depends:<id>@<key>").
const KEYED = new Set(["package", "depends", "conflicts"]);
// The token naming its source only where `route` (a route it goes below) wouldn't give that one.
const sourceToken = (route, kind, id, key) => (key === (route.tab === "sources" ? route.path[0] : ALL) || !key || key === ALL
  ? token(kind, id) : `${kind}:${id}@${key}`);

// What a route below the tab's own root shows: { key, page: "sections" | token kind, value }.
export function pageOf(route) {
  if (route.tab === "sources") {
    const key = route.path[0];
    if (route.path.length === 1) return { key, page: "sections" };
    const t = parseToken(route.path.at(-1));
    // F352: a tweak opened from an app's Add Tweaks is in its Tweak Source, not the app's ("package:<id>@<key>")
    const at = KEYED.has(t.kind) ? t.value.indexOf("@") : -1;
    if (at > 0) return { key: t.value.slice(at + 1), page: t.kind, value: t.value.slice(0, at) };
    return { key, page: t.kind, value: t.value };
  }
  const t = parseToken(route.path.at(-1));
  const at = KEYED.has(t.kind) ? t.value.indexOf("@") : -1;
  if (at > 0) return { key: t.value.slice(at + 1), page: t.kind, value: t.value.slice(0, at) };
  return { key: ALL, page: t.kind, value: t.value };
}

// B330: a tap queues; F392: a hold too, quietly. Also Installed's app pages (B417).
export const packageNav = (route) => ({ title: DETAILS_TITLE,
  right: { label: "Install", onClick: (e) => upgradeOrInstallTap(route, e.currentTarget).catch(() => {}),
    onHold: (b) => installHold(route, b).catch(() => {}) } });

// F611: the nav button on a package from a source not added: its sheet (canisterpage.js), no install.
const canisterTap = (page) => runCanisterAction(page.pkg.preview.canister, null, { redraw: (pkg) => redrawPage(page, pkg) })
  .then(() => "options");

// B788: a queued item turns the nav button into Modify while Confirm is still sliding in, so a double tap's second tap
// opened its menu. A button takes no further tap while one is being handled and, when that one queued, until Confirm
// is up. Nothing is greyed.
export { tapBusy };
// `run` handles the tap; "queued" or an add to either queue (an app's Install queues from packageActions) holds the
// button for the slide-in. A second tap gets null (nav/tapguard.js oneAtATime).
export async function oneTap(button, run) {
  if (!button || typeof button !== "object") return run(); // no button to hold
  return oneAtATime(button, async (linger) => {
    let queued = false;
    const stop = [installQueue, appQueue].map((q) => q.subscribe((e) => { if (e.type === "add") queued = true; }));
    try {
      const result = await run();
      queued ||= result === "queued";
      return result;
    } finally {
      for (const off of stop) off();
      if (queued) linger(SHEET_IN);
    }
  });
}

// F504, B580: the blue Upgrade's tap queues the upgrade the normal way (Confirm opens); the hold stays quiet.
export const upgradeOrInstallTap = (route, button, opts = {}) => oneTap(button, () =>
  (upgradeShown((opts.pages ?? packagePages).get(format(route))) ? installHold(route, button, { ...opts, quiet: false }) : installTap(route, button, opts)));

export function nav(route, sourceName = () => null) {
  const p = pageOf(route);
  switch (p.page) {
    case "sections": if (isAltKey(p.key)) return { title: sourceName(p.key) || "Source" }; // F9: screens/altstore.js
    return {
      title: p.key === ALL ? "Sections" : sourceName(p.key) || "Sections", style: "plain",
      right: { label: "Edit", onClick: (e) => toggleVisibility(route, e.currentTarget) },
    };
    case "section": return { title: p.value === ALL ? "All Packages" : p.value, style: "plain" };
    case "author": return { title: p.value || "Author", style: "plain" };
    // F29: Install (Modify once the page knows it's installed) opens the action sheet of what can be done here.
    // F350: Details (Cydia's title), with its More Information, Change Package Settings and Filesystem Content.
    case "info": return { title: MORE_INFO_LABEL };
    case "pkgsettings": return { title: "Settings" };
    case "files": return { title: "Files", style: "plain" };
    case "depends": return { title: "Depends" }; // F402
    case "conflicts": return { title: "Conflicts" };
    case "package": return packageNav(route);
    case "versions": return { title: "Version" };
    case "addtweaks": return addTweaksNav(route); // F352
    default: return { title: "Not Found" };
  }
}

export function render(body, route, ctx) {
  const p = pageOf(route);
  switch (p.page) {
    case "sections": return isAltKey(p.key) ? renderAltSource(body, route, p.key, ctx) : renderSections(body, route, p.key, ctx);
    // with Browse's search field and Filter, as every other list by name
    case "section": return renderSearchableList(body, route, () => catalog.partial.list(p.key, p.value), { letters: true, tall: true,
      oneKind: p.value !== ALL, oneSource: p.key !== ALL, label: p.value === ALL ? "Search packages" : `Search ${p.value}` });
    case "author": return renderAuthor(body, route, p.value);
    case "package": { // F499: pull the page down: its source is fetched again and the page drawn anew
      const draw = (found) => renderPackage(body, route, p.key, p.value, ctx, { found });
      redraws.set(body, (found) => { // B561: the catalog changed under the page
        body.replaceChildren(...[...body.children].filter((c) => c.className === "pull-clip"));
        return draw(found);
      });
      pagePull(body, p.key, p.value, draw, ctx);
      return renderPackage(body, route, p.key, p.value, ctx);
    }
    case "info": return renderInfo(body, p.key, p.value);
    case "pkgsettings": return renderPackageSettings(body, p.value);
    case "files": return renderFiles(body, p.value);
    case "depends": case "conflicts": return renderRelations(body, route, p);
    case "versions": return renderVersions(body, route, p.key, p.value);
    case "addtweaks": return renderAddTweaks(body, route, p.value); // F352
    default:
      body.append(note("Nothing here."));
  }
}

function spinner(text = "Loading Packages") {
  const p = el("div", "loading");
  p.append(el("span", "loading-spinner"), el("span", null, text));
  return p;
}

const deeper = (route, seg) => format({ tab: route.tab, path: [...route.path, seg] });

// ---- Sections (Cydia's SectionsController): "All Packages", then every section with its count -----------

// Sections pages on screen, by route, so their nav bar's Edit can find them: { body, route, key, editing, title }.
const sectionPages = new Map();

function renderSections(body, route, key, ctx = null) {
  for (const [k, p] of sectionPages) if (!p.body.isConnected) sectionPages.delete(k);
  const page = { body, route, key, editing: false, title: null, draw: 0, ctx };
  sectionPages.set(format(route), page);
  if (key !== ALL) sourcePull(body, key, () => drawSections(page), ctx); // F607: pull refetches this repo alone
  return drawSections(page);
}

async function drawSections(page) {
  const { body, route, key, editing } = page;
  const turn = ++page.draw; // an Edit tapped while the worker answers: only the last draw lands
  body.replaceChildren(placeholder("list", 7));
  // B568: from what has loaded, drawn again as sources land.
  const read = async () => ({ data: await catalog.partial.sections(key, editing ? { hidden: true } : undefined),
    error: key === ALL ? null : catalog.status(key)?.error ?? null });
  try {
    await catalog.live(read, ({ data }) => (turn === page.draw ? paintSections(page, turn, data) : null), {
      has: ({ data, error }) => Boolean(error || data.total || data.sections.length),
      alive: () => turn === page.draw && body.isConnected });
  } catch (e) {
    if (turn === page.draw) body.replaceChildren(note(e.message));
  }
}

async function paintSections(page, turn, data) {
  const { body, route, key, editing } = page;
  const status = key === ALL ? null : catalog.status(key);
  const ul = el("ul", "table plain sections");
  if (editing) {
    // Cydia's edit mode: every section, hidden ones too, each with a switch (on = shown); no All Packages row.
    ul.classList.add("visibility");
    for (const s of data.sections) ul.append(visibilityRow(s));
  } else {
    ul.append(sectionRow("All Packages", data.total, deeper(route, token("section", ALL))));
    for (const s of data.sections) ul.append(sectionRow(s.name, s.count, deeper(route, token("section", s.name))));
  }
  body.replaceChildren(ul);
  // B429: not on a Tweak Source's page in the sideload build: its tweaks are never judged (core/catalog.js judge).
  const tweakSource = key !== ALL && detectMode() === "sideload";
  if (!editing && !tweakSource) body.prepend(filterRow(() => drawSections(page), key === ALL ? undefined : key));
  const statusNote = status?.error ? note(status.error) : null; // B177: the error group below takes its place
  if (statusNote) body.append(statusNote);
  else if (editing ? !data.sections.length : !data.total) {
    body.append(note(data.sections.length ? "Every section is hidden. Tap Edit to show them."
      : tweakSource ? "No tweaks to show. Tweaks that can't go into an app and those Filters hide are left out."
        : "No packages for this device. Works on My Phone hides the rest."));
  }
  // F76: Share in the nav bar (the iOS 6 share sheet: Copy Link, Add on Another Device, the APT managers) took the
  // place of F8's Open In group under the sections.
  if (!editing && key !== ALL) {
    const source = await getBackend().sources().then((l) => l.find((x) => x.key === key)).catch(() => null);
    if (source && turn === page.draw && body.isConnected) {
      // B177: a source whose refresh failed: the whole error and what to do about it, at the top (screens/sourceerror.js)
      const failed = sourceErrorGroup(source, { status, ctx: page.ctx, onChange: () => { if (body.isConnected) drawSections(page); } });
      body.prepend(featuredStrip(source)); // F20: the source's sileo-featured.json banners, above its sections
      if (failed) { statusNote?.remove(); body.prepend(failed); }
      body.prepend(aptHeader(source)); // F384: the same header card as an AltStore source
      setSourceShare(body, source);
      if (insecureNote(source)) body.append(grouped([{ footer: insecureNote(source) }])); // F220: an http source
      // F384: Trust, Updated, Last Release and Canister's HTTPS and Signed Releases (F305a, cached a week per repo) in
      // one Information group (screens/sourcepage.js)
      const canister = source.uri && !String(source.key ?? "").startsWith("alt:")
        ? import("./findmore.js").then((m) => m.canisterTrust(source)) : null;
      body.append(infoGroup(source, { canister }));
      // B23: what apt-get update said about it (the jailbreak app), when the catalog's own load didn't fail
      if (!failed && source.aptError && source.aptError !== status?.error) body.append(el("p", "empty source-apt-error", source.aptError));
    }
  }
}

// Edit <-> Done: the title becomes "Section Visibility" (Cydia's SECTION_VISIBILITY) and the rows turn into switches.
function toggleVisibility(route, button) {
  const page = sectionPages.get(format(route));
  if (!page || !page.body.isConnected) return;
  page.editing = !page.editing;
  button.textContent = page.editing ? "Done" : "Edit";
  button.classList.toggle("done", page.editing);
  const nav = handleOf(page.body);
  if (nav) {
    if (page.editing) { page.title = nav.title(); nav.setTitle("Section Visibility"); }
    else if (page.title != null) nav.setTitle(page.title);
  }
  drawSections(page);
}

function visibilityRow(s) {
  const li = el("li", "cell section-row");
  const inner = el("div", "cell-inner has-switch");
  const folder = el("span", "folder");
  folder.append(el("span", "folder-count", s.count > 9999 ? `${Math.floor(s.count / 1000)}k` : String(s.count)));
  inner.append(folder, el("span", "cell-label", s.name), createSwitch({
    label: `Show ${s.name}`, checked: !s.hidden,
    onToggle: (on) => settings.hiddenSections.set(s.name, !on),
  }));
  li.append(inner);
  return li;
}

function sectionRow(name, count, href) {
  const li = el("li", "cell section-row");
  const a = el("a", "cell-inner chevron");
  a.href = href;
  const folder = el("span", "folder");
  folder.append(el("span", "folder-count", count > 9999 ? `${Math.floor(count / 1000)}k` : String(count)));
  a.append(folder, el("span", "cell-label", name));
  li.append(a);
  return li;
}

// ---- package lists ---------------------------------------------------------------------------------------

const iconOk = new Set();  // icon URLs that loaded once: shown at once when their row comes back
// F582: icons that failed live in the app index (forgotten after a minute, and when the network is back: B648)

// F126, Cydia's PackageCell: the section's icon (else unknown.png) until the package's own icon loads, and a small
// badge in the bottom-right corner (core/sectionicons.js packageIcon: the purpose:: tag's, else the section's on
// an own icon). `art` holds the icon and the badge, which hangs over the icon's corner as in Cydia.
function createArt(large = false) {
  const art = el("span", large ? "pkg-art large" : "pkg-art");
  const icon = el("span", large ? "pkg-icon cy large" : "pkg-icon cy");
  const img = el("img");
  img.alt = "";
  img.decoding = "async";
  const badge = el("img", "pkg-badge");
  badge.alt = "";
  badge.hidden = true;
  icon.append(img);
  art.append(icon, badge);
  return { art, icon, img, badge };
}

// Fallback and badge for `item`; the own icon's <img> is the caller's (lists load it only once scrolling stops).
function paintArt(r, item) {
  const look = packageIcon(item);
  if (r.icon.dataset.fallback !== look.fallback) {
    r.icon.dataset.fallback = look.fallback;
    r.icon.style.backgroundImage = `url("${look.fallback}")`;
  }
  const badge = look.badgeKind === "section" && appIndex().failed(item.icon) ? null : look.badge;
  r.badge.hidden = !badge;
  r.badge.classList.toggle("section", look.badgeKind === "section");
  if (badge && r.badge.dataset.url !== badge) { r.badge.dataset.url = badge; r.badge.src = badge; }
}

// B643: an app row with no section of its own (an installed app, a re-sign row) gets its category's badge once known:
// its source's, other sources', else the App Store's genre. Drawn like a section badge: over the app's own picture only.
function paintAppBadge(row, item) {
  const ask = appBadgeItem(item);
  if (!ask || item.icon && appIndex().failed(item.icon)) return;
  badgeCategories([ask], { store: storeAsk.get }).then((got) => { // B760: rows ask together, at Apple's pace
    const name = got.get(ask.bundleId.toLowerCase());
    const url = name && badgeUrl(name);
    if (!url || row._item !== item) return; // none, or the row was recycled
    const b = row._.badge;
    b.classList.add("section");
    b.hidden = false;
    if (b.dataset.url !== url) { b.dataset.url = url; b.src = url; }
  }).catch(() => {});
}

// F348: the wide row is the same row with the 'from' line between the name and the description (packages.css .wide).
function createWideRow() {
  const row = createRow();
  row.classList.add("wide");
  const from = el("span", "pkg-from");
  row._.desc.before(from);
  row._.from = from;
  return row;
}

export function createRow() {
  const row = el("div", "pkg-row");
  const a = el("a", "cell-inner pkg");
  const { art, icon, img, badge } = createArt();
  const text = el("span", "pkg-text");
  const top = el("span", "pkg-top");
  const compatEl = el("span", "compat-mark"); // F35: the check, X or ? (F17's text badge is on the package page)
  const tvEl = el("span", "tv-badge", "tvOS"); // F473: only for an app whose builds are tvOS
  tvEl.hidden = true;
  top.append(el("span", "pkg-name"), tvEl, compatEl, el("span", "pkg-version"));
  text.append(top, el("span", "pkg-desc"));
  a.append(art, text);
  // B699: the page this row opens draws this picture in its loading skeleton (B691), as nav/ui.js grouped() rows do
  a.addEventListener("click", () => { const s = img.currentSrc || img.src; if (s) rememberTappedIcon(s); });
  row.append(a);
  row._ = { a, art, icon, img, badge, tv: tvEl, name: top.firstChild, compat: compatEl, version: top.lastChild, desc: text.lastChild };
  return row;
}

function iconSrc(item) {
  if (!item.icon || appIndex().failed(item.icon)) return null;
  return mediaUrl(item.icon);
}

// F667: every row of a jailbreak-only tweak (Show Incompatible in the sideload build) too.
const flaggedRow = (item) => Boolean((item.exact || item.misfit || item.jailbreakOnly) && isIncompatible(item.compat));

function bindRow(row, item, route) {
  const r = row._;
  row._item = item;
  row.dataset.id = item.id;
  // B562: a remembered app's upgrade opens its own entry in its own source, not another app under the bundle ID
  // F624a: `ownSource`, a tvOS copy that All Sources shows another app for, does too
  r.a.href = deeper(route, (item.remembered || item.ownSource) && item.key ? keyedToken(item.entry ?? item.id, item.key) : token("package", item.id));
  r.name.textContent = item.name;
  r.version.textContent = item.version;
  r.tv.hidden = !item.tvos;
  if (r.from) r.from.textContent = fromLine(item); // F348
  // Works on my phone (F17): the worker's code for this row, drawn as a mark (F35); rows never judged get none.
  setMark(r.compat, item.compat);
  // Search's exact match that can't work (F35), or the author page's misfit (B363): its name in red, the reason in
  // place of the description.
  const flagged = flaggedRow(item);
  r.name.classList.toggle("incompatible", flagged);
  r.desc.textContent = flagged && item.why ? item.why : item.short;
  markQueued(row);
  paintArt(r, item);
  paintAppBadge(row, item); // B643
  const src = iconSrc(item);
  // Icons only load once scrolling stops (idle), unless this one already loaded: a fling starts no fetches.
  if (src && iconOk.has(item.icon)) {
    if (r.img.dataset.url !== item.icon) { r.img.dataset.url = item.icon; showRowIcon(row, item, src); }
    r.img.classList.add("loaded");
    r.art.classList.add("own");
  } else {
    r.img.classList.remove("loaded", "icon-fade");
    r.art.classList.remove("own");
    if (r.img.dataset.url) { r.img.removeAttribute("src"); delete r.img.dataset.url; }
  }
}

// F514: a row whose copy is older than the App Store's: its version red, the line under its name says so.
// A queued row keeps "Queued for ...", a flagged row its reason (the line comes back when they go).
function paintOlder(row, storeVersion) {
  row._.older = storeVersion || null;
  row._.version.classList.toggle("older", Boolean(storeVersion));
  if (storeVersion && !row.dataset.queued && !(row._item && flaggedRow(row._item) && row._item.why)) row._.desc.textContent = olderLine(storeVersion);
}

// N4: a queued package's row says so at once, in every list (Zebra #1992, #1892): Cydia's "Queued for <mode>" in
// place of the description, and data-queued for queue.css's tint. Rows on screen are redrawn on every change.
function markQueued(row) {
  const item = row._item;
  if (!item) return;
  // B71a: an AltStore app queued in the jailbreak app (app-queue.js) is marked the same way
  const job = installQueue.get(item.id) ?? (item.kind === "ipa" && appQueue.size && jbAppQueue() ? appQueue.get(String(item.id).replace(/~.*$/, "")) : null); // bundle id~name: a second app with that id
  if (job) row.dataset.queued = job.mode; else delete row.dataset.queued;
  if (job) row._.desc.textContent = queuedFor(job.mode);
  else if (row._.desc.textContent.startsWith("Queued for ")) {
    const flagged = flaggedRow(item);
    row._.desc.textContent = flagged && item.why ? item.why : row._.older && !(flagged && item.why) ? olderLine(row._.older) : item.short; // F514
  }
}

// The package page's "Package Queue" row (Cydia's), shown while the package is queued.
function fillQueueSlot(slot) {
  const job = installQueue.get(slot.dataset.id);
  slot.replaceChildren(job ? grouped([{ header: "Package Queue", rows: [{ label: MODE_LABEL[job.mode] + (job.version && job.mode !== "remove" ? ` ${job.version}` : ""),
    detail: "Queued" }], footer: "Confirm from the Installed tab's Queue button, or tap Modify > Clear." }]) : "");
}

installQueue.subscribe(() => {
  if (!globalThis.document) return;
  for (const row of document.querySelectorAll(".pkg-row[data-id]")) markQueued(row);
  for (const slot of document.querySelectorAll(".package-queue-slot[data-id]")) fillQueueSlot(slot);
});
appQueue.subscribe(() => { // B71a
  if (!globalThis.document || !jbAppQueue()) return;
  for (const row of document.querySelectorAll(".pkg-row[data-id]")) markQueued(row);
});

const iconBundle = (item) => item.bundle ?? (item.kind === "ipa" ? String(item.id).replace(/~.*$/, "") : null);

// `tried` (B686): the pictures that just failed for this row, so the retry ends even after the index forgets them.
function loadIcon(row, item, tried = new Set()) {
  let url = item.icon;
  let src = tried.has(url) ? null : iconSrc(item);
  if (!src) { // F585: the row's own picture is missing or failed: the index's other pictures for the app, in turn
    const bundle = iconBundle(item);
    url = bundle ? iconUrls(bundle).find((u) => /^(https?:|data:)/i.test(u) && !tried.has(u)) : null;
    src = url ? mediaUrl(url) : null;
  }
  if (!src) return loadLocalIcon(row, item);
  if (row._.img.dataset.url === url) return;
  row._.img.dataset.url = url;
  showRowIcon(row, item, src, tried);
}

// F567: a file:/// Icon (an installed app's own): the jailbreak shell reads it; elsewhere the section icon stays.
function loadLocalIcon(row, item) {
  const { local } = packageIcon(item);
  if (!local || appIndex().failed(item.icon) || row._.img.dataset.url === item.icon) return;
  localIconSrc(local).then((src) => {
    if (!src || row._item !== item || row._.img.dataset.url === item.icon) return; // gone, recycled, or already shown
    row._.img.dataset.url = item.icon;
    showRowIcon(row, item, src);
  });
}

// B686: nothing left to try may only mean the index hasn't heard of the other sources' copies yet (the list's rows are
// one per app): ask them and the App Store for this app, then try once more.
async function retryIcon(row, item, tried) {
  loadIcon(row, item, tried);
  const bundle = iconBundle(item);
  if (!bundle || row._.img.dataset.url) return;
  const again = () => { if (row._item === item && !row._.img.dataset.url) loadIcon(row, item, tried); };
  await feedIds([bundle], { store: async () => ({}) }).catch(() => {}); // the sources first: no waiting for Apple
  again();
  if (row._item !== item || row._.img.dataset.url) return;
  appIndex().addStore(await storeAsk.get([bundle])); // B760: in turn with every other row's
  again();
}

// F566: the row's own picture, hidden until decoded, then faded in (icon-fade.js); one shown before appears at once.
function showRowIcon(row, item, src, tried = new Set()) {
  const r = row._;
  const url = r.img.dataset.url;
  showIcon(r.img, src, {
    onShow: () => { iconOk.add(url); r.art.classList.add("own"); },
    onFail: () => {
      appIndex().markFailed(url); r.img.removeAttribute("src"); delete r.img.dataset.url; r.badge.classList.contains("section") && (r.badge.hidden = true);
      if (row._item === item) retryIcon(row, item, tried.add(url)); // B686: the next picture now, not at the next scroll
    },
  });
}

// A virtualised package list. `letters`: Cydia's A–Z headers (lists sorted by name; search results aren't).
// `rows` may hold { header } items of their own when `letters` is off. `decorate(row, item)` runs after each bind.
// `wide` (F348): Cydia's tall rows (WIDE_ROW_HEIGHT), for Installed and a source's section lists; Search keeps the
// compact ones.
// B358: `moreItems(item)` -> more hold-menu items ({ label, onClick }) after the list's own (Changes' Mark as Not Installed).
// B525: `removeSwipe` (Changes) makes a Remove swipe work as Installed's Delete: iOS 6 shows a red Remove button, the
// later eras drag the row off (the sideload build's Remove from List; the jailbreak build queues the uninstall and the row stays, marked queued).
// F514: `olderCopy`: an app a whole major version behind the App Store gets a red version and "Older than the App Store's X"
// under its name (storeage.js), once the App Store's answer is in.
// F665b: `pick(row)` makes a tap hand the row over instead of opening its page (no hold menu, no swipe to queue).
export function packageList(body, route, rows, { letters = true, decorate = null, wide = false, moreItems = null, removeSwipe = false, noTv = false, olderCopy = false, hides = false, pick = null } = {}) {
  rememberNames(rows.filter((r) => r.id));
  startIndex(); // F585: the index holds every source's apps, records and App Store answers before the icons are asked
  const items = letters ? withLetterHeaders(rows, (r) => indexLetter(r.name)) : rows;
  let swipe = null; // F193: a recycled row drops any swipe it was in
  // F618 `hides`: a list that leaves outdated apps out (storeage.js outdated). With that on there is nothing to mark.
  const older = olderCopy ? olderWatcher(storeAsk, () => list.refresh()) : null;
  const marks = () => !(hides && outdated.active());
  const list = createVList(body, {
    items, rowHeight: wide ? WIDE_ROW_HEIGHT : ROW_HEIGHT, headerHeight: 23,
    createRow: wide ? createWideRow : createRow,
    bindRow: (row, item) => { swipe?.reset(row); bindRow(row, item, route); if (pick) row._.a.removeAttribute("href"); if (noTv) row._.tv.hidden = true; decorate?.(row, item); if (older) { if (marks()) older.see(item); paintOlder(row, older.versionOf(item)); } }, // B529: Search shows no tvOS pill
    idle: loadIcon,
  });
  if (older) { // F514: asked for what is drawn (B760), the rows around it in the same request
    older.list(rows);
    const set = list.setItems;
    list.setItems = (next) => { older.list(next); set(next); };
  }
  list.el.classList.add("pkg-vlist"); // placeholder rows show through wherever real rows aren't drawn yet
  list.el.classList.toggle("wide", wide); // F348: the placeholders at the wide rows' height
  if (pick) {
    list.el.addEventListener("click", (e) => { const row = e.target.closest(".pkg-row"); if (row?._item) pick(row._item); });
  } else {
    attachRowMenu(list.el, route, moreItems); // F192: hold a row for Install / Share / Source
    swipe = attachQueueSwipe(list.el, route, removeSwipe ? list : null); // F193: swipe a row left to queue it
  }
  // Sorted by name with A–Z headers: Cydia's index down the right edge, instead of the scroll indicator.
  if (letters && body.parentElement) createSectionIndex(body, list);
  return list;
}

// F192: hold a package row for iOS 6's black callout (nav/menu.js), as a source row's Copy URL. Pure: what it lists.
// [{ kind: "queue", label: "Install" | "Upgrade" | "Remove", job } | { kind: "cancel", label: "Cancel" } |
//  { kind: "share", label: "Share" } | { kind: "source", label: "Source", key }].
// queue: the backend has an install queue (the jailbreak app); installed: the installed version or null; newest: the
// newest version a source can download (null when none can); queued: it is already in the queue; listKey: the source
// the list belongs to (Sources > a source), so Source isn't offered there. AltStore apps (kind "ipa") install from
// their page, and a paid package its vendor sells goes through the page's Purchase step (B11), so neither gets a
// queue item until installed.
// F213: `apps` (the sideload build's app queue, app-queue.js) gives AltStore apps the item instead: `job` is what the
// app page would queue (altstore.js rowAppJob), `installed` the apps store's version ("" when unknown), `queued` the
// app queue holds it: Cancel, Install (not installed) or Upgrade (a newer version is out); none when up to date.
// B71: `jbApps` (the jailbreak build's app rows: its app queue, B71a) gives AltStore apps Install / Upgrade
// (`job`: the IPA the helper installs, jailbreakAppRowState) or, installed and up to date, Remove; Cancel while
// `queued` (the app queue holds it). iFizBox's
// own package never lists Remove: up to date it offers Reinstall (when a source has that version), else nothing.
export function rowMenuItems(item, { queue = false, installed = null, newest = null, queued = false, listKey = null, apps = false, job = null,
  jbApps = false, id: appId = null } = {}) {
  const items = [];
  const id = item?.id;
  if (!id) return items;
  // F612d: nothing for the iPhone to queue: the sideload build's Install picks an Apple TV
  if ((apps || jbApps) && item.tvos && !job && installed == null && !queued) {
    if (apps) items.push({ kind: "tv", label: "Install" });
  } else if (jbApps && item.kind === "ipa") {
    const up = newest && installed && compareVersions(newest, installed) > 0;
    if (queued) items.push({ kind: "cancel", label: "Cancel" }); // B71a: in the app queue already
    else if (job && installed == null) items.push({ kind: "queue", label: "Install", job: { app: "install", ...job } });
    else if (job && up) items.push({ kind: "queue", label: "Upgrade", job: { app: "install", ...job } });
    else if (installed != null) items.push({ kind: "queue", label: "Remove", job: { app: "remove", id: job?.id || appId || id, name: job?.name || item.name || id } });
  } else if (queue && item.kind !== "ipa" && id === PACKAGE) {
    if (queued) items.push({ kind: "cancel", label: "Cancel" });
    else if (installed && newest && compareVersions(newest, installed) > 0) items.push({ kind: "queue", label: "Upgrade", job: { op: "install", id, version: newest } });
    else if (installed && newest && compareVersions(newest, installed) === 0) items.push({ kind: "queue", label: "Reinstall", job: { op: "install", id, version: installed } });
    else if (!installed && newest) items.push({ kind: "queue", label: "Install", job: { op: "install", id, version: newest } });
  } else if (apps && item.kind === "ipa") {
    if (queued) items.push({ kind: "cancel", label: "Cancel" });
    else if (job && installed == null) items.push({ kind: "queue", label: "Install", job });
    else if (job && installed && newest && compareVersions(newest, installed) > 0) items.push({ kind: "queue", label: "Upgrade", job });
  } else if (queue && item.kind !== "ipa") {
    if (queued) items.push({ kind: "cancel", label: "Cancel" });
    else if (installed) {
      items.push(newest && compareVersions(newest, installed) > 0
        ? { kind: "queue", label: "Upgrade", job: { op: "install", id, version: newest } }
        : { kind: "queue", label: "Remove", job: { op: "remove", id } });
    } else if (newest && !item.paid) items.push({ kind: "queue", label: "Install", job: { op: "install", id, version: newest } });
  }
  items.push({ kind: "share", label: "Share" });
  if (item.key && item.key !== ALL && item.key !== listKey) items.push({ kind: "source", label: "Source", key: item.key });
  return items;
}

// F192: what Share on a package row lists (pure, as handoff.js shareItems): Copy Link, the package's page on the
// site (Search's package:<id>, which every visitor can open), then, for an APT package on the website with the phone
// set to Jailbroken, the package managers that open it (core/handoff.js packageLinks, imported as managerLinks).
// F219: the jailbreak build lists the managers this phone has (`managers`, a Set of names from handoff.js
// installedManagers), none when it has none; the sideload build lists none.
export function packageShareItems(item, source, { origin = siteOrigin(globalThis.location), mode = detectMode(),
  jailbroken = settings.jailbroken(), managers = null } = {}) {
  if (!item?.id) return [];
  const items = [{ kind: "copy", label: "Copy Link", text: origin + "/" + format({ tab: "search", path: [token("package", item.shareId ?? item.id)] }) }]; // B684: shareId
  const apt = source && formatOf(source) === "apt" && item.kind !== "ipa";
  const pick = mode === "site" && jailbroken ? () => true : mode === "jailbreak" && managers ? (app) => managers.has(app) : null;
  if (apt && pick) {
    for (const l of managerLinks(item.id, source)) {
      if (pick(l.app)) items.push({ kind: "open", label: l.app, url: l.url, ...(APP_TILES[l.app] ?? { letter: l.app[0] }) });
    }
  }
  return items;
}

function attachRowMenu(listEl, route, moreItems = null) {
  const listKey = route.tab === "sources" ? route.path[0] ?? null : null;
  longPress(listEl, ".pkg-row", async (row, e) => {
    const item = row._item;
    // Not while editing or showing a Delete (Wish List), nor on rows with no page (an unadded repo's preview).
    // Nor on Search's row of a source not added (findsources.js): it has ADD, and no id a link or queue can use.
    if (!item?.id || item.outside || !row._.a.getAttribute("href") || row.classList.contains("armed") || row.closest(".editing")) return;
    const x = e.clientX;
    const more = moreItems ? await Promise.resolve().then(() => moreItems(item)).catch(() => []) ?? [] : []; // B358
    const showMenu = (anchor, items, opts) => showRowMenu(anchor, [...items, ...more], opts);
    if (item.kind === "ipa" && jbAppQueue()) { // B71a: the jailbreak app's app queue
      const st = await jbAppRowState(item);
      if (!row.isConnected || row._item !== item) return;
      const items = rowMenuItems(item, { ...st, listKey });
      showMenu(row, withVersionRowItems(items.map((it) => ({ label: it.label, onClick: () => runJbAppRowMenuItem(it, item, st) })), item), { x });
      return;
    }
    if (item.kind === "ipa" && queueKind() === "apps") { // F213: the sideload build's app queue
      const st = await appRowState(item);
      if (!row.isConnected || row._item !== item) return;
      const items = rowMenuItems(item, { apps: true, ...st, listKey });
      showMenu(row, withVersionRowItems(items.map((it) => ({ label: it.label, onClick: () => runAppRowMenuItem(it, item, st) })), item), { x });
      return;
    }
    const queue = queueOf();
    const history = queue && item.kind !== "ipa" ? await catalog.partial.history(item.id, ALL).catch(() => null) : null;
    if (!row.isConnected || row._item !== item) return; // scrolled away and rebound while history came
    const installed = installedOf(history);
    const newest = history ? history.versions.find((v) => v.keys.length)?.version ?? null : item.version || null;
    const items = rowMenuItems(item, { queue: !!queue, installed, newest, queued: !!installQueue.get(item.id), listKey });
    showMenu(row, withVersionRowItems(items.map((it) => ({ label: it.label, onClick: () => runRowMenuItem(it, item, { installed, name: item.name }) })), item), { x });
  });
}

// F249: the job an app row's swipe or hold-menu Install puts in the app queue. A fresh install (`installed` null: no
// record) asks F243's once-per-app question first, as the app page does (altstore.js queueOriginalCheck): null for
// Cancel (queue nothing), keepBundleId: false for Install a Copy. Upgrades go in as they are.
export async function appRowQueueJob(job, installed, { check = queueOriginalCheck } = {}) {
  if (!job || installed != null) return job;
  return check(job);
}

// F213: an app row's Install / Upgrade queues it and opens Confirm, as the app page's button does; Cancel clears it.
// F612d: Install on an Apple TV for an app's catalog package: the one tapped `v` of Version History, else the newest
// tvOS build the source has (`history`: every build, an app with iPhone ones too).
export async function tvInstall(pkg, history, v = null, { install = async (app) => (await import("./appletv.js")).installOnTv(app) } = {}) {
  if (!(await settlePreview(pkg))) return; // F495
  const ipa = pkg.stanza.ipa;
  const build = v ?? tvBuilds(history?.versions ?? ipa.versions).newest ?? ipa.versions[0];
  const sent = await install({ name: ipa.name, bundleId: ipa.bundleIdentifier, version: build.version, row: { id: pkg.row.id, key: pkg.key },
    ...(v ? { url: v.downloadURL } : {}) });
  if (sent) await keepSource(pkg.preview?.answer); // B823
}

// F612d: the page's app is for Apple TV only, in the sideload build: its Install never installs on the iPhone.
export function tvOnlyPage(page, mode = detectMode()) {
  if (mode !== "sideload" || page?.pkg?.stanza?.kind !== "ipa") return false;
  const all = page.history?.versions ?? page.pkg.stanza.ipa?.versions;
  return Boolean(all?.length) && phoneBuilds(all, page.pkg.row?.tvos === true).length === 0;
}

async function runAppRowMenuItem(it, item, st) {
  if (it.kind === "tv") {
    const { pkg } = await appRowPkgOf(item);
    return pkg && tvInstall(pkg, await catalog.partial.history(pkg.row.id, pkg.key).catch(() => null));
  }
  if (it.kind === "cancel") return appQueue.clear(st.id);
  if (it.kind === "queue") { // F249
    const asked = await askRowSource(item, it.job);
    const job = asked && await appRowQueueJob(asked, st.installed);
    return job ? queueApp(job) : undefined;
  }
  return runRowMenuItem(it, item, { installed: null, name: item.name });
}

// F213: which queue a list's rows go to: the jailbreak build's apt queue, the sideload build's app queue, or none
// (the website, F89).
const queueKind = () => (queueOf() ? "apt" : detectMode() === "sideload" ? "apps" : null);

// The app package and its source, asked at the touch (a short cache, as historyFor); the installed record and the
// queue are read fresh each time. -> rowMenuItems' { id, job, installed, newest, queued }.
const appRowPkg = new Map(); // id\nkey -> { at, p }
function appRowPkgOf(item) {
  const id = item.entry ?? item.id; // B562
  const k = `${id}\n${item.key || ALL}`;
  let hit = appRowPkg.get(k);
  if (!hit || Date.now() - hit.at > 20000) {
    const p = Promise.all([catalog.partial.package(id, item.key || ALL).catch(() => null), getBackend().sources().catch(() => [])])
      .then(([pkg, sources]) => ({ pkg, source: sources.find((s) => s.key === pkg?.key) ?? null }));
    hit = { at: Date.now(), p };
    appRowPkg.set(k, hit);
    p.then(({ pkg }) => { if (!pkg && appRowPkg.get(k) === hit) appRowPkg.delete(k); }); // B571: an answer from a source still out isn't kept
    if (appRowPkg.size > 200) appRowPkg.delete(appRowPkg.keys().next().value);
  }
  return hit.p;
}
// B823: a row of an app whose source isn't added asks before it queues. -> the job (its answer on it), or null: Cancel.
async function askRowSource(item, job) {
  const { pkg } = await appRowPkgOf(item);
  return (await settlePreview(pkg)) ? withSource(job, pkg) : null;
}
async function appRowState(item) {
  const { pkg, source } = await appRowPkgOf(item);
  const r = await rowAppJob(pkg, source).catch(() => null);
  const id = r?.job?.id || pkg?.stanza?.ipa?.bundleIdentifier || item.id;
  return { id, job: r?.job ?? null, installed: r ? r.installed : null, newest: r?.newest ?? null, queued: !!appQueue.get(id) };
}

// ---- B71: app rows in the jailbreak build ------------------------------------------------------------------------
// What an app row's swipe or hold item would queue there (rowMenuItems' `jbApps`; jbAppRowState asks it, B71a: the
// app queue there runs through the helper, screens/queue.js runJailbreakApps).
// Pure: rowMenuItems' { id, job, installed, newest } from the row, its catalog package (`pkg`, or null) and the apps
// store's record (`rec`). Changes' remembered upgrade rows bring their own installed version and IPA (B68).
export function jailbreakAppRowState(item, { pkg = null, rec = null, source = null } = {}) {
  const app = pkg?.stanza?.ipa ?? null;
  const id = app?.bundleIdentifier || item?.id || null;
  const installed = item?.remembered && item.installed != null ? String(item.installed) : rec ? rec.version || "" : null;
  const newest = item?.remembered ? item.version || null : app?.versions?.find((v) => v?.version)?.version ?? item?.version ?? null;
  let job = app ? appJob(pkg, { installed: installed || null, version: item?.remembered ? newest : null, source }) : null;
  if (!job && !item?.tvos && pkg?.row?.tvos !== true && typeof item?.ipa === "string" && /^https?:\/\//i.test(item.ipa)) {
    job = { id, name: item.name ?? null, version: newest, installed: installed || null, url: item.ipa, size: null, icon: item.icon ?? null,
      key: item.key ?? null, source: null, sourceName: null };
  }
  if (job) job = { ...job, id, name: job.name || item?.name || null };
  return { id, job, installed, newest };
}

// B71a: the jailbreak app queues AltStore apps (app-queue.js) beside apt's packages: the same Confirm sheet runs them
// through the helper (screens/queue.js runJailbreakApps). Its rows' swipe and hold menu use this.
const jbAppQueue = () => queueKind() === "apt" && ipaInstallAvailable();

// An app row's state there: its package and source (appRowPkgOf's short cache), the apps store's record (asked fresh)
// and the app queue. -> rowMenuItems' options { jbApps, id, job, installed, newest, queued }.
async function jbAppRowState(item) {
  const { pkg, source } = await appRowPkgOf(item);
  const bid = pkg?.stanza?.ipa?.bundleIdentifier || item.id;
  let rec = null;
  try { rec = (await (await apps()).all()).find((r) => r?.id === bid) ?? null; } catch { rec = null; }
  const st = jailbreakAppRowState(item, { pkg, rec, source: source ? displayName(source) : null });
  return { jbApps: true, ...st, queued: !!appQueue.get(st.id) };
}

// The hold menu's item: Install / Upgrade / Remove queue it and open Confirm (as a package's do), Cancel takes it out.
function runJbAppRowMenuItem(it, item, st) {
  if (it.kind === "cancel") return appQueue.clear(st.id);
  if (it.kind === "queue") return askRowSource(item, it.job).then((job) => job && appQueue.add(job));
  return runRowMenuItem(it, item, { installed: null, name: item.name });
}

// The swipe's commit: quietly into the app queue (no Confirm), with the undo bar putting back what was there.
async function commitJbAppSwipe(a) {
  const { item, id } = a;
  const job = a.kind === "cancel" ? null : await askRowSource(item, a.job); // B823
  if (a.kind !== "cancel" && !job) return;
  const prev = appQueue.get(id);
  const name = prev?.name || a.job?.name || item.name || item.id;
  if (a.kind === "cancel") appQueue.clear(id);
  else appQueue.add(job, { quiet: true });
  markHintSeen();
  showUndoBar({ message: swipeMessage(a, name, prev), onUndo: () => restoreApp(id, prev, { quiet: true }) });
}

// The app page's Modify (altstore.js jailbreakModify) queues too: `install(version)` an IPA of that version, `remove`
// the app; a queued app's sheet starts with Clear (Cydia's). -> jailbreakModify's options { install, remove, ask }.
export function jbModifyQueue(pkg, source, { queue = appQueue, ask = showActionSheet, store = apps } = {}) {
  const app = pkg?.stanza?.ipa;
  const id = app?.bundleIdentifier || pkg?.row?.id;
  const sourceName = source ? displayName(source) : null;
  const installedNow = async () => {
    try { return (await (await store()).all()).find((r) => r?.id === id)?.version ?? null; } catch { return null; }
  };
  let first = true;
  return {
    install: async (v) => {
      const of = v ?? app?.versions?.[0];
      const build = await pickBuild(app?.versions, of, ask); // B514b: several IPAs of that version: which one
      if (of && !build) return;
      const job = appJob(pkg, { installed: await installedNow(), version: v?.version ?? null, url: build?.downloadURL ?? null, source: sourceName });
      if (job) queue.add(job);
      else await showAlert({ title: app?.name || id, message: "This version has no IPA to install with the jailbreak.", buttons: ["OK"] });
    },
    remove: async ({ id: rid, name }) => { queue.add({ op: "remove", id: rid, name, installed: await installedNow() }); },
    ask: async (opts) => {
      if (!first || !queue.get(id)) { first = false; return ask(opts); }
      first = false;
      const shift = (d) => (Array.isArray(d) ? d.filter((i) => i >= 0).map((i) => i + 1) : typeof d === "number" && d >= 0 ? d + 1 : d);
      const i = await ask({ ...opts, buttons: ["Clear", ...opts.buttons], destructive: shift(opts.destructive), primary: shift(opts.primary) });
      if (i === 0) { queue.clear(id); return -1; }
      return i < 0 ? i : i - 1;
    },
  };
}

async function runRowMenuItem(it, item, { installed, name }) {
  if (it.kind === "cancel") return installQueue.clear(item.id);
  if (it.kind === "queue") return queueOf({ installed, name })?.(it.job);
  if (it.kind === "source") return go(format({ tab: "sources", path: [it.key] }));
  if (it.kind === "share") {
    const source = item.key ? (await getBackend().sources().catch(() => [])).find((s) => s.key === item.key) : null;
    return showPackageShare(item, source);
  }
}

// B592: an app's row (an ipa, or any package of an AltStore source) shares like its own page: the options for
// handoff.js showShareFor, or null for a tweak (packageShareItems).
export function packageShareApp(item, source) {
  if (!item?.id || !source) return null;
  if (item.kind !== "ipa" && formatOf(source) === "apt") return null;
  return { app: true, appId: item.id };
}

// F644: the IPA of the version an app's row shows, which its sheet's LiveContainer row installs (F642): the first
// build of that version an iPhone may install (phoneBuilds: never the tvOS one). A remembered upgrade row (B68) brings
// its own IPA when the source no longer lists it. -> null when there is none (LiveContainer adds the source then).
export function rowShareDownload(item, pkg, infoOf) {
  const all = pkg?.stanza?.ipa?.versions ?? [];
  const builds = phoneBuilds(all, pkg?.row?.tvos === true, infoOf);
  const version = item?.version || all[0]?.version;
  const shown = builds.find((v) => v.version === version);
  return shown?.downloadURL ?? (item?.remembered ? item.ipa ?? null : null);
}

async function showPackageShare(item, source) {
  const appOpts = packageShareApp(item, source);
  if (appOpts) return showShareFor(source, { ...appOpts, downloadURL: rowShareDownload(item, (await appRowPkgOf(item)).pkg) });
  // F219: the jailbreak build asks which managers the phone has (cached for the session after the first time).
  const managers = detectMode() === "jailbreak" ? await installedManagers() : null;
  const items = packageShareItems(item, source, { managers }).map((s) => s.kind === "copy"
    ? { label: s.label, glyph: "copy", onSelect: () => copyText(s.text).then(() => showHUD("Copying").done("Copied")) }
    : { label: s.label, letter: s.letter, color: s.color, image: appIcon(s.label), onSelect: () => { location.href = s.url; } });
  return showShareSheet({ items });
}

// ---- F193: swipe a package row left to queue it ---------------------------------------------------------------
// What the swipe does, from F192's rowMenuItems (the same states): its queue item, or null when it has none (the
// website and the sideload build have no queue; AltStore apps, unbought paid packages and ones no source can download
// get nothing). kind: the control behind the row: "add" (UITableView's green +, Install / Upgrade), "remove" (the red
// minus) or "cancel" (the same control in grey: take a queued one back out). F213: in the sideload build (`apps`)
// AltStore apps swipe to the app queue (add or cancel), and tweaks get nothing.
export function rowSwipeAction(item, opts = {}) {
  const it = rowMenuItems(item, opts).find((i) => i.kind === "queue" || i.kind === "cancel");
  if (!it) return null;
  if (it.kind === "cancel") return { kind: "cancel", label: "Cancel" };
  return { kind: it.label === "Remove" ? "remove" : "add", label: it.label, job: it.job };
}

// The undo bar's line: "Install Foo queued"; for a cancel, what was taken out: "Install Foo cancelled".
// F213: `labels` APP_MODE_LABEL for an app (its modes add Re-sign).
export function swipeMessage(action, name, prev = null, labels = MODE_LABEL) {
  if (action.kind === "cancel") return `${labels[prev?.mode] ?? "Queue for"} ${name} cancelled`;
  return `${action.label} ${name} queued`;
}

// The first-run hint plays once, for someone who has never queued anything (no flag, nothing queued, no console log
// kept), on a phone that has a queue. B129: maybeHint no longer passes `reduce`: with Reduce Motion it fades instead.
export const SWIPE_HINT_KEY = KEYS.swipeHint;
export function swipeHintDue({ seen = false, queued = 0, logs = 0, queue = false, reduce = false } = {}) {
  return queue && !seen && !queued && !logs && !reduce;
}

const hintStore = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
function markHintSeen() { try { hintStore()?.setItem(SWIPE_HINT_KEY, "1"); } catch { /* private mode: shows again */ } }
let hintPlayed = false; // this session, whatever the storage says
installQueue.subscribe((e) => { if (e.type === "add" && globalThis.document) markHintSeen(); });

// Installed and newest versions per package, asked at the touch: a short cache so a scroll's touches don't ask twice.
const swipeHistory = new Map(); // id -> { at, p }
function historyFor(id) {
  const hit = swipeHistory.get(id);
  if (hit && Date.now() - hit.at < 20000) return hit.p;
  const p = catalog.partial.history(id, ALL).catch(() => null);
  const hit2 = { at: Date.now(), p };
  swipeHistory.set(id, hit2);
  p.then((h) => { if (!h && swipeHistory.get(id) === hit2) swipeHistory.delete(id); }); // B571: nothing yet isn't kept
  if (swipeHistory.size > 200) swipeHistory.delete(swipeHistory.keys().next().value);
  return p;
}

function attachQueueSwipe(listEl, route, removeList = null) {
  const kind = queueKind();
  if (!kind) return null; // no queue here: nothing to swipe to
  if (kind === "apps") return attachAppSwipe(listEl, route, removeList); // F213; B528: Changes' Remove too
  const listKey = route.tab === "sources" ? route.path[0] ?? null : null;
  const swipe = attachRowSwipe(listEl, {
    rowSelector: ".pkg-row",
    // Not while editing, on a Wish List row (its left swipe shows Delete), a held row, or a row with no page.
    canStart: (row) => canSwipeRow(row),
    prepare: async (row) => {
      const item = row._item;
      if (item.kind === "ipa") { // B71a: AltStore apps go to the app queue, where the helper installs them
        if (!jbAppQueue()) return null;
        const st = await jbAppRowState(item);
        const action = rowSwipeAction(item, { ...st, listKey });
        return action && { ...action, item, app: true, id: st.id };
      }
      const history = item.kind !== "ipa" ? await historyFor(item.id) : null;
      const installed = installedOf(history);
      const newest = history ? history.versions.find((v) => v.keys.length)?.version ?? null : item.version || null;
      const action = rowSwipeAction(item, { queue: true, installed, newest, queued: !!installQueue.get(item.id), listKey });
      return action && { ...action, item, installed };
    },
    kindOf: (a) => a.kind,
    // B534: the jailbreak build keeps the queue swipe (minus icon, queues the uninstall as you swipe): no red button
    commit: (row, a) => {
      if (a.app) return commitJbAppSwipe(a); // B71a
      const { item, installed } = a;
      const name = item.name || item.id;
      const prev = installQueue.get(item.id);
      if (a.kind === "cancel") installQueue.clear(item.id);
      else installQueue.add({ ...a.job, installed, name }, { quiet: true });
      markHintSeen();
      showUndoBar({ message: swipeMessage(a, name, prev), onUndo: () => installQueue.restore(item.id, prev) });
    },
  });
  // The touch that starts a swipe also counts as having seen the hint.
  listEl.addEventListener("pointermove", () => { if (swipe.active) markHintSeen(); }, { passive: true });
  maybeHint(listEl);
  return swipe;
}

const canSwipeRow = (row) => !!row._item?.id && !row._item.outside && !!row._.a.getAttribute("href") && !row.classList.contains("armed")
  && !row.classList.contains("wish-row") && !row.classList.contains("is-held") && !row.closest(".editing");

const REMOVE_FROM_LIST = "Remove from List"; // installed.js REMOVE (it imports this file, so not imported back)
// F213: the sideload build's swipe, on AltStore app rows only (tweaks have no queue there): Install / Upgrade adds the
// app page's job to the app queue quietly (no Confirm sheet, as F193), Cancel takes a queued one out; the undo bar
// puts back what was there.
appQueue.subscribe((e) => { if (e.type === "add" && globalThis.document) markHintSeen(); });
function attachAppSwipe(listEl, route, removeList = null) {
  const listKey = route.tab === "sources" ? route.path[0] ?? null : null;
  const rowAction = async (row) => {
    {
      const item = row._item;
      const st = await appRowState(item);
      let action = rowSwipeAction(item, { apps: true, ...st, listKey });
      // B532: iOS's app list may not show an app Changes lists as installed (installed == null, so the swipe would queue
      // an Install): Installed's Remove from List instead, unless the row has an update to queue.
      if (action?.label === "Install" && st.installed == null && removeList?.isInstalled?.(item) && removeList.canRemove?.(item) !== false
        && item.change !== "upgrade" && item.change !== "resign" && item.id !== PACKAGE) {
        action = null;
        st.installed = "";
      }
      if (!action && removeList && removeList.canRemove?.(item) !== false && st.installed != null && item.id !== PACKAGE) return { kind: "remove", label: REMOVE_FROM_LIST, item, id: st.id, installed: st.installed, forget: true }; // B528; B533: Installed's wording
      return action && { ...action, item, id: st.id, installed: st.installed };
    }
  };
  const swipe = attachRowSwipe(listEl, {
    rowSelector: ".pkg-row",
    canStart: (row) => canSwipeRow(row) && row._item.kind === "ipa",
    // B533: under iOS 6 a Remove from List is Installed's own armed red button (attachArmedDelete below), not this strip
    prepare: async (row) => { const a = await rowAction(row); return a?.forget && !fullSwipeEra() ? null : a; },
    kindOf: (a) => a.kind,
    // B528: Changes' installed apps swipe away as Installed's do (a full swipe, or iOS 6's red Remove button)
    full: removeList ? (row, a) => !!a.forget && fullSwipeEra() : null,
    commit: async (row, a) => {
      if (a.forget) return forgetAppRow(removeList, a);
      const { item, id } = a;
      const name = a.job?.name || item.name || item.id;
      // F249: a fresh install asks the original-app question first; Cancel queues nothing and shows no undo bar.
      const asked = a.kind === "cancel" ? null : await askRowSource(item, a.job); // B823
      const job = asked && await appRowQueueJob(asked, a.installed);
      if (a.kind !== "cancel" && !job) return;
      const prev = appQueue.get(id);
      if (a.kind === "cancel") appQueue.clear(id);
      else appQueue.add(job);
      markHintSeen();
      showUndoBar({ message: swipeMessage(a, prev?.name || name, prev, APP_MODE_LABEL), onUndo: () => restoreApp(id, prev) });
    },
  });
  listEl.addEventListener("pointermove", () => { if (swipe.active) markHintSeen(); }, { passive: true });
  if (removeList) { // B533: iOS 6's Remove from List is Installed's, shared (installed.js imports this file: loaded on use)
    import("./installed.js").then((inst) => inst.attachArmedDelete(listEl, { rowSelector: ".pkg-row", onRemoved: (row) => removeList.onForgot?.(row._item), resolve: async (row) => {
      if (!canSwipeRow(row) || row._item.kind !== "ipa") return null;
      const a = await rowAction(row);
      if (!a?.forget) return null;
      const rec = (await apps().then((st) => st.all()).catch(() => [])).find((r) => r.id === a.id || r.id === a.item.id);
      return rec ? (await inst.withInstalled([rec]))[0] : null;
    } }));
  }
  // B129: the hint goes on the top row whose swipe does something (often not the first app row in the sideload build:
  // iFizBox's own row tops Top 25, Changes and its own source, and has nothing to queue once installed), with that
  // swipe's control.
  const hintAction = async (row) => {
    if (!canSwipeRow(row) || row._item.kind !== "ipa") return null;
    return rowSwipeAction(row._item, { apps: true, ...(await appRowState(row._item)), listKey });
  };
  maybeHint(listEl, () => appQueue.size, true, hintAction);
  return swipe;
}

// B528: a Changes row's Remove in the sideload build is Installed's Delete: Remove from List drops iFizBox's record (the
// rows under it slide up); an app iOS still has only explains itself, and the row springs back (false).
async function forgetAppRow(list, a) {
  const inst = await import("./installed.js");
  const rec = (await apps().then((s) => s.all()).catch(() => [])).find((r) => r.id === a.id || r.id === a.item.id);
  if (!rec) return false;
  const [r] = await inst.withInstalled([rec]);
  const del = inst.deleteAction(r);
  if (!del) return false;
  if (del.kind === "installed") { await showAlert({ title: "Still Installed", message: del.note, buttons: ["OK"] }); return false; }
  list.onForgot?.(a.item); // B534: Changes lists it in no scope now
  await list.collapseItem(a.item); // the slide ends before the record goes (a redraw would cut it short)
  try { await inst.forgetApp(r); } catch (e) {
    await showAlert({ title: "Error", message: e.message, buttons: ["OK"] });
    notifyAppsChange(); // drawn again with the row back
  }
  return true;
}

// Undo: the queue as it was for that app (the job it held, or none). B71a: `quiet` in the jailbreak app (no Confirm).
function restoreApp(id, prev, { quiet = false, queue = appQueue } = {}) {
  if (!prev) return queue.clear(id);
  try { queue.add(prev, { quiet }); } catch { /* it can't be queued again: leave it out */ }
}

// F193's first-run hint: ~0.7 s after the list opens, its top row on screen eases left by 44pt and back, once.
// F213: `queued` counts the queue the rows swipe to; `apps` keeps the hint to rows that swipe (app rows in sideload).
// B129: `actionOf(row)` (the sideload build's app rows) -> the row's swipe action or null: the hint skips rows whose
// swipe does nothing and shows the control that row's swipe shows. With Reduce Motion the hint fades instead of
// moving (rowswipe.js playHint `fade`), so it still shows.
function maybeHint(listEl, queued = () => installQueue.size, apps = false, actionOf = null) {
  let seen = false;
  try { seen = !!hintStore()?.getItem(SWIPE_HINT_KEY); } catch { /* unreadable: treat as unseen */ }
  const reduce = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (hintPlayed || !swipeHintDue({ seen, queued: queued(), logs: seen ? 0 : runLogs.list().length, queue: true })) return;
  setTimeout(async () => {
    if (hintPlayed || !listEl.isConnected) return;
    const rows = [...listEl.querySelectorAll(".pkg-row:not([hidden])")].filter((r) => r._item?.id && r._.a.getAttribute("href")
      && (!apps || r._item.kind === "ipa"));
    const view = listEl.parentElement?.getBoundingClientRect();
    const onScreen = [];
    for (const r of rows) {
      const b = r.getBoundingClientRect();
      if (b.height && b.top >= (view?.top ?? 0) - 1 && b.bottom <= innerHeight) onScreen.push({ r, top: b.top });
    }
    onScreen.sort((a, b) => a.top - b.top);
    let first = null, kind = "add";
    for (const { r } of onScreen.slice(0, actionOf ? 6 : 1)) {
      if (!actionOf) { first = r; break; }
      const a = await Promise.resolve(actionOf(r)).catch(() => null);
      if (hintPlayed || !listEl.isConnected) return;
      if (a && r._item && r.isConnected) { first = r; kind = a.kind; break; }
    }
    if (!first) return; // not on screen (another tab's list), empty, or nothing here swipes: the next list tries
    hintPlayed = true;
    markHintSeen();
    playHint(first, { distance: 44, duration: 1100, kind, fade: reduce });
  }, 700);
}

// F124: Browse's lists (New, Recently Updated, Popular, Featured, Free..., a category): the grey search bar, then the
// package list, filtered as you type (name, id, description, author: core/changes.js filterRows). `letters`: A–Z
// headers (lists by name); else `headers(rows)` may return the items with { header } rows of its own (New's days).
// F426c: pinned as Search's, with its scope bar and Filter button under the field (listfilter.js). `order` names the
// list's own order in the panel's Sort; `oneKind` leaves the segments out.
export async function renderSearchableList(body, route, fetchRows, { letters = false, headers = null, empty = "No packages.",
  label = "Search this list", order = letters ? "Name" : "Default", oneKind = false, wide = null,
  tall = false, oneSource = false } = {}) { // `tall`: Cydia's tall rows (F348); `oneSource`: no Source filter
  let rows = [];      // the list as it comes
  let refined = null; // its rows by the filters and sort, or null before the first load
  let turn = 0, loads = 0, list = null, index = null;
  const bar = searchBar({ ariaLabel: label, delay: 120, className: "has-scope", onQuery: () => { appIndex().clearFailed(); if (refined) draw(true); }, // T224: a new search retries icons that failed before
    onFocus: () => scope.close() });
  const scope = listScope({ order, oneSource, withSegments: !oneKind, rows: () => rows, changed: () => { if (refined) refine(true); } });
  const none = note();
  none.hidden = true;
  const clear = clearFiltersButton(); // F617
  const ph = placeholder("list");
  const results = pinned(body, bar, scope.el);
  results.append(none, clear, ph);
  const fail = (e) => {
    ph.remove();
    list?.setItems([]);
    none.textContent = e.message;
    none.hidden = false;
    clear.hidden = true;
  };
  const draw = (top = false, keep = false) => {
    const q = bar.input.value;
    const rs = outdated.rows(filterRows(refined, { query: q }), wide?.limit); // F618
    const az = byName(scope.filters, letters);
    const items = az ? withLetterHeaders(rs, (r) => indexLetter(r.name)) : headers && !scope.filters.sort ? headers(rs) : rs;
    // F617: a query that finds nothing in the unfiltered list either is the query's doing, not the filters'
    const filters = !q.trim() || filterRows(rows, { query: q }).length ? scope.used : emptyFilters();
    none.textContent = listNote({ count: rs.length, total: rows.length, filters, query: q, empty });
    none.hidden = rs.length > 0;
    clear.hidden = none.textContent !== FILTERED_NOTE;
    rememberNames(rs);
    if (top) results.scrollTop = 0;
    if (!list) {
      list = packageList(results, route, items, { letters: false, wide: tall, olderCopy: true, hides: true });
      results.append(list.el);
    } else if (keep) list.keepItems(items);
    else list.setItems(items);
    // Cydia's index down the right edge only while there are rows under letters (B844: not beside the empty note)
    const indexed = az && rs.length > 0;
    if (indexed && !index) index = createSectionIndex(results, list);
    else if (!indexed && index) { index.destroy(); index = null; }
  };
  // B486: a list cut to its first `limit` (Popular's 50) filters the whole pool `wide.rows()` gives, then keeps the first
  // `limit` of what passes, so a Source's packages are not only the ones that made the cut.
  let pool = null;
  const whole = async () => (wide ? (pool ??= await wide.rows()) : rows);
  const has = async (key, value) => (await catalog.partial.refine(await whole(), { [key]: value })).length > 0; // F617
  const refineRows = async (opts) => {
    const { sort, ...filters } = opts;
    if (!wide || !Object.keys(filters).length) return catalog.partial.refine(rows, opts);
    await whole();
    const kept = outdated.rows(await catalog.partial.refine(pool, filters), wide.limit); // F618: cut after it, as the rest
    return sort ? catalog.partial.refine(kept, { sort }) : kept;
  };
  let toTop = false; // F618: a choice's jump to the top outlives a redraw that overtakes it
  const refine = async (top = false, keep = false) => {
    const mine = ++turn;
    toTop ||= top;
    try {
      // a saved Source filter doesn't empty one source's own list
      const opts = refineOptions({ ...await scope.applied(has), ...(oneSource ? { source: null } : {}) });
      if (outdated.active()) await outdated.ready(); // F618: kept answers apply to the first draw
      if (mine !== turn) return;
      const rs = opts ? await refineRows(opts) : rows;
      if (mine !== turn) return; // a newer choice won
      refined = rs;
    } catch (e) {
      if (mine === turn) fail(e);
      return;
    }
    draw(toTop, keep && !toTop);
    toTop = false;
  };
  // F618: App Store answers came in. A cut list (Popular) takes the next rows of its pool into the gaps.
  const offOutdated = outdated.subscribe(() => {
    if (!body.isConnected) offOutdated();
    else if (refined && outdated.active()) { if (wide) refine(false, true); else draw(false, true); }
  });
  const load = async (keep = false) => {
    const mine = ++loads;
    const show = async (got) => { // B568: again as sources land
      if (mine !== loads) return;
      rows = got;
      pool = null;
      ph.remove();
      await refine(false, keep);
    };
    try {
      await catalog.live(fetchRows, show, { alive: () => mine === loads && body.isConnected });
    } catch (e) {
      if (mine === loads) fail(e);
    }
  };
  // Show Incompatible (here, in Search or in Settings), the iOS version or the Architecture changed: the list again.
  const off = settings.onChange((key) => {
    if (!["worksOnMyPhone", "iosVersion", "arch", "device", "listFilters"].includes(key)) return;
    if (!body.isConnected) { off(); return; }
    if (key === "listFilters") { if (scope.sync() && refined) refine(true); return; } // F617
    if (key === "device") { scope.forget(); scope.draw(); }
    load();
  });
  // B763: App Store ratings came after Popular was ordered: ordered again, the row being read stays put.
  const offRanking = order === "Popular" ? catalog.onRanking(() => {
    if (!body.isConnected) offRanking();
    else load(true);
  }) : null;
  // F628: an unlabeled tvOS build was found: the list again, the row being read stays put.
  const offTv = catalog.onTvFound?.(() => {
    if (!body.isConnected) offTv();
    else load(true);
  });
  await load();
}

// F352: Add Tweaks, a page of its own under an app's Details ("addtweaks:<bundle id>"): the grey search bar, then the
// tweaks for the app as Search draws packages (icon, name, version, description) with the price button at the end
// (tweaks.js addTweakButton: ADD checks and keeps the .deb, ADDED offers Remove, a paid one Sign In / Buy), grouped
// Added / Made for <app> / Works in Any App (tweaks.js addTweaksItems). A row opens the tweak's page in its Tweak
// Source; back comes here. Then More Tweaks: Browse Tweak Sources, Search All Repos, From Files, one footer.
// F401: ADD also queues the app with the tweak (screens/addtweaks-queue.js), without opening Confirm; a tweak's page
// above this one adds to this app (addTweaksContext).
async function renderAddTweaks(body, route, bundleId) {
  const tw = await import("./tweaks.js");
  const appName = tw.addTweaksAppName(bundleId) || names.get(bundleId) || "";
  const bar = listSearchBar("Search tweaks");
  const none = note();
  none.hidden = true;
  const ph = placeholder("list");
  const waiting = note(); // B743c
  waiting.hidden = true;
  body.append(bar.el, waiting, none, ph);
  loadStyle("myipas.css"); // the price button
  let made = [], any = [], kept = [], list = null;
  const target = addTweaksContext(route);
  const queue = target && detectMode() === "sideload" ? (await import("./addtweaks-queue.js")).queueHooks(target) : null;
  if (queue) {
    const say = () => { const text = addTweaksRunNote(target); waiting.textContent = text; waiting.hidden = !text; };
    say();
    const update = () => (waiting.isConnected === false ? offs.forEach((off) => off()) : say());
    const offs = [appQueue.subscribe(update), onAppRunChange(update)];
  }
  addTweaksPages.set(body, () => reload()); // F401: back from a tweak's page: its row's ADDED
  const reload = async () => { kept = await tw.savedTweaks(bundleId).catch(() => []); draw(bar.input.value); };
  const decorate = (row, item) => {
    row._.add?.remove();
    const a = row._.a;
    if (item.file) a.removeAttribute("href"); // from Files: no page of its own
    else a.href = deeper(route, keyedToken(item.id, item.key));
    const b = tw.addTweakButton(item, { bundleId, on: Boolean(item.added), cls: "price-btn tw-row-add", onCls: "added", busyCls: "adding",
      onChange: reload, queue });
    buttonZone(row, b);
    row._.add = b;
  };
  const more = tw.moreTweaksGroup({ bundleId, name: appName, onChange: reload, queue });
  const draw = (q) => {
    if (!body.isConnected && list) return;
    const items = tw.addTweaksItems({ made, any, kept, query: q, appName });
    none.textContent = items.length ? "" : q.trim() ? "No tweaks match your search." : `No tweaks for ${appName || "this app"} in your Tweak Sources yet.`;
    none.hidden = items.length > 0;
    if (!list) {
      ph.remove();
      list = packageList(body, route, items, { letters: false, decorate });
      body.append(list.el, more);
    } else list.setItems(items);
  };
  kept = await tw.savedTweaks(bundleId).catch(() => []);
  bar.onQuery(draw);
  // B571: the tweaks the loaded sources have, drawn again as more land (not after the slowest source)
  const read = () => tw.appTweakRows(bundleId, { name: appName }).catch(() => ({ made: [], any: [] }));
  await catalog.live(read, (got) => { made = got.made; any = got.any; draw(bar.input.value); },
    { has: (got) => got.made.length + got.any.length > 0, alive: () => body.isConnected }).catch(() => draw(""));
}

// F590: the Install button at the right of Add Tweaks' bar (sideload build), always there (B743c): it opens the app
// queue's Confirm, queuing this app with its added tweaks first when it has no queued job.
const addTweaksJob = (target, queue) => (target ? queue.get(target.bundleId)
  ?? queue.list().find((j) => j.tweaksOf === target.bundleId || (target.file && j.library === target.file)) : null) ?? null;
export const addTweaksJobQueued = (target, queue = appQueue) => Boolean(addTweaksJob(target, queue));

// B743c: the tap. While a run is going the app only queues to wait (Confirm can't open over the run), and the page says so.
export const tapAddTweaksInstall = (target, deps) => oneAtATime(`addtweaks:${target?.bundleId}`, () => addTweaksInstall(target, deps));
async function addTweaksInstall(target, { queue = appQueue, open = openAppConfirm, running = appQueueRunning,
  alert = showAlert, warn = null, store, ...opts } = {}) {
  if (!addTweaksJobQueued(target, queue)) {
    const { queueHooks, pageJob } = await import("./addtweaks-queue.js");
    let cancelled = false; // Cancel on the install's own question: nothing queued, nothing more to say
    const install = (t) => pageJob(t, { onCancel: () => { cancelled = true; }, warn: async (a) => {
      const choice = await (warn ?? (await import("../signing-client.js")).originalWarning)(a);
      cancelled = choice === "cancel";
      return choice;
    } });
    const hooks = queueHooks(target, { install, queue, running, forTweaks: false, ...(store ? { store } : {}), ...opts });
    const r = await savedTweaks(target.bundleId, store ? { store } : {}).then((kept) => hooks.addItems(kept)).catch(() => ({}));
    if (!r.job && !r.running) {
      if (!cancelled) await alert({ title: `Couldn't Install ${target.name}`, buttons: ["OK"],
        message: "It couldn't be added to the install queue. Check your connection, or open the app from its source again." });
      return;
    }
  }
  if (!running()) open(queue);
}

// B743c: the page's line while a run is going and this app is queued.
export function addTweaksRunNote(target, { queue = appQueue, running = appQueueRunning, holds = appRunHolds } = {}) {
  const job = running() ? addTweaksJob(target, queue) : null;
  if (!job) return "";
  return holds(job.id) ? `${target.name} is in the installs going on now.`
    : `${target.name} is queued. It waits until the current installs finish.`;
}

function addTweaksNav(route) {
  const info = { title: "Add Tweaks", style: "plain" };
  if (detectMode() !== "sideload") return info;
  const target = addTweaksContext(route);
  info.right = { label: "Install", onClick: () => tapAddTweaksInstall(target) };
  return info;
}

const addTweaksPages = new WeakMap(); // an Add Tweaks page's body -> its reload
onPageShow((route) => parseToken(route.path.at(-1)).kind === "addtweaks", (route, body) => addTweaksPages.get(body)?.());

// F401: the app whose Add Tweaks page this route is, or stands on (a tweak's page opened from it): { bundleId, name,
// id, key } for an app's page, { bundleId, name, file } for an IPA's in My IPAs; null when it stands on none.
export function addTweaksContext(route) {
  const path = route?.path ?? [];
  const at = path.map((s) => parseToken(s).kind).lastIndexOf("addtweaks");
  if (at < 0) return null;
  const bundleId = parseToken(path[at]).value;
  const page = at > 0 ? pageOf({ tab: route.tab, path: path.slice(0, at) }) : null;
  const file = at > 0 ? fileOfToken(path[at - 1]) : null;
  const of = file ? { file } : page?.page === "package" ? { id: page.value, key: page.key } : {};
  return { bundleId, name: addTweaksAppName(bundleId) || names.get(of.id) || names.get(bundleId) || bundleId, ...of };
}

// Add to App on a sideload tweak's page: to that app when it was opened from its Add Tweaks page, else to a picked one.
async function tapAddToApp(route, st) {
  const target = addTweaksContext(route);
  return target ? (await import("./addtweaks-queue.js")).addToThisApp(st, target) : addToApp(st);
}

// The grey search bar alone (Changes' and Search's look, packages.css), for a list's own filter.
function listSearchBar(label) {
  const form = el("form", "search-bar list-search");
  form.setAttribute("role", "search");
  const field = el("label", "search-field");
  const input = document.createElement("input");
  Object.assign(input, { type: "search", placeholder: "Search", autocapitalize: "off", autocomplete: "off", spellcheck: false, enterKeyHint: "search" });
  input.setAttribute("autocorrect", "off");
  input.setAttribute("aria-label", label);
  field.append(input);
  form.append(field);
  let handler = () => {};
  let timer = 0;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => handler(input.value), 120); });
  form.addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(timer); handler(input.value); input.blur(); });
  return { el: form, input, onQuery: (f) => { handler = f; } };
}

// ---- Wish List (F102) --------------------------------------------------------------------------------------

// The device's Wish List (core/wishlist.js), made on first use.
let wishes = null;
export const wishlist = () => (wishes ??= createWishlist());

// Home's Wish List page: the wished packages the sources carry, as a plain package list; installed ones drop off the
// list for good (dpkg's status in the app, the uploaded one on the site; nothing drops where neither is known).
export async function renderWishlist(body, route) {
  body.append(placeholder("list"));
  // B571: the wished packages the loaded sources have, drawn again as more land (not after the slowest source)
  const read = async () => {
    const installed = ((await catalog.partial.installed().catch(() => null)) ?? []).map((r) => r.id);
    wishlist().prune(installed);
    const ids = wishlist().list();
    const found = await Promise.all(ids.map((id) => catalog.partial.package(id).then((p) => (p && !p.installedOnly ? p.row : null), () => null)));
    return wishRows(ids, found, installed);
  };
  let list = null;
  const show = (rows) => {
    if (list && rows.length) { list.setItems(rows); return; }
    body.replaceChildren();
    list = null;
    if (!rows.length) { body.append(note(WISH_EMPTY)); return; }
    list = packageList(body, route, rows, { letters: false });
    body.append(list.el);
  };
  try {
    await catalog.live(read, show, { alive: () => body.isConnected });
  } catch (e) {
    body.replaceChildren(note(e.message));
  }
}

// F104: an author's page: a Hide (or Show) Packages by <author> row, then their packages, which author() lists
// even while hidden. Manage > Hidden lists the hidden ones too.
export function authorToggleRow(name, hiddenNow) {
  return { label: `${hiddenNow ? "Show" : "Hide"} Packages by ${name}`, chevron: false };
}

// A list drawn again in the same page: the old one stops listening, and its A–Z index goes (packageList adds one).
const authorLists = new WeakMap();
export function dropList(body, list) {
  list?.destroy();
  for (const ix of body.parentElement?.querySelectorAll(":scope > .section-index") ?? []) ix.remove();
  delete body.dataset.sectionIndex;
}

async function renderAuthor(body, route, name) {
  dropList(body, authorLists.get(body));
  authorLists.delete(body);
  body.replaceChildren(placeholder("list"));
  const turn = (authorTurns.get(body) ?? 0) + 1; // the hide switch draws the page again
  authorTurns.set(body, turn);
  const mine = () => authorTurns.get(body) === turn;
  try {
    await catalog.live(() => catalog.partial.author(name), (rows) => (mine() ? paintAuthor(body, route, name, rows) : null),
      { alive: () => mine() && body.isConnected });
  } catch (e) {
    body.replaceChildren(note(e.message));
  }
}

const authorTurns = new WeakMap(); // page body -> its latest draw

function paintAuthor(body, route, name, rows) {
  const old = authorLists.get(body);
  if (old) { rememberNames(rows); old.setItems(withLetterHeaders(rows, (r) => indexLetter(r.name))); return; } // B568
  body.replaceChildren();
  // The row goes in before the list, which measures where it starts (vlist.js); a tap redraws the page.
  if (name) {
    const hiddenNow = settings.hiddenAuthors.has(name);
    const g = grouped([{ rows: [{ ...authorToggleRow(name, hiddenNow), onClick: () => {
      settings.hiddenAuthors.set(name, !hiddenNow);
      renderAuthor(body, route, name);
    } }], footer: hiddenNow ? "Hidden everywhere else: lists, Search and Changes." : null }]);
    g.querySelector(".group").classList.add("author-hide"); // grouped() returns a fragment: the class goes on its .group
    body.append(g);
  }
  if (!rows.length) { body.append(note("No packages.")); return; }
  const list = packageList(body, route, rows);
  authorLists.set(body, list);
  body.append(list.el);
}

// ---- the package page --------------------------------------------------------------------------------------

// F226: the package page's Block group (Zebra #1037, #998): Block This Package, and Block Packages by <author>
// (F104's Hide by Author list). Pure: labels, the confirm sheets' words and the footer, for the tests.
export function blockRows({ name, author = null, blockedNow = false, authorBlocked = false, mode = "site", installed = false }) {
  const rows = [{ key: "package", label: blockedNow ? "Unblock This Package" : "Block This Package",
    confirm: blockedNow ? null : { title: `${name} will leave Browse, Search, Sections and Changes. Unblock it in Settings > General > Blocked.`, button: "Block Package" } }];
  if (author) {
    rows.push({ key: "author", label: authorBlocked ? `Unblock ${author}` : `Block Packages by ${author}`,
      confirm: authorBlocked ? null : { title: `Every package by ${author} will leave Browse, Search, Sections and Changes.`, button: "Block Author" } });
  }
  const held = mode === "jailbreak" && installed;
  const footer = blockedNow
    ? (held ? "Blocked, and held with dpkg so other package managers leave it alone too." : "Blocked: left out of every list on this device.")
    : held ? "Blocking an installed package also holds it with dpkg, so other package managers leave it alone."
      : null;
  return { rows, footer };
}

// The Block group, redrawn in place after each tap. In the app, blocking an installed package also holds it
// (core/settings.js blocked.set).
// F350: `tile`, a row icon in front of each row (the Details page's Block rows).
function blockGroup({ id, name, author, tile = null }) {
  const box = el("div", "package-block");
  let installed = false;
  const draw = () => {
    const { rows, footer } = blockRows({ name, author, blockedNow: settings.blocked.has(id), authorBlocked: author ? settings.blocked.hasAuthor(author) : false,
      mode: detectMode(), installed });
    box.replaceChildren(grouped([{ rows: rows.map((r) => ({ label: r.label, chevron: false, onClick: () => tap(r),
      ...(tile ? { icon: rowIcon(tile) } : {}) })), footer }]));
  };
  const tap = async (r) => {
    if (r.confirm && await showActionSheet({ title: r.confirm.title, buttons: [r.confirm.button], destructive: 0 }) !== 0) return;
    if (r.key === "package") {
      const on = !settings.blocked.has(id);
      // The helper's hold (or unhold) takes a moment: a HUD while it runs, as Reload Data's.
      const hud = installed && detectMode() === "jailbreak" ? showHUD(on ? "Blocking" : "Unblocking") : null;
      const { held } = await settings.blocked.set(id, on, { name, installed });
      hud?.done(on ? (held ? "Blocked and Held" : "Blocked") : "Unblocked");
    } else settings.blocked.setAuthor(author, !settings.blocked.hasAuthor(author));
    draw();
  };
  draw();
  if (detectMode() === "jailbreak") {
    catalog.installed().then((list) => { installed = Boolean(list?.some((p) => sameId(p.id, id))); if (box.isConnected) draw(); }).catch(() => {});
  }
  return box;
}

// Add to / Remove from Wish List as a row of its own, for a page whose nav button opens no sheet with it.
function wishRow(id) {
  const li = grouped([{ rows: [{ label: wishLabel(wishlist().has(id)), icon: rowIcon("pkgWish"), onClick: () => {
    wishlist().set(id, !wishlist().has(id));
    li.querySelector(".cell-label").replaceChildren(wishLabel(wishlist().has(id)));
  } }] }]).firstElementChild;
  return li;
}

const httpUrl = (u) => (/^https?:\/\//i.test(String(u ?? "").trim()) ? String(u).trim() : null);

// A preview that answers before the sources have loaded. B821: one kept from an added source's All Packages doesn't:
// the source's own page wins, so it waits for the load.
const earlyPreview = (id, key) => { const p = previewOf(id, key); return Boolean(p && !p.preview.listed); };

// B417: `found`: the package when the caller has it already (installed.js renderInstalledApp), drawn without waiting for
// a load to end. -> for an AltStore app, renderApp's handles.
export async function renderPackage(body, route, key, id, ctx, { found = null } = {}) {
  if (!found) body.append(placeholder("page"));
  let pkg, sources;
  try {
    // B568: as soon as a source that has it landed, not when the slowest one has.
    [pkg, sources] = await Promise.all([
      // A shared link's preview doesn't wait for its own source (it isn't added); under All Sources an added one may
      // still bring the package, which wins.
      found ?? catalog.soon(() => catalog.partial.package(id, key), (p) => Boolean(p || (key !== ALL && earlyPreview(id, key)))),
      getBackend().sources()]);
  } catch (e) {
    body.replaceChildren(note(e.message));
    return;
  }
  if (!pkg) pkg = previewOf(id, key); // F495: a shared link's source, read but not added
  if (!pkg) {
    pkg = await reloadCanisterPage(id, key, { own: () => catalog.partial.package(id, ALL) });
    // its source was added since: that source's page
    if (pkg && !pkg.preview) { body.replaceChildren(); return renderPackage(body, route, pkg.key, id, ctx, { found: pkg }); }
  }
  if (!pkg) {
    body.replaceChildren(grouped([{ rows: [{ label: "Package not found" }], footer: id }]));
    showRightButton(body, false); // B821: nothing to install
    return;
  }
  // B843: a preview route whose source was added since draws, and reads versions and dependencies, from that source.
  const added = await addedPackage(id, pkg.preview?.canister).catch(() => null);
  if (added) pkg = added;
  if (String(key).startsWith("cnstr-") && !pkg.preview) key = pkg.key;
  const st = pkg.stanza;
  if (st.kind === "ipa" && st.ipa) { // F9: an AltStore app
    names.set(id, st.name);
    const altSrc = sources.find((s) => s.key === pkg.key);
    // F181: its Related tab is the same as a package's: the source's other apps in that category.
    // F350: the same Details layout.
    // F612d: what the app has for Apple TV, from every build (a mixed app's stanza lists the iPhone's only). Sideload.
    let tv = null, early;
    if (detectMode() === "sideload") {
      early = await catalog.partial.history(id, key).catch(() => null);
      const only = tvOnlyPage({ pkg, history: early });
      const newest = tvBuilds(early?.versions ?? st.ipa.versions).newest;
      if (only || newest) tv = { only, version: newest?.version ?? st.version, install: () => tvInstall(pkg, early).catch(() => {}),
        mark: (await import("./appletv-mark.js")).markSection({ name: st.ipa.name, bundleId: st.ipa.bundleIdentifier, // F659
          row: { id: pkg.row.id, key: pkg.key }, only, versions: async () => early?.versions ?? st.ipa.versions,
          allow: () => settlePreview(pkg), kept: () => keepSource(pkg.preview?.answer) }) };
    }
    const drawn = renderApp(body, route, pkg, altSrc, { related: (pane) => relatedPane(pane, route, pkg, id), tv });
    const { tail } = drawn;
    // F102 for apps: their nav button installs at once (no sheet to hold Wish List), so it's a row on the page.
    tail.append(wishRow(id));
    if (detectMode() === "jailbreak") installedAppGroup(st.ipa.bundleIdentifier).then((g) => { if (g && tail.isConnected) tail.append(g); });
    const page = { id, pkg, source: altSrc, history: null };
    if (found) { // B417: the nav button works before a load in progress answers with the history
      rememberPackage(body, route, page);
      catalog.partial.history(id, key).then((h) => { const now = packagePages.get(format(route)); if (now?.body === body && now.pkg === pkg) now.history = h; }, () => {});
    } else rememberPackage(body, route, { ...page, history: early !== undefined ? early : await catalog.partial.history(id, key).catch(() => null) });
    return drawn;
  }
  const sourceOf = (k) => sources.find((s) => s.key === k);
  const source = sourceOf(pkg.key);
  const canister = pkg.preview?.canister ?? null; // F611: a package from a source not added, seen before adding it
  const listed = pkg.preview?.listed ? pkg.preview : null; // B821: in an added source, but not in its catalog
  const sourceName = source ? displayName(source) : (canister?.repo.name ?? "");
  const desc = description(st);
  const name = st.name || st.package;
  names.set(id, name);
  const pid = st.package || id;

  // F181: the iOS 6 App Store's header (screens/storepage.js): the large glossy icon, name, author, stars once a
  // rating is known, "Version · size · price" and Share. Install / Modify stays the nav bar's right button.
  const art = createArt(true);
  paintArt(art, { ...pkg.row, icon: st.iconUrl ?? pkg.row.icon });
  const src = st.iconUrl && mediaUrl(st.iconUrl);
  if (src) {
    // B628: the row's picture (same URL) at once, no fade; a new one fades in once decoded
    showBigIcon(art.img, src, {
      onShow: () => art.art.classList.add("own"),
      onFail: () => { art.img.remove(); if (art.badge.classList.contains("section")) art.badge.hidden = true; },
    });
  } else {
    art.img.remove();
    const { local } = packageIcon({ icon: st.iconUrl ?? pkg.row.icon });
    if (local) localIconSrc(local).then((u) => { // F567
      if (!u) return;
      art.icon.append(art.img);
      showBigIcon(art.img, u, { onShow: () => art.art.classList.add("own") }); // B635: the row's blob URL is a seen one
    });
  }
  // Works on my phone (F17): judged here from the stanza, so an installed-only page gets one too.
  const fit = compat(st, currentDevice());
  const fitCode = fit.status === "no" ? fit.reason : fit.status;
  const headMark = el("span", "compat-mark large");
  setMark(headMark, fitCode);
  const headAuthor = parseAuthor(st.author) || parseAuthor(st.maintainer);
  const size = formatSize(st.size);
  const header = storeHeader({ art: art.art, name, mark: headMark, author: headAuthor?.name ?? null,
    authorHref: headAuthor ? deeper(route, token("author", headAuthor.name)) : null, // F29: opens their packages
    line: headerLine({ version: st.version, size, price: pkg.installedOnly ? null : isPaid(st) ? "Paid" : "Free" }),
    // Share on the header, as an app page's (F194); the row hold menu's sheet (F192)
    action: shareHeadButton(() => showPackageShare({ id, key: pkg.key, kind: st.kind }, source)) });
  // F219: which managers the phone has and their icons, asked now so Share opens at once.
  if (detectMode() === "jailbreak") installedManagers().then((m) => loadAppIcons([...m])).catch(() => {});

  // Depiction: Sileo JSON drawn natively in Details; else an HTML depiction in a sheet, and the description. A package
  // with no Depiction: of its own gets the source's Release template (Cydia's fallback; an own non-http one
  // still counts as having one, so it gets neither).
  const sileo = httpUrl(st.sileodepiction);
  const html = st.depiction?.trim() ? httpUrl(st.depiction) : releaseDepiction(source, st.package || id);
  // One fetch of the Sileo JSON for the Details body, What's New, the stars and the Reviews tab (F181).
  const sileoJson = sileo ? getBackend().text(sileo).then((t) => JSON.parse(t)).catch(() => null) : Promise.resolve(null);
  const ratingOf = (json) => (json ? sileoRatings(json) : null);
  // F182: the stars and the Rating tile count reviews written here too (core/reviews.js mergeReviews).
  const reviewApi = getBackend().reviews ?? reviewsApi({ base: reviewsBase(detectMode()) });
  const reviewId = st.package || id;
  const oursFirst = reviewApi.list(reviewId, 0).catch(() => null);
  const showRating = (r) => { if (body.isConnected) header.setRating(r); };
  Promise.all([sileoJson, oursFirst]).then(([json, ours]) => showRating(mergeReviews({ ours, depiction: ratingOf(json) }).rating));
  const descText = desc.long || desc.short || "";

  const tabs = storeTabs({
    // F182: reviews written here (screens/reviews.js) merged with the depiction's; Tap to Rate, Write a Review.
    reviews: (pane) => reviewsTab(pane, { id: reviewId, version: st.version ?? "", depiction: sileoJson.then(ratingOf), first: oursFirst,
      api: reviewApi, renderText: (rv) => reviewBody(rv, { open: openSileoSheet }), onRating: showRating }),
    related: (pane) => relatedPane(pane, route, pkg, id),
  });
  const details = tabs.panes.details;
  // F350: what Details shows is known before the page is drawn, so nothing pops in under the header.
  // F18: what stops it installing, in plain words; its `targets` also link a virtual name to its provider.
  // F29: Version History, every version the sources offer (Downgrade's list).
  const [report, history, installedList] = await Promise.all([catalog.partial.deps(id, key).catch(() => null),
    catalog.partial.history(id, key).catch(() => null), catalog.partial.installed().catch(() => null)]);
  // B568: while sources are still out a "problem" may be one a source not landed yet solves: said once they all have.
  const depsHeld = catalog.loading() && Boolean(report?.problems.length);
  const depReport = depsHeld ? null : report;
  const inst = installedList?.find((r) => sameId(r.id, pid)) ?? null;
  const author = parseAuthor(st.author);
  const maint = parseAuthor(st.maintainer);
  const section = pkg.row.section && pkg.row.section !== NO_SECTION ? pkg.row.section : null;
  const isz = Number(st["installed-size"]);
  const plan = packageRows({ installed: inst?.version ?? null, version: st.version ?? "", author: author?.name ?? null,
    maintainer: maint?.name ?? null, files: typeof getBackend().packageFiles === "function",
    sideloadTweak: isSideloadTweak(st), installedOnly: pkg.installedOnly, paid: isPaid(st), source: sourceName, section,
    worksOn: fit.range ?? compatBadge(fitCode), installedSize: isz > 0 ? formatSize(isz * 1024) : null,
    depends: relationsOf(st, "depends").map((g) => g[0].name), conflicts: relationsOf(st, "conflicts").map((g) => g[0].name) });
  const relationsHref = (kind) => deeper(route, sourceToken(route, kind, id, key)); // F402
  body.replaceChildren(header.head, ...tabs.nodes);
  tabs.attach(body); // F390
  // F228: from a source on the piracy list: Source Warning at the top of Details.
  const piracy = piracyBanner(packageWarning({ key: pkg.key, source: source?.uri }));
  if (piracy) details.append(piracy);
  if (canister) details.append(canisterNotice(canister)); // F611: in <repo>, which you haven't added
  if (st.jailbreakOnly) details.append(jailbreakNotice(name)); // F667
  if (listed) { // B821: needs a jailbreak
    const status = catalog.status(key);
    details.append(listedNotice(listed, { loaded: Boolean(status && !status.error) }));
  }
  // F375: an upgrade is out: What's New in it first, the installed version on the right.
  const upgradeNews = upgradeNewsSlot(st, inst, sileoJson);
  if (upgradeNews) details.append(upgradeNews);
  // F350: Change Package Settings (installed: its own page with the package's switches), Maintainer when it isn't the author.
  if (plan.options.length) details.append(grouped([{ rows: detailRows(plan.options, {
    settings: { href: deeper(route, token("pkgsettings", pid)) },
    maintainer: maint ? { href: deeper(route, token("author", maint.name)) } : {},
  }) }]));
  // F302: a Tweak Source's tweak in the sideload app: Works In (its filter's apps, read from the .deb on first open,
  // cached) and Add to App…, in Install's place.
  if (isSideloadTweak(st) && !canister) {
    // B296: a tweak that can't go into an app (or a library) loses the nav bar's Add to App, which only led to an
    // alert; every check tells it, the one after Sign In / Buy too. The first check's result always comes after
    // rememberPackage below has set the label (no await in between).
    const target = addTweaksContext(route); // F401
    details.append(worksInGroup(st, { onCheck: (info) => addToAppFollowsCheck(body, info), onAdd: () => tapAddToApp(route, st),
      ...(target ? { apps: () => appsWith(target) } : {}) }).el);
  }
  // F20: price; in the app Sign In, Buy, Install. B11: in the app its state also drives the nav bar button.
  // F308: a paid sideload tweak's Price, Sign In and Buy are in its Add to an App group (worksInGroup) instead.
  const payBox = pkg.installedOnly || canister || listed || st.jailbreakOnly || isSideloadTweak(st) ? null : paymentGroup(st, source, ctx, { onState: (s) => paidButton(body, s) });
  if (payBox) details.append(payBox);
  const shownDeps = pageDepReport(depReport, st);
  if (shownDeps?.problems.length) details.append(depProblemsGroup(shownDeps, route, ctx));
  if (queueOf()) {
    const slot = el("div", "package-queue-slot");
    slot.dataset.id = pid;
    fillQueueSlot(slot);
    details.append(slot);
  }
  // F122: the gallery, headed Preview (Screenshots:/Header:, a Sileo depiction's screenshots, else the HTML
  // depiction's pictures or the GitHub repo's), sideways with page dots and tap-to-zoom (altstore.js galleryGroup).
  const previews = el("div", "package-previews");
  details.append(previews);
  const previewKey = `pkg:${pkg.key ?? "installed"}:${pid}`;
  const drawPreviews = (json) => previews.replaceChildren(previewSlot(previewKey, {
    shots: [...aptShots(st), ...(json ? sileoShots(json) : [])],
    // B362: a Sileo depiction without screenshots (or one that didn't load) still has the HTML depiction's pictures.
    html,
    gh: packageGithub(st, json),
  }));
  if (!sileo) drawPreviews(null);

  // F350: the description in Cydia's dashed box, its first lines; More Information has the rest and the depiction.
  const moreSlot = el("div");
  const showMore = () => moreSlot.replaceChildren(grouped([{ rows: [{ label: MORE_INFO_LABEL, icon: rowIcon("pkgMore"),
    href: deeper(route, token("info", id)) }] }]));
  const descSlot = el("div", "package-desc-slot");
  const drawDesc = (t) => descSlot.replaceChildren(...(t ? [descGroup(t, { onOverflow: () => { if (!moreSlot.firstChild) showMore(); } })] : []));
  drawDesc(descText);
  details.append(descSlot, moreSlot);
  if (moreInfoShown({ text: descText, depiction: Boolean(sileo || html) })) showMore();
  // B328: an HTML depiction (BigBoss's) often holds the real description and Description: only a line of it: the
  // depiction's text takes the box when it's longer, sliding in.
  depictionDescriptionOf(st).then((t) => {
    const better = betterDescription(descText, t);
    if (better !== descText && descSlot.isConnected) slideChange(descSlot, () => drawDesc(better));
  });

  // Installed Package (or Version): Version (F392: its row opens the Version page), Filesystem Content.
  const versionBox = grouped([{ header: plan.versionHeader, rows: detailRows(plan.version, {
    version: history?.versions.length ? { href: versionsHref(route, id) } : {},
    files: { href: deeper(route, token("files", pid)) },
  }) }]).firstElementChild;
  details.append(versionBox);
  // F71: the copies N7's daemon kept, filled in when the helper answers (screens/rollback.js).
  if (inst && hasRollback()) details.append(rollbackSlot(pid, { installed: installedOf(history), name: pkg.row?.name }));

  // Information, each row with its tile.
  details.append(grouped([{ header: "Information", footer: fit.detail, rows: detailRows(plan.info, {
    source: canister || (route.tab === "sources" && route.path[0] === pkg.key) ? {} : { href: format({ tab: "sources", path: [pkg.key] }) },
    section: section ? { href: deeper(route, token("section", section)) } : {},
    depends: { href: relationsHref("depends") }, conflicts: { href: relationsHref("conflicts") },
  }) }]));
  // F453: "N installs" (the review server's count, F452) once past the minimum; no line when the server keeps none.
  const installsSlot = el("div", "package-installs-slot");
  details.append(installsSlot);
  getBackend().installs?.counts?.().then((counts) => {
    const line = installsLine(counts?.[pid]);
    if (!line || !installsSlot.isConnected) return;
    slideChange(installsSlot, () => installsSlot.replaceChildren(grouped([{ rows: [{ label: line }] }])));
  }, () => {});
  // The same package from other sources, each with its version.
  const others = pkg.others.filter((o) => o.key !== pkg.key).map((o) => {
    const s = sourceOf(o.key);
    return { label: s ? displayName(s) : o.key, detail: o.version, icon: rowIcon("sources"),
      href: format({ tab: "sources", path: [o.key, token("package", id)] }) };
  });
  if (others.length) details.append(grouped([{ header: "Other Sources", rows: others }]));
  // Links (Homepage:, GitHub, a Sileo depiction's buttons), each with the globe tile.
  const links = el("div", "package-links");
  const drawLinks = (json) => {
    const address = sourceUrlRow(canister?.repo ?? source); // the source's whole address, last (handoff.js)
    const rows = [...packageLinks(st, json).map((l) => ({ label: l.label, subtitle: l.detail || l.url,
      icon: rowIcon("pkgLink"), chevron: true, onClick: () => window.open(l.url, "_blank", "noopener") })), ...(address ? [address] : [])];
    links.replaceChildren(...(rows.length ? [grouped([{ header: "Links", rows }])] : []));
  };
  urlHold(links);
  drawLinks(null);
  details.append(links);
  // F8: Open In, the package in another package manager (and its source from another device). Not in the jailbreak
  // build (F219: openInGroup returns nothing there; Share lists the installed managers).
  if (!pkg.installedOnly && source) details.append(openInGroup(source, { pkg: pid }));
  if (st.debUrl && getBackend().kind === "http") {
    // Paid packages (cydia::commercial) only download for a buyer's device: the repo refuses the proxy.
    if (/(^|,)\s*cydia::commercial\s*(,|$)/.test(st.tag ?? "")) details.append(grouped([paidDebSection()]));
    else details.append(downloadGroup(st));
  }
  // F392: the jailbreak app's Install opens no sheet with Wish List (a tap queues, a hold queues quietly)
  if (queueOf() && !canister && !listed && (!inst || wishlist().has(pid))) details.append(wishRow(pid));
  details.append(blockGroup({ id: pid, name, author: headAuthor?.name ?? null, tile: "pkgBlock" })); // F226
  details.append(footerGroup(detailsFooter(st.package, pkg.installedOnly ? "" : sourceName, section)));
  rememberPackage(body, route, { id, key, pkg, source, history, payBox, depsHeld });
  if (depsHeld) catalog.ensure().then(refreshSoon, () => {});
  if (sileo) sileoJson.then((json) => { if (previews.isConnected) { drawPreviews(json); drawLinks(json); } });
}

// F375: Details' What's New card when an upgrade is out (the installed version older than the source's): "What's
// New in <new version>", "Installed: <old version>" on the right and the Sileo depiction's newest changelog entry,
// drawn at once with NO_RELEASE_NOTES and swapped (sliding) when the JSON comes. No Version History row: Installed
// Package has it. null when nothing is installed or it's up to date. `.ready` settles once the notes are in.
export const NO_RELEASE_NOTES = "No release notes for this version.";
export function upgradeNewsSlot(st, inst, sileoJson = Promise.resolve(null)) {
  const newer = st?.version, old = inst?.version;
  if (!newer || !old || compareVersions(newer, old) <= 0) return null;
  const slot = el("div", "package-whatsnew-slot");
  const draw = (notes) => slot.replaceChildren(whatsNewGroup({ version: newer, date: `Installed: ${old}`, notes }));
  draw(NO_RELEASE_NOTES);
  slot.ready = Promise.resolve(sileoJson).catch(() => null).then((json) => {
    const text = json ? sileoWhatsNew(json)?.text?.trim() : null;
    if (text) { if (slot.isConnected) slideChange(slot, () => draw(text)); else draw(text); } // a page left: no slide
    return text || null;
  });
  return slot;
}

// B328: the description text of a package's own HTML Depiction: (not with a Sileo one, which Details draws, nor the
// source's Release template, which isn't about the package). "" without one or when it can't be read.
export function depictionDescriptionOf(st, { load = loadDepictionDescription, text = previewText } = {}) {
  const url = httpUrl(st?.depiction);
  if (!url || httpUrl(st?.sileodepiction)) return Promise.resolve("");
  return load(url, { text: (u) => text(u) }).catch(() => "");
}

// F350: More Information: the whole description in the dashed box, What's New and the depiction (a Sileo one drawn
// here, an HTML one behind Open Depiction); an app's: the whole text, What's New and Permissions (altstore.js).
async function renderInfo(body, key, id) {
  body.append(placeholder("page", 2));
  // a source not added: the page's own preview, as renderPackage
  const pkg = await catalog.soon(() => catalog.partial.package(id, key), (p) => Boolean(p || (key !== ALL && earlyPreview(id, key))))
    .catch(() => null) ?? previewOf(id, key);
  if (!pkg) { body.replaceChildren(note("Package not found.")); return; }
  const st = pkg.stanza;
  if (st.kind === "ipa" && st.ipa) { body.replaceChildren(...appInfoNodes(st.ipa)); return; }
  const desc = description(st);
  const text = desc.long || desc.short || "";
  const sources = await getBackend().sources().catch(() => []);
  const source = sources.find((s) => s.key === pkg.key);
  const sileo = httpUrl(st.sileodepiction);
  const html = st.depiction?.trim() ? httpUrl(st.depiction) : releaseDepiction(source, st.package || id);
  const news = el("div", "store-news-slot");
  const slot = el("div", "depiction-slot");
  const descSlot = el("div", "package-desc-slot");
  const drawDesc = (t) => descSlot.replaceChildren(...(t ? [descGroup(t, { full: true })] : []));
  drawDesc(text);
  body.replaceChildren(descSlot, news, slot);
  depictionDescriptionOf(st).then((t) => { // B328: as on Details, the depiction's longer text in the full box
    const better = betterDescription(text, t);
    if (better !== text && descSlot.isConnected) slideChange(descSlot, () => drawDesc(better));
  });
  if (sileo) {
    loadSileo(slot, sileo, { fallback: "" }).then((json) => {
      const notes = json ? sileoWhatsNew(json) : null;
      const g = notes ? whatsNewGroup({ version: notes.title || st.version, notes: notes.text || null }) : null;
      if (g) news.replaceChildren(g);
    });
  } else if (html) {
    slot.append(grouped([{ rows: [{ label: "Depiction", icon: rowIcon("pkgLink"), chevron: true, onClick: () => openHtmlDepiction(html, st.name || id) }] }]));
  }
}

// F350: Change Package Settings, Cydia's own page: the package's switches (Ignore Upgrades, Update Automatically).
async function renderPackageSettings(body, id) {
  const g = await installedGroup(id, { version: false });
  body.replaceChildren(g ?? note("Not installed."));
}

// F350: Filesystem Content: the files dpkg lists for the installed package (backend packageFiles), as Cydia's list.
export const FILES_SHOWN = 2000;
async function renderFiles(body, id) {
  body.append(spinner("Loading Files"));
  let files = null;
  try { files = await getBackend().packageFiles?.(id); } catch { files = null; }
  if (!files) { body.replaceChildren(note("No files listed.")); return; }
  const shown = files.slice(0, FILES_SHOWN);
  const list = el("ul", "table plain pkg-files");
  for (const f of shown) {
    const li = el("li", "cell");
    const inner = el("div", "cell-inner");
    inner.append(el("span", "cell-label", f));
    li.append(inner);
    list.append(li);
  }
  body.replaceChildren(list);
  if (files.length > shown.length) body.append(note(`${shown.length} of ${files.length} files.`));
}

// F402: the Depends and Conflicts pages: one row per group of the field (Depends: Pre-Depends first). The row of a
// package a source here has, or that is installed, opens its page and shows its name and icon, with the group as the
// field has it (versions, alternatives) under the name; the first alternative found is the one it opens. Any other
// group, a virtual package's too, is plain text.
export function relationsOf(st, kind) {
  return kind === "conflicts" ? parseRelations(st?.conflicts) : [...parseRelations(st?.["pre-depends"]), ...parseRelations(st?.depends)];
}
export const relationText = (group) => group.map((r) => r.name + (r.op ? ` (${r.op} ${r.version})` : "")).join(" | ");

// key: the page's source. find(id, key): catalog.package.
export async function relationRows(groups, route, key, find = (id, k) => catalog.partial.package(id, k)) {
  const look = async (id) => {
    const here = await find(id, key).catch(() => null);
    if (key === ALL || (here && !here.installedOnly)) return here;
    const any = await find(id, ALL).catch(() => null);
    return any && !any.installedOnly ? any : here ?? any;
  };
  return Promise.all(groups.map(async (g) => {
    const text = relationText(g);
    for (const p of await Promise.all(g.map((r) => look(r.name)))) {
      if (!p?.row || p.stanza?.kind === "ipa") continue;
      const from = key === ALL || p.installedOnly ? key : p.key;
      return { ...relatedRow(p.row, route), subtitle: text, cls: "relation-row", href: deeper(route, sourceToken(route, "package", p.row.id, from)) };
    }
    return { label: text, cls: "relation-row" };
  }));
}

async function renderRelations(body, route, { page, key, value: id }) {
  body.append(placeholder("list", 5));
  const read = async () => { // B568: rows turn into links as their sources land
    const pkg = await catalog.partial.package(id, key);
    return pkg ? relationRows(relationsOf(pkg.stanza, page), route, key) : null;
  };
  const show = (rows) => body.replaceChildren(rows?.length ? grouped([{ rows }]) : note(page === "conflicts" ? "No conflicts." : "No dependencies."));
  try {
    await catalog.live(read, show, { has: (rows) => rows !== null, alive: () => body.isConnected });
  } catch (e) {
    body.replaceChildren(note(e.message));
  }
}

// F181: the Related tab: other packages in the same section from the same source (All Sources: from every source),
// as a plain list of up to RELATED rows; none when the package has no section.
const RELATED = 50;

// B41: one Related row. The package's own picture when its URL is one we can load (iconSrc: https/data, http
// through the proxy, not one that already failed in a list), over the icon its section list shows without one
// (B326: packageIcon's fallback, the section's icon, else Cydia's unknown.png; a letter tile here left most of a
// BigBoss tweak's Related rows blank, as their Icon is a file:/// path on the device). The fallback comes in as the
// tile's background (nav/ui.js icon.color); ui.js drops the <img> when it fails, and packages.css
// .store-related-icon keeps it out of sight until it loads, so the fallback shows while loading, without an icon,
// and after a failure.
export function relatedRow(r, route) {
  const { fallback } = packageIcon(r);
  return {
    label: r.name, subtitle: r.short || null, href: deeper(route, token("package", r.id)), cls: "store-related-row",
    icon: { text: "", color: `url("${fallback}") center / cover no-repeat`, src: iconSrc(r), cls: "store-related-icon" },
  };
}

async function relatedPane(pane, route, pkg, id) {
  const section = pkg.row?.section;
  if (!section || section === NO_SECTION || pkg.installedOnly) {
    pane.replaceChildren(note("No related packages."));
    return;
  }
  pane.replaceChildren(spinner("Loading Packages"));
  const show = (rows) => {
    if (!rows.length) { pane.replaceChildren(note(`Nothing else in ${section}.`)); return; }
    pane.replaceChildren(grouped([{ header: `More in ${section}`, rows: rows.slice(0, RELATED).map((r) => relatedRow(r, route)), footer: rows.length > RELATED ? `${RELATED} of ${rows.length}: all of them are in ${section}.` : null }]));
    if (rows.length > RELATED) pane.append(grouped([{ rows: [{ label: `All of ${section}`, href: deeper(route, token("section", section)) }] }]));
  };
  const read = async () => (await catalog.partial.list(pkg.key ?? ALL, section)).filter((r) => r.id !== id);
  try { await catalog.live(read, show, { alive: () => pane.isConnected }); } catch (e) { pane.replaceChildren(note(e.message)); }
}

// ---- Install / Modify and Version History (F29) ------------------------------------------------------------
//
// Cydia's nav bar button: Install, or Modify when the package is installed (ref/4s/screens/cydia-package-top.png),
// opening an action sheet (cydia-package-modify.png: Reinstall, Remove, Downgrade; Downgrade then lists the
// older versions, cydia-package-downgrade.png). The install queue is N4's: a backend that has one exposes
// `queue({ op: "install" | "remove", id, version })` and the sheet offers those; until then it offers what works
// here: the Version History page, the .deb on the site, and an AltStore app's install rows.

// Package pages on screen, by route, for their nav bar button: { body, route, id, pkg, source, history }.
export const packagePages = new Map(); // exported for tests

function rememberPackage(body, route, page) {
  for (const [k, p] of packagePages) if (!p.body.isConnected) packagePages.delete(k);
  const { key } = pageOf(route); // B843: a preview route drawn from the added source goes on reading that source
  packagePages.set(format(route), { body, route, key: key.startsWith("cnstr-") && !page.pkg.preview ? page.pkg.key : key, ...page });
  const installed = page.pkg.stanza.kind !== "ipa" && page.history?.versions.some((v) => v.installed);
  const outside = page.pkg.preview?.canister;
  setRightLabel(body, outside ? canisterLabel(outside) : openInAppLabel(page.pkg, page.id) ?? (isSideloadTweak(page.pkg.stanza) ? ADD_TO_APP : buttonLabel(body, installed)));
  showRightButton(body, !page.pkg.preview?.listed && !page.pkg.stanza.jailbreakOnly); // B821, F667
}

// F667: a jailbreak-only tweak's page in the sideload build: why there is no Add to App or Install.
export const jailbreakNotice = (name) => grouped([{ footer: `${name} needs a jailbroken iPhone, so it can't be added to an app.` }]);

function showRightButton(body, shown) {
  const b = handleOf(body)?.rightButton();
  if (b) b.hidden = !shown;
}

// B680b: an app page opened from a shared /app link in an iPhone browser: the nav button opens the installed app at
// that app (websign-gate.js sharedOpenLink), never Add Source. -> the label, or null (desktop, the app, a package).
export const openInAppLabel = (pkg, id, opts = {}) =>
  pkg?.stanza?.kind === "ipa" && sharedOpenLink(id, { mode: detectMode(), ...opts }) ? OPEN_IN_APP : null;
// -> "opened" when the page's button took the tap that way, else null
function openInApp(page, opts = {}) {
  const link = page.pkg?.stanza?.kind === "ipa" ? sharedOpenLink(page.id, { mode: detectMode(), ...opts }) : null;
  if (!link) return null;
  (opts.open ?? ((u) => { location.href = u; }))(link);
  return "opened";
}

// F302: a tweak from a Tweak Source (core/catalog.js marks it `injectable`) in the sideload app: its page's button is
// Add to App (screens/tweaks.js addToApp), not Install.
export const ADD_TO_APP = "Add to App";
export const isSideloadTweak = (st, mode = detectMode()) => Boolean(st?.injectable) && st.kind !== "ipa" && mode === "sideload";

// B325: the dependency report (core/deps.js explain) the package page shows, or null. A sideload tweak gets none: it
// is checked against apt's sources and dpkg's status, which say nothing about a signed app. Its Depends can only name
// what Add to App bundles or drops (core/tweakfields.js injectableFromFields: the hooking library, PreferenceLoader,
// firmware, cy+ names), an unmet iOS range shows in the page's Works On (compat above) already, and the Lite app has no dpkg
// status to conflict with, so every sentence would be wrong ("Can't Install Yet: needs mobilesubstrate").
export const pageDepReport = (report, st, mode = detectMode()) => (isSideloadTweak(st, mode) || st?.jailbreakOnly ? null : report);

// B296: the Add to an App group's check (screens/tweaks.js tweakInfo: { ok, library, why }) says the tweak can't go
// into an app: the nav bar's Add to App is hidden, as the group already says why. A check that couldn't finish
// (null: paid, or the .deb unreadable) keeps it. `button(body)` -> the page's right button.
export function addToAppFollowsCheck(body, info, { button = (b) => handleOf(b)?.rightButton() } = {}) {
  const b = button(body);
  if (!b || b.textContent !== ADD_TO_APP) return false;
  b.hidden = Boolean(info && info.ok === false);
  return b.hidden;
}

// B11: a paid package a vendor sells (extras.js paidNav) shows its price on the button until it's bought, as Cydia
// did; Install once the vendor lets this account download it; Modify once it's installed, as for any package.
const paidLabels = new WeakMap(); // page body -> label
// B447: a queued apt package says Modify too (its sheet has Clear), paid or not.
export const buttonLabel = (body, installed, queued = pageQueued([...packagePages.values()].find((p) => p.body === body))) =>
  installed || queued ? "Modify" : paidLabels.get(body) ?? "Install";
// Whether the page is an apt package on the install queue (a backend with no queue never has one).
export function pageQueued(page, queue = installQueue) {
  const st = page?.pkg?.stanza;
  if (!st || st.kind === "ipa" || isSideloadTweak(st)) return false;
  return Boolean(queue.get(st.package || page.id));
}
function paidButton(body, state) {
  if (state) paidLabels.set(body, state.label);
  else paidLabels.delete(body);
  const page = [...packagePages.values()].find((p) => p.body === body);
  if (page) setRightLabel(body, buttonLabel(body, page.history?.versions.some((v) => v.installed)));
}
// B447: the button follows the queue at once, as the Package Queue row does.
installQueue.subscribe(() => {
  if (!globalThis.document) return;
  for (const [k, p] of [...packagePages]) {
    if (!p.body.isConnected) { packagePages.delete(k); continue; }
    if (p.pkg.stanza.kind === "ipa" || isSideloadTweak(p.pkg.stanza)) continue;
    setRightLabel(p.body, buttonLabel(p.body, p.history?.versions.some((v) => v.installed)));
  }
});

// N11: a run (install, upgrade, remove) re-reads dpkg (catalog.reloadInstalled), which fires catalog.onChange. A
// package page left open under the console kept saying Install after its package went in (and Modify after it was
// removed) until it was opened again (iPhone 7). Each APT page on screen asks for its Version History again, so the
// nav bar button and Modify's sheet follow what is installed now. AltStore pages keep their own state (altstore.js).
// B561: a page opened before a refresh landed drew the old row; once the catalog holds another version of it, the
// page is drawn again from that row (`redraw`, the draw the page's pull to refresh uses).
const versionOfRow = (st) => st?.version; // B836: an app's too (appStanza's newest; a parsed app has no ipa.version)
const redraws = new WeakMap(); // page body -> (found) => draws the page again
const redrawPage = (p, found) => redraws.get(p.body)?.(found);
// B843: a preview page's key (canisterpage.js canisterKey) is no source's, so its package never loads under it. Once
// the source was added from the page and lists the package, this is the package from there, else null.
async function addedPackage(id, canister, { sources = () => getBackend().sources(),
  fresh = (i, k) => catalog.partial.package(i, k) } = {}) {
  if (!canister?.repo.added) return null;
  const want = normalRepo(canister.repo.uri);
  for (const s of await sources()) {
    if (normalRepo(s.uri) !== want) continue;
    const found = await fresh(id, s.key);
    if (found && !found.installedOnly) return found;
  }
  return null;
}
// B568: also as sources land, for a page drawn from part of them: an installed-only one now on a source, and one whose
// dependency problems were held back until every source had answered (`depsHeld`).
export async function refreshPackagePages(pages = packagePages, { history = (id, key) => catalog.partial.history(id, key ?? ALL),
  label = setRightLabel, fresh = (id, key) => catalog.partial.package(id, key), redraw = redrawPage,
  deps = (id, key) => catalog.partial.deps(id, key), loading = catalog.loading, sources } = {}) {
  for (const [k, p] of [...pages]) {
    if (!p.body.isConnected) { pages.delete(k); continue; }
    const added = await addedPackage(p.id, p.pkg.preview?.canister, { sources, fresh }).catch(() => null); // B843
    const now = added ?? await fresh(p.id, p.key).catch(() => null);
    let stale = Boolean(added) || Boolean(now) && (versionOfRow(now.stanza) !== versionOfRow(p.pkg.stanza) || Boolean(p.pkg.installedOnly && !now.installedOnly)
      || Boolean(p.pkg.preview?.listed) // B821: the catalog has it now: its own page
      || Boolean(now.stanza.jailbreakOnly) !== Boolean(p.pkg.stanza.jailbreakOnly)); // F667: Show Incompatible flipped
    if (now && !stale && p.depsHeld && !loading()) {
      p.depsHeld = false;
      stale = Boolean((await deps(p.id, p.key).catch(() => null))?.problems.length);
    }
    if (stale && p.body.isConnected) {
      pages.delete(k);
      await redraw(p, now); // renderPackage remembers the page again
      continue;
    }
    if (p.pkg.stanza.kind === "ipa" || isSideloadTweak(p.pkg.stanza)) continue; // F302: Add to App stays
    const h = await history(p.id, p.key).catch(() => null);
    if (!h || !p.body.isConnected) continue;
    p.history = h;
    label(p.body, buttonLabel(p.body, h.versions.some((v) => v.installed)));
  }
}
// One at a time, so two of these don't draw a page twice.
let refreshing = Promise.resolve();
function refreshSoon() { refreshing = refreshing.then(() => refreshPackagePages()).catch(() => {}); }
catalog.onChange(refreshSoon);
catalog.onPartial(refreshSoon); // B568
catalog.onLoaded(refreshSoon);

const installedOf = (history) => history?.versions.find((v) => v.installed)?.version ?? null;
// N4: `extra` ({ installed, name }) goes with every job, so the queue knows the mode (Reinstall, Downgrade...) at once.
const queueOf = (extra = {}) => { const b = getBackend(); return typeof b.queue === "function" ? (job) => b.queue({ ...extra, ...job }) : null; };
const isPaid = (st) => /(^|,)\s*cydia::commercial\s*(,|$)/.test(st?.tag ?? "");
const versionsHref = (route, id) => deeper(route, token("versions", id));
const go = navGo;

function downloadDeb(url, name) {
  const a = document.createElement("a");
  a.href = getBackend().assetUrl(url);
  a.download = decodeURIComponent(url.split("/").pop() || `${name}.deb`);
  document.body.append(a);
  a.click();
  a.remove();
}

// F30's record of an installed app (as renderApp does for its Install rows). F88: in the jailbreak app too, where
// installRows runs it on the helper's success.
function recordApp(pkg, source, v) {
  const app = pkg.stanza.ipa;
  return () => {
    apps().then((store) => recordInstall(store, { id: app.bundleIdentifier, name: app.name, version: v.version, key: pkg.key,
      source: app.sourceUrl, sourceName: app.sourceName || (source ? displayName(source) : ""), icon: app.iconURL })).catch(() => {});
    keepSource(pkg.preview?.answer); // B823
  };
}

// An action sheet over [{ label, run }]; runs the tapped one.
// B351: the source button of packageActions' sheets (Install / Modify), so they (iOS 26: the anchored menu) come out of it.
let sheetFrom = null;
async function sheet(title, actions) {
  const i = await showActionSheet({ title, from: sheetFrom?.isConnected ? sheetFrom : null, buttons: actions.map((a) => a.label),
    destructive: actions.flatMap((a, j) => (a.red ? [j] : [])), primary: upgradeIndex(actions.map((a) => a.label)) });
  if (i >= 0) actions[i].run();
}

// ---- B330: Install taps straight into the queue; F392: a hold queues quietly -------------------------------------
// A package that isn't installed (the button says Install, not Modify): a tap queues its version and the Confirm
// sheet opens (screens/queue.js, on the queue's add). Modify's tap opens its sheet (packageActions). An app's Install
// already installs on a tap; Add to App, a paid package (its Purchase steps) and the website (no install queue) keep
// the options on a tap.

// Whether the page's button is Install for an apt package: no Modify, no app, no Add to App.
export function installNoModify(page, { mode = detectMode() } = {}) {
  const st = page?.pkg?.stanza;
  if (!st || st.kind === "ipa" || isSideloadTweak(st, mode)) return false;
  return !installedOf(page.history) && !pageQueued(page); // B447: queued: Modify, its sheet has Clear
}

// The tap. -> "queued" (Confirm opens) or "options" (packageActions ran), or null for a page gone.
// `queue`: the install queue's add (undefined: the backend's; null: none, as on the website).
export async function installTap(route, button, { pages = packagePages, mode = detectMode(), queue = undefined,
  paidState = (box) => paidStateOf(box), options = packageActions, tv = tvInstall, win = globalThis, storage = undefined, open = undefined } = {}) {
  const page = pages.get(format(route));
  if (!page || !page.body.isConnected) return null;
  if (page.pkg.preview?.canister) return canisterTap(page); // F611: Add Source's sheet, as Other Sources' row had
  if (openInApp(page, { mode, win, storage, open })) return "opened"; // B680b: a shared link on an iPhone browser: the app, no Add Source
  if (tvOnlyPage(page, mode)) { await tv(page.pkg, page.history); return "tv"; } // F612d
  if (!(await settlePreview(page.pkg))) return null; // F495: Add Source first, for a source not added yet
  if (installNoModify(page, { mode })) {
    const { id, pkg } = page;
    const q = queue === undefined ? queueOf({ installed: null, name: pkg.row?.name }) : queue;
    // A paid check that fails counts as paid: the options sheet, never a queue that skips the purchase.
    const paid = isPaid(pkg.stanza) && await Promise.resolve().then(() => paidState(page.payBox)).catch(() => true);
    if (q && !paid) {
      if (!page.body.isConnected) return null;
      await q({ op: "install", id, version: pkg.stanza.version });
      return "queued";
    }
  }
  await options(route, button);
  return "options";
}

// F392: the hold. It queues what a row's left swipe would, Install or an upgrade, quietly (no Confirm) with the undo bar,
// for a package and an app alike. Anything else (installed and up to date, queued already, a paid package, Add to App,
// the website: no queue) opens the page's usual menu. -> "queued", "options" (packageActions ran), or null: a page gone,
// or Cancel on F249's original-app question.
// `queue`: the install queue (undefined: installQueue where the backend has one; null: none, as on the website).
export async function installHold(route, button, { pages = packagePages, mode = detectMode(), options = packageActions, queue = undefined,
  appState = holdAppState, appJobs = appQueue, undo = showUndoBar, check = queueOriginalCheck, quiet: quietAdd = true, addApp = queueApp,
  tv = tvInstall, win = globalThis, storage = undefined, open = undefined } = {}) {
  // B580: `quiet: false` (the blue Upgrade / Re-sign tap) adds the job the normal way, so Confirm opens, and shows no undo bar.
  const quietOpt = quietAdd ? { quiet: true } : undefined;
  if (!quietAdd) undo = () => {};
  // B599: the sideload build's app queue opens no Confirm on an add (queueApp does); the jailbreak's listener does.
  const addTo = (jobs, job, sideload) => (!quietAdd && sideload ? addApp(job, { queue: jobs }) : jobs.add(job, quietOpt));
  const page = pages.get(format(route));
  if (!page || !page.body.isConnected) return null;
  if (page.pkg.preview?.canister) return canisterTap(page); // F611
  if (openInApp(page, { mode, win, storage, open })) return "opened"; // B680b
  if (tvOnlyPage(page, mode)) { await tv(page.pkg, page.history); return "tv"; } // F612d
  if (!(await settlePreview(page.pkg))) return null; // F495
  const { id, pkg } = page;
  const st = pkg.stanza;
  const usual = async () => { await options(route, button); return "options"; };
  const queues = (a) => a?.kind === "add" && a.label !== "Reinstall";
  if (st.kind === "ipa" && appResignJob(page.body)) { // F507: the blue Re-sign queues the re-sign, quietly
    const job = appResignJob(page.body);
    const prev = appJobs.get(job.id);
    addTo(appJobs, job, mode === "sideload");
    markHintSeen();
    undo({ message: `Re-sign ${job.name} queued.`, onUndo: () => restoreApp(job.id, prev, { quiet: true, queue: appJobs }) });
    return "queued";
  }
  if (st.kind === "ipa") {
    const state = st.ipa ? await appState(page) : null;
    const item = { ...pkg.row, id: pkg.row?.id ?? id, kind: "ipa" };
    const action = state ? rowSwipeAction(item, state) : null;
    if (!queues(action)) return usual();
    const job = state.jbApps ? action.job : await appRowQueueJob(action.job, state.installed, { check }); // F249
    if (!job || !page.body.isConnected) return null;
    const prev = appJobs.get(state.id);
    if (state.held) cancelHeldForget(st.ipa.bundleIdentifier); // B372
    addTo(appJobs, job, !state.jbApps);
    markHintSeen();
    undo({ message: swipeMessage(action, job.name || pkg.row?.name || id, prev), onUndo: () => restoreApp(state.id, prev, { quiet: true, queue: appJobs }) });
    return "queued";
  }
  const q = queue === undefined ? (queueOf() ? installQueue : null) : queue;
  if (!q || isPaid(st) || isSideloadTweak(st, mode)) return usual();
  const installed = installedOf(page.history);
  const newest = installed ? page.history.versions.find((v) => v.keys.length)?.version ?? null : st.version || null;
  const action = rowSwipeAction({ id, kind: "apt" }, { queue: true, installed, newest, queued: Boolean(q.get(id)) });
  if (!queues(action)) return usual();
  const name = pkg.row?.name ?? id;
  q.add({ ...action.job, installed, name }, quietOpt);
  markHintSeen();
  undo({ message: swipeMessage(action, name), onUndo: () => q.restore(id, null) });
  return "queued";
}

// The app page's state for its hold: its row's swipe's (appRowState, jbAppRowState), with the page's own package and
// source. An app this app signed is installed even with no record of it (B358); a held forget reads as not installed
// (B372). null on the website.
async function holdAppState({ pkg, source }) {
  const bid = pkg.stanza.ipa.bundleIdentifier;
  if (jbAppQueue()) {
    let rec = null;
    try { rec = (await (await apps()).all()).find((r) => r?.id === bid) ?? null; } catch { rec = null; }
    const st = jailbreakAppRowState(pkg.row, { pkg, rec, source: source ? displayName(source) : null });
    return { jbApps: true, ...st, queued: Boolean(appQueue.get(st.id)) };
  }
  if (queueKind() !== "apps") return null;
  const r = await rowAppJob(pkg, source).catch(() => null);
  if (!r) return null;
  const held = forgetHeld(bid);
  const signed = held ? null : await signedRecordOf(bid).catch(() => null);
  const id = r.job?.id || bid;
  return { apps: true, id, job: r.job, installed: held ? null : r.installed ?? (signed ? signed.version || "" : null), newest: r.newest, held,
    queued: Boolean(appQueue.get(id) || (signed?.bundleId && appQueue.get(signed.bundleId))) };
}

async function packageActions(route, button) {
  sheetFrom = button ?? null;
  const page = packagePages.get(format(route));
  if (!page || !page.body.isConnected) return;
  const { id, pkg, source, history } = page;
  const st = pkg.stanza;
  if (isSideloadTweak(st)) return tapAddToApp(route, st); // F302, F401
  const many = (history?.versions.length ?? 0) > 1;
  const actions = [];
  if (st.kind === "ipa" && st.ipa) {
    const v = st.ipa.versions[0];
    // F80: Install / Upgrade / Reinstall queue the app and open Confirm; Modify while it's queued (altstore.js).
    if (await appPageAction(pkg, source)) return;
    // I5: in the sideload app Install signs this app on the phone and installs it.
    if (await signIfReady(st.ipa, v, recordApp(pkg, source, v))) return;
    // Install at the top right installs: the first row (the source's signed link, or the jailbreak). Download IPA and
    // older versions are on the page, not in a menu in between. On the website the first row is Install (F92: the
    // certificate alert until F93's browser signing).
    const rowsOf = (ver) => installRows(ver, st.ipa.sourceUrl, undefined, recordApp(pkg, source, ver), undefined, st.ipa.name,
      { bundleId: appBundleId(st.ipa, pkg.row?.id ?? id), iconUrl: st.ipa.iconURL, builds: sameBuilds(st.ipa.versions, ver),
        handedOff: () => keepSource(pkg.preview?.answer) });
    // B69: in the jailbreak app Modify (an installed app) opens Cydia's sheet; Install keeps its one tap below.
    // B71a: where the app queue runs through the helper, Modify's Upgrade / Reinstall / Downgrade / Remove queue it (Confirm
    // opens, as a package's Modify), Clear first while it's queued; a queued app not installed gets Clear alone.
    const jbq = jbAppQueue() ? jbModifyQueue(pkg, source) : null;
    if (ipaInstallAvailable() && await jailbreakModify(pkg, { install: (ver) => rowsOf(ver).rows[0]?.onClick(),
      history: many ? () => go(versionsHref(route, id)) : null, ...(jbq ?? {}) })) return;
    const qid = st.ipa.bundleIdentifier || id;
    if (jbq && appQueue.get(qid)) return sheet(st.ipa.name || "", [{ label: "Clear", run: () => appQueue.clear(qid) }]);
    // F255: Install (not installed) queues it there too and Confirm opens, as a row's Install does; an app with no IPA
    // the helper can install (a source-signed link) keeps the first row's one tap below.
    if (jbq && appJob(pkg, { version: v?.version ?? null })) return jbq.install(v);
    const { rows, options } = rowsOf(v);
    if (rows[0] && rows[0].label !== "Download IPA") return rows[0].onClick();
    for (const r of rows) actions.push({ label: r.label, run: r.onClick });
    if (many) actions.push({ label: "Version", run: () => go(versionsHref(route, id)) });
    return sheet(options.itms ? "" : "Download IPA keeps the file.", actions);
  }
  const installed = installedOf(history);
  const queue = queueOf({ installed, name: pkg.row?.name });
  // B11: apt can't fetch a paid package its vendor sells, so the sheet offers the Purchase group's step instead.
  const paid = queue ? await paidStateOf(page.payBox) : null;
  if (paid) {
    if (!page.body.isConnected) return;
    const { actions: paidSheet, title } = paidActions(paid, { id: st.package || id, version: st.version, installed, queue,
      queued: !!installQueue.get(st.package || id) });
    return sheet(title, paidSheet);
  }
  const older = installed ? history.versions.filter((v) => v.keys.length && compareVersions(v.version, installed) < 0) : [];
  // Cydia's first action on a queued package: Clear (N4).
  const queuedNow = Boolean(queue && installQueue.get(st.package || id));
  if (queuedNow) actions.push({ label: "Clear", red: true, run: () => installQueue.clear(st.package || id) });
  if (queue) {
    if (installed) {
      // Cydia's order: Upgrade or Reinstall (only what a source can download), then Remove, then Downgrade.
      const newest = history.versions.find((v) => v.keys.length);
      if (newest && compareVersions(newest.version, installed) > 0) actions.push({ label: "Upgrade", run: () => queue({ op: "install", id, version: newest.version }) });
      if (history.versions.some((v) => v.installed && v.keys.length)) actions.push({ label: "Reinstall", run: () => queue({ op: "install", id, version: installed }) });
      // B69: Ignore Upgrades (the Installed Package switch, Settings' Ignored Upgrades) while a newer one is out
      const ignore = ignoreAction(st.package || id, Boolean(newest && compareVersions(newest.version, installed) > 0));
      if (ignore) actions.push(ignore);
      const ignoreVer = ignoreVersionAction(st.package || id, { installed, newest: newest?.version ?? null }); // F281
      if (ignoreVer) actions.push(ignoreVer);
      if ((st.package || id) !== PACKAGE) actions.push({ label: "Remove", run: () => queue({ op: "remove", id }) }); // B71: never itself
      if (older.length) actions.push({ label: "Downgrade", run: () => sheet("", older.map((v) => ({ label: v.version, run: () => queue({ op: "install", id, version: v.version }) }))) });
    } else if (!queuedNow) { // B447: queued: Clear gives Install back
      actions.push({ label: "Install", run: () => queue({ op: "install", id, version: st.version }) });
    }
  } else if (installed && older.length) {
    actions.push({ label: "Downgrade", run: () => go(versionsHref(route, id)) });
  }
  if (many && !(installed && older.length)) actions.push({ label: "Other Versions", run: () => go(versionsHref(route, id)) });
  // The website: a jailbroken phone's iFizBox installs it with apt (ifizbox://package, websign-gate.js), so nobody has to
  // download a .deb (user 2026-11-18); Download .deb stays below for other package managers.
  if (getBackend().kind === "http" && (st.package || id)) {
    actions.push({ label: `Install in ${NAME}`, run: () => import("../websign-gate.js").then((g) => { location.href = g.packageLink(st.package || id); }) });
  }
  if (st.debUrl && getBackend().kind === "http" && !isPaid(st)) actions.push({ label: "Download .deb", run: () => downloadDeb(st.debUrl, st.package) });
  // F102: Add to Wish List while it isn't installed; Remove from Wish List whenever it is on the list.
  const wishId = st.package || id;
  if (!installed || wishlist().has(wishId)) actions.push({ label: wishLabel(wishlist().has(wishId)), run: () => wishlist().set(wishId, !wishlist().has(wishId)) });
  const title = queue ? "" : getBackend().kind === "http"
    ? `Packages install on the iPhone, from ${NAME}'s jailbreak app or another package manager.`
    : `Installing from ${NAME} comes with its install queue, which this build doesn't have yet.`;
  return sheet(title, actions);
}

// B69: Modify's Ignore Upgrades for an installed package: offered while an upgrade is out, Stop Ignoring Upgrades once
// it's ignored (a dpkg hold in the app, core/settings.js holds). Null when neither applies.
export function ignoreAction(id, upgrade, holds = settings.holds) {
  if (holds.has(id)) return { label: "Stop Ignoring Upgrades", run: () => holds.set(id, false) };
  return upgrade ? { label: "Ignore Upgrades", red: true, run: () => holds.set(id, true) } : null;
}

// F281: Modify's Ignore This Version for an installed package while an upgrade is out and it isn't ignored whole
// (holds), Stop Ignoring This Version while the version on offer is the ignored one. Null when neither applies.
export function ignoreVersionAction(id, { installed = null, newest = null } = {}, { holds = settings.holds, iv = settings.ignoredVersions } = {}) {
  const label = ignoreVersionLabel({ installed, newest, ignored: iv.get(id), held: holds.has(id) });
  if (!label) return null;
  return { label, red: label === IGNORE_VERSION, run: () => iv.set(id, versionToStore(label, newest)) };
}

// F281: the row hold menu's Ignore This Version for an upgrade row in Changes (Available Upgrades: its `version` is
// the one on offer, `installed` the one there), or Stop Ignoring This Version on a row Ignore This Version filed under
// Ignored Upgrades (`ignoredVersion`). [] for any other row.
export function versionRowItems(item, { holds = settings.holds, blocked = settings.blocked, iv = settings.ignoredVersions } = {}) {
  if (!item?.id || item.change !== "upgrade" || !item.version || !item.installed) return [];
  if (!item.ignoredVersion && (holds.has(item.id) || blocked?.has?.(item.id))) return [];
  const kind = { dpkg: !item.remembered }; // B412: an app's bundle ID is exact
  const label = ignoreVersionLabel({ installed: item.installed, newest: item.version, ignored: iv.get(item.id, kind) });
  return label ? [{ label, onClick: () => iv.set(item.id, versionToStore(label, item.version), kind) }] : [];
}
// The hold menu's entries with versionRowItems' put in before Share.
function withVersionRowItems(entries, item) {
  const extra = versionRowItems(item);
  if (!extra.length) return entries;
  const at = entries.findIndex((e) => e.label === "Share");
  return at < 0 ? [...entries, ...extra] : [...entries.slice(0, at), ...extra, ...entries.slice(at)];
}

// B11: the nav bar sheet of a paid package its vendor sells, in the app (`paid`: extras.js paidNav). Not installed:
// the Purchase group's step (Sign In, Buy, Download & Install). Installed: Upgrade or Reinstall through Download &
// Install (it fetches the page's version, `version`) once bought, and Remove through the queue; no Downgrade, since
// the vendor only hands out the current deb. Add to / Remove from Wish List as for any package.
export function paidActions(paid, { id, version, installed, queue, queued = false, wish = wishlist() }) {
  const actions = [];
  if (queued) actions.push({ label: "Clear", red: true, run: () => installQueue.clear(id) });
  if (installed) {
    if (paid.install && version && compareVersions(version, installed) > 0) actions.push({ label: "Upgrade", run: paid.install });
    else if (paid.install && version === installed) actions.push({ label: "Reinstall", run: paid.install });
    actions.push({ label: "Remove", run: () => queue({ op: "remove", id }) });
  } else {
    actions.push(...paid.actions);
  }
  if (!installed || wish.has(id)) actions.push({ label: wishLabel(wish.has(id)), run: () => wish.set(id, !wish.has(id)) });
  return { actions, title: installed && paid.install ? "" : paid.note ?? "" };
}

// I5: in the sideload app, sign `v` on the phone and install it when the version has an IPA. True when signing took
// over (whatever its outcome: errors are shown in an alert). False elsewhere: nothing else signs (F89).
async function signIfReady(app, v, record) {
  const { download: url, livecontainer } = installOptions(v, app.sourceUrl);
  if (livecontainer) return false; // F643: the Install row hands it to LiveContainer
  // F75: Install goes straight to signAndInstall, which opens the Signing walkthrough at the missing step when the
  // certificate or the server isn't there yet (no sheet first, no alert)
  if (!url || !localSigning()) return false;
  await signAndInstall({ url, name: app.name, bundleId: app.bundleIdentifier || null, ...listedOf({ url, version: v?.version, size: v?.size }), onInstalled: () => record?.() }); // F400; F243: the original-app check
  return true;
}

// One version's cell: version (and build), its tags, a line under it (the date, size and iOS, or the sources), release
// notes. F392: one that can be installed is a button with the chevron; an installed one that can't says INSTALLED,
// greyed as More Sources' ADDED. Long notes fold under their own Show More row.
export function versionCell({ label, tags = [], sub = null, notes = null, onClick = null, unavailable = false, installed = false }) {
  const li = el("li", "cell version-row");
  if (unavailable) li.classList.add("unavailable");
  const inner = el(onClick ? "button" : "div", "cell-inner");
  if (onClick) { inner.type = "button"; inner.classList.add("version-go", "chevron"); inner.addEventListener("click", (e) => oneAtATime(inner, async () => onClick(e))); }
  const top = el("div", "version-top");
  top.append(el("span", "cell-label", label));
  for (const t of installed && onClick ? [...tags, "Installed"] : tags) top.append(el("span", "version-tag", t));
  inner.append(top);
  if (sub) inner.append(el("span", "version-sub", sub));
  if (notes) inner.append(el("p", "version-notes", notes));
  li.append(inner);
  if (installed && !onClick) {
    loadStyle("myipas.css"); // .price-btn
    li.classList.add("has-mark");
    const mark = el("span", "price-btn version-mark", "INSTALLED");
    mark.classList.add("added"); // a state of the price button, so the eras' own .added draws it
    li.append(mark);
  }
  if (notes && estimateLines(notes) > NOTE_LINES) foldNotes(li, inner.querySelector(".version-notes"));
  return li;
}
// "iOS 17.4 or later" on a version's line
const shortRange = (range) => (range ? range.replace(/ or later$/, "+") : range);

// An AltStore version's line: its date, size and iOS range, "Needs" it when this iPhone can't run it. B514a: a tvOS
// build says its tvOS range in full and needs nothing: no iOS version runs it.
export function versionSub(v) {
  const os = v.platform === "tvos" ? osRange(v)
    : v.runs ? shortRange(osRange(v)) : `Needs ${shortRange(osRange(v)) ?? "another iOS version"}`;
  return [formatDate(v.date), formatSize(v.size), os].filter(Boolean).join(" · ") || null;
}

// A version's notes: their first lines with Show More under them, as Permissions' row (altstore.css .perm-more), which
// opens them in place (description.js growOpen: what's below slides) and becomes Show Less. The length only guesses
// (estimateLines): once laid out, notes that fit their three lines lose the row, which would open nothing (B515).
const NOTE_LINES = 3;
function foldNotes(li, box) {
  const more = el("button", "cell-inner");
  more.type = "button";
  const label = el("span", "cell-label");
  more.append(label);
  const wrap = el("div", "perm-more version-more");
  wrap.append(more);
  const fold = (on) => { box.classList.toggle("folded", on); wrap.classList.toggle("up", !on); label.textContent = on ? "Show More" : "Show Less"; };
  fold(true);
  more.addEventListener("click", () => {
    if (box.classList.contains("folded")) return growOpen(box, () => fold(false));
    endGrow(box);
    slideChange(li, () => fold(true));
  });
  li.append(wrap);
  if (typeof ResizeObserver !== "function") return;
  // Reports the first real size, however late the page is shown.
  const laidOut = new ResizeObserver(() => {
    if (!box.clientHeight) return;
    laidOut.disconnect();
    if (!box.classList.contains("folded") || box.scrollHeight > box.clientHeight + 1) return;
    box.classList.remove("folded");
    wrap.remove();
  });
  laidOut.observe(box);
}

// The title of a Version History version's sheet (altstore.js installRows' rows). The sideloader line only fits when
// no row installs it here: an Install (iFizBox signs it with your certificate, the jailbreak installs it, the website
// signs it, or the source's own signed link) or a Custom Install says otherwise, so the name and version stand alone.
export function versionSheetTitle(name, version, rows, options = {}) {
  const title = `${name} ${version}`;
  const installsHere = options.itms || rows.some((r) => r.label !== "Download IPA");
  return installsHere ? title : `${title}\nA sideloader signs it on the iPhone with your Apple ID.`;
}

function versionsGroup(cells, footer) {
  const g = el("div", "group");
  const ul = el("ul", "table grouped versions");
  ul.append(...cells);
  g.append(ul);
  if (footer) g.append(el("p", "group-footer", footer));
  return g;
}

// The Version page (F29's Version History). APT: every version any source offers, newest first, with the sources that carry it;
// tapping one offers installing it (N4's queue: Downgrade) or, on the site, its .deb. AltStore: every versions[]
// entry with its date, size, iOS range and notes; one this iPhone runs installs from its own row when it has an
// IPA (or a signed link); the others are greyed.
async function renderVersions(body, route, key, id) {
  body.append(placeholder("page"));
  const read = async () => { // B568: more versions appear as their sources land
    const [history, pkg] = await Promise.all([catalog.partial.history(id, key), catalog.partial.package(id, key)]);
    return { history, pkg };
  };
  let turn = 0;
  try {
    await catalog.live(read, async (got) => {
      const mine = ++turn;
      const sources = await getBackend().sources();
      if (mine === turn) await paintVersions(body, route, key, id, { ...got, sources });
    }, { has: ({ history, pkg }) => Boolean(history && pkg), alive: () => body.isConnected });
  } catch (e) {
    body.replaceChildren(note(e.message));
  }
}

async function paintVersions(body, route, key, id, { history, pkg, sources }) {
  if (!history || !pkg) {
    body.replaceChildren(grouped([{ rows: [{ label: "Package not found" }], footer: id }]));
    return;
  }
  const sourceLabel = (k) => { const s = sources.find((x) => x.key === k); return s ? displayName(s) : k; };
  body.replaceChildren();
  if (history.kind === "ipa") {
    const source = sources.find((s) => s.key === history.key);
    const mine = await appVersionInstalled(pkg.stanza.ipa ?? { bundleIdentifier: history.id }, { key: history.key }); // B483: this source's only
    if (!body.isConnected) return;
    const on = mine ? history.versions.find((v) => v.version === mine) : null; // the newest entry of that version
    const forPhone = new Set(phoneBuilds(history.versions, pkg.row.tvos === true).map((x) => x.downloadURL));
    const buildNames = versionBuildLabels(history.versions); // F649a: rows of one version's builds, told apart
    const rowLabel = (v, build) => `Version ${v.version}${v.buildVersion ? ` (${v.buildVersion})` : ""}${build ? ` · ${build}` : ""}`;
    const cells = history.versions.map((v) => {
      const can = v.runs && v.installable;
      const buildName = buildNames.get(v.downloadURL);
      // F612d: a tvOS build goes to an Apple TV, never the iPhone (the sideload build)
      const forTv = detectMode() === "sideload" && Boolean(v.downloadURL) && !forPhone.has(v.downloadURL);
      const cell = versionCell({
        label: rowLabel(v, buildName),
        tags: v.candidate ? ["Latest"] : v.fromGithub ? ["GitHub"] : [],
        // F650: a build the source left out is tagged, and named by the file that tells it from the source's (first: the line is cut off)
        sub: v.fromGithub ? [githubDownload(v.downloadURL)?.file, versionSub(v)].filter(Boolean).join(" · ") : versionSub(v),
        notes: v.localizedDescription || null,
        unavailable: !can && !forTv, installed: v === on,
        onClick: forTv ? () => tvInstall(pkg, history, v).catch(() => {}) : can ? async () => {
          if (!(await settlePreview(pkg))) return; // B823
          const record = recordApp(pkg, source, v);
          // F85: Install and Custom Install go through the queue (Confirm) like the app page's (F84): that version's job.
          // Where Custom Install is on offer (the sideload app) the sheet comes first so it can be picked; elsewhere a
          // tap queues the version, or (no queue: the jailbreak build, no certificate) does what it did before.
          const queued = detectMode() !== "jailbreak";
          const queue = queued ? () => appPageAction(pkg, source, { version: v.version, url: v.downloadURL }) : null; // B514b: this row's build
          const customize = queued ? (o) => appPageCustom(pkg, source, o, { version: v.version }) : null;
          const customOffered = localSigning() && !ipaInstallAvailable();
          if (queue && !customOffered && await queue()) return;
          if (!customOffered && await signIfReady(pkg.stanza.ipa ?? { name: history.name, sourceUrl: history.sourceUrl }, v, record)) return;
          const { rows, options } = installRows(v, history.sourceUrl, undefined, record, queue, history.name,
            { ...(customize ? { customize } : {}), bundleId: appBundleId(pkg.stanza.ipa, history.id), handedOff: () => keepSource(pkg.preview?.answer) });
          sheet(versionSheetTitle(history.name, v.version, rows, options),
            rows.map((r) => ({ label: r.label, run: r.onClick })));
        } : null,
      });
      if (buildName) cell.querySelector(".version-top .cell-label").classList.add("build");
      return cell;
    });
    const off = history.versions.filter((v) => !(v.runs && v.installable)).length;
    const extra = history.versions.some((v) => v.fromGithub) ? " Those marked GitHub are from its GitHub releases: the source doesn't list them." : "";
    // F649a: the builds' IPAs not read yet (the newest dozen), then their rows are named again as the sheet would
    const unread = [...buildNames.keys()].filter((u) => !deviceInfo(u)).slice(0, 12);
    if (unread.length) readBuilds(unread, { show: 1e9 }).then((got) => {
      const named = versionBuildLabels(history.versions, (u) => got.get(u) ?? deviceInfo(u));
      history.versions.forEach((v, i) => {
        if (buildNames.has(v.downloadURL)) cells[i].querySelector(".version-top .cell-label").textContent = rowLabel(v, named.get(v.downloadURL));
      });
    }).catch(() => {});
    body.append(versionsGroup(cells, `Every version ${history.name}'s source lists.${extra}${off ? " Greyed ones don't run on this iPhone or have no download." : ""}`));
    return;
  }
  const st = pkg.stanza;
  const site = getBackend().kind === "http";
  const installed = installedOf(history);
  const queue = queueOf({ installed, name: history.name });
  // B11: a paid package its vendor sells only installs through its page's Download & Install, never apt.
  const vendorPaid = queue && isPaid(st) ? await soldByVendor(st, sources.find((s) => s.key === pkg.key)) : false;
  const cells = history.versions.map((v) => {
    const tags = [];
    if (v.candidate) tags.push("Latest");
    const actions = [];
    if (queue && !vendorPaid && v.keys.length) {
      const label = v.version === installed ? "Reinstall" : installed && compareVersions(v.version, installed) < 0 ? "Downgrade" : "Install";
      actions.push({ label, run: () => queue({ op: "install", id, version: v.version }) });
    }
    if (site && v.debUrl && !isPaid(st)) actions.push({ label: "Download .deb", run: () => downloadDeb(v.debUrl, id) });
    return versionCell({
      label: v.version, tags,
      sub: [formatSize(v.size), v.keys.length ? v.keys.map(sourceLabel).join(", ") : "No source offers it any more"].filter(Boolean).join(" · "),
      unavailable: !v.keys.length, installed: v.installed,
      onClick: actions.length ? () => sheet(`${history.name} ${v.version}`, actions) : null,
    });
  });
  const how = vendorPaid ? "It's sold by its source: install it with Download & Install on its page." : queue ? "Tap one to install it." : site ? "Tap one for its .deb. Installing an older one is Downgrade, in the jailbreak app." : "Installing an older one is Downgrade, which comes with the install queue.";
  body.append(versionsGroup(cells, `Every version of ${history.name} your sources offer. ${how}`));
}

// The nav bar's right button on this page (Install / Modify): its page handle's (F76: not the Share icon).
function setRightLabel(body, label) {
  const b = handleOf(body)?.rightButton();
  if (b && b.textContent !== label) b.textContent = label;
  if (b) decorateUpgrade(body, b);
}

// F504: an installed package with an update (apt only) shows a blue Upgrade in the nav bar: one tap queues the
// upgrade (installHold), and Modify shrinks to a gear icon button left of it that opens the usual Modify sheet.
// No update: plain Modify as before; not installed: Install.
const pageOfBody = (body) => [...packagePages.values()].find((p) => p.body === body);
export function upgradeShown(page) {
  if (page?.pkg?.stanza.kind === "ipa") return appUpgradeOn(page.body) || Boolean(appResignJob(page.body)); // F505: an app's page says so (altstore.js)
  const vs = page?.history?.versions;
  if (!vs || page.pkg.stanza.kind === "ipa" || isSideloadTweak(page.pkg.stanza) || isPaid(page.pkg.stanza) || pageQueued(page)) return false;
  const inst = vs.findIndex((v) => v.installed), newest = vs.findIndex((v) => v.keys.length);
  return inst >= 0 && newest >= 0 && newest < inst;
}
function decorateUpgrade(body, b) {
  const page = pageOfBody(body);
  const right = b.parentElement;
  right?.querySelector(":scope > [data-nav-icon='modify']")?.remove();
  handleOf(body)?.item?.classList.remove("has-nav-icon");
  b.classList.remove("done", "nav-after-icon");
  if (b.textContent === "Upgrade" || b.textContent === "Re-sign") b.textContent = "Modify";
  const resign = Boolean(appResignJob(body)); // F507
  if (!(upgradeShown(page) || appUpgradeOn(body) || resign) || b.textContent !== "Modify") return;
  b.textContent = resign ? "Re-sign" : "Upgrade";
  b.classList.add("done");
  const x = el("button", "bar-button modify-icon-button");
  x.type = "button";
  x.setAttribute("aria-label", "Modify");
  x.addEventListener("click", (e) => { e.stopPropagation(); const p = pageOfBody(body); if (p) oneTap(x, () => packageActions(p.route, x)).catch(() => {}); else navHooks.gear?.(body, x); });
  addNavIcon(body, x, "modify");
}
navHooks.decorate = decorateUpgrade; // F505: an app page's nav bar (altstore.js) draws the same Upgrade and gear

// F87: in the jailbreak app, an app iFizBox remembers (core/installed.js) at the version on the phone, with I4's note
// where that isn't the one it remembered ("Installed: 1.6 (iFizBox remembered 1.5)", "Not installed (...)").
// Null when iFizBox doesn't remember the app.
async function installedAppGroup(id, { records = () => rememberedApps({ mode: "jailbreak" }) } = {}) {
  let rec;
  try { rec = (await records()).find((r) => r?.id === id && !r.self); } catch { return null; }
  return rec ? grouped([installedAppSection(rec)]) : null;
}

export function installedAppSection(rec) {
  const version = rec.actual === null ? "Not Installed" : rec.version || "Unknown";
  return { header: "Installed App", rows: [{ label: "Version", detail: version }], footer: rec.note || null };
}

// F314: Installed Package in the iOS 6 hint style (AGENTS.md, Hints): Version alone (a status row, no footer), then
// each switch in a group of its own with its own footer. `dpkgHeld`: a hold set on the phone (the site's uploaded
// status file), shown and not switchable, so its footer says what holds it and where to change it.
export const IGNORE_UPGRADES_FOOTER = "Leaves this package out of Upgrade All.";
export const DPKG_HELD_FOOTER = "Held on the phone, so Upgrade All leaves it out. Release the hold there to change it.";
export const AUTO_UPDATE_FOOTER = "Installs its updates by itself.";
export function installedSections({ version, dpkgHeld = false, mark = false }) {
  return [
    { header: "Installed Package", rows: [{ label: "Version", detail: version }] },
    { rows: [{ label: "Ignore Upgrades", detail: dpkgHeld ? "Held by dpkg" : null }],
      footer: dpkgHeld ? DPKG_HELD_FOOTER : IGNORE_UPGRADES_FOOTER },
    ...(mark ? [{ rows: [{ label: AUTO_MARK_LABEL }], footer: AUTO_UPDATE_FOOTER }] : []),
  ];
}

// F314: a paid package on the site: no Download .deb (the repo refuses the proxy), the row greyed with the footer
// saying where it installs instead. A group of its own with a row, so its hint isn't glued to the footer under it.
export const PAID_DEB_FOOTER = "A paid package: buy and install it from a package manager on the phone.";
export const paidDebSection = () => ({ rows: [{ label: "Download .deb", detail: "Paid", cls: "deb-paid" }], footer: PAID_DEB_FOOTER });

// Installed Package (F7, Cydia's Installed Details): the version on the device and the Ignore Upgrades switch
// (Settings' Ignored Upgrades; in the app a dpkg hold, core/settings.js holds). Null when it isn't installed.
// F350: `version: false` leaves out the Installed Package / Version group (Change Package Settings: the switches only).
async function installedGroup(id, { version = true } = {}) {
  let rows;
  try { rows = await catalog.partial.installed(); } catch { return null; }
  const p = rows?.find((r) => sameId(r.id, id));
  if (!p) return null;
  // On the site a hold in the uploaded status file is dpkg's, set on the phone: shown, not switchable here.
  const dpkgHeld = p.held && catalog.statusSource() !== "native";
  const mark = autoMarkShown(settings); // F70: Update Automatically, for Only Packages I Mark
  const frag = grouped(installedSections({ version: p.version, dpkgHeld, mark }).slice(version ? 0 : 1));
  const at = version ? 1 : 0; // the Ignore Upgrades cell
  if (!dpkgHeld) {
    // grouped() draws plain rows; the switch goes into its cell afterwards, as on the Settings tab.
    const cell = frag.querySelectorAll(".cell-inner")[at];
    cell.append(createSwitch({ label: "Ignore Upgrades", checked: settings.holds.has(id), onToggle: (on) => { settings.holds.set(id, on); } }));
    cell.classList.add("has-switch");
  }
  if (mark) {
    const cell = frag.querySelectorAll(".cell-inner")[at + 1];
    cell.append(createSwitch({ label: AUTO_MARK_LABEL, checked: settings.autoMarked.has(id), onToggle: (on) => { settings.autoMarked.set(id, on); } }));
    cell.classList.add("has-switch");
  }
  return frag;
}

// F18: the package's dependency problems (core/deps.js explain), each sentence in a cell of its own with its
// action under it: Add <source>, Remove <package> (through N4's queue where the backend has one, else its page),
// Open <package>, or Settings' iOS Version. The firmware explanation goes in the footer.
function depProblemsGroup(report, route, ctx) {
  const frag = document.createDocumentFragment();
  const blocking = report.problems.some((p) => p.blocking);
  report.problems.forEach((p, i) => {
    const g = el("div", "group deps-problem");
    if (i === 0) g.append(el("h2", "group-header", blocking ? "Can't Install Yet" : "Before Installing"));
    // One table: the sentence in a wrapping cell, the action row under it.
    const row = depActionRow(p, route, ctx);
    const ul = row ? grouped([{ rows: [row] }]).firstElementChild.querySelector("ul") : el("ul", "table grouped");
    const li = el("li", "cell");
    li.append(el("div", "pkg-description", p.sentence));
    ul.prepend(li);
    g.append(ul);
    if (p.detail) g.append(el("p", "group-footer", p.detail));
    frag.append(g);
  });
  return frag;
}

function depActionRow(p, route, ctx) {
  const a = p.action;
  if (!a) return p.id && p.id !== "firmware" && p.kind !== "missing" ? { label: p.id, href: deeper(route, token("package", p.id)) } : null;
  switch (a.kind) {
    case "open": return { label: a.label, href: deeper(route, token("package", a.id)) };
    case "add-source": return { label: a.label, subtitle: a.url, chevron: true, onClick: () => loadLazy("manage").then((m) => m.addSource(ctx, { url: a.url })) };
    case "settings": return getBackend().kind === "http" ? { label: a.label, href: format(settingsRoute(["iosVersion"])) } : null;
    case "remove": {
      const q = queueOf();
      if (q) return { label: a.label, onClick: () => q({ op: "remove", id: a.id }) };
      return { label: a.label.replace(/^Remove /, "Open "), href: deeper(route, token("package", a.id)) };
    }
    default: return null;
  }
}

function downloadGroup(st) {
  const url = st.debUrl;
  const file = decodeURIComponent(url.split("/").pop() || `${st.package}.deb`);
  const g = grouped([{ rows: [{ label: "Download .deb", subtitle: file, href: getBackend().assetUrl(url), chevron: false }],
    footer: "Fetched through this site, for installing by hand." }]);
  const a = g.querySelector("a.cell-inner");
  a.setAttribute("download", file.endsWith(".deb") ? file : `${file}.deb`);
  a.classList.add("download");
  return g;
}

// `json`: the page's own fetch of it (F181: shared with the stars, What's New and Reviews), else fetched here.
async function loadSileo(slot, url, { fallback, json: fetched = null }) {
  slot.append(spinner("Loading Depiction"));
  try {
    const json = fetched ? await fetched : JSON.parse(await getBackend().text(url));
    if (!json) throw new Error("no depiction");
    const dep = renderSileo(json, { open: (u, title) => openSileoSheet(u, title) });
    const g = el("div", "group");
    const t = el("div", "table grouped dep-card");
    t.append(dep);
    g.append(t);
    slot.replaceChildren(g);
    return json; // F122: its screenshots and links go to the gallery and the Links group
  } catch {
    // A dead or broken JSON depiction: show the description instead, as if there were none.
    slot.replaceChildren();
    if (fallback) slot.append(descriptionGroup(fallback)); // F165
    return null;
  }
}

function openSileoSheet(url, title) {
  const box = el("div", "sheet-scroll grouped page-body");
  box.append(spinner("Loading Depiction"));
  showSheet({ title: title || "Depiction", body: box });
  getBackend().text(url).then((t) => {
    const g = el("div", "group");
    const card = el("div", "table grouped dep-card");
    card.append(renderSileo(JSON.parse(t), { open: openSileoSheet }));
    g.append(card);
    box.replaceChildren(g);
  }).catch((e) => box.replaceChildren(note(e.message)));
}

// HTML depictions open in a sheet, in a sandboxed iframe (docs/cydia.md). The sandbox keeps it off our origin and
// storage but not off the bridge: WebKit shows window.webkit.messageHandlers to every frame, so the app's Bridge.swift
// (fromApp) refuses any call that isn't from the main frame on ifizbox://app. Never add allow-same-origin.
// B365: the page is fetched first (the proxy on the site, the shell in the app), and depictionView picks how it shows,
// so the sheet is never left white: the live page, the page's own HTML with scripts off, or Open in Safari.
export function openHtmlDepiction(url, title, { backend = getBackend(), open = openOutside } = {}) {
  const box = el("div", "sheet-scroll grouped page-body");
  box.append(spinner("Loading Depiction"));
  const sheet = showSheet({ title, body: box });
  const mixed = globalThis.location?.protocol === "https:" && /^http:/i.test(url) && backend.kind === "http";
  const outside = (text) => {
    box.replaceChildren(note(text), grouped([{ rows: [{ label: "Open in Safari", chevron: true, onClick: () => open(url) }] }]));
  };
  const frame = (live, html) => {
    const f = document.createElement("iframe");
    f.className = "depiction-frame";
    f.title = title;
    f.referrerPolicy = "no-referrer";
    f.setAttribute("sandbox", live ? "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
      : "allow-popups allow-popups-to-escape-sandbox");
    if (live) f.src = url; else f.srcdoc = withBase(html, url);
    box.replaceWith(f);
  };
  Promise.resolve().then(() => backend.fetch(url)).then(async (res) => {
    const html = await res.text();
    const headers = backend.kind === "http" ? proxiedFraming(res.headers) : res.headers;
    const view = depictionView({ html, headers, mixed, origin: globalThis.location?.origin });
    if (!box.isConnected) return;
    if (view === "refused") outside(`${hostOf(url)} doesn't let its depiction open inside ${NAME}.`);
    else frame(view === "live", html);
  }).catch((e) => { if (box.isConnected) outside(e?.message || String(e)); });
  return sheet;
}

const openOutside = (url) => window.open(url, "_blank", "noopener"); // LinkOut in the shell, a new tab on the site
const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };

// B365: how a fetched HTML depiction shows.
//   "refused": the host forbids framing (X-Frame-Options, or a CSP frame-ancestors that leaves us out; the app sees
//              the headers, the site reads them from the proxy's X-Upstream-* ones, proxiedFraming), so Open in
//              Safari instead of a white frame;
//   "static":  the page's own HTML in srcdoc with scripts off: an http page on the https site (mixed content), or a
//              page whose scripts can't run in the sandbox's opaque origin anyway (module or crossorigin scripts need
//              CORS, which a host rarely grants origin null: Havoc's Next.js depictions), and that has text to show;
//   "live":    everything else loads from its own URL with scripts on (jQuery-era depictions read location).
export function depictionView({ html = "", headers = null, mixed = false, origin = "" } = {}) {
  if (framingRefused(headers, origin)) return "refused";
  if (mixed) return "static";
  return corsScripts(html) && visibleText(html).length >= 40 ? "static" : "live";
}

const header = (headers, name) => (typeof headers?.get === "function" ? headers.get(name) : headers?.[name]) ?? null;

// X-Frame-Options or CSP frame-ancestors (which wins when both are there) that keep the page out of a frame on
// `origin` (https://ifizbox.com on the site, ifizbox://app in the app; never the depiction's own origin).
export function framingRefused(headers, origin = "") {
  const csp = String(header(headers, "content-security-policy") ?? "");
  // Several policies (comma-joined headers) each have to let us in.
  const ancestors = csp.split(/[,;]/).map((d) => d.trim().split(/\s+/)).filter((d) => d[0]?.toLowerCase() === "frame-ancestors");
  if (ancestors.length) return ancestors.some((d) => !d.slice(1).some((s) => sourceMatches(s, origin)));
  const xfo = String(header(headers, "x-frame-options") ?? "").trim().toLowerCase();
  return xfo !== "" && xfo !== "allowall";
}

// F383: the site's proxy (/api/fetch, worker/src/index.js upstreamFraming) hands the page's framing headers on under
// names of its own, X-Upstream-Frame-Options and X-Upstream-Frame-Ancestors (one comma-separated source list per
// policy); its own Content-Security-Policy is the proxy's, never the page's. Turned back into the page's headers here.
export function proxiedFraming(headers) {
  const out = {};
  const xfo = header(headers, "x-upstream-frame-options");
  if (xfo) out["x-frame-options"] = xfo;
  const lists = header(headers, "x-upstream-frame-ancestors");
  if (lists) out["content-security-policy"] = String(lists).split(",").map((l) => `frame-ancestors ${l.trim()}`).join(", ");
  return out;
}

function sourceMatches(src, origin) {
  const s = src.toLowerCase();
  if (s === "*") return true;
  let o;
  try { o = new URL(origin); } catch { return false; }
  if (/^[a-z][a-z0-9+.-]*:$/.test(s)) return s === o.protocol;
  const m = s.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/);
  if (!m) return false;
  const [, scheme, wild, host, port] = m;
  if (scheme && `${scheme}:` !== o.protocol) return false;
  if (!scheme && o.protocol !== "https:" && o.protocol !== "http:") return false;
  if (port && port !== "*" && port !== o.port) return false;
  return wild ? o.hostname.endsWith(`.${host}`) : o.hostname === host;
}

// Scripts with a src that load in CORS mode: type="module", or a crossorigin attribute.
export const corsScripts = (html) =>
  /<script\b(?=[^>]*\ssrc\s*=)(?=[^>]*\s(type\s*=\s*["']?module["'\s>]|crossorigin(?=[\s=>/])))[^>]*>/i.test(String(html));

// The page's text with its head, scripts, styles and tags taken out: an app shell with nothing in it has none.
export function visibleText(html) {
  return String(html).replace(/<head\b[\s\S]*?<\/head>/gi, " ").replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ").replace(/&[#a-z0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Relative links and images in a proxied depiction resolve against its real URL; links open outside the sheet.
export function withBase(html, url) {
  const base = `<base href="${escapeHtml(url)}" target="_blank">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + base) : base + html;
}

// ---- Browse (F154) -----------------------------------------------------------------------------------------
//
// Home's Browse page, rebuilt from the approved concept (docs/concepts/browse/browse.dc.html): Featured | New | Top 25
// as a segmented control in a bar at the top of the page, as iOS 6 puts one under the nav bar (in the title's place it
// overlapped Back; a title drop-down isn't iOS 6, user 2026-11-18). Featured: the Tweak of the Day card, the Tweak Roulette row, New This Week, Collections, All Categories.
// New: F124's New list; Top 25: F124's Popular, ranked. No horizontal scroller. Placeholders while loading.
// home.js routes browse/ here (and the pages below it: collection:<id>, categories, roulette).

export const BROWSE_FILTERS = [
  { id: "featured", label: "Featured" },
  { id: "new", label: "New" },
  { id: "top", label: "Top 25" },
];
export const browseFilter = (id) => BROWSE_FILTERS.find((f) => f.id === id) ?? BROWSE_FILTERS[0];
export const TOP_LIMIT = 25;
export const WEEK_DAYS = 7;

// The choice and the page on screen. B43: each Browse page keeps its own choice (page.filter), so Back finds it as it
// was left; a Browse page pushed again (from Home or anywhere) opens on Featured (nav/pagestate.js).
const browseHome = { filter: "featured", page: null };
export const browseFilterNow = () => browseHome.filter;
export const isBrowseHome = (route) => route.tab === "home" && route.path.length === 1 && route.path[0] === "browse";
onPageOpen(isBrowseHome, () => { browseHome.filter = BROWSE_FILTERS[0].id; });

// The Browse page's nav bar: "Browse" (also the back button of the pages above it).
export function browseHomeNav() {
  return { title: "Browse" };
}

// The bar at the top of the page: Featured | New | Top 25 (Search's scope bar and segments). F426d: on New and Top 25
// Search's Filter button ends it (listfilter.js); each keeps its own filters and sort while the page lasts.
function filterBar(page) {
  const bar = page.scope?.el ?? el("div", "search-scope browse-scope");
  bar.querySelector(".scope-segments")?.remove();
  bar.prepend(segments(BROWSE_FILTERS.map((f) => f.id), Object.fromEntries(BROWSE_FILTERS.map((f) => [f.id, f.label])),
    page.filter, (id) => setBrowseFilter(id, page)));
  bar.dataset.noslide = ""; // browsescope.js slideBar moves what is in it
  return bar;
}

function scopeOf(page) {
  const { filter: id, body } = page;
  if (id === "featured") return null;
  if (page.scopes[id]) { page.scopes[id].sync(); return page.scopes[id]; } // F617: changed on another list meanwhile
  const scope = page.scopes[id] = listScope({ order: page.view.order, withSegments: false, rows: page.view.all ? () => page.view.all() : null,
    changed: () => { if (page.scope === scope) drawFilterList(page, ++page.turn, true, true); } }); // a closed panel may still say so
  scope.el.classList.add("browse-scope");
  // The panel drops from under the bar, so the bar is brought into place first (packages.css keeps it there).
  scope.el.querySelector(".scope-filter").addEventListener("click", () => { body.scrollTop = 0; });
  return scope;
}

// Shows filter `id` (unknown ids: Featured) on `page` (the last Browse page drawn): it redraws in place, its bar
// showing the choice.
export function setBrowseFilter(id, page = browseHome.page) {
  const f = browseFilter(id);
  browseHome.filter = f.id;
  if (page) {
    page.filter = f.id;
    browseHome.page = page;
    if (page.body.isConnected) drawBrowseHome(page);
  }
  return f.id;
}

// What each filter draws: the rows' source and how they read (browsescope.js newRows, topRows). Top 25 is ranked (rank
// on every row) in its own order.
export function filterView(id, { fresh, popular, refine }) {
  const f = browseFilter(id);
  if (f.id === "new") return { id: "new", ...newRows({ fresh, refine }), ranked: false, order: "Newest",
    empty: "Nothing new lately. Packages your sources add show up here after a refresh." };
  if (f.id === "top") return { id: "top", ...topRows({ popular, refine }, TOP_LIMIT), ranked: true, order: "Popular",
    empty: "Add a source to see what's popular.", footer: "Ranked by rating, then by how many of your sources list each package." };
  return { id: "featured" };
}

// `opts`: { jailbroken, featured: () => rows (the sources' featured packages), headers: rows -> items (New's days) }.
export function renderBrowseHome(body, route, opts = {}) {
  const page = { body, route, turn: 0, list: null, index: null, bar: null, scope: null, scopes: {}, view: null, filter: browseHome.filter, ...opts };
  browseHome.page = page;
  body._browsePage = page;
  // F426d: Show Incompatible (the panel's switch), the iOS version or the Architecture changed: New or Top 25 again.
  const off = settings.onChange((key) => {
    if (!["worksOnMyPhone", "iosVersion", "arch", "device", "listFilters"].includes(key)) return;
    if (!body.isConnected || body._browsePage !== page) { off(); return; }
    if (page.filter === "featured") return;
    if (key === "listFilters") { if (page.scope?.sync()) drawFilterList(page, ++page.turn, true, true); return; } // F617
    if (key === "device") for (const s of Object.values(page.scopes)) s.forget(); // F617
    page.view = viewOf(page);
    drawFilterList(page, ++page.turn, true);
  });
  // F618: App Store answers came in: New or Top 25 loses those rows where it stands.
  const offOutdated = outdated.subscribe(() => {
    if (!body.isConnected || body._browsePage !== page) offOutdated();
    else if (page.filter !== "featured" && page.list && outdated.active()) drawFilterList(page, ++page.turn, true, false, true);
  });
  // B763: App Store ratings came after Top 25 was ordered: ordered again.
  const offRanking = catalog.onRanking(() => {
    if (!body.isConnected || body._browsePage !== page) offRanking();
    else if (page.filter === "top") {
      page.view = viewOf(page); // a view keeps the rows it asked for
      drawFilterList(page, ++page.turn, true, false, true);
    }
  });
  // F628: the same for an unlabeled tvOS build found (New and Top 25).
  const offTv = catalog.onTvFound?.(() => {
    if (!body.isConnected || body._browsePage !== page) offTv();
    else if (page.filter !== "featured") {
      page.view = viewOf(page);
      drawFilterList(page, ++page.turn, true, false, true);
    }
  });
  return drawBrowseHome(page);
}

const viewOf = (page) => filterView(page.filter, { fresh: catalog.partial.fresh, popular: catalog.partial.popular, refine: catalog.partial.refine });

function dropBrowseList(page) {
  page.list?.destroy();
  page.index?.destroy();
  page.list = page.index = null;
}

function drawBrowseHome(page) {
  const turn = ++page.turn;
  page.scope?.close();
  dropBrowseList(page);
  const { body } = page;
  const featured = page.filter === "featured";
  body.classList.toggle("grouped", featured);
  body.classList.toggle("plain", !featured);
  const slide = slideBar(page.bar);
  page.view = viewOf(page);
  page.scope = scopeOf(page);
  page.bar = filterBar(page);
  body.replaceChildren(page.bar);
  body.scrollTop = 0;
  slide(page.bar);
  return featured ? drawFeatured(page, turn) : drawFilterList(page, turn);
}

// `again`: the list is on screen and a filter, the sort or a setting changed, so only its rows do; `top`: from the top.
async function drawFilterList(page, turn, again = false, top = false, keep = false) {
  const { body, scope } = page;
  page.toTop ||= top; // F618: kept until a redraw paints, as another may overtake this one
  const clear = () => { dropBrowseList(page); for (const n of [...body.children]) if (n !== page.bar) n.remove(); };
  if (!again) body.append(placeholder("list", 8));
  let reads = 0;
  const read = async () => { // B568: a view keeps the rows it asked for, so a later read takes a new one
    if (reads++ || catalog.loading()) page.view = viewOf(page);
    const view = page.view;
    const has = async (key, value) => (await catalog.partial.refine(await view.pool(), { [key]: value })).length > 0; // F617
    const applied = await scope.applied(has);
    if (outdated.active()) await outdated.ready(); // F618
    return view.rows(applied, (rows, limit) => outdated.rows(rows, limit));
  };
  try {
    await catalog.live(read, (rows) => paintFilterList(page, turn, rows, { clear, keep }),
      { alive: () => turn === page.turn && body.isConnected });
  } catch (e) {
    if (turn === page.turn) { clear(); body.append(note(e.message)); }
  }
}

function paintFilterList(page, turn, found, { clear, keep }) {
  const { body, route, view: v, scope } = page;
  if (turn !== page.turn || !body.isConnected) return;
  const top = page.toTop;
  page.toTop = false;
  const rows = outdated.rows(found); // F618 (Top 25's are left out of it before the cut, browsescope.js)
  if (!rows.length) {
    clear();
    const text = listNote({ count: 0, total: v.total(), filters: scope.used, query: "", empty: v.empty });
    body.append(note(text));
    if (text === FILTERED_NOTE) body.appendChild(clearFiltersButton()).hidden = false; // F617
    return;
  }
  const az = byName(scope.filters, false), own = !scope.filters.sort;
  const items = az ? withLetterHeaders(rows, (r) => indexLetter(r.name))
    : v.ranked && own ? rows.map((r, i) => ({ ...r, rank: i + 1 })) : page.headers && !v.ranked && own ? page.headers(rows) : rows;
  if (!page.list) {
    clear();
    page.list = packageList(body, route, items, { letters: false, decorate: v.ranked ? rankRow : null });
    body.append(page.list.el);
    if (v.footer) page.list.footer = body.appendChild(el("p", "browse-list-footer", v.footer));
  } else {
    rememberNames(rows);
    if (keep && !top) page.list.keepItems(items);
    else page.list.setItems(items);
    if (top) body.scrollTop = 0;
  }
  page.list.el.classList.add(v.ranked ? "browse-ranked" : "browse-new");
  if (page.list.footer) page.list.footer.hidden = !own; // it explains the ranks
  if (az && !page.index) page.index = createSectionIndex(body, page.list);
  else if (!az && page.index) { page.index.destroy(); page.index = null; }
}

// Top 25: the rank at the row's left (packages.css .pkg-rank), none under another sort.
function rankRow(row, item) {
  let r = row._.rank;
  if (!r) { r = row._.rank = el("span", "pkg-rank"); row._.a.prepend(r); }
  r.textContent = item.rank ? String(item.rank) : "";
  r.hidden = !item.rank;
}

const pkgHref = (route, id) => format({ tab: route.tab, path: [...route.path, token("package", id)] });

async function drawFeatured(page, turn) {
  const { body, route } = page;
  const jailbroken = page.jailbroken ?? true;
  const heroSlot = el("div", "browse-hero-slot");
  heroSlot.append(heroCard(null, { jailbroken }));
  const freshGroup = el("div", "group browse-fresh");
  const head = el("h2", "group-header browse-head");
  const seeAll = el("a", "browse-see-all", "See All");
  seeAll.href = format({ tab: route.tab, path: [...route.path, "new-week"] }); // F554: a page of its own, so the edge swipe goes back
  head.append(el("span", null, "New This Week"), seeAll);
  const freshList = el("ul", "table grouped");
  freshList.append(...phCells(3));
  freshGroup.append(head, freshList);
  const roulette = grouped([rouletteRow({ jailbroken, streak: currentStreak(readSpins(), dayKey()) })]);
  for (const g of roulette.children) g.classList.add("browse-roulette");
  // F490: the one Categories group (home.js browseGroups), its categories and counts once the catalog answers.
  const all = el("div", "browse-all");
  let counts = {};
  const drawAll = (cats) => all.replaceChildren(grouped(page.groups(cats, { jailbroken, counts, iconOf: (name) => sectionIconUrl(name) ?? UNKNOWN_ICON })));
  if (page.groups) drawAll([]);
  // Apps from sources not added yet, under New This Week.
  const more = el("div", "browse-more");
  const drawMore = async () => {
    const finder = await import("./findsources.js"); // not a static import: manage.js imports this file
    const found = await finder.outside({ limit: 4 });
    if (turn !== page.turn || !body.isConnected) return;
    if (!found.length) return more.replaceChildren(); // ADD took the last one
    const box = finder.offers(found, page.ctx, { header: "From Sources You Haven't Added", redraw: drawMore });
    const h = box.querySelector(".group-header"), link = el("a", "browse-see-all", "See All");
    h.classList.add("browse-head");
    h.replaceChildren(el("span", null, "More Apps to Add"), link);
    link.href = finder.newAppsHref();
    more.replaceChildren(box);
  };
  body.append(heroSlot, roulette, freshGroup, more, all);
  catalog.ensure().catch(() => {}).then(drawMore).catch(() => {});

  // B568: from what has loaded, drawn again as sources land. A source whose banners never come holds nothing back.
  const banners = () => Promise.race([Promise.resolve(page.featured?.() ?? []).catch(() => []),
    new Promise((done) => setTimeout(done, BANNERS_WAIT_MS, []))]);
  const read = async () => {
    const [popular, featured, fresh, cats] = await Promise.all([
      catalog.partial.popular({ limit: 60 }).catch(() => []),
      banners(),
      catalog.partial.fresh("new").catch(() => []),
      page.groups ? catalog.partial.categories().catch(() => []) : [],
    ]);
    // F624a: the sideload build also counts the tvOS category
    const subs = page.groups ? [...subCollectionsFor(jailbroken), ...(detectMode() === "sideload" ? [{ id: "tvos" }] : [])] : [];
    const sizes = Object.fromEntries(await Promise.all(subs.map(async (s) => [s.id, (await catalog.partial.collection(s.id).catch(() => [])).length])));
    return { popular, featured, fresh, cats, sizes };
  };
  let pick = null; // Tweak of the Day: kept once drawn, as more sources landing would swap it
  const show = ({ popular, featured, fresh, cats, sizes }) => {
    if (turn !== page.turn || !body.isConnected) return;
    if (page.groups) { counts = sizes; drawAll(cats); }
    // Tweak of the Day: the sources' featured packages and the popular ones, of this build's kind when there are any.
    const pool = [...featured, ...popular];
    const kind = pool.filter((r) => browseKind(r, jailbroken));
    if (!pick) {
      pick = dailyPick(kind.length ? kind : pool, dayKey());
      heroSlot.replaceChildren(pick ? heroCard(pick, { jailbroken, href: pkgHref(route, pick.id) }) : "");
      if (pick) rememberNames([pick]);
    }
    const week = fresh.filter((r) => r.seen >= Date.now() - WEEK_DAYS * 86400000).slice(0, 3);
    rememberNames(week);
    if (week.length) {
      freshList.replaceChildren(...week.map((r) => pkgCell(r, pkgHref(route, r.id))));
      freshGroup.replaceChildren(head, freshList);
    } else freshGroup.replaceChildren(head, el("p", "group-footer", "Nothing new this week. New packages show up here after a refresh."));
  };
  try {
    await catalog.live(read, show, { has: (d) => d.popular.length > 0 || d.featured.length > 0 || d.fresh.length > 0,
      alive: () => turn === page.turn && body.isConnected });
    // B644: the App Store's categories come in the background: the sections' counts follow them.
    const off = catalog.onGenres(() => {
      if (turn !== page.turn || !body.isConnected) { off(); return; }
      read().then(show).catch(() => {});
    });
  } catch (e) {
    if (turn === page.turn) heroSlot.replaceChildren(note(e.message));
  }
}

const BANNERS_WAIT_MS = 3000;

// Grey pulsing rows the shape of a package cell (nav/ui.js placeholder's look), for a grouped table.
function phCells(n) {
  return Array.from({ length: n }, (_, i) => {
    const li = el("li", "cell");
    const inner = el("div", "cell-inner browse-ph");
    const lines = el("span", "ph-lines");
    lines.append(el("span", `ph-bar ${["ph-w50", "ph-w35", "ph-w60"][i % 3]}`), el("span", "ph-bar ph-sub ph-w70"));
    inner.append(el("span", "ph-box ph-icon"), lines);
    li.append(inner);
    return li;
  });
}

// A package as a grouped cell: its icon (the section's until its own loads), name, short description, chevron.
function pkgCell(row, href) {
  const li = el("li", "cell browse-icon-row");
  const a = el("a", "cell-inner chevron");
  a.href = href;
  a.append(iconBox(row, "cell-icon"));
  const text = el("span", "cell-text");
  text.append(el("span", "cell-label", row.name), el("span", "cell-subtitle", row.short || (row.section ? shownSection(row.section) : "")));
  a.append(text);
  li.append(a);
  return li;
}

// The package's icon over its section's (core/sectionicons.js packageIcon), dropped when it fails to load.
export function iconBox(row, cls) {
  const look = packageIcon(row);
  const box = el("span", cls);
  box.style.backgroundImage = `url("${look.fallback}")`;
  const src = iconSrc(row);
  if (src) {
    const img = el("img");
    img.alt = "";
    img.decoding = "async";
    showIcon(img, src);
    box.append(img);
  } else localIconFor(box, look); // F567
  return box;
}

// The banner's tint: one of a few deep iOS 6 hues, picked by the package id so a package keeps its colour.
// ponytail: hashed, not sampled from the icon (icons are cross-origin; a canvas read would taint). Sample if it matters.
const HERO_TINTS = [["#6b3fbf", "#3a1d7a"], ["#3f6fc4", "#1f3f80"], ["#2f8f8a", "#155552"], ["#c0443a", "#7a1d16"],
  ["#c9772a", "#80420f"], ["#5a6b82", "#2e3a4b"], ["#3f9a3f", "#1d5c1d"]];
export function heroTint(id) {
  let h = 0;
  for (const c of String(id ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HERO_TINTS[h % HERO_TINTS.length];
}

// The store's price button (iOS 6 App Store): FREE, or VIEW for a paid package (the price is on its page).
export const storeLabel = (row) => (row.paid ? "VIEW" : "FREE");

// The Tweak of the Day card (null: its placeholder while the lists load). The whole card opens the package.
export function heroCard(row, { jailbroken = true, href = null } = {}) {
  const card = el(row ? "a" : "div", "browse-hero");
  if (!row) { card.classList.add("is-loading"); card.setAttribute("aria-busy", "true"); card.setAttribute("aria-label", "Loading"); }
  const words = el("span", "browse-hero-words");
  words.append(el("span", "browse-hero-kicker", jailbroken ? "TWEAK OF THE DAY" : "APP OF THE DAY"));
  const foot = el("span", "browse-hero-foot");
  if (row) {
    card.href = href;
    const [a, b] = heroTint(row.id);
    card.style.setProperty("--hero-a", a);
    card.style.setProperty("--hero-b", b);
    card.append(iconBox(row, "browse-hero-icon"));
    words.append(el("span", "browse-hero-name", row.name), el("span", "browse-hero-desc", row.short || ""));
    foot.append(el("span", "browse-hero-meta", [row.author, row.section && shownSection(row.section)].filter(Boolean).join(" · ")), el("span", "store-btn", storeLabel(row)));
  } else {
    card.append(el("span", "browse-hero-icon ph-box"));
    words.append(el("span", "ph-bar ph-w60"), el("span", "ph-bar ph-sub ph-w70"));
  }
  words.append(foot);
  card.append(words);
  return card;
}
