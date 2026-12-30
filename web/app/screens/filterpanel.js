// The Filter panel (F35; F426a moved it out of screens/search.js): Search In (Search), Sort, Show Incompatible, Hide
// Outdated Apps (F618), Clear Filters, Updated, Installed, Price, Works On (Lite, F624b), Source and Section. It drops
// down from under its page's scope bar and covers only the results (the search field and the segments stay), like a
// menu. Transform only. It changes the object a page gives it; the page stores the choice
// (F617, searchscope.js sharedFilters).
// Show Incompatible is the Works on My Phone setting turned round (F17), so Search, Sections and Settings agree.
import { catalog, ALL } from "../catalog.js";
import { compatFilterOn } from "../device.js";
import { settings } from "../settings-store.js";
import { detectMode } from "../core/settings.js";
import { createSwitch } from "../nav/switch.js";
import { SECTION_GROUPS } from "../core/catalog.js";
import { displayName, sourcesFor, sourceIcons } from "../core/sources.js";
import { sourceIconImage } from "../source-icon.js";
import { orderSources, loadOrder } from "../core/sourcelist.js";
import { getBackend } from "../backend.js";
import { grouped, el } from "../nav/ui.js";
import { EASE } from "../nav/motion.js";
import { loadNew } from "./sources.js";
import { emptyFilters, searchFilters } from "./searchscope.js"; // F426c
import { SCORED_NOTE } from "./listfilter.js";
import { rowIcon } from "../icons/rowicons.js";
import { sectionIconUrl } from "../core/sectionicons.js";

export { emptyFilters, searchFilters };

// F53: the Filter panel's Source rows: only the sources the device type shows (Not Jailbroken: AltStore ones,
// core/sources.js sourcesFor), in the Sources tab's order (Manage > Sources, F45) and by its display name.
export function sourceChoices(list, type, order = null) {
  return sourcesFor(orderSources(list, order), type).shown.map((s) => ({ label: displayName(s), value: s.key, source: s }));
}

// One choice group: a row per option (with its `icon` when given), the chosen one checked; a tap picks it and redraws.
// F449: an option with a `source` shows that source's icon as on the Sources tab (its letter until the picture loads).
export function choiceGroup(header, options, current, pick, footer) {
  const g = grouped([{ header, footer, rows: options.map((o) => ({
    label: o.label,
    ...(o.source ? { icon: { text: displayName(o.source)[0]?.toUpperCase() ?? "?", cls: "filter-source-icon" } } : o.icon ? { icon: o.icon } : {}),
    checked: (o.value ?? null) === (current ?? null), onClick: () => pick(o.value ?? null),
  })) }]);
  const cells = g.querySelectorAll(".cell");
  options.forEach((o, i) => {
    if (o.source) cells[i]?.querySelector(".cell-icon")?.append(sourceIconImage(o.source.key, sourceIcons(o.source), getBackend()));
  });
  return g;
}

// [label, value, icon name] -> an option of choiceGroup. The tile is asked for as it's drawn: PRICES outlives a
// Theme > Style change.
export const option = ([label, value, icon]) => ({ label, value, get icon() { return rowIcon(icon); } });
export const PRICES = [["Free and Paid", null, "filterAny"], ["Free", "free", "filterFree"], ["Paid", "paid", "filterPaid"]].map(option);
// The Section rows, each with its Cydia section icon. `count(section)` -> how many are in it, when the page knows.
export function sectionOptions(groups, sections, count = null) {
  const row = (label, value, of) => { const src = sectionIconUrl(of); return { label, value, icon: src ? { cls: "row-icon", src } : rowIcon(of === "Apps" ? "filterApps" : "sortSection") }; };
  return [option(["All Sections", null, "filterAny"]), ...groups.map((g) => row(`All ${g}`, `group:${g}`, g)),
    ...sections.map((s) => row(count ? `${s} (${count(s).toLocaleString()})` : s, s, s))];
}

let shown = null; // the one open panel: { close() }

// Opens the panel, closing any other. `filters` (emptyFilters()) is the page's own and is changed in place; `anchor` is
// the element it drops from under; `changed()` runs after each change; `closed()` once, as it is put away (close(), or
// `alive()`, whether its page is still the open one, false after a navigation). -> { close }
// F426c, a list's own (listfilter.js): `sorts` ([{ label, value }]) is a Sort group at the top (filters.sort, which
// Clear Filters leaves), `sectionRows()` -> { groups, sections } the Section rows instead of every section, and
// `compatFooter` the words under Show Incompatible.
// `everywhere` (Search): Search In at the very top (filters.mine: only the user's own sources). `oneSource` (a list of
// one source's packages) leaves the Source rows out. `groups(set)` -> the panel's groups in place of the packages' ones
// (Find Sources), over the page's own filter keys, with Clear Filters (which leaves Sort) while any is set;
// `set(key, value)` picks one.
export function openFilterPanel({ filters: f, anchor, alive, changed, closed, sorts = null, sectionRows = null, groups = null, oneSource = false, everywhere = false,
  compatFooter = "Packages that say they don't work on this iPhone. An exact name always shows, in red." }) {
  shown?.close();
  const box = el("div", "grouped filter-sheet filter-drop-inner");
  box.dataset.scroller = ""; // the iOS 6 scroll indicator follows it too (nav/scroller.js)
  const wrap = el("div", "filter-drop");
  wrap.style.top = Math.round(anchor.getBoundingClientRect().bottom) + "px";
  wrap.append(box);
  document.body.append(wrap);
  box.animate([{ transform: "translateY(-100%)" }, { transform: "none" }], { duration: 280, easing: EASE });
  const onRoute = () => { if (!alive()) close(); };
  addEventListener("hashchange", onRoute);
  function close() {
    if (shown !== ctl) return;
    shown = null;
    removeEventListener("hashchange", onRoute);
    closed?.();
    const a = box.animate([{ transform: "none" }, { transform: "translateY(-100%)" }], { duration: 220, easing: EASE, fill: "forwards" });
    a.finished.then(() => wrap.remove(), () => wrap.remove());
  }
  const ctl = { close };
  shown = ctl;
  let sources = [], sections = [];
  const set = (key, value) => { f[key] = value; draw(); changed(); };
  const clearRow = (wipe) => {
    const g = grouped([{ rows: [{ label: "Clear Filters", icon: rowIcon("filterClear"), onClick: () => { wipe(); draw(); changed(); } }] }]).querySelector(".group");
    g.querySelector(".cell-inner").classList.add("filter-clear");
    return g;
  };

  function draw() {
    const top = box.scrollTop;
    box.replaceChildren();
    if (groups) {
      const on = Object.keys(f).filter((k) => k !== "sort" && f[k] != null); // Sort stays, as below
      box.append(...groups(set), ...(on.length ? [clearRow(() => { for (const k of on) f[k] = null; })] : []));
      box.scrollTop = top;
      return;
    }
    if (everywhere) box.append(choiceGroup("Search In", [["All Sources", null, "filterAny"], ["Only My Sources", true, "filterInstalled"]].map(option),
      f.mine, (v) => set("mine", v), "All Sources includes ones you haven't added."));
    if (sorts) box.append(choiceGroup("Sort", sorts, f.sort, (v) => set("sort", v), SCORED_NOTE));
    // Compatibility first: the one users reach for when a package they know isn't there.
    const compat = grouped([{ rows: [{ label: "Show Incompatible", icon: rowIcon("filterIncompatible") }],
      footer: compatFooter }]);
    const cell = compat.querySelector(".cell-inner");
    cell.classList.add("has-switch");
    cell.append(createSwitch({ label: "Show Incompatible", checked: !compatFilterOn(),
      onToggle: (on) => { if (compatFilterOn() === on) settings.set("worksOnMyPhone", !on); } }));
    box.append(compat);
    const clear = clearRow(() => Object.assign(f, emptyFilters(), { mine: null }));
    const some = () => searchFilters(f) || (everywhere && f.mine);
    // F618: no redraw as it flips (the knob would jump): only Clear Filters below comes and goes.
    const old = grouped([{ rows: [{ label: "Hide Outdated Apps", icon: rowIcon("filterOutdated") }],
      footer: "Hides apps a whole version behind the App Store's." }]).querySelector(".group");
    const oldCell = old.querySelector(".cell-inner");
    oldCell.classList.add("has-switch");
    oldCell.append(createSwitch({ label: "Hide Outdated Apps", checked: Boolean(f.hideOutdated), onToggle: (on) => {
      if (Boolean(f.hideOutdated) === on) return;
      f.hideOutdated = on ? true : null;
      if (some()) old.after(clear); else clear.remove();
      changed();
    } }));
    box.append(old);
    if (some()) box.append(clear);
    box.append(choiceGroup("Updated", [["Any Time", null, "filterAny"], ["This Week", "7", "filterWeek"], ["This Month", "30", "filterMonth"],
      ["This Year", "365", "filterYear"]].map(option), f.updated, (v) => set("updated", v), "Apps only. Tweaks don't say when they were updated."));
    box.append(choiceGroup("Installed", [["Installed or Not", null, "filterAny"], ["Only Installed", "installed", "filterInstalled"],
      ["Only Not Installed", "not", "filterNotInstalled"]].map(option), f.installed, (v) => set("installed", v),
    catalog.statusSource() === "upload" ? "Installed packages come from the dpkg status file uploaded on the Installed page." : null));
    box.append(choiceGroup("Price", PRICES, f.price, (v) => set("price", v)));
    // F624b: Lite installs on an Apple TV; the website and the jailbreak app don't.
    if (detectMode() === "sideload") {
      box.append(choiceGroup("Works On", [["Any Device", null, "filterAny"], ["Apple TV", "tvos", "filterTv"]].map(option),
        f.platform, (v) => set("platform", v), "Apple TV shows only apps with a tvOS version."));
    }
    if (!oneSource) box.append(choiceGroup("Source", [{ label: "All Sources", icon: { text: "", cls: "filter-all-icon" } }, ...sources],
      f.source, (v) => set("source", v)));
    const own = sectionRows?.();
    box.append(choiceGroup("Section", sectionOptions(own?.groups ?? SECTION_GROUPS, own?.sections ?? sections), f.section, (v) => set("section", v)));
    box.scrollTop = top;
  }
  draw();
  if (!groups) load();
  return ctl;

  // The Source and Section rows, drawn once read.
  async function load() {
    try {
      const type = settings.deviceType();
      const [list, data] = await Promise.all([getBackend().sources(), sectionRows ? null : catalog.partial.sections(ALL)]); // B568
      sources = sourceChoices(list, type, loadOrder());
      if (data) sections = data.sections.map((s) => s.name);
      if (box.isConnected) draw();
      // F53: AltStore sources seeded by URL (F28) have no name until loaded, as on the Sources tab's first visit
      // (F43): load them (B75: the shared run under the reload bar, screens/sources.js loadNew) and redraw with
      // their names.
      if (await loadNew()) {
        sources = sourceChoices(await getBackend().sources(), type, loadOrder());
        if (box.isConnected) draw();
      }
    } catch {
      // no sources or sections yet (or a first load failed): the sheet keeps what it has
    }
  }
}
