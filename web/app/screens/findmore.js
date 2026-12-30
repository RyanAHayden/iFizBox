// Find More Sources (F305, concept https://claude.ai/artifact/ACNfYiCTv6dz39vphokG8R, user-approved 2026-11-20): Canister's
// repository index inside the app, each repo with its trust label, and Add. Find Sources (screens/findsources.js)
// draws this list for its tweaks; a repo's page also opens from View Repo (repoHref).
//
//   #/sources/manage/find          search bar (Search Repos), Popular on Canister (tiers 1 and 2, most packages first)
//                                  or the search's results, ADD / ADDED on each (the App Store price button), Add All
//                                  in the nav bar (B272: addAllListed); Other Directories: ios-repo-updates.com
//                                  (opens in the browser, "Not checked by <name>"); footer crediting Canister
//   #/sources/manage/find/<slug>   one repo, as an added source's page: header card, its packages (in the sideload
//                                  app the first Tweaks for Sideloaded Apps), All Packages, Description,
//                                  Information; Add in the nav bar
//   #/sources/manage/find/<slug>/all  all of its packages, with search and Filter (in the sideload app also Works in
//                                  Sideloaded Apps; an old …/<slug>/tweaks link opens this too)
//
//   findMoreOn(type, mode)          whether Find More shows (APT repos are kept: jailbroken, or the sideload app)
//   isFind(route) / nav / render    manage.js hands its find/… routes here
//   canisterTrust(source)           -> Canister's facts for an APT source (cached a week per repo), or null
//   labelCanister(li, source)       an Unknown APT source row turns Known Safe · Canister when Canister says tier 1/bootstrap
//   repoHref(repo) / remember(repo) the repo page's link, with the row kept so its page draws at once
//   searchAllRepos({ appName })     Add Tweaks' Search All Repos: Canister's packages, injectable ones only, in a sheet
//
// Rules: core/canister.js (repoLabel, canisterSafe, mapRepos). Piracy-listed repos (core/warnings.js) are never shown.
import { el, plain, grouped, note, placeholder, buttonZone, segments } from "../nav/ui.js";
import { searchBar, pinned } from "../nav/searchbar.js";
import { showAlert } from "../nav/alert.js";
import { showActionSheet } from "../nav/actionsheet.js";
import { liveHUD } from "../nav/hud.js";
import { format } from "../router.js";
import { getBackend } from "../backend.js";
import { NAME } from "../brand.js";
import { settings } from "../settings-store.js";
import { detectMode } from "../core/settings.js";
import { tweakSourcesOn, sourceIcons } from "../core/sources.js";
import { sourceIconImage } from "../source-icon.js";
import { sourceWarning } from "../core/warnings.js";
import { knownSafe } from "../core/safe-sources.js";
import { trustOf } from "../core/trust.js";
import { confirmUnknownSource, markTrusted, trustedNow } from "./safety.js";
import { labelShare } from "./sourcevotes.js"; // F619
import {
  askable, mapRepos, popularRepos, liteRepos, repoLabel, canisterSafe, repoMatch, trustQuery, createRepoCache, mapRepoPackages, mapResults,
  normalRepo, POPULAR_RANKS, CANISTER_SAFE_LABEL,
} from "../core/canister.js";
import { canisterApi, offerTweak } from "./extras.js";
import { nativeBridge } from "../native.js";
import { oneAtATime } from "../nav/tapguard.js"; // B813
import { tweakListRow, tweakIcon } from "./tweakrow.js"; // B267
import { canisterKey, canisterPackage, listedPackage } from "./canisterpage.js";
import { holdPreview } from "../shared-app-preview.js";
import { withLetterHeaders } from "../nav/vlist.js";
import { indexLetter } from "../core/catalog.js";
import { ARCHES, repoLayout } from "../core/apt.js";
import { sectionName, sectionGroup, SECTION_GROUPS } from "../core/sections.js";
import { foreignName } from "../core/language.js";
import { createSectionIndex } from "../nav/sectionindex.js";
import { SCOPES, scopeIndex } from "./searchscope.js";
import { FILTERED_NOTE, SCORED, SCORED_NOTE, SORT_ICONS } from "./listfilter.js";
import { SCORE_SORTS, rankByScore } from "../core/ratingsort.js";
import { scores } from "../catalog.js";
import { loadStyle } from "../nav/motion.js";

export const FIND = "find";
export const DIRECTORY_URL = "https://ios-repo-updates.com/";
export const CANISTER_SITE = "https://canister.me/";
export const NOT_CHECKED = `Not checked by ${NAME}`;

export const findMoreOn = (type = settings.deviceType(), mode = detectMode()) => type !== "none" || tweakSourcesOn(type, mode);
const outsideCheck = async (rows) => (await import("./tweaks.js")).outsideTweakCheck(rows); // which can go into an app
const sideloadTweaks = () => tweakSourcesOn(settings.deviceType(), detectMode());

const here = (...p) => format({ tab: "sources", path: ["manage", FIND, ...p] });
export const findHref = () => here();

// ---- routes ------------------------------------------------------------------------------------------------------

export const isFind = (route) => route.path[0] === "manage" && route.path[1] === FIND
  && (route.path.length <= 3 || (route.path.length === 4 && ["all", "tweaks"].includes(route.path[3])));

const stash = new Map(); // slug -> repo row, so a repo's page draws at once from the list it was opened from
export function remember(repo) { if (repo?.slug) stash.set(repo.slug, repo); return repo; }
export const repoHref = (repo) => here(remember(repo)?.slug ?? "");

export function nav(route, ctx) {
  const slug = route.path[2];
  if (!slug) return { title: "Find More", right: { label: "Add All", onClick: () => addAllListed(ctx) } }; // B272
  if (route.path[3]) return { title: "All Packages", style: "plain" };
  const r = stash.get(slug);
  return { title: r?.name || "Repo", right: { label: r?.added ? "Added" : "Add", onClick: (e) => oneAtATime(`find-add:${slug}`, () => addFromPage(slug, ctx, e?.currentTarget)) } };
}

export function render(body, route, ctx) {
  const slug = route.path[2];
  if (route.path[3]) return renderPackages(body, route, slug);
  return slug ? renderRepo(body, slug, ctx) : renderFind(body, ctx);
}

// ---- labels ------------------------------------------------------------------------------------------------------

const blocked = (u) => Boolean(sourceWarning(u));
export function labelOf(repo, { trusted = trustedNow() } = {}) {
  return repoLabel(repo, { blocked, safe: (u) => knownSafe(u), trusted: (u) => trustOf({ uri: u }, { trusted }) === "trusted" });
}

// The label at the start of a subtitle, as safety.js labelSource draws it: a pill for Known Safe (and Trusted, grey),
// the plain word for Unknown.
export function labelNode(kindLabel) {
  const { kind, label } = kindLabel;
  if (kind === "unknown" || kind === "blocked") return [el("span", "trust-word", label), " · "];
  return [el("span", `trust-pill${kind === "trusted" ? " trust-pill-grey" : ""}`, label), " "];
}

// Find Sources' rows, apps and tweaks alike: a pill for Known Safe or Trusted, nothing for Unknown (most are).
export function safePill(repo, trusted = trustedNow()) {
  const label = labelOf(repo, { trusted });
  return label.kind === "unknown" ? [] : labelNode(label);
}

// ---- Known Safe · Canister on the Sources list -------------------------------------------------------------------

let cache = null;
const repoCache = () => (cache ??= createRepoCache({ storage: (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })() }));
const isApt = (s) => Boolean(s?.uri) && !String(s?.key ?? "").startsWith("alt:");

// `ask(host)` and `store` are seams for the tests.
export async function canisterTrust(source, { ask = (q) => canisterApi().repos(q), store = repoCache() } = {}) {
  if (!isApt(source) || blocked(source.uri)) return null;
  const hit = store.get(source.uri);
  if (hit !== undefined) return hit;
  const q = trustQuery(source.uri);
  if (!q) return null;
  let json;
  try { json = await ask(q); } catch { return null; } // offline: ask again next time
  const r = repoMatch(json, source.uri);
  store.put(source.uri, r);
  return r ? store.get(source.uri) : null;
}

export function labelCanister(li, source, opts) {
  if (!li || li.dataset.trust !== "unknown" || !isApt(source)) return Promise.resolve(false);
  return canisterTrust(source, opts).then((r) => {
    if (!canisterSafe(r).safe || li.dataset.trust !== "unknown") return false;
    const sub = li.querySelector(".cell-subtitle");
    const word = sub?.querySelector(".trust-word");
    if (!word) return false;
    const after = word.nextSibling;
    if (after?.nodeType === 3 && after.textContent === " · ") after.remove();
    word.replaceWith(el("span", "trust-pill trust-pill-canister", CANISTER_SAFE_LABEL), " ");
    li.dataset.trust = "canister";
    li.title = canisterSafe(r).why;
    return true;
  }, () => false);
}

// ---- Add ---------------------------------------------------------------------------------------------------------

const inputOf = (r) => (r.flat ? r.uri : { uri: r.uri, dist: r.dist, components: r.components });

// Adds `r` (a repo row). A repo neither on our list nor Known Safe · Canister asks Unknown Source first (Add & Trust /
// Add Source / Cancel), as Add Source does. `button` (a row's Add) turns green at once with a spinner while it is
// added. Resolves true once it is in the list; Sources loads it under the reload bar (manage.sourcesChanged).
export async function addRepo(r, ctx, { button = null, backend = getBackend(), alert = showAlert, unknown = confirmUnknownSource,
  changed = null } = {}) {
  if (blocked(r.uri)) return false;
  const kind = labelOf(r).kind;
  let trust = false;
  if (kind === "unknown") {
    const ok = await unknown(r.uri);
    if (!ok) return false;
    trust = ok.trust;
  }
  setButton(button, "adding");
  try {
    const saved = await backend.addSource(inputOf(r));
    if (trust) markTrusted(saved?.uri ? saved : r.uri);
  } catch (e) {
    setButton(button, "add");
    await alert({ title: e.title || "Verification Error", message: e.message, buttons: ["OK"] });
    return false;
  }
  r.added = true;
  remember(r);
  setButton(button, "added");
  (changed ?? (await import("./manage.js")).sourcesChanged)(ctx);
  return true;
}

// B272: ADD / ADDED looks as screens/addbutton.js's button (the App Store price button, flat in the iOS 7 and 13
// styles); while the repo is added it holds the small spinner in place of its label.
function setButton(b, st) {
  if (!b) return;
  b.classList.toggle("added", st === "added");
  b.classList.toggle("adding", st === "adding");
  b.disabled = st !== "add";
  b.textContent = st === "add" ? "ADD" : st === "added" ? "ADDED" : "";
  if (st === "adding") b.append(el("span", "loading-spinner find-spinner"));
}

export function addButton(r, ctx) {
  const b = el("button", "price-btn rec-add find-add" + (r.added ? " added" : ""), r.added ? "ADDED" : "ADD");
  b.type = "button";
  b.disabled = Boolean(r.added);
  b.setAttribute("aria-label", (r.added ? "Added: " : "Add ") + r.name);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!b.disabled) addRepo(r, ctx, { button: b });
  });
  return b;
}

async function addFromPage(slug, ctx, button) {
  const r = stash.get(slug) ?? (await loadRepo(slug).catch(() => null));
  if (!r || r.added) return;
  if (await addRepo(r, ctx)) {
    if (button) button.textContent = "Added";
    const body = document.querySelector(".page.is-top .find-repo")?.closest(".page-body");
    if (body) renderRepo(body, slug, ctx);
  }
}

// ---- Add All (B272) ----------------------------------------------------------------------------------------------

// The rows the Find More page shows now (Popular on Canister or a search's results) and how to draw them again.
let listed = { rows: [], redraw: () => {} };

// Add All in the nav bar: every listed repo not added yet, after one action sheet, then each in turn under a HUD that
// counts them, as Import adds its picks. No Unknown Source question per repo: the sheet is the one confirm, and an
// Unknown repo comes in as Unknown, as an imported one does. Failures are named in one alert at the end.
// `rows`, `backend`, `sheet`, `alert`, `hud` and `changed` are seams for the tests. B344: for another page's rows,
// `noun` names them, `input` and `nameOf` read one, and `title` is the page's (findsources.js passes it).
// Resolves how many were added.
export async function addAllListed(ctx, { rows = listed.rows, backend = getBackend(), sheet = showActionSheet, alert = showAlert,
  hud = liveHUD, changed = null, redraw = listed.redraw, noun = "repo", input = inputOf, nameOf = (r) => r.name,
  title = "Find More" } = {}) {
  const todo = rows.filter((r) => !r.added && !blocked(r.uri ?? r.rec?.url ?? ""));
  if (!todo.length) {
    await alert({ title, message: rows.length ? `Every ${noun} listed here is in your sources.` : `No ${noun}s are listed.`,
      buttons: ["OK"] });
    return 0;
  }
  const what = todo.length === 1 ? `the 1 ${noun}` : `the ${todo.length} ${noun}s`;
  const i = await sheet({ title: `Add ${what} listed here that aren't in your sources yet?`, buttons: ["Add All"] });
  if (i !== 0) return 0;
  const failed = [];
  const h = hud(`Adding 1 of ${todo.length}`);
  try {
    for (const [n, r] of todo.entries()) {
      h.set(`Adding ${n + 1} of ${todo.length}`);
      try {
        await backend.addSource(input(r));
        r.added = true;
        remember(r);
      } catch (e) { failed.push(`${nameOf(r)}: ${e.message}`); }
    }
  } finally {
    h.hide();
  }
  const ok = todo.length - failed.length;
  if (ok) (changed ?? (await import("./manage.js")).sourcesChanged)(ctx);
  if (failed.length) {
    await alert({ title: "Some Sources Failed", message: [`Added ${ok} of ${todo.length}.`, ...failed].join("\n\n"), buttons: ["OK"] });
  }
  redraw();
  return ok;
}

// ---- the Find More page ------------------------------------------------------------------------------------------

const haveSources = () => Promise.resolve().then(() => getBackend().sources()).catch(() => []);

// `api`, `sources` and `sideload` are seams for the tests. B389: the sideload build leaves out the repos it doesn't
// recommend (core/canister.js liteRepos), so Add All never adds them either; a search that names one shows it.
// Find Sources' Tweaks: `bare` draws only the list, into `body` (the page has the search bar and calls draw(q));
// `keep(repo)` false leaves a repo out (its filters).
export function renderFind(body, ctx, { api = canisterApi(), sources = haveSources, sideload = sideloadTweaks, bare = false, keep = null } = {}) {
  let seq = 0;
  const box = el("div", "find-more");
  if (bare) { body.replaceChildren(box); return { el: box, draw }; }
  const bar = searchBar({ placeholder: "Search Repos", ariaLabel: "Search Canister's repos", delay: 350, className: "find-search",
    onQuery: (q) => draw(q) });
  body.replaceChildren();
  pinned(body, bar).append(box);
  const done = draw("");
  return { el: box, bar, ready: done, draw };

  async function draw(q) {
    const turn = ++seq;
    const query = String(q ?? "").trim();
    const searching = askable(query);
    box.replaceChildren(placeholder("list", 6));
    let rows, error = null;
    try {
      const have = await sources();
      rows = searching ? mapRepos(await api.repos(query), { have, blocked })
        : popularRepos(await Promise.all(POPULAR_RANKS.map((r) => api.ranking(r))), { have, blocked });
      if (sideload()) rows = liteRepos(rows, searching ? query : "");
    } catch (e) { error = e; rows = []; }
    if (turn !== seq) return;
    const all = rows.length;
    if (keep) rows = rows.filter(keep);
    const header = searching ? (rows.length ? `${rows.length} ${rows.length === 1 ? "Repo" : "Repos"}` : "Results") : "Popular on Canister";
    const ul = plain([{ header, rows: rows.map(repoCell) },
      { header: "Other Directories", rows: [{ label: "ios-repo-updates.com", subtitle: NOT_CHECKED, cls: "find-directory",
        onClick: () => openOutside(DIRECTORY_URL) }] }]);
    ul.classList.add("rec-list", "find-list");
    const cells = [...ul.querySelectorAll(".cell")]; // a plain list's cells hold no cells of their own
    const trusted = trustedNow();
    rows.forEach((r, i) => decorate(cells[i], r, ctx, trusted, bare));
    const dir = cells[rows.length];
    // B272: the "opens outside" mark is drawn (sources.css .find-external), not the ↗ character, which iOS draws as
    // a colour emoji.
    dir?.querySelector(".cell-inner")?.append(el("span", "find-external"));
    listed = { rows, redraw: () => draw(query) };
    const parts = [ul];
    if (error) parts.push(note(`Canister didn't answer: ${error.message}`));
    else if (all && !rows.length) parts.push(note("No repos match your filters."));
    else if (!rows.length && searching) parts.push(note("No repos found. Canister searches whole words: a name or a host."));
    parts.push(footer());
    box.replaceChildren(...parts);
  }
}

function repoCell(r) {
  return { label: r.name, subtitle: r.count != null ? `${r.count.toLocaleString()} ${r.count === 1 ? "package" : "packages"}` : r.uri,
    icon: { text: r.name[0]?.toUpperCase() ?? "?" }, href: repoHref(r), chevron: false };
}

function decorate(li, r, ctx, trusted, rich = false) {
  if (!li) return;
  li.classList.add("source-row", "rec-row", "find-row");
  li.dataset.slug = r.slug;
  const sub = li.querySelector(".cell-subtitle");
  if (rich) { // Find Sources' app source rows (findsources.js list): what it is, then the facts
    li.classList.add("dir-row", "dir-source");
    const line = el("span", "cell-subtitle dir-line", sub.textContent);
    sub.textContent = r.description && r.description.toLowerCase() !== r.name.toLowerCase() ? r.description : normalRepo(r.uri);
    sub.after(line);
    line.prepend(...safePill(r, trusted));
  } else sub?.prepend(...labelNode(labelOf(r, { trusted })));
  labelShare(li, { uri: r.uri }); // F619
  const icon = li.querySelector(".cell-icon");
  try { icon?.append(sourceIconImage(r.key, sourceIcons({ key: r.key, uri: r.uri, dist: r.dist, components: r.components }), getBackend())); } catch { /* the letter stays */ }
  buttonZone(li, addButton(r, ctx));
}

function footer() {
  const p = el("p", "group-footer find-credit");
  const a = el("a", null, "canister.me");
  a.href = CANISTER_SITE;
  a.target = "_blank";
  a.rel = "noopener";
  p.append("Repo list from Canister (", a, "), the jailbreak package search. Piracy repos are never shown. ",
    `Repos from other directories go through Add Source's checks and show as Unknown.`);
  return p;
}

async function openOutside(url) {
  try { const r = await nativeBridge()?.call?.("app.openURL", { url }); if (r?.opened) return; } catch { /* an older shell */ }
  globalThis.open?.(url, "_blank", "noopener");
}

// ---- a repo's page -----------------------------------------------------------------------------------------------

async function loadRepo(slug, { api = canisterApi(), sources = haveSources } = {}) {
  const [json, have] = await Promise.all([api.repo(slug), sources()]);
  const r = mapRepos(json, { have, blocked })[0] ?? null;
  return r ? remember(r) : null;
}

// `api`, `sources`, `sideload` and `own` (the repo's own index) are seams for the tests.
export async function renderRepo(body, slug, ctx, { api = canisterApi(), sources = haveSources, sideload = sideloadTweaks, own = ownPackages } = {}) {
  const box = el("div", "find-repo");
  body.replaceChildren(box);
  loadStyle("tweaks.css"); // tweakIcon's box
  box.append(placeholder("page"));
  let r = stash.get(slug) ?? null;
  try {
    const have = await sources();
    if (r) r = { ...r, added: have.some((s) => normalRepo(s?.uri) === normalRepo(r.uri)) };
    else r = mapRepos(await api.repo(slug), { have, blocked })[0] ?? null;
  } catch (e) {
    if (!r) { box.replaceChildren(note(`Canister didn't answer: ${e.message}`)); return null; }
  }
  if (!r) { box.replaceChildren(note("Canister doesn't list this repo, or it is on the piracy list.")); return null; }
  remember(r);
  // the page an app source has (altstore.js drawAltSource): the header card, what's in it, Description, the trust
  // vote and Information.
  const [{ aptHeader, infoGroup }, { descriptionGroup }] = await Promise.all([import("./sourcepage.js"), import("./description.js")]);
  const source = { key: r.key, uri: r.uri, dist: r.dist, components: r.components, name: r.name };
  const about = r.description && r.description.toLowerCase() !== r.name.toLowerCase() ? r.description : "";
  const pkgs = el("div", "find-pkgs");
  const lite = sideload();
  const drawPackages = (list, tweaks, error = null, unchecked = false) => {
    const shown = (lite ? tweaks : list)?.slice(0, 5) ?? [];
    const g = grouped([{ header: lite ? "Tweaks for Sideloaded Apps" : "Packages", rows: [
      ...shown.map((p) => ({ label: p.name, subtitle: p.description || p.author, detail: p.version, icon: { text: "" }, href: packageHref(p) })),
      { label: "All Packages", detail: (list?.length ?? r.count)?.toLocaleString() ?? "—", href: here(slug, "all") }],
    footer: error ? `Canister didn't answer: ${error.message}` : !lite ? null : unchecked && shown.length ? UNCHECKED_NOTE
      : "These can go into an app you sign here. Most other packages need a jailbreak." }]);
    const cells = [...g.querySelectorAll(".cell")];
    shown.forEach((p, i) => cells[i].querySelector(".cell-icon")?.replaceWith(tweakIcon(p)));
    pkgs.replaceChildren(g);
  };
  drawPackages(null, null);
  const info = infoGroup(source, { canister: r });
  const label = labelOf(r);
  if (label.kind === "canister") info.ready.then(() => info.querySelector(".source-info-trust .cell-detail")?.replaceChildren(...labelNode(label).slice(0, 1)));
  box.replaceChildren(aptHeader(source), pkgs, ...(about ? [descriptionGroup(about)] : []), info);
  repoPackages(r, { api, own }).then(({ all, tweaks, unchecked }) => drawPackages(all, tweaks, null, unchecked), (e) => drawPackages(null, null, e));
  return r;
}

// The repo's own Packages index, read and unpacked in a worker (core/repoindex.js). Packages.bz2 first: nearly every repo
// has it, it's the smallest, and it's all BigBoss has.
async function ownPackages(r) {
  const dirs = [...new Set(ARCHES.flatMap((arch) => repoLayout(r, arch).packages))].map((f) => f.slice(0, -"Packages".length));
  const read = async (dir) => {
    try {
      const bytes = await (await getBackend().fetch(dir + "Packages.bz2")).arrayBuffer();
      if (new TextDecoder().decode(bytes.slice(0, 3)) === "BZh") return { bytes };
    } catch { /* not served */ }
    return { text: (await getBackend().packages(dir)).text };
  };
  const files = (await Promise.allSettled(dirs.map(read))).filter((x) => x.status === "fulfilled").map((x) => x.value);
  if (!files.length) throw new Error("no package list");
  const worker = new Worker(new URL("../core/repoindex.js", import.meta.url), { type: "module" });
  try {
    const { rows, error } = await new Promise((done, fail) => {
      worker.onmessage = (e) => done(e.data);
      worker.onerror = (e) => fail(new Error(e.message || "the package list couldn't be read"));
      worker.postMessage({ files, repo: { ...r } }, files.flatMap((f) => (f.bytes ? [f.bytes] : [])));
    });
    if (!rows?.length) throw new Error(error ?? "no packages");
    return rows;
  } finally { worker.terminate(); }
}

// Every package of the repo and the ones that can go into a sideloaded app, by name. From the repo itself: Canister sends
// its list in one piece and takes 30 s for BigBoss. Canister is asked when the repo fails or hasn't answered in 5 s.
// `unchecked`: the list is Canister's copy, which has no Depends (B825).
const OWN_WAIT = 5000;
const UNCHECKED_NOTE = "Couldn't check these with the repo itself, so some may need a jailbreak.";
const packageLists = new Map(); // slug -> promise, so the repo's page and its lists read it once
function repoPackages(r, { api = canisterApi(), own = ownPackages } = {}) {
  if (!packageLists.has(r.slug)) {
    const got = (async () => {
      let mine = null;
      const index = own(r).then((rows) => (mine = rows));
      const canister = Promise.race([index.catch(() => {}), new Promise((ok) => setTimeout(ok, OWN_WAIT))]).then(async () => (mine ? index
        : mapRepoPackages(await api.packages(r.slug), r).sort((a, b) => a.name.localeCompare(b.name))));
      const all = await Promise.any([index, canister]).catch(() => canister), check = await outsideCheck(all);
      return { all, tweaks: all.filter((row) => check(row).ok), unchecked: all !== mine };
    })();
    packageLists.set(r.slug, got);
    got.catch(() => packageLists.delete(r.slug));
  }
  return packageLists.get(r.slug);
}

// A package's page: the source's own once it's added, else a preview from Canister's copy (canisterpage.js).
// B821: the sideload app's catalog holds only an added source's injectable tweaks, so there the row is kept too, for a
// package the catalog doesn't have (browse.js renderPackage takes the catalog's first).
export function packageHref(p) {
  const added = p.repo.added || stash.get(p.repo.slug)?.added;
  const key = added ? p.repo.key : canisterKey(p.repo);
  if (!added) holdPreview(key, p.id, canisterPackage(p));
  else if (sideloadTweaks()) holdPreview(key, p.id, listedPackage(p, key));
  return format({ tab: "sources", path: [key, `package:${p.id}`] });
}

// #/sources/manage/find/<slug>/all: the repo's packages in the list an added source's have, with a search field.
// `sideload` is a seam for the tests.
export async function renderPackages(body, route, slug, { sideload = sideloadTweaks } = {}) {
  body.replaceChildren(placeholder("list"));
  try {
    const r = stash.get(slug) ?? await loadRepo(slug);
    if (!r) return body.replaceChildren(note("Canister doesn't list this repo, or it is on the piracy list."));
    const [got, { packageList }, { filterRows }] = await Promise.all([repoPackages(r), import("./browse.js"), import("../core/changes.js")]);
    const lite = sideload(), injectable = new Set(got.tweaks);
    const rows = got.all.map((p) => ({ id: p.id, name: p.name, short: p.description, version: p.version,
      section: sectionName(p.section), icon: p.icon, key: canisterKey(p.repo), author: p.author, paid: p.paid, injectable: injectable.has(p), from: p }));
    const counts = new Map();
    for (const x of rows) counts.set(x.section, (counts.get(x.section) ?? 0) + 1);
    const sections = [...counts.keys()].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    const kinds = SECTION_GROUPS.filter((g) => sections.some((s) => sectionGroup(s) === g));
    const f = { sort: null, works: null, price: null, language: null, section: null }; // this page's own
    const passes = (x) => (!f.works || x.injectable) && (!f.price || (f.price === "paid") === x.paid) && (!f.language || !foreignName(x.name))
      && (!f.section || (f.section.startsWith("group:") ? sectionGroup(x.section) === f.section.slice(6) : x.section === f.section));
    // By name under letters, else under each section's or author's name.
    const items = (list) => {
      if (!f.sort) return withLetterHeaders(list, (x) => indexLetter(x.name));
      if (SCORE_SORTS.includes(f.sort)) return rankByScore(list, f.sort, got.scores); // by name until the scores are in
      const by = new Map();
      for (const x of list) {
        const k = x[f.sort] || "Unknown";
        if (by.has(k)) by.get(k).push(x); else by.set(k, [x]);
      }
      return [...by.keys()].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })).flatMap((k) => [{ header: k }, ...by.get(k)]);
    };
    const none = note(""), unchecked = el("p", "group-footer", UNCHECKED_NOTE); // B825
    unchecked.style.padding = "6px 30px"; // clear of the letter index on the right
    let drop = null, index = null;
    const scope = el("div", "search-scope list-scope"), filter = el("button", "scope-filter");
    filter.type = "button";
    const segs = segments(SCOPES, {}, SCOPES[0], (name) => { f.section = name === SCOPES[0] ? null : `group:${name}`; drop?.close(); draw(); });
    scope.append(segs, filter);
    const bar = searchBar({ placeholder: "Search Packages", delay: 150, className: "has-scope", onQuery: () => draw(), onFocus: () => drop?.close() });
    const draw = (top = true) => {
      const q = bar.input.value, found = filterRows(rows.filter(passes), { query: q });
      none.hidden = found.length > 0;
      unchecked.hidden = !(got.unchecked && f.works && found.length);
      none.textContent = q.trim() ? "No packages match your search." : FILTERED_NOTE;
      list.setItems(items(found));
      if (top) results.scrollTop = 0;
      // the letters go with the rows: none beside the empty note (B847)
      const indexed = !f.sort && found.length > 0;
      if (indexed && !index) index = createSectionIndex(results, list);
      else if (!indexed && index) { index.destroy(); index = null; }
      segs.select(SCOPES[scopeIndex(f.section)] ?? null);
      filter.textContent = drop ? "Done" : "Filter";
      filter.classList.toggle("done", Boolean(drop));
      filter.classList.toggle("selected", !drop && Boolean(f.sort || f.works || f.price || f.language || scopeIndex(f.section) === -1));
    };
    const { openFilterPanel, choiceGroup, option, PRICES, sectionOptions } = await import("./filterpanel.js"); // not a static import: it imports sources.js
    filter.addEventListener("click", () => {
      if (drop) return drop.close();
      const at = location.hash;
      drop = openFilterPanel({ filters: f, anchor: scope, alive: () => location.hash === at, closed: () => { drop = null; draw(false); },
        changed: () => { draw(); if (SCORE_SORTS.includes(f.sort) && !got.scores) scores().then((s) => { got.scores = s; draw(); }); },
        groups: (set) => [
          choiceGroup("Sort", [["Name", null, "sortName"], ...SCORED.map(([label, value]) => [label, value, SORT_ICONS[label]]),
            ["Section", "section", "sortSection"], ["Author", "author", "sortAuthor"]].map(option), f.sort, (v) => set("sort", v), SCORED_NOTE),
          ...(lite ? [choiceGroup("Works In", [["All Packages", null, "filterAny"], ["Works in Sideloaded Apps", "apps", "filterApps"]].map(option),
            f.works, (v) => set("works", v), "Most other packages need a jailbreak.")] : []),
          choiceGroup("Price", PRICES, f.price, (v) => set("price", v)),
          choiceGroup("Language", [["All Languages", null, "filterAny"], ["Only Names I Can Read", "mine", "filterLanguage"]].map(option), f.language,
            (v) => set("language", v), "Hides names in an alphabet your iPhone's languages don't use."),
          choiceGroup("Section", sectionOptions(kinds, sections, (s) => counts.get(s)), f.section, (v) => set("section", v)),
        ] });
      draw(false);
    });
    body.replaceChildren();
    const results = pinned(body, bar, scope);
    const list = packageList(results, route, [], { letters: false, wide: true, decorate: (row, item) => { if (item.from) row._.a.href = packageHref(item.from); } });
    results.append(none, unchecked, list.el);
    draw();
  } catch (e) { body.replaceChildren(note(`Canister didn't answer: ${e.message}`)); }
}

// B267: Cydia's list rows (tweakrow.js): the package's icon cropped to 29pt over its section's, the name, version ·
// author (· the repo, for results from several repos). The repo's trust is said by offerTweak's sheet on the tap.
function tweakList(rows, ctx, opts) {
  const g = el("div", "group");
  const ul = el("ul", "table grouped");
  for (const r of rows) ul.append(tweakListRow(r, { repo: opts.viewRepo !== false, onClick: () => { opts.onDone?.(); offerTweak(r, ctx, opts); } }));
  g.append(ul);
  return g;
}

// ---- Add Tweaks: Search All Repos --------------------------------------------------------------------------------

// B825: Canister's results carry no Depends, so a tweak that needs a package Lite can't bundle passes its check; the repo's
// own index says. Each repo's is read once and kept (a failed read is tried again). A row of a repo that hasn't answered in
// `wait` ms, or that its index doesn't list, stays and makes the answer `unchecked`.
const ownIndexes = new Map(); // repo key -> promise of its rows
function ownIndex(repo, own) {
  if (!ownIndexes.has(repo.key)) {
    const got = own(repo);
    ownIndexes.set(repo.key, got);
    got.catch(() => ownIndexes.delete(repo.key));
  }
  return ownIndexes.get(repo.key);
}
export async function checkOwn(rows, check, { own = ownPackages, wait = OWN_WAIT } = {}) { // B831: Search's Other Sources too
  let timer;
  const late = new Promise((ok) => { timer = setTimeout(ok, wait, null); });
  const repos = new Map(rows.map((r) => [r.repo.key, r.repo]));
  const read = new Map(await Promise.all([...repos].map(async ([key, repo]) => [key, await Promise.race([ownIndex(repo, own).catch(() => null), late])])));
  clearTimeout(timer);
  let unchecked = false;
  const kept = rows.filter((r) => {
    const mine = read.get(r.repo.key)?.find((x) => x.id === r.id);
    if (!mine) return (unchecked = true);
    return check({ ...r, depends: mine.depends, preDepends: mine.preDepends }).ok;
  });
  return { kept, unchecked };
}

// A sheet with Canister's package search, already holding `appName`: tweaks for sideloaded apps only, each opening
// the Add Source & Add to App sheet. `api`, `own` and `wait` are seams for the tests. Returns { close, ready } (ready: the
// first search).
export function searchAllRepos({ appName = "", ctx = null, api = canisterApi(), sources = haveSources, sheet = null, own = ownPackages, wait = OWN_WAIT } = {}) {
  // B267: the search bar stays under the fixed nav bar and the results scroll on their own (pinned: Search's layout)
  const body = el("div", "sheet-scroll page-body grouped tweak-pick find-all-repos");
  let seq = 0, close = () => {};
  const bar = searchBar({ placeholder: "Search All Repos", value: appName, delay: 400, className: "find-search", onQuery: (q) => run(q) });
  const results = pinned(body, bar);
  results.classList.add("find-all-results");
  const open = sheet ?? ((o) => import("../nav/sheet.js").then(({ showSheet }) => showSheet(o)));
  Promise.resolve(open({ title: "Search All Repos", body })).then((c) => { if (typeof c === "function") close = c; });
  const ready = run(appName);
  return { close: () => close(), ready, el: body };

  async function run(q) {
    const turn = ++seq;
    if (!askable(q)) { results.replaceChildren(el("p", "group-footer", "Type a tweak or an app's name: two letters or more.")); return []; }
    results.replaceChildren(placeholder("list", 5));
    let rows, unchecked;
    try {
      const [json, have] = await Promise.all([api.search(String(q).trim()), sources()]);
      const all = mapResults(json, { have }), check = await outsideCheck(all);
      const likely = all.filter((r) => !r.repo.added && !blocked(r.repo.uri) && check(r).ok).slice(0, 40);
      if (turn !== seq) return likely; // a newer search: don't read these repos
      ({ kept: rows, unchecked } = await checkOwn(likely, check, { own, wait }));
    } catch (e) {
      if (turn === seq) results.replaceChildren(note(`Canister didn't answer: ${e.message}`));
      return [];
    }
    if (turn !== seq) return rows;
    results.replaceChildren(rows.length ? tweakList(rows, ctx, { onDone: () => close() }) : note("No tweaks for sideloaded apps found."),
      el("p", "group-footer", `From repos you haven't added, found by Canister (canister.me).${unchecked && rows.length ? " Some couldn't be checked and may need a jailbreak." : ""}`));
    return rows;
  }
}
