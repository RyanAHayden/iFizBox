// Search tab: the kit's "grey search bar" over a virtualised result list. Every keystroke (debounced) asks the
// catalog in the parse worker, which matches name, id, description, Author and Maintainer (core/catalog.js
// search), best matches first. Results open the package page; its Author row lists all their packages.
// Below the root, the routes are screens/browse.js tokens (package:<id>, author:<name>).
//
// Filters (F35): under the bar, iOS 6's search scope bar: a segmented control over the broad kinds (All, Tweaks,
// Themes, Apps: core/catalog.js SECTION_GROUPS) and a Filter button whose drop-down panel picks a section, a source,
// installed or not, free or paid, and Show Incompatible. Show Incompatible is the Works on My Phone setting turned
// round (F17), so Search, Sections and Settings agree; an exact name or id match shows even when it can't work, in
// red with the reason under it (browse.js bindRow).
//
// Sources not added: their apps (Find Sources' directory) and packages (Canister) are rows of the same list, with ADD
// (findsources.js merge and decorate). The panel's Search In: Only My Sources leaves them out.
//
// Recent (F100, from Zebra): with the field empty, a grouped Recent table of the last five queries (saved on
// Search or when a result is opened; core/settings.js recentSearches) with Clear in its header; a tap runs one again.
import * as browse from "./browse.js";
import { appIndex } from "./appindex-feed.js";
import { catalog, ALL, scores } from "../catalog.js";
import { compatFilterOn } from "../device.js";
import { settings } from "../settings-store.js";
import { searchable } from "../core/catalog.js";
import { normalRepo } from "../core/canister.js";
import { tweakSourcesOn } from "../core/sources.js"; // F305
import { openFilterPanel, sourceChoices } from "./filterpanel.js";
import { SCOPES, scopesFor, scopeIndex, sheetActive, emptyFilters, searchFilters, sharedFilters } from "./searchscope.js"; // F426c
import { clearFiltersButton, FILTERED_NOTE, SCORED, SORT_ICONS } from "./listfilter.js"; // F617
import { rowIcon } from "../icons/rowicons.js";
import { outdated } from "./storeage.js"; // F618
import { getBackend } from "../backend.js";
import { loadNew, onLanded, onSettled, isLoading } from "./sources.js";
import { grouped, el, segments } from "../nav/ui.js";
import { discoveryGroup } from "./extras.js";
import { onSourcesChanged } from "./manage.js";
import * as finder from "./findsources.js";
import { searchBar, pinned } from "../nav/searchbar.js";
import { detectMode } from "../core/settings.js";
import { onPageShow } from "../nav/pagestate.js"; // B172

export const title = "Search";
export { SCOPES, scopesFor, scopeIndex, sheetActive };

// The query is kept for the session; the filters (section, source, installed, price; searchscope.js) are the stored
// ones every list shares (F617).
const state = { query: "", seq: 0, filters: { ...emptyFilters(), mine: null, sort: null } }; // Search's own: mine (kept too), sort
const SORTS = [["Best Match", null], ...SCORED].map(([label, value]) => ({ label, value, icon: rowIcon(SORT_ICONS[label] ?? "sortDefault") }));
// How long the list waits for the apps of sources not added (their directory is fetched once a visit) before it is
// drawn without them; they join it when they come.
const OUTSIDE_WAIT = 300;
const shared = sharedFilters(state.filters, settings.listFilters);
// Whether Search can have a Source or Section: not a source that is gone or that this device type hides, a kind whose
// segment it hides, nor a section no package is in.
async function canHave(key, value) {
  const type = settings.deviceType();
  if (key === "source") return sourceChoices(await getBackend().sources(), type).some((s) => s.value === value);
  const at = scopeIndex(value);
  if (at > 0) return scopesFor(type).includes(SCOPES[at]);
  if (value.startsWith("group:")) return true;
  return (await catalog.partial.sections(ALL)).sections.some((s) => s.name === value);
}
let drop = null; // Search's open Filter panel (filterpanel.js): { close() }
let rootInput = null; // the root page's field, for reselect()

// B75: sources added but never loaded (Manage > Recommended > Add All, then Search) load at once, under the Sources
// tab's reload bar (screens/sources.js loadNew: one shared run, Refresh's words, progress and Cancel), and the query
// runs again each time one's packages reach the catalog, so they show without leaving Search. Called on opening;
// `follow.load()` again as a query is typed (a source tried once is not asked again). `alive()` false (the page was
// left) unsubscribes. `load`, `landed`, `changed` and `loaded` are for the tests.
// B98: an add (a result's ADD, Manage's Add / Add All; manage.js onSourcesChanged, whose listener in
// screens/sources.js starts the load) runs it at once too, so the added source's ADD rows go; and so does
// any catalog load (catalog.onLoaded): Add Source opens the source's page, whose catalog.ensure() often reads the new
// source before the reload bar's run gets to it, and that path never fires onLanded.
// B141: each visit keeps its own `retry` set, so a source whose last fetch failed or that has no apps (first launch,
// the network still coming up) loads once more per visit (core/sources.js retryFilter), not only never-loaded ones;
// and a run ending (screens/sources.js onSettled) runs the query again, so "still loading" turns into the answer.
export function followNewSources(ctx, rerun, alive = () => true,
  { load = loadNew, landed = onLanded, changed = onSourcesChanged, loaded = catalog.onLoaded, settled = onSettled,
    partial = catalog.onPartial } = {}) {
  const offs = [];
  const off = () => { for (const f of offs.splice(0)) f?.(); };
  const listen = (subscribe) => offs.push(subscribe(() => { if (!alive()) { off(); return; } rerun(); }));
  listen(landed);
  listen(changed);
  listen(loaded);
  listen(settled);
  listen(partial); // B568: more sources landed while others are still out
  const retry = new Set();
  const kick = async () => { try { return await load(ctx, { retry }); } catch { return null; } };
  kick();
  return { load: kick, off };
}

// B141: the note under an answered query: nothing when it found rows; while sources are still loading (the reload
// bar's run) it says so rather than No Results, which comes once they have all answered.
export const LOADING_NOTE = "Sources are still loading…";
export const emptyNote = (count, loading) => (count ? "" : loading ? LOADING_NOTE : "No Results");

// B846: Canister is asked once a query, so a repo added since (`sources`, the person's own now) still has its rows in
// that answer: they are left out, as a new search would leave them out.
export function stillOutside(packages, sources) {
  const have = new Set(sources.map((s) => normalRepo(s.uri)));
  return packages.filter((x) => !have.has(normalRepo(x.outside.pkg.repo.uri)));
}
const sameSources = (a, b) => a.length === b.length && a.every((s, i) => s.uri === b[i].uri);

// F100: the Recent table's rows (nav/ui.js grouped), one per query, a tap hands it to `pick`.
export function recentRows(list, pick) {
  return (list || []).map((q) => ({ label: q, cls: "recent-row", onClick: () => pick(q) }));
}

// A tap on the Search tab while already on its root (nav/tabbar.js tapTab, F36): focus the field. Called straight
// from the tap's click handler, never after an await or timer, or iOS won't bring up the keyboard.
export function reselect() {
  if (drop) { drop.close(); return true; } // an open Filter panel closes first
  if (!rootInput || !rootInput.isConnected) return false;
  rootInput.focus();
  return true;
}

// The field's placeholder (user 2026-11-19): tweaks in the jailbreak app, apps everywhere else.
export const searchPlaceholder = (mode = detectMode()) => (mode === "jailbreak" ? "Search Tweaks" : "Search Apps");

export function nav(route) {
  if (route.path.length) return browse.nav(route);
  return { title: "Search", style: "plain" };
}

export function render(body, route, ctx) {
  if (route.path.length) {
    browse.render(body, route, ctx);
    return;
  }
  // The shared bar (nav/searchbar.js): its Cancel empties the field and puts the keyboard away; Search saves the
  // query to Recent.
  const bar = searchBar({ placeholder: searchPlaceholder(), ariaLabel: "Search packages: name, description or author",
    value: state.query, delay: 120, className: "has-scope", onQuery: () => { appIndex().clearFailed(); run(); }, // T224: a new search retries icons that failed before
    onSubmit: (q) => settings.recentSearches.add(q),
    onFocus: () => drop?.close() }); // typing a search puts the Filter panel away
  const input = bar.input;
  rootInput = input;

  shared.sync(); // F617: chosen on another list before this page was drawn
  // The scope bar: segments, then Filter.
  const scope = el("div", "search-scope");
  const seg = segments(SCOPES, {}, null, (name) => {
    state.filters.section = name === SCOPES[0] ? null : `group:${name}`;
    shared.save();
    drawScope();
    run();
  });
  const filterButton = el("button", "scope-filter", "Filter");
  filterButton.type = "button";
  filterButton.addEventListener("click", () => {
    if (drop) drop.close();
    else {
      drop = openFilterPanel({ filters: state.filters, anchor: scope, everywhere: true, sorts: SORTS, alive: () => /^#\/search\/?$/.test(location.hash),
        changed: () => { shared.save(); drawScope(); run(); }, closed: () => { drop = null; drawScope(); } });
      drawScope();
    }
  });
  scope.append(seg, filterButton);
  function drawScope() {
    const shown = scopesFor(settings.deviceType());
    const at = scopeIndex(shared.used.section);
    seg.show(shown);
    // A Tweaks or Themes choice left from Jailbroken shows All while those segments are hidden.
    seg.select(at > 0 && !shown.includes(SCOPES[at]) ? SCOPES[0] : SCOPES[at] ?? null);
    // While the panel is open the button is a blue Done that puts it away.
    filterButton.textContent = drop ? "Done" : "Filter";
    filterButton.classList.toggle("done", Boolean(drop));
    filterButton.classList.toggle("selected", !drop && Boolean(state.filters.mine || state.filters.sort || sheetActive(shared.used)));
  }
  drawScope();

  const note = document.createElement("p");
  note.className = "empty search-note";
  // The bar and its scope row stay put, as Cydia's search bar does on the 4S (ref/4s/screens/search-85.png); only the
  // results scroll, and bounce, under them (packages.css .search-root).
  const results = pinned(body, bar, scope);
  // F100: the Recent table, shown in place of the note while the field is empty.
  const recent = el("div", "search-recent");
  const clear = clearFiltersButton(); // F617
  results.append(note, clear, recent);

  const list = browse.packageList(results, route, [], { letters: false, noTv: true, olderCopy: true, hides: true,
    decorate: (row, item) => finder.decorate(row, item, ctx, () => run({ again: true })) }); // B529: no tvOS pill in Search
  results.append(list.el);
  // F20: packages from sources the user hasn't added (Canister), as rows of the same list; its box only says an error.
  // B33: its rows not built for this device follow Show Incompatible too (settings.onChange below runs it again).
  let packages = [];
  let sources = []; // B846: as the last run read them
  const readSources = () => getBackend().sources().catch(() => sources);
  const others = discoveryGroup(ctx, { hideIncompatible: compatFilterOn, onRows: (rows, q, tweaks) => {
    packages = rows.map((r) => finder.packageItem(r, tweaks));
    if (found?.q === q) paint(true);
  } });
  results.append(others.el);

  // Show Incompatible, the iOS version or the Architecture changed (here, in the sheet or in Settings): search
  // again. A page left behind unsubscribes.
  const off = settings.onChange((key) => {
    if (key === "recentSearches") { if (body.isConnected) drawRecent(); else off(); return; }
    if (key === "listFilters") { // F617: changed on another list, or by Clear Filters
      if (!body.isConnected) off();
      else if (!shared.saving) { shared.sync(); if (copies.get(body)?.asked !== askedKey()) { drawScope(); run(); } }
      return;
    }
    if (!["worksOnMyPhone", "iosVersion", "arch", "device"].includes(key)) return;
    if (!body.isConnected) { off(); return; }
    if (key === "device") drawScope();
    run();
  });

  function drawRecent() {
    const items = input.value.trim() ? [] : settings.recentSearches.list();
    recent.replaceChildren();
    recent.hidden = !items.length;
    note.hidden = !input.value.trim() && items.length > 0;
    if (!items.length) return;
    recent.append(grouped([{ header: "Recent", rows: recentRows(items, pick) }]));
    const clear = el("button", "recent-clear", "Clear");
    clear.type = "button";
    clear.addEventListener("click", () => settings.recentSearches.clear());
    recent.querySelector(".group-header").append(clear);
  }
  // A Recent row: search it again, as if typed and Searched (it moves to the top).
  function pick(q) {
    bar.set(q);
    settings.recentSearches.add(q);
    run();
    input.blur();
  }
  // Opening a result saves the query that found it.
  results.addEventListener("click", (e) => {
    if (e.target.closest?.("a[href]") && !recent.contains(e.target)) settings.recentSearches.add(input.value);
  });
  // B75: `again`: the same query run once more because a source's packages landed: the list keeps its scroll and
  // Canister isn't asked again.
  async function run({ again = false } = {}) {
    const q = input.value.trim();
    // B172: only a run the user started here sets the session's query: a source landing re-runs every copy still
    // drawn (again), and a copy left behind would put its old text back.
    if (!again) state.query = input.value;
    const copy = copies.get(body); // what this copy last asked
    if (copy && !again) copy.asked = askedKey();
    const seq = ++state.seq;
    if (!again) {
      packages = [];
      others.el.hidden = false;
      // One character searches here; Canister needs two (core/canister.js askable()).
      // jailbreak packages only; F305: and the sideload app's tweaks for its apps (extras.js keeps injectable ones)
      others.search(searchable(q) && !state.filters.mine && (settings.deviceType() !== "none" || tweakSourcesOn(settings.deviceType(), detectMode())) ? q : "");
      drawRecent();
      if (searchable(q)) follow.load(); // B75: anything added since opening loads too
    }
    if (!searchable(q)) {
      found = null;
      list.setItems([]);
      note.textContent = "Package names, descriptions and authors.";
      clear.hidden = true;
      return;
    }
    if (!again) { note.textContent = ""; clear.hidden = true; }
    let rows, all, filtered = false; // all: without the filters; filtered: nothing found only because of them
    try {
      const filters = searchFilters(await shared.applied(canHave, { always: true }));
      drawScope();
      sources = await readSources();
      rows = await catalog.partial.search(q, filters); // B568: never waits for a slow source
      all = filters ? await catalog.partial.search(q) : rows;
      filtered = !rows.length && all.length > 0;
      if (outdated.active()) await outdated.ready(); // F618: kept answers apply to the first draw
    } catch (e) {
      if (seq === state.seq) note.textContent = e.message;
      return;
    }
    if (seq !== state.seq) return; // a newer keystroke won
    if (!again) results.scrollTop = 0;
    browse.rememberNames(rows);
    const coming = finder.forSearch(q).catch(() => []);
    const extra = await Promise.race([coming, new Promise((done) => setTimeout(done, OUTSIDE_WAIT, null))]);
    const sort = state.filters.sort;
    let rank = (items) => items; // Best Match: as merged
    if (sort) {
      const [got, { rankByScore }] = await Promise.all([scores(), import("../core/ratingsort.js")]);
      rank = (items) => rankByScore(items, sort, got, (r) => r.bundle ?? r.id);
    }
    if (seq !== state.seq) return;
    const mine = found = { rows, all, filtered,extra: extra ?? [], waiting: !extra, q, rank };
    paint();
    if (!extra) coming.then((late) => {
      if (found !== mine || !body.isConnected) return;
      found.extra = late;
      found.waiting = false;
      paint(true);
    });
    const loading = catalog.loading();
    // B568: a load that ends with nothing new tells no one, so ask for its end.
    // Asked once a load: each ensure() during one reads the source list again.
    if (loading && !rows.length) ending ??= catalog.ensure().then(() => { ending = null; if (body.isConnected) run({ again: true }); }, () => { ending = null; });
  }
  let ending = null;
  // F618: the last search's answer as the list shows it, without the outdated apps while that filter is on. `keep`:
  // App Store answers came in, so the rows go from where they stand (and a note left by the query stays put).
  let found = null;
  function paint(keep = false) {
    const canister = stillOutside(packages, sources);
    others.el.hidden = packages.length > 0 && !canister.length; // B846: its note speaks of rows that are gone
    const more = [...found.extra, ...canister];
    const shown = found.rank(finder.merge(outdated.rows(found.rows), more.filter((x) => finder.passes(x, shared.used)), found.q, found.all));
    if (keep) list.keepItems(shown);
    else list.setItems(shown);
    const filtered = !shown.length && !found.waiting && (found.filtered || found.rows.length > 0 || more.length > 0);
    note.textContent = filtered ? FILTERED_NOTE : found.waiting && !shown.length ? "" : emptyNote(shown.length, isLoading() || catalog.loading());
    clear.hidden = !filtered;
  }
  const offOutdated = outdated.subscribe(() => {
    if (!body.isConnected) offOutdated();
    else if (found && outdated.active()) paint(true);
  });
  // B75: opening Search loads sources never loaded; each one landing runs a typed query again.
  const follow = followNewSources(ctx, () => {
    const q = input.value.trim();
    if (!searchable(q)) return;
    run({ again: true });
  }, () => body.isConnected);
  // B846: coming back to the page. The package page's Add Source tells no listener, so a source added (or removed)
  // since the last run is seen here: the query runs again, and the new source loads.
  async function recheck() {
    if (!found || sameSources(sources, await readSources())) return;
    follow.load();
    run({ again: true });
  }
  run();
  copies.set(body, { input, bar, drawScope, run, recheck, asked: askedKey() });
}

// B172: Search's root page can be on screen twice, its own tab and pushed on Home (Find Extensions for Applications:
// router.js rootOn). Each copy has its own field and list (render's closures); the query and filters are the
// session's (state) and rootInput is the copy drawn last. A copy that comes back to the top (a tab switch, Back)
// becomes reselect()'s field, and takes the query and filters the other copy left and searches again. -> true when it
// searched again.
const copies = new WeakMap(); // a root copy's body -> { input, bar, drawScope, run, recheck, asked }
const askedKey = () => JSON.stringify([state.query, state.filters]);
export function showCopy(body) {
  const copy = body && copies.get(body);
  if (!copy) return false;
  rootInput = copy.input;
  shared.sync();
  if (copy.asked === askedKey() && copy.input.value === state.query) { copy.recheck(); return false; }
  copy.bar.set(state.query);
  copy.drawScope();
  copy.run();
  copy.asked = askedKey();
  return true;
}
onPageShow((route) => route.tab === "search" && !route.path.length, (_route, el) => showCopy(el));
