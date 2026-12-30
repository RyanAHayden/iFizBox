// F665a: Add to App's page, pushed like any other (Back returns to the tweak) and laid out as Installed's list: User |
// Recent in the nav bar, a pinned search bar, a row per app (icon, name, version, where it came from). The apps the
// tweak fits; then App Store copies, greyed, under Can't Take Tweaks with How to Get One; then Not Targeted.
//
//   await openAddToApp({ name, made, locked, not, works })   screens/tweaks.js addToApp's choice: the app tapped,
//                                                            or null once the page is left
// The route is Installed's "addtoapp:<n>" (screens/installed.js), pushed on whatever tab is showing (router.js
// mountLink). What it lists lives only in this page's session.
// F665b: in the sideload app a group on top gets other apps (Browse IPAs and its pages below this one, Choose from
// Files, Download from URL: screens/addtoapp-browse.js), which queue with the tweak in and stay on the page.
// SPDX-License-Identifier: GPL-3.0-or-later
import { el, plain, note } from "../nav/ui.js";
import { searchBar, pinned } from "../nav/searchbar.js";
import { showAlert } from "../nav/alert.js";
import { go as navGo, back as navBack } from "../nav/go.js";
import { loadStyle } from "../nav/motion.js";
import { onPageShow } from "../nav/pagestate.js";
import { parse } from "../router.js";
import { HOW_TO_GET_ONE, HOW_TO_TEXT } from "../core/tweaks.js";
import { APP_MODES, ADD_APP, addToAppPage, appSections, appSubtitle, modeControl, rowIconImage } from "./installed.js";
import { appIndex, signedIcons } from "./appindex-feed.js";
import { badgeCells } from "./appbadge.js";
import { detectMode } from "../core/settings.js";
import { browseActions, addGroup, browsePath, browseTitle, renderBrowse } from "./addtoapp-browse.js";

const requests = new Map(); // route segment -> the open page's state
let seq = 0;

// The icons of apps that carry none of their own, from their sources (as Installed's signed rows).
const sourceIcons = (rows) => signedIcons(rows.map((r) => ({ bundleId: r.id })), { records: rows });

export function openAddToApp(data, { go = navGo, back = navBack, win = globalThis, alert = showAlert, icons = sourceIcons, mode = detectMode() } = {}) {
  const token = `${ADD_APP}:${++seq}`;
  return new Promise((resolve) => {
    let picked = null, tab = null, off = () => {};
    const left = () => {
      const r = parse(win.location.hash);
      if (r.path.includes(token)) { tab = r.tab; return; }
      if (!tab || r.tab !== tab) return; // another tab: the page stays on its own tab's stack
      win.removeEventListener("hashchange", left);
      off();
      requests.delete(token);
      resolve(picked);
    };
    // Back after a tab switch replaces the history entry (app.js goBack), which fires no hashchange: the page below
    // being shown again says it too.
    off = onPageShow(() => true, left);
    requests.set(token, { data, alert, icons, mode: "user", query: "", found: null, draw: null,
      actions: mode === "sideload" && data.tweak ? browseActions(data, { alert }) : null,
      tap: (app) => { if (picked) return; picked = app; back(); } });
    win.addEventListener("hashchange", left);
    go({ tab: "installed", path: [token] });
  });
}

const rowOf = (app) => ({ id: app.bundleId, name: app.name, version: app.version || "", date: app.date || 0,
  icon: app.icon ?? null, category: app.category ?? null, sourceName: app.sourceName || app.from || "", app });

// What the page lists for a mode and a search: { made: sections, locked: rows, not: rows }.
export function addToAppList({ made = [], locked = [], not = [] }, { mode = "user", query = "", locale } = {}) {
  const sections = (apps) => appSections(apps.map(rowOf), { mode, query, locale });
  const flat = (apps) => sections(apps).flatMap((s) => s.rows);
  return { made: sections(made), locked: flat(locked), not: flat(not) };
}

export const noAppText = (name, works, browse = false) =>
  `${name} works in ${works ?? "apps you don't have"}. ${browse ? "Get that app with Browse IPAs, a file or a link above."
    : "Add that app's IPA to Install IPAs (or sign it here) first."}`;

function table(req, sections, { cls = "", detail = (r) => r.version || null, onTap = null } = {}) {
  const rows = sections.flatMap((s) => s.rows);
  const ul = plain(sections.map((s) => ({ header: s.header, rows: s.rows.map((r) => ({
    label: r.name, subtitle: appSubtitle(r), detail: detail(r), cls, icon: { text: r.name.charAt(0).toUpperCase() },
    ...(onTap ? { onClick: () => onTap(r.app), chevron: true } : {}),
  })) })));
  ul.classList.add("addtoapp-apps"); // tweaks.css sizes the icon images into their 29px tiles
  const cells = ul.querySelectorAll(":scope > .cell");
  rows.forEach((r, i) => rowIconImage(cells[i], { ...r, icon: r.icon || req.found?.get(r.id) || appIndex().icon(r.id) }));
  badgeCells(rows.map((r, i) => ({ host: cells[i]?.querySelector(".cell-icon"), bundleId: r.id, source: r.category }))).catch(() => {});
  return ul;
}

function lockedFooter(req) {
  const foot = el("p", "group-footer", "Apps from the App Store are locked by Apple, so tweaks can't go in. Add a decrypted IPA to My IPAs. ");
  const how = el("button", "link-button", HOW_TO_GET_ONE);
  how.type = "button";
  how.addEventListener("click", () => req.alert({ title: HOW_TO_GET_ONE, message: HOW_TO_TEXT, buttons: ["OK"] }));
  foot.append(how);
  return foot;
}

function content(req, route) {
  const { name, works, made = [], locked = [] } = req.data;
  const list = addToAppList(req.data, req);
  const out = [];
  if (req.actions && !req.query.trim()) out.push(addGroup(req, route, { added: req.actions.pickIpa }));
  if (!made.length && !locked.length) out.push(note(noAppText(name, works, Boolean(req.actions)), "empty"));
  if (list.made.length) out.push(table(req, list.made, { onTap: req.tap }));
  if (list.locked.length) {
    out.push(table(req, [{ header: "Can't Take Tweaks", rows: list.locked }], { cls: "tw-locked", detail: () => "App Store copy" }), lockedFooter(req));
  }
  if (list.not.length) {
    out.push(table(req, [{ header: "Not Targeted", rows: list.not }], { cls: "tw-locked" }),
      el("p", "group-footer", `${name}'s filter doesn't name these apps.`));
  }
  if (req.query.trim() && !list.made.length && !list.locked.length && !list.not.length) out.push(note("No matches."));
  return out;
}

function nav(route) {
  const req = requests.get(route.path[0]);
  const sub = browsePath(route.path);
  if (sub) return { title: browseTitle(sub), style: "plain" };
  const info = { title: "Add to App", style: "plain" };
  if (req) info.titleView = modeControl(APP_MODES, req.mode, (m) => { req.mode = m; req.draw?.(); });
  return info;
}

function render(body, route) {
  const req = requests.get(route.path[0]);
  body.classList.replace("grouped", "plain");
  if (!req) { body.replaceChildren(note("Open the tweak again to add it to an app.", "empty")); return; }
  loadStyle("tweaks.css"); // .tw-locked's grey
  body.replaceChildren();
  const sub = browsePath(route.path);
  if (sub && req.actions) { renderBrowse(body, route, req, sub); return; }
  const bar = searchBar({ placeholder: "Search Apps", ariaLabel: "Search apps", value: req.query, className: "installed-search",
    onQuery: (q) => { if (q !== req.query) { req.query = q; req.draw(); } } });
  const results = pinned(body, bar);
  req.draw = () => results.replaceChildren(...content(req, route));
  req.draw();
  const { made = [], locked = [], not = [] } = req.data;
  Promise.resolve().then(() => req.icons([...made, ...locked, ...not].map(rowOf))).then((found) => {
    if (found?.size) { req.found = found; req.draw(); }
  }, () => {});
}

Object.assign(addToAppPage, { nav, render });
