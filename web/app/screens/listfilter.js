// Search's scope bar and Filter button for a list opened from Browse (F426c, browse.js renderSearchableList): the
// segments, the Filter panel (filterpanel.js) with Sort at its top, and what they ask of the catalog (catalog.refine).
// F617: Installed, Price, Source and Section are one stored setting every list shares (settings.listFilters,
// searchscope.js sharedFilters); Sort is the page's own.
import { settings } from "../settings-store.js";
import { SECTION_GROUPS, sectionGroup } from "../core/sections.js";
import { el, segments } from "../nav/ui.js";
import { rowIcon } from "../icons/rowicons.js";
import { NAME } from "../brand.js";
import { SCOPES, scopesFor, scopeIndex, sheetActive, emptyFilters, searchFilters, sharedFilters } from "./searchscope.js";

// The panel loads after the page: imported from the top it would close an import cycle (it imports sources.js, which
// imports browse.js).
const panel = () => import("./filterpanel.js");

// F450: each Sort row's icon, by its label (a list's own order has one too).
export const SORT_ICONS = { Name: "sortName", Newest: "sortNewest", Rating: "sortRating", Featured: "sortFeatured",
  Popular: "sortPopular", "Most Installed": "sortInstalls", "Recently Updated": "sortUpdated", Default: "sortDefault", Author: "sortAuthor", Section: "sortSection" };
const sortIcon = (label) => rowIcon(SORT_ICONS[label] ?? "sortDefault");

// The sorts by what people here rated and installed (core/ratingsort.js rankByScore), and the footer that says so.
export const SCORED = [["Popular", "popular"], ["Rating", "rating"], ["Most Installed", "installs"]];
export const SCORED_NOTE = `Ratings and installs come from ${NAME} users.`;

// The Sort rows: the list's own order first, under the list's name for it, then the catalog's sorts not called the same
// (F450: Rating is the stars given here, catalog.refine's "rating"; unrated last).
export function listSorts(order) {
  const rest = [["Name", "name"], ["Newest", "newest"], ...SCORED];
  return [{ label: order, icon: sortIcon(order) },
    ...rest.filter(([label]) => label !== order).map(([label, value]) => ({ label, value, icon: sortIcon(label) }))];
}

// The panel's Section rows: the groups and sections the list's rows are in, plus the one picked now (it stays to be
// seen and undone once nothing is left in it).
export function listSections(rows, current = null) {
  const names = new Set(), groups = new Set();
  for (const r of rows) {
    if (!r.section) continue;
    names.add(r.section);
    const g = sectionGroup(r.section);
    if (g) groups.add(g);
  }
  if (current?.startsWith("group:")) groups.add(current.slice(6));
  else if (current) names.add(current);
  return { groups: SECTION_GROUPS.filter((g) => groups.has(g)),
    sections: [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })) };
}

// What catalog.refine is asked; undefined when nothing is picked (the list as it came).
export function refineOptions(f) {
  const out = { ...searchFilters(f), ...(f.sort ? { sort: f.sort } : {}) };
  return Object.keys(out).length ? out : undefined;
}

// Whether the panel holds anything the segments don't show (the Filter button looks selected then).
export const filterOn = (f, withSegments) => Boolean(f.sort || sheetActive(f) || (!withSegments && f.section));

// Whether the rows are by name, so under A–Z letters; `letters`: the list's own order is.
export const byName = (f, letters) => (f.sort ? f.sort === "name" : letters);

export const FILTERED_NOTE = "No packages match your filters.";

// The note for a list drawn with `count` of its `total` rows.
export function listNote({ count, total, filters, query, empty }) {
  if (count) return "";
  if (!total) return empty;
  return searchFilters(filters) ? FILTERED_NOTE : query.trim() ? "No packages match your search." : empty;
}

// F617: under the note of a list the filters left empty; every open list hears the stored filters go.
export function clearFiltersButton() {
  const b = el("button", "bar-button filters-clear", "Clear Filters");
  b.type = "button";
  b.hidden = true;
  b.addEventListener("click", () => settings.listFilters.clear());
  return b;
}

// -> { el, filters, used, sync(), applied(has), close(), draw() }. `order` names the list's own order, `withSegments`
// false leaves the segments out (a list already of one kind), `rows()` is the unfiltered list (null: the panel lists
// every section, Top 25's), `changed()` runs after each choice. `sync()` takes the stored filters (the page calls it
// when they change); `applied` and `used` are searchscope.js sharedFilters'.
export function listScope({ order, withSegments = true, rows, changed, oneSource = false }) {
  const filters = { ...emptyFilters(), sort: null };
  const shared = sharedFilters(filters, settings.listFilters);
  let drop = null;
  const scope = el("div", "search-scope list-scope");
  const seg = withSegments ? segments(SCOPES, {}, null, (name) => {
    filters.section = name === SCOPES[0] ? null : `group:${name}`;
    shared.save();
    draw();
    changed();
  }) : null;
  const button = el("button", "scope-filter", "Filter");
  button.type = "button";
  panel().catch(() => {}); // ready for the first tap
  button.addEventListener("click", async () => {
    if (drop) { drop.close(); return; }
    const at = location.hash;
    const { openFilterPanel } = await panel();
    if (drop || location.hash !== at) return;
    drop = openFilterPanel({ filters, anchor: scope, alive: () => location.hash === at,
      changed: () => { shared.save(); draw(); changed(); }, closed: () => { drop = null; draw(); },
      sorts: listSorts(order), oneSource, sectionRows: rows && (() => listSections(rows(), filters.section)),
      compatFooter: "Packages that say they don't work on this iPhone." });
    draw();
  });
  if (seg) scope.append(seg);
  scope.append(button);
  function draw() {
    const used = { ...shared.used, sort: filters.sort };
    if (seg) {
      const shown = scopesFor(settings.deviceType());
      const at = scopeIndex(used.section);
      seg.show(shown);
      // As in Search: a Tweaks or Themes choice shows All while those segments are hidden.
      seg.select(at > 0 && !shown.includes(SCOPES[at]) ? SCOPES[0] : SCOPES[at] ?? null);
    }
    button.textContent = drop ? "Done" : "Filter";
    button.classList.toggle("done", Boolean(drop));
    button.classList.toggle("selected", !drop && filterOn(used, withSegments));
  }
  draw();
  return { el: scope, filters, get used() { return shared.used; }, close: () => drop?.close(), draw, forget: shared.forget,
    sync: () => { const differed = shared.sync(); if (differed) draw(); return differed; },
    applied: async (has) => { const out = await shared.applied(has); draw(); return { ...out, sort: filters.sort }; } };
}
