// The routes of finding sources. #/sources/more (and the old #/sources/manage/recommended), with /all and /find under
// it, is Find Sources (screens/findsources.js), which took More Sources' place (F327). Opened from the Sources tab's
// Find Sources row, from Home (on Home's own stack: router.js mountLink) and from Manage. The old #/sources/more/apps
// (a saved link to the App Sources page, now gone) opens Find Sources too.
//
//   moreRow()            the Sources tab's and Home's row (icons/rowicons.js moreSources: a white plus, no badge)
//   notAddedCount()      -> 0: the Sources row has no badge
import { note } from "../nav/ui.js";
import { format } from "../router.js";
import { rowIcon } from "../icons/rowicons.js";
import { FIND_SOURCES_LINE } from "../core/sources.js";
import * as finder from "./findsources.js"; // Find Sources, this page's root

export const MORE = "more";
export const moreHref = (...p) => format({ tab: "sources", path: [MORE, ...p] });

// #/sources/more, and the old #/sources/manage/recommended (its preview pages below it stay manage.js's).
export function page(route) {
  const p = route.path;
  if (p[0] === "manage" && p[1] === "recommended" && p.length === 2) return "root";
  if (p[0] !== MORE) return null;
  if (p.length === 1 || p[1] === "all" || p[1] === "find" || (p[1] === "apps" && p.length === 2)) return "root";
  return "missing";
}
export const isMore = (route) => page(route) != null;

export function nav(route, ctx) {
  return page(route) === "root" ? finder.nav(route, ctx) : { title: "Not Found" };
}

export function render(body, route, ctx) {
  if (page(route) === "root") return finder.render(body, route, ctx);
  body.replaceChildren(note("Nothing here."));
}

// The Sources tab's and Home's row.
export function moreRow() {
  return { label: "Find Sources", subtitle: FIND_SOURCES_LINE,
    href: moreHref(), icon: rowIcon("moreSources"), cls: "more-sources-row" };
}

// Find Sources wears no badge.
export async function notAddedCount() {
  return 0;
}
