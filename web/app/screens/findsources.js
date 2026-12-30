// Find Sources: the page that took More Sources' place (screens/moresources.js hands its routes here), over the source
// directory (core/directory.js). Apps | Tweaks and Filter, a search by source and by app, ADD with Add Source's
// questions (manage.js addDirectorySource). Listing and searching read no source's own URL.
//
//   #/sources/more                                              the page
//   #/sources/more/find/<q>                                     the page, searching <q>
//   #/sources/more/all/<apps|sources>/<new|updated|popular>     one whole list
//
// The rest puts the same rows on other pages: Search (forSearch, packageItem, passes, merge, decorate), Browse
// (outside, offers, findAppHref, newAppsHref) and Sources (offerSources). manage.js imports browse.js, so browse.js
// must import this file only with await import().
// SPDX-License-Identifier: GPL-3.0-or-later
import { el, plain, grouped, note, placeholder, buttonZone, segments } from "../nav/ui.js";
import { searchBar, pinned } from "../nav/searchbar.js";
import { showAlert } from "../nav/alert.js";
import { cleanSourceUrl } from "../core/sources.js";
import { sourceWarning } from "../core/warnings.js";
import { format } from "../router.js";
import { getBackend } from "../backend.js";
import { trustedNow } from "./safety.js";
import { directoryRows, addDirectorySource, recHref } from "./manage.js";
import { addButton } from "./addbutton.js";
import { findMoreOn, renderFind, addAllListed, labelOf, safePill, addButton as repoAddButton } from "./findmore.js";
import { canisterKey, canisterPackage, canisterHref } from "./canisterpage.js";
import { holdPreview } from "../shared-app-preview.js";
import { foreignName } from "../core/language.js";
import { sectionGroup } from "../core/sections.js";
import { SORT_ICONS } from "./listfilter.js";
import { rowIcon } from "../icons/rowicons.js";
import { handleOf } from "../nav/go.js";
import { stillChange } from "../nav/slide.js";
import { trustOf } from "../core/trust.js";
import * as dir from "../core/directory.js";
import { catalog } from "../catalog.js";

const href = (...p) => format({ tab: "sources", path: ["more", ...p] });
const SORTS = { new: "New", updated: "Recently Updated", popular: "Popular" };
const KINDS = { apps: "Apps", sources: "Sources" };
const APPS = "Apps", TWEAKS = "Tweaks";
const NO_LIST = "Couldn't load the list of sources. Check the connection and open this page again.";
let kind = APPS; // this and the filters are kept while the app runs
const picked = { sort: null, show: null, trust: null }; // null: New, every source, any trust
const navLabel = () => (kind === APPS ? "Submit" : "Add All");

export function nav(route, ctx) {
  const p = route.path;
  if (p[1] === "all") return { title: `${SORTS[p[3]] ?? ""} ${KINDS[p[2]] ?? ""}`.trim() };
  return { title: "Find Sources", right: { label: navLabel(), onClick: () => (kind === APPS ? submit(ctx) : addAllListed(ctx, { title: "Find Sources" })) } };
}

const rows = directoryRows;

export function setImg(li, url) {
  const slot = li?.querySelector(".cell-icon");
  if (!slot || !url) return;
  const img = new Image();
  img.alt = ""; img.decoding = "async"; img.loading = "lazy";
  img.onload = () => img.classList.add("loaded");
  img.onerror = () => img.remove();
  img.src = !url.startsWith("data:") && getBackend().assetUrl ? getBackend().assetUrl(url) : url;
  slot.append(img);
}

const letter = (t) => ({ text: String(t)[0]?.toUpperCase() ?? "?" });
const facts = (...t) => t.filter(Boolean).join(" · ");
const count = (n) => `${n} ${n === 1 ? "app" : "apps"}`;

function sourceCell(row, sort) {
  const d = row.rec.dir;
  const last = sort === "popular" && d.stars != null ? dir.stars(d.stars) : sort === "new" ? `found ${dir.ago(d.first)}` : d.upd ? `updated ${dir.ago(d.upd)}` : "";
  return { cell: { label: row.label, subtitle: dir.names(d), icon: letter(row.label), href: recHref(row), chevron: false },
    line: facts(count(d.count), last), img: d.icon, row };
}
// The app's own page, its source added or not (catalog.js unaddedCatalog); the source's when apps share the bundle ID.
const appHref = ({ row, app }) => (app.b && row.rec.dir.apps.filter((a) => a.b === app.b).length === 1
  ? format({ tab: "sources", path: [row.key, `package:${app.b}`] }) : recHref(row));
function appCell({ row, app }, sort) {
  const d = row.rec.dir;
  const last = sort === "popular" && d.stars != null ? dir.stars(d.stars) : dir.ago(app.t);
  return { cell: { label: app.n, subtitle: app.d || row.label, icon: letter(app.n), href: appHref({ row, app }), chevron: false },
    line: facts(row.label, last), img: app.i, row };
}
// ADD on a row of a source not added yet.
function directoryButton(row, ctx, redraw) {
  const b = addButton(row, ctx, redraw, { add: addDirectorySource });
  b.classList.add("find-add");
  return b;
}
// Rows with ADD; a tap opens the source's page, or the app's.
function list(sections, ctx, redraw) {
  const ul = plain(sections.map((s) => ({ header: s.header, rows: s.items.map((i) => i.cell) })));
  ul.classList.add("rec-list", "find-list", "dir-list");
  const cells = [...ul.querySelectorAll(".cell")];
  let at = 0;
  for (const s of sections) {
    for (const i of s.items) {
      const li = cells[at++];
      li.classList.add("source-row", "rec-row", "find-row", "dir-row", "dir-source");
      const line = el("span", "cell-subtitle dir-line", i.line);
      line.prepend(...safePill({ uri: i.row.rec.url }));
      li.querySelector(".cell-subtitle").after(line);
      setImg(li, i.img);
      buttonZone(li, directoryButton(i.row, ctx, redraw));
    }
  }
  return ul;
}

// Search's results: apps in sources not added yet, as rows of the same list, each placed by how well its name matches.
const tier = (n, q) => { const s = String(n ?? "").toLowerCase(); return s === q ? 0 : s.startsWith(q) ? 1 : s.includes(q) ? 2 : 3; };
// Each row's id is its own: YouTube mods share a bundle ID, and the list keeps its rows by id (nav/vlist.js keepItems).
export async function forSearch(q) {
  const all = (await rows()).filter((r) => !r.added);
  return dir.find(all, q).apps.filter(({ app }) => !foreignName(app.n, q)).map(({ row, app }) => ({ id: `out:${app.b}:${app.n}`, name: app.n, version: "", icon: app.i,
    short: `${row.label} · ${app.d || dir.ago(app.t)}`, group: "Apps", at: Date.parse(app.t), bundle: app.b, outside: { row, app } }));
}
// A package Canister found in a repo not added yet (extras.js discoveryGroup), as the same kind of row.
export const packageItem = (r, tweak) => ({ id: `out:${r.id}@${canisterKey(r.repo)}`, name: r.name, version: "", icon: r.icon, section: r.section, paid: r.paid,
  short: facts(r.repo.name, r.description), group: tweak ? "Tweaks" : sectionGroup(r.section), bundle: r.id, outside: { pkg: r } });
// Whether a row like that passes Search's filters (searchscope.js).
export function passes(x, f) {
  if (f?.mine || f?.source || f?.installed === "installed" || f?.platform) return false;
  if (f?.price && (f.price === "paid") !== Boolean(x.paid)) return false;
  if (f?.updated && !(x.at >= Date.now() - f.updated * 864e5)) return false;
  return !f?.section || (f.section.startsWith("group:") ? x.group === f.section.slice(6) : x.section === f.section);
}
// `mine`: every match of the person's own, the filtered-out ones too: a copy of one of them is still a duplicate.
export function merge(own, extra, q, mine = own) {
  const have = new Set(mine.flatMap((r) => [String(r.name).toLowerCase(), String(r.id).replace(/~.*$/, "")]));
  // Among the others only a name is dropped twice: mods share a bundle ID and are different apps.
  const add = extra.filter((x) => !have.has(x.name.toLowerCase()) && !have.has(x.bundle) && have.add(x.name.toLowerCase()));
  const key = q.toLowerCase(), out = [], left = [0, 1, 2, 3].map((t) => add.filter((x) => tier(x.name, key) === t));
  // best[i]: the best name match among own[i] and after. The others go ahead only of rows none of which matches as well
  // (the catalog also ranks by ID, so own rows aren't in order of their names' match).
  const best = own.map((r) => tier(r.name, key));
  for (let i = best.length - 2; i >= 0; i--) best[i] = Math.min(best[i], best[i + 1]);
  for (const [n, r] of own.entries()) {
    for (let i = 0; i < best[n]; i++) out.push(...left[i].splice(0));
    out.push(r);
  }
  return [...out, ...left.flat()];
}
export function decorate(row, item, ctx, redraw) {
  row.querySelector(".find-add")?.remove(); row.querySelector(".tap-zone")?.remove();
  row.classList.toggle("outside", Boolean(item.outside));
  if (!item.outside) return;
  const r = item.outside.pkg;
  if (r) {
    holdPreview(canisterKey(r.repo), r.id, canisterPackage(r));
    row._.a.href = canisterHref(r);
    buttonZone(row, repoAddButton(r.repo, ctx));
    return;
  }
  row._.a.href = appHref(item.outside);
  buttonZone(row, directoryButton(item.outside.row, ctx, redraw));
}

// ---- the same apps in Browse and Search ---------------------------------------------------------------------------
export const findAppHref = (q) => href("find", q);
export const newAppsHref = () => href("all", "apps", "updated");
// Apps only in sources not added yet: one the user's own sources already offer (same name or bundle ID) is left out.
export async function outside({ q = "", limit = 25 } = {}) {
  const all = (await rows()).filter((r) => !r.added);
  const found = q ? dir.find(all, q).apps : dir.sortApps(all, "updated", 1);
  const out = [];
  for (const x of found) {
    const mine = await catalog.partial.search(x.app.n).catch(() => []);
    const same = (r) => r.name?.toLowerCase() === x.app.n.toLowerCase() || (x.app.b && r.id === x.app.b);
    if (!mine.some(same)) out.push(x);
    if (out.length >= limit) break;
  }
  return out;
}
export function offers(found, ctx, { header, footer, redraw } = {}) {
  const items = found.map((x) => appCell(x, "updated"));
  const box = grouped([{ header, footer, rows: items.map((i) => i.cell) }]);
  [...box.querySelectorAll(".cell")].forEach((li, n) => {
    li.classList.add("source-row", "rec-row", "find-row", "dir-row");
    li.querySelector(".cell-subtitle").after(el("span", "cell-subtitle dir-line", items[n].line));
    setImg(li, items[n].img);
    buttonZone(li, directoryButton(items[n].row, ctx, redraw));
  });
  return box;
}

// The Sources page: the most starred sources not added yet, or the ones a search there matches.
export async function offerSources(q, ctx, redraw) {
  const all = (await rows()).filter((r) => !r.added);
  const hits = q ? dir.find(all, q).sources.slice(0, 20) : dir.sortSources(all.filter((r) => r.rec.dir.stars), "popular").slice(0, 5);
  if (!hits.length) return null;
  return list([{ header: q ? "More Sources to Add" : "Popular Sources You Don't Have", items: hits.map((r) => sourceCell(r, "popular")) }], ctx, redraw);
}

// The Filter panel's groups (filterpanel.js): Sort for app sources (Canister gives its repos one order), then what to leave out.
const filterGroups = (choice) => (set) => [
  ...(kind === APPS ? [choice("Sort", [["New"], ["Recently Updated", "updated"], ["Popular", "popular"]].map(([label, value]) =>
    ({ label, value, icon: rowIcon(SORT_ICONS[label === "New" ? "Newest" : label]) })), picked.sort, (v) => set("sort", v))] : []),
  choice("Show", [{ label: "All Sources", icon: rowIcon("filterAny") }, { label: "Not Added Yet", value: "new", icon: rowIcon("filterNew") }], picked.show, (v) => set("show", v)),
  choice("Trust", [{ label: "Any", icon: rowIcon("filterAny") }, { label: "Known Safe and Trusted", value: "safe", icon: rowIcon("filterSafe") }], picked.trust, (v) => set("trust", v),
    "Unknown sources haven't been checked. That doesn't make them bad."),
];

export function render(body, route, ctx) {
  const p = route.path;
  if (p[1] === "all" && SORTS[p[3]]) return renderAll(body, p[2], p[3], ctx);
  const box = el("div", "find-more dir");
  let q = p[1] === "find" ? p[2] ?? "" : "", turn = 0, tweaks = null, drop = null;
  if (p[1] === "find" || !findMoreOn()) kind = APPS;
  const bar = searchBar({ value: q, delay: 300, className: "find-search", onQuery: (t) => { q = t.trim(); draw(); } });
  // Apps | Tweaks and Filter, as Search's scope bar (listfilter.js)
  const scope = el("div", "search-scope list-scope"), filter = el("button", "scope-filter", "Filter");
  filter.type = "button";
  if (findMoreOn()) scope.append(segments([APPS, TWEAKS], {}, kind, (k) => { kind = k; drop?.close(); showKind(); draw(); }));
  scope.append(filter);
  const mark = () => {
    filter.textContent = drop ? "Done" : "Filter";
    filter.classList.toggle("done", Boolean(drop));
    filter.classList.toggle("selected", !drop && Boolean(picked.show || picked.trust || (kind === APPS && picked.sort)));
  };
  filter.addEventListener("click", async () => {
    if (drop) return drop.close();
    const at = location.hash;
    const { openFilterPanel, choiceGroup } = await import("./filterpanel.js"); // not a static import: it imports sources.js
    if (drop || location.hash !== at) return;
    drop = openFilterPanel({ filters: picked, anchor: scope, alive: () => location.hash === at, groups: filterGroups(choiceGroup),
      changed: () => { mark(); draw(); }, closed: () => { drop = null; mark(); } });
    mark();
  });
  const showKind = () => {
    bar.input.placeholder = kind === APPS ? "Search Sources and Their Apps" : "Search Tweak Sources";
    bar.input.setAttribute("aria-label", bar.input.placeholder);
    const b = handleOf(body)?.rightButton();
    if (b) b.textContent = navLabel();
    tweaks = null;
    mark();
  };
  body.replaceChildren();
  pinned(body, bar, scope).append(box);
  showKind();
  // The switch, a filter, the sort and a search change the list at once, as Search's and Installed's do: no fading
  // copy of the old list, no sliding rows. ADD's redraw (`added`) still slides.
  const draw = async (still = true) => {
    const t = ++turn;
    const show = (...nodes) => (still ? stillChange(box, () => box.replaceChildren(...nodes)) : box.replaceChildren(...nodes));
    if (kind === TWEAKS) {
      if (!tweaks) {
        const pane = el("div");
        pane.dataset.noslide = ""; // renderFind draws in it a moment later too
        show(pane);
        tweaks = renderFind(pane, ctx, { bare: true, keep: (r) => !(picked.show && r.added) && !(picked.trust && labelOf(r).kind === "unknown") });
      }
      return tweaks.draw(q);
    }
    if (!dir.directory().length) show(placeholder("list", 6));
    const trusted = trustedNow();
    const all = (await rows()).filter((r) => !(picked.show && r.added) && !(picked.trust && trustOf({ uri: r.rec.url }, { trusted }) === "unknown"));
    if (t !== turn) return;
    if (!all.length) return show(note(dir.directory().length ? "No sources match your filters." : NO_LIST));
    if (q) return drawFound(all, show);
    const sort = picked.sort ?? "new";
    show(list([{ header: SORTS[sort], items: dir.sortSources(all, sort).map((r) => sourceCell(r, sort)) }], ctx, added), foot());
  };
  const added = () => draw(false);
  // Sources by name, then the apps that match, each opening its own page.
  const drawFound = (all, show) => {
    const f = dir.find(all, q);
    const sections = [{ header: "Sources", items: f.sources.map((r) => sourceCell(r, "updated")) },
      { header: "Apps", items: f.apps.map((x) => appCell(x, "updated")) }].filter((s) => s.items.length);
    show(sections.length ? list(sections, ctx, added) : note("No sources or apps found."));
  };
  return draw();
}

// ---- Submit ------------------------------------------------------------------------------------------------------
// The server reads and checks the link (worker/src/directory.js); it is listed only once a person approved it there.
export async function submit(ctx) {
  const { index, value } = await showAlert({ title: "Submit a Source", message: "Everyone can find it once the link is checked.",
    input: { placeholder: "https://", value: "https://", type: "url", paste: cleanSourceUrl }, buttons: ["Cancel", "Submit"], cancel: 0 });
  if (index !== 1) return;
  const url = cleanSourceUrl(value) || value.trim();
  const say = (title, message) => showAlert({ title, message, buttons: ["OK"] });
  const listed = (name) => say("Already Listed", `${name} is in Find Sources.`);
  await dir.loadDirectory();
  const have = dir.directory().find((s) => dir.slash(s.url) === dir.slash(url));
  if (have) return listed(have.name);
  if (sourceWarning(url)) return say("Can't Be Listed", "This is a known piracy source.");
  const hide = ctx.showHUD("Checking");
  let got;
  try { got = await dir.submit(url); } catch (e) { hide(); return say(e.code === "refused" ? "Can't Be Listed" : "Couldn't Submit", e.message); }
  hide();
  if (got.status === "listed") return listed(got.name);
  if (got.status === "waiting") return say("Already Submitted", `${got.name || "It"} is waiting to be checked.`);
  return say("Source Submitted", `${got.name || "It"} has ${count(got.count)}. If it passes the check, it'll be under New, marked Unknown until people trust it.`);
}

const foot = () => el("p", "group-footer find-credit", "Found on GitHub, on iOS-Hub and by users.");

async function renderAll(body, k, sort, ctx) {
  const box = el("div", "find-more dir");
  body.replaceChildren(box);
  const draw = async () => {
    const all = await rows();
    if (!all.length) return box.replaceChildren(note(NO_LIST));
    if (k === "sources") return box.replaceChildren(list([{ items: dir.sortSources(all, sort).map((r) => sourceCell(r, sort)) }], ctx, draw));
    box.replaceChildren(offers(dir.sortApps(all.filter((r) => !r.added), sort, 3).slice(0, 200), ctx, { redraw: draw }));
  };
  return draw();
}
