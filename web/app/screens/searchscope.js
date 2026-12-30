// The scope bar's segments and the filters behind them, shared by Search and Browse's lists (F426c: their own module,
// with no screen imported, so browse.js reaches them without an import cycle through search.js and sources.js).
import { SECTION_GROUPS } from "../core/sections.js";

// The segments: All plus the first three groups ("Utilities" and every other section are in the panel; five
// segments and a button don't fit a 320-point bar).
export const SCOPES = ["All", ...SECTION_GROUPS.slice(0, 3)];

// F41: the segments a device type shows. Not Jailbroken lists apps only (F37), so Tweaks and Themes would only
// ever find nothing: just All and Apps then.
const JAILBREAK_ONLY = ["Tweaks", "Themes"];
export function scopesFor(type) {
  return type === "none" ? SCOPES.filter((n) => !JAILBREAK_ONLY.includes(n)) : SCOPES;
}

// The segment a section filter selects: its index in SCOPES, or -1 (a section picked in the panel).
export function scopeIndex(section) {
  if (section == null) return 0;
  const i = SCOPES.indexOf(String(section).replace(/^group:/, ""));
  return String(section).startsWith("group:") && i > 0 ? i : -1;
}

// Whether the panel holds anything the segments don't show (the Filter button looks pressed then).
export const sheetActive = (f) => Boolean(f.source || f.installed || f.price || f.updated || f.platform || f.hideOutdated || scopeIndex(f.section) === -1);

// A page's filters, none set: section (a section name or "group:<kind>"), source (a key), installed
// ("installed" | "not"), price ("free" | "paid"), platform ("tvos", F624b: only apps with a tvOS build), hideOutdated
// (true, F618: applied by the lists themselves, storeage.js outdated, as the catalog knows no App Store versions);
// updated ("7" | "30" | "365": apps with a version from the last days); null is any.
export const emptyFilters = () => ({ section: null, source: null, installed: null, price: null, updated: null, platform: null, hideOutdated: null });

// F617: one list's `filters` object, kept in step with the stored filters every list shares (`store`:
// settings.listFilters). A saved Source or Section the list can't have is left out of what it goes by (`used`, the
// stored choice stays), unless it was picked on this list: then the list shows what was asked, empty or not.
export function sharedFilters(filters, store) {
  const picked = {};
  const shared = {
    used: null,
    saving: false, // while save() tells the store, so this list's own listener can stand aside
    // The device type changed: what was picked here may not be had any more.
    forget() { for (const k of Object.keys(picked)) delete picked[k]; },
    // Takes the stored choices -> true when they differed from this list's.
    sync() {
      const saved = store.get();
      let differed = false;
      for (const [k, v] of Object.entries(saved)) {
        if (filters[k] === v) continue;
        filters[k] = v;
        delete picked[k];
        differed = true;
      }
      if (differed) shared.used = { ...filters };
      return differed;
    },
    // After a choice made on this list.
    save() {
      const saved = store.get();
      for (const k of ["source", "section"]) if (filters[k] !== saved[k]) picked[k] = filters[k];
      shared.used = { ...filters };
      shared.saving = true;
      try { store.set(filters); } finally { shared.saving = false; }
    },
    // What this list goes by; `has(key, value)` -> whether it has any package of that Source or Section. `always`
    // (Search): a value picked here is checked too.
    async applied(has, { always = false } = {}) {
      const out = { ...filters };
      for (const k of ["source", "section"]) {
        if (out[k] != null && (always || picked[k] !== out[k]) && !(await has(k, out[k]))) out[k] = null;
      }
      // a newer choice made meanwhile keeps its own
      if (Object.keys(emptyFilters()).every((k) => filters[k] === out[k] || out[k] == null)) shared.used = out;
      return out;
    },
  };
  Object.assign(filters, store.get());
  shared.used = { ...filters };
  return shared;
}

// What the catalog is asked: only the filters that are set (none: undefined, the plain search).
export function searchFilters(f) {
  const out = {};
  for (const k of Object.keys(emptyFilters())) if (f[k] != null && f[k] !== "") out[k] = f[k];
  return Object.keys(out).length ? out : undefined;
}
